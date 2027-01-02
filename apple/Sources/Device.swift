#if os(macOS)
// This Mac lends the folders you opened here to your agents, for as long as the app runs. It calls the server, never the other way
// around, and does nothing outside those folders. That is how a phone can follow and steer a session on this Mac. See server/link.js.
import CryptoKit
import Network
import SwiftUI
import WebKit

@Observable final class Device: NSObject {
    static let shared = Device()
    private(set) var folders: [String] = []
    private(set) var on = false
    let name: String; let id: String
    @ObservationIgnored private var account = ""
    @ObservationIgnored private var line: Line?
    @ObservationIgnored private var nudge: Task<Void, Never>?
    @ObservationIgnored private var asking = false
    @ObservationIgnored private var awake: (any NSObjectProtocol)?

    override private init() {
        var host = [CChar](repeating: 0, count: 256); gethostname(&host, 255); name = String(decoding: host.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self)
        // One name for this Mac, shared with the terminal
        let file = URL(filePath: NSHomeDirectory()).appending(path: ".qowdi/device")
        if let d = try? String(contentsOf: file, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines), !d.isEmpty { id = d } else {
            id = UUID().uuidString.lowercased(); try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true); FileManager.default.createFile(atPath: file.path, contents: Data(id.utf8), attributes: [.posixPermissions: 0o600])
        }
        super.init()
    }
    private var key: String { "folders.\(account)" }

    func run() async {
        var tries = 0
        WKWebsiteDataStore.default().httpCookieStore.add(self)
        while !Task.isCancelled {
            if let (r, s) = await Listener.shared.request("/api/me"), let token = r.value(forHTTPHeaderField: "Cookie")?.split(separator: "=").last.map(String.init), let server = Server.shared.address {
                let d = try? await s.data(for: r); s.finishTasksAndInvalidate()
                if let d, (d.1 as? HTTPURLResponse)?.statusCode == 200, let me = try? JSONSerialization.jsonObject(with: d.0) as? [String: Any], let email = (me["user"] as? [String: Any])?["email"] as? String {
                    // Folders belong to who opened them, also when someone else signs in on this Mac.
                    let who = SHA256.hash(data: Data("\(server.origin) \(email)".utf8)).prefix(8).map { String(format: "%02x", $0) }.joined()
                    if who != account { account = who; folders = (UserDefaults.standard.stringArray(forKey: key) ?? []).filter { (try? Self.project($0)) == $0 }; tell() }
                    if !folders.isEmpty {
                        awake = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Your agents can work in your folders")
                        let l = Line(server, token: token); line = l
                        await l.stay(hello: ["id": id, "name": name, "kind": "mac", "folders": folders, "partners": Partner.here()]) { self.on = true; tries = 0 }
                        line = nil; on = false; if let awake { ProcessInfo.processInfo.endActivity(awake) }; awake = nil
                    }
                } else if (d?.1 as? HTTPURLResponse)?.statusCode == 401 { forget() }
            } else { forget() }
            let wait = folders.isEmpty ? 30 : min(15, 0.5 * pow(2, Double(tries))); tries = min(tries + 1, 6)
            let pause = Task { _ = try? await Task.sleep(for: .seconds(wait)) }; nudge = pause; await pause.value
        }
    }
    private func forget() { if !account.isEmpty { account = ""; folders = []; tell(); Look.shared.off(); Pages.shared.keep { _ in false } } }
    func quit() { line?.end(now: true) }

    /// A project folder, never the whole home folder or disk.
    private static func project(_ path: String) throws -> String {
        guard let real = Files.realpath(path), !real.contains("\n") else { throw Oops("That folder does not exist.") }
        if real == "/" || real == Shell.home || Shell.home.hasPrefix("\(real)/") { throw Oops("Open the folder of a project, not your whole home folder.") }
        return real
    }
    private func open() async throws -> String? {
        guard !account.isEmpty else { throw Oops("Qowdi is still connecting. Try again in a moment.") }
        let panel = NSOpenPanel(); panel.canChooseDirectories = true; panel.canChooseFiles = false; panel.canCreateDirectories = true; panel.prompt = "Open"; panel.message = "Your agent works in this folder."
        let mine = account; guard await panel.begin() == .OK, let url = panel.url else { return nil }
        let path = try Self.project(url.path); guard mine == account else { return nil }
        folders = [path] + folders.filter { $0 != path }; try await keep(); return path
    }
    /// You opened a session here that was made on this Mac. The first time you say yes to its folder; after that it just goes on.
    private func resume(_ path: String) async throws -> Bool {
        for _ in 0..<80 where account.isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        guard !account.isEmpty else { throw Oops("Qowdi is still connecting. Try again in a moment.") }
        let real = try Self.project(path); guard real == path else { throw Oops("That folder moved. Open it again.") }
        if !folders.contains(where: { real == $0 || real.hasPrefix("\($0)/") }) {
            guard !asking else { return false }; asking = true; defer { asking = false }
            let a = NSAlert(); a.messageText = "Work in “\((real as NSString).lastPathComponent)” on this Mac?"; a.informativeText = "Your agent can use the files and terminal in \((real as NSString).abbreviatingWithTildeInPath)."
            a.addButton(withTitle: "Open"); a.addButton(withTitle: "Cancel"); NSApp.activate()
            let mine = account; let yes = if let w = Page.shared.web.window { await a.beginSheetModal(for: w) } else { a.runModal() }
            guard yes == .alertFirstButtonReturn, mine == account else { return false }
            folders = [real] + folders
        }
        try await keep(); return true
    }
    private func lent(_ path: String) throws -> String { guard let real = Files.realpath(path), folders.contains(where: { real == $0 || real.hasPrefix("\($0)/") }) else { throw Oops("That folder is not open on this computer.") }; return real }
    private func close(_ path: String) async throws { folders.removeAll { $0 == path }; try await keep() }
    private func keep() async throws {
        UserDefaults.standard.set(folders, forKey: key); tell(); let now = folders; Pages.shared.keep { p in now.contains { p == $0 || p.hasPrefix("\($0)/") } }
        if let line, on { if folders.isEmpty { line.end() } else { await line.lend(folders) }; return }
        nudge?.cancel(); if folders.isEmpty { return }
        for _ in 0..<80 { if on { await line?.lend(folders); return }; try await Task.sleep(for: .milliseconds(100)) }
        throw Oops("This Mac could not connect to Qowdi. Try again in a moment.")
    }
    private var view: [String: Any] { ["id": id, "name": name, "folders": folders, "partners": Partner.here(), "look": true] }
    private func tell() { let p = Page.shared; if p.atHome { p.web.callAsyncJavaScript("dispatchEvent(new CustomEvent('qowdi:device', { detail: device }))", arguments: ["device": view], in: nil, in: .page) } }
}

