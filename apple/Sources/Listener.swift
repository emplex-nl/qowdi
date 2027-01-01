// Turns what an agent has to say into a notification while the window is not in front.
import SwiftUI
import UserNotifications
import WebKit

@Observable final class Listener: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Listener()
    private(set) var engine: String?
    @ObservationIgnored var open: (String) -> Void = { Page.shared.go($0) }
    private var running = false

    func request(_ path: String) async -> (URLRequest, URLSession)? {
        guard let a = Server.shared.address, let url = URL(string: path, relativeTo: a.url),
              let c = await WKWebsiteDataStore.default().httpCookieStore.allCookies().first(where: { $0.name == "qowdi" && $0.domain == a.url.host() }) else { return nil }
        var r = URLRequest(url: url); r.setValue("qowdi=\(c.value)", forHTTPHeaderField: "Cookie"); r.setValue("1", forHTTPHeaderField: "X-Qowdi"); r.timeoutInterval = 60
        let config = URLSessionConfiguration.ephemeral; config.httpShouldSetCookies = false
        return (r, URLSession(configuration: config, delegate: Pinned(a), delegateQueue: nil))
    }
    private func status() async {
        guard let (r, s) = await request("/api/me") else { engine = nil; return }
        defer { s.finishTasksAndInvalidate() }
        guard let (d, _) = try? await s.data(for: r), let me = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let st = me["status"] as? [String: Any] else { engine = nil; return }
        engine = st["engine"] as? String
    }
    func use(_ e: String) async {
        guard let (base, s) = await request("/api/settings") else { return }; var r = base
        defer { s.finishTasksAndInvalidate() }
        r.httpMethod = "PATCH"; r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.httpBody = try? JSONSerialization.data(withJSONObject: ["engine": e])
        if let (d, res) = try? await s.data(for: r), (res as? HTTPURLResponse)?.statusCode != 200 { say("Qowdi", ((try? JSONSerialization.jsonObject(with: d)) as? [String: Any])?["error"] as? String ?? "That did not work.", "/settings/models") }
        await status()
    }
    func run() async {
        guard !running else { return }; running = true
        UNUserNotificationCenter.current().delegate = self
        while !Task.isCancelled {
            await status()
            if engine != nil, let (r, s) = await request("/api/events?only=notify") {
                _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
                if let (bytes, res) = try? await s.bytes(for: r), (res as? HTTPURLResponse)?.statusCode == 200 {
                    do { for try await line in bytes.lines where line.hasPrefix("data: ") {
                        if let e = try? JSONSerialization.jsonObject(with: Data(line.dropFirst(6).utf8)) as? [String: Any] { say(e["title"] as? String ?? "Qowdi", e["body"] as? String ?? "", e["url"] as? String ?? "/") }
                    } } catch { /* the computer went away; try again below */ }
                }
                s.invalidateAndCancel()
            }
            try? await Task.sleep(for: .seconds(5))
        }
        running = false
    }
    private func say(_ title: String, _ body: String, _ url: String) {
        let n = UNMutableNotificationContent(); n.title = title; n.body = body; n.userInfo = ["url": url]; n.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: n, trigger: nil))
    }
    nonisolated func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        let url = r.notification.request.content.userInfo["url"] as? String ?? "/"
        await MainActor.run { if url.hasPrefix("/") { Listener.shared.open(url) } }
    }
}

#if os(macOS)
enum Service {
    private static let label = "nl.emplex.qowdi"
    static var installed: Bool { FileManager.default.fileExists(atPath: URL.libraryDirectory.appending(path: "LaunchAgents/\(label).plist").path) }
    static func start() async {
        let p = Process(); p.executableURL = URL(filePath: "/bin/launchctl"); p.arguments = ["kickstart", "gui/\(getuid())/\(label)"]
        try? p.run(); try? await Task.sleep(for: .seconds(3))
    }
}
#endif
