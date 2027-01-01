#if os(iOS)
// The sound of a voice call on an iPhone: your ear or the loudspeaker, like any phone call. The page holds the talk; this only
// moves sound. It gets what you say as small pieces of 16 kHz sound, and hands over what the agent says. See web/src/voice.js.
import AVFoundation
import UIKit
import WebKit

final class Call: NSObject, WKScriptMessageHandlerWithReply {
    static let shared = Call()
    private var engine: AVAudioEngine?
    private let player = AVAudioPlayerNode()
    private let ear = Ear()
    private var loud = false
    private var watch: [any NSObjectProtocol] = []

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) async -> (Any?, String?) {
        guard m.frameInfo.isMainFrame, Page.shared.atHome, let b = m.body as? [String: Any], let what = b["do"] as? String else { return (nil, "Not allowed.") }
        let on = b["on"] as? Bool ?? false
        do {
            switch what {
            case "start": try await start()
            case "mute": ear.muted = on
            case "speaker": loud = on; try route()
            case "play": if let s = b["data"] as? String, let d = Data(base64Encoded: s) { try await play(d) }
            case "hush": if engine?.isRunning == true { player.stop(); player.play() }
            default: end()
            }
            return (true, nil)
        } catch { if what == "start" { end() }; return (nil, error.localizedDescription) }
    }

    private func start() async throws {
        end()
        guard await AVAudioApplication.requestRecordPermission() else { throw Trouble.blocked }
        let s = AVAudioSession.sharedInstance()
        try s.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP]); try s.setActive(true)
        let e = AVAudioEngine(); engine = e; ear.muted = false
        try? e.inputNode.setVoiceProcessingEnabled(true) // keeps the agent from hearing itself
        e.attach(player); e.connect(player, to: e.mainMixerNode, format: Self.voice)
        ear.send = { piece in Task { @MainActor in Call.shared.tell(piece) } }
        try wire()
        let n = NotificationCenter.default
        watch = [
            // Another device took over, such as headphones. The sound engine stops then and starts again with the new one.
            n.addObserver(forName: .AVAudioEngineConfigurationChange, object: e, queue: .main) { _ in MainActor.assumeIsolated { try? Call.shared.wire() } },
            // A real phone call came in
            n.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { note in
                let began = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue
                if began { MainActor.assumeIsolated { Call.shared.tell("lost") } }
            },
        ]
        UIApplication.shared.isIdleTimerDisabled = true
    }
    private static let voice = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1)!
    private func wire() throws {
        guard let e = engine else { return }
        let input = e.inputNode; input.removeTap(onBus: 0); let f = input.outputFormat(forBus: 0)
        if f.sampleRate > 0, f.channelCount > 0 { ear.rate = f.sampleRate; ear.listen(input) } else {
            #if !targetEnvironment(simulator) // a Mac without a microphone can still try out the rest
            throw Trouble.none
            #endif
        }
        e.prepare(); try e.start(); player.play(); try route()
    }
    private func route() throws {
        let s = AVAudioSession.sharedInstance(); try s.overrideOutputAudioPort(loud ? .speaker : .none)
        // Held to your ear the screen goes dark, as in any call
        UIDevice.current.isProximityMonitoringEnabled = s.currentRoute.outputs.contains { $0.portType == .builtInReceiver }
    }
    private func play(_ d: Data) async throws {
        guard let e = engine else { return }
        let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString).\(d.starts(with: Data("RIFF".utf8)) ? "wav" : "mp3")")
        try d.write(to: file); defer { try? FileManager.default.removeItem(at: file) }
        let a = try AVAudioFile(forReading: file)
        guard a.length > 0, let from = AVAudioPCMBuffer(pcmFormat: a.processingFormat, frameCapacity: AVAudioFrameCount(a.length)), let change = AVAudioConverter(from: a.processingFormat, to: Self.voice), let to = AVAudioPCMBuffer(pcmFormat: Self.voice, frameCapacity: AVAudioFrameCount(Double(a.length) * 48_000 / a.processingFormat.sampleRate) + 4096) else { return }
        try a.read(into: from); let once = Once(from); var wrong: NSError?
        change.convert(to: to, error: &wrong) { _, status in once.take(status) }
        if let wrong { throw wrong }
        if !e.isRunning { try wire() }
        player.play(); _ = await player.scheduleBuffer(to, completionCallbackType: .dataPlayedBack)
    }
    private func tell(_ s: String) { Page.shared.web.evaluateJavaScript("dispatchEvent(new CustomEvent('qowdi:call',{detail:'\(s)'}))") }
    /// Also when the page itself goes away, so the microphone never stays on.
    func end() {
        guard let e = engine else { return }
        engine = nil; watch.forEach(NotificationCenter.default.removeObserver); watch = []; ear.send = nil
        e.inputNode.removeTap(onBus: 0); player.stop(); e.stop(); e.detach(player)
        UIDevice.current.isProximityMonitoringEnabled = false; UIApplication.shared.isIdleTimerDisabled = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    enum Trouble: LocalizedError { case blocked, none; var errorDescription: String? { self == .blocked ? "The microphone is blocked. Allow it for Qowdi in the Settings app." : "No microphone was found." } }
}

private nonisolated final class Once: @unchecked Sendable {
    private var b: AVAudioPCMBuffer?
    init(_ b: AVAudioPCMBuffer) { self.b = b }
    func take(_ s: UnsafeMutablePointer<AVAudioConverterInputStatus>) -> AVAudioBuffer? { defer { b = nil }; s.pointee = b == nil ? .endOfStream : .haveData; return b }
}

/// Runs where the sound comes in. Makes 16 kHz pieces of 40 ms, each as text the page can read.
private nonisolated final class Ear: @unchecked Sendable {
    var muted = false
    var rate = 48_000.0
    var send: (@Sendable (String) -> Void)?
    private var kept: [Int16] = []
    private var sum: Float = 0
    private var count: Float = 0
    private var at = 0.0

    func listen(_ input: AVAudioInputNode) {
        input.installTap(onBus: 0, bufferSize: 2048, format: nil) { [self] b, _ in take(b) }
    }
    private func take(_ b: AVAudioPCMBuffer) {
        guard !muted, let c = b.floatChannelData?[0] else { return }
        for i in 0..<Int(b.frameLength) {
            sum += c[i]; count += 1; at += 16_000 / rate
            if at >= 1 { at -= 1; kept.append(Int16(max(-1, min(1, sum / count)) * 32_767)); sum = 0; count = 0 }
        }
        while kept.count >= 640 { let d = kept.prefix(640).withUnsafeBytes { Data($0) }; kept.removeFirst(640); send?(d.base64EncodedString()) }
    }
}
#endif