extension Device: WKScriptMessageHandlerWithReply, WKHTTPCookieStoreObserver {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) async -> (Any?, String?) {
        // Only Qowdi itself may ask, not a page that is shown inside it.
        let o = m.frameInfo.securityOrigin; guard m.frameInfo.isMainFrame, Server.shared.address?.isSame(URL(string: "\(o.protocol)://\(o.host)\(o.port == 0 ? "" : ":\(o.port)")")) == true, let b = m.body as? [String: Any] else { return (nil, "Not allowed.") }
        do {
            switch b["do"] as? String {
            case "hello": return (view, nil)
            case "open": return (try await open() ?? NSNull(), nil)
            case "resume": return (try await resume(b["path"] as? String ?? ""), nil)
            case "close": try await close(b["path"] as? String ?? ""); return (NSNull(), nil)
            case "look": if b["off"] != nil { Look.shared.off() } else if b["hide"] != nil { Look.shared.hide() } else { try Look.shared.show(b) }; return (NSNull(), nil)
            case "picture": return (await Look.shared.picture() ?? NSNull(), nil)
            case "serve": return (try await Pages.shared.port(try lent(b["path"] as? String ?? ""), b["root"] as? String ?? "."), nil)
            case "update": try await Update.run(); return (NSNull(), nil)
            default: return (nil, "Not allowed.")
            }
        } catch { return (nil, error.localizedDescription) }
    }
    func cookiesDidChange(in store: WKHTTPCookieStore) {
        Task { let now = await Listener.shared.request("/api/me")?.0.value(forHTTPHeaderField: "Cookie"); if let line { if now != "qowdi=\(line.token)" { line.end() } } else if now != nil || !account.isEmpty { nudge?.cancel() } }
    }
}

/// One connection to the server, and everything that runs because of it. When it drops nobody is watching any more, so all of that stops.
final class Line {
    let token: String
    private let server: Address; private let session: URLSession; private let socket: URLSessionWebSocketTask
    private var folders: [String] = []; private var busy: [String: Stop] = [:]; private var apps: [String: Running] = [:]; private var tunnels: [UUID: Task<Void, Never>] = [:]; private var heard = Date()
    private let limit = 16_000_000

    init(_ server: Address, token: String) {
        self.server = server; self.token = token; let c = URLSessionConfiguration.ephemeral; c.httpShouldSetCookies = false; c.timeoutIntervalForRequest = 24 * 3600; c.timeoutIntervalForResource = 30 * 24 * 3600
        session = URLSession(configuration: c, delegate: Pinned(server), delegateQueue: nil); socket = session.webSocketTask(with: Self.request(server, "link", token)); socket.maximumMessageSize = 16 * 1024 * 1024
    }
    private static func request(_ a: Address, _ path: String, _ token: String) -> URLRequest {
        var u = URLComponents(url: a.url.appending(path: "api/device/\(path)"), resolvingAgainstBaseURL: false)!; u.scheme = a.url.scheme == "https" ? "wss" : "ws"
        var r = URLRequest(url: u.url!); r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization"); r.setValue("1", forHTTPHeaderField: "X-Qowdi"); return r
    }
    func stay(hello: [String: Any], ready: @escaping () -> Void) async {
        folders = hello["folders"] as? [String] ?? []; socket.resume(); send(["hello": hello])
        // The server says something every 25 seconds. Silence means the line is dead, for example after sleep.
        let watch = Task { while !Task.isCancelled { try? await Task.sleep(for: .seconds(10)); if Date().timeIntervalSince(heard) > 60 { end() } } }
        while let m = try? await socket.receive() {
            heard = Date(); guard let d = switch m { case .string(let s): Data(s.utf8); case .data(let d): d; @unknown default: Data() } as Data?, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { continue }
            if j["ready"] != nil { ready() } else if let f = j["feed"] as? String { if let text = j["text"] as? String { apps[f]?.feed(text) } else { apps[f]?.size(Running.size(j)) } } else if let c = j["cancel"] as? String { busy[c]?.stop() } else if let t = j["tunnel"] as? String { tunnel(t, j["app"] as? String ?? "", j["port"] as? Int ?? 0) } else if let id = j["id"] as? String { order(id, j, d) }
        }
        watch.cancel(); end()
    }
    func end(now: Bool = false) {
        for s in busy.values { s.stop() }; busy = [:]; for a in apps.values { now ? a.now() : a.halt() }; apps = [:]; for t in tunnels.values { t.cancel() }; tunnels = [:]
        socket.cancel(with: .goingAway, reason: nil); session.finishTasksAndInvalidate()
    }
    func lend(_ list: [String]) async { folders = list; send(["folders": list]); await withCheckedContinuation { ok in let once = Once { ok.resume() }; socket.sendPing { _ in once.go() } } }

    private func send(_ m: [String: Any]) { if let d = try? JSONSerialization.data(withJSONObject: m) { socket.send(.string(String(decoding: d, as: UTF8.self))) { _ in } } }
    private func allowed(_ cwd: String) throws -> String {
        guard let real = Files.realpath(cwd), folders.contains(where: { real == $0 || real.hasPrefix("\($0)/") }) else { throw Oops("That folder is not open on this computer.") }; return real
    }
    private func order(_ id: String, _ j: [String: Any], _ raw: Data) {
        let op = j["op"] as? String ?? ""; let args = j["args"] as? [String: Any] ?? [:]; let app = args["app"] as? String ?? ""
        do {
            switch op {
            case "halt": apps.removeValue(forKey: app)?.halt(); send(["id": id, "ok": true])
            case "ports": guard let a = apps[app] else { return send(["id": id, "ok": [Any]()]) }; off { Self.pack(id) { a.ports() } }
            case "where": send(["id": id, "ok": try allowed(j["cwd"] as? String ?? "")])
            case "start", "terminal", "partner":
                let at = try allowed(j["cwd"] as? String ?? ""); let line = args["command"] as? String ?? ""; let size = op == "terminal" ? Running.size(args) : nil; let kind = op == "partner" ? args["kind"] as? String ?? "" : nil
                // What the app prints goes out in the order it was printed.
                let (events, say) = AsyncStream.makeStream(of: (String?, Int).self); Task { for await (log, code) in events { if let log { self.send(["app": app, "log": size == nil && kind == nil ? String(log.suffix(50_000)) : log]) } else { self.apps[app] = nil; self.send(["app": app, "exit": code]) } } }
                let stop = Stop(); busy[id] = stop
                Task.detached {
                    let made = Result { if let kind { return try Running(at, partner: kind, log: { say.yield(($0, 0)) }, exit: { say.yield((nil, $0)); say.finish() }) }; if let size { return try Running(at, size: size, log: { say.yield(($0, 0)) }, exit: { say.yield((nil, $0)); say.finish() }) }; return try Running(at, line, log: { say.yield(($0, 0)) }, exit: { say.yield((nil, $0)); say.finish() }) }
                    await MainActor.run {
                        guard self.busy.removeValue(forKey: id) != nil, !stop.stopped else { if case .success(let r) = made { r.halt() }; return self.send(["id": id, "err": "Stopped."]) }
                        switch made { case .success(let r): self.apps[app] = r; self.send(["id": id, "ok": ["want": r.want]]); case .failure(let e): self.send(["id": id, "err": e.localizedDescription]) }
                    }
                }
            default:
                let at = try allowed(j["cwd"] as? String ?? ""); let stop = Stop(); busy[id] = stop
                off { Self.pack(id) { try Files.work(op, at, (try JSONSerialization.jsonObject(with: raw) as? [String: Any])?["args"] as? [String: Any] ?? [:], stop) } } after: { self.busy[id] = nil }
            }
        } catch { send(["id": id, "err": error.localizedDescription]) }
    }
    private nonisolated static func pack(_ id: String, _ work: () throws -> Any) -> String {
        func text(_ m: [String: Any]) -> String { (try? JSONSerialization.data(withJSONObject: m)).map { String(decoding: $0, as: UTF8.self) } ?? "" }
        do { let t = text(["id": id, "ok": try work()]); return t.utf8.count < 16_000_000 ? t : text(["id": id, "err": "That is too large to send."]) } catch { return text(["id": id, "err": String(error.localizedDescription.prefix(600))]) }
    }
    /// Work that takes time stays off the main thread, and each piece gets its own, because a command may run for minutes.
    private func off(_ work: @escaping @Sendable () -> String, after: @escaping () -> Void = {}) {
        Task { let text = await withCheckedContinuation { ok in Thread.detachNewThread { ok.resume(returning: work()) } }; after(); socket.send(.string(text)) { _ in } }
    }
    /// A line from a preview to an app that runs here. Only ports of that app, never anything else on this Mac.
    private func tunnel(_ key: String, _ app: String, _ port: Int) {
        guard let at = apps[app]?.seen.first(where: { $0.port == port }), key.allSatisfy({ $0.isASCII && $0.isLetter || $0.isNumber }), let p = NWEndpoint.Port(rawValue: UInt16(port)) else { return send(["refused": key]) }
        let ws = session.webSocketTask(with: Self.request(server, "tunnel/\(key)", token)); ws.maximumMessageSize = 16 * 1024 * 1024
        let conn = NWConnection(host: NWEndpoint.Host(at.host), port: p, using: .tcp); let tag = UUID()
        tunnels[tag] = Task { await Self.pipe(ws, conn); self.tunnels[tag] = nil }
    }
    private nonisolated static func pipe(_ ws: URLSessionWebSocketTask, _ conn: NWConnection) async {
        ws.resume(); conn.start(queue: .global())
        await withTaskCancellationHandler {
            await withTaskGroup(of: Void.self) { g in
                g.addTask {
                    while let m = try? await ws.receive() { guard case .data(let d) = m else { continue }; if await withCheckedContinuation({ ok in conn.send(content: d, completion: .contentProcessed { ok.resume(returning: $0 != nil) }) }) { break } }
                    conn.cancel()
                }
                g.addTask {
                    while true {
                        let (d, done) = await withCheckedContinuation { ok in conn.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { d, _, end, e in ok.resume(returning: (d, end || e != nil)) } }
                        if let d, !d.isEmpty { do { try await ws.send(.data(d)) } catch { break } }
                        if done { break }
                    }
                    ws.cancel(with: .normalClosure, reason: nil); conn.cancel()
                }
            }
        } onCancel: { ws.cancel(with: .goingAway, reason: nil); conn.cancel() }
    }
}
nonisolated final class Once: @unchecked Sendable { private let lock = NSLock(); private var f: (() -> Void)?; init(_ f: @escaping () -> Void) { self.f = f }; func go() { let g = lock.withLock { let g = f; f = nil; return g }; g?() } }

final class Keeper: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ n: Notification) { Task { await Device.shared.run() } }
    // Closing the window leaves the app in the menu bar, so a session can go on from your phone.
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { false }
    func applicationWillTerminate(_ n: Notification) { Device.shared.quit() }
}
#endif
