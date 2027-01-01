// Which computer this app talks to, and which certificate it trusts there.
import CryptoKit
import Foundation
import Observation
import Security

nonisolated struct Address: Codable, Equatable, Sendable {
    var url: URL
    var pin: String // SHA-256 of a certificate the computer made itself; empty when the certificate is an official one
    var origin: String { "\(url.scheme ?? "")://\(url.host() ?? ""):\(url.port ?? (url.scheme == "https" ? 443 : 80))" }

    init?(text: String, pin: String = "") {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.contains("://") { t = "https://\(t)" }
        guard let u = URL(string: t), let host = u.host(), !host.isEmpty, u.user() == nil else { return nil }
        let home = ["localhost", "127.0.0.1"].contains(host)
        guard u.scheme == "https" || (u.scheme == "http" && home) else { return nil } // a password never travels in the open
        var parts = URLComponents(); parts.scheme = u.scheme; parts.host = host; parts.port = u.port
        guard let clean = parts.url else { return nil }
        url = clean; self.pin = pin.uppercased().filter(\.isHexDigit)
    }
    /// qowdi://connect?url=…&pin=…
    init?(link: URL) {
        guard link.scheme == "qowdi", link.host() == "connect", let q = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems,
              let text = q.first(where: { $0.name == "url" })?.value else { return nil }
        self.init(text: text, pin: q.first { $0.name == "pin" }?.value ?? "")
    }
    func isSame(_ other: URL?) -> Bool { other.flatMap { Address(text: "\($0.scheme ?? "")://\($0.host() ?? "")\($0.port.map { ":\($0)" } ?? "")") }?.origin == origin }
}

/// Accepts an official certificate, or exactly the one the owner approved. Nothing else.
nonisolated enum Trust {
    static func fingerprint(_ trust: SecTrust) -> String {
        guard let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first else { return "" }
        return SHA256.hash(data: SecCertificateCopyData(leaf) as Data).map { String(format: "%02X", $0) }.joined()
    }
    static func answer(_ c: URLAuthenticationChallenge, host: String?, pin: String) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard c.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = c.protectionSpace.serverTrust,
              c.protectionSpace.host == host, !pin.isEmpty else { return (.performDefaultHandling, nil) }
        return fingerprint(trust) == pin ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil)
    }
}
nonisolated final class Pinned: NSObject, URLSessionDelegate, @unchecked Sendable {
    let address: Address
    private let lock = NSLock(); private var met = ""
    var seen: String { lock.withLock { met } }
    init(_ address: Address) { self.address = address }
    func urlSession(_ session: URLSession, didReceive c: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        if let t = c.protectionSpace.serverTrust, !SecTrustEvaluateWithError(t, nil) { lock.withLock { met = Trust.fingerprint(t) } }
        return Trust.answer(c, host: address.url.host(), pin: address.pin)
    }
}

struct Trouble: LocalizedError { let errorDescription: String?; init(_ text: String) { errorDescription = text } }
enum Meeting { case ready(Address), unknown(Address) }

@Observable final class Server {
    static let shared = Server()
    private(set) var address: Address?
    var asked: Address? // from a scanned code, waits for a yes

    private init() {
        if let d = UserDefaults.standard.data(forKey: "address") { address = try? JSONDecoder().decode(Address.self, from: d) }
        #if os(macOS)
        if address == nil, Service.installed { address = Address(text: "http://localhost:4747") }
        #endif
    }
    func isNewPin(_ a: Address) -> Bool { address.map { $0.url.host() == a.url.host() && $0.pin != a.pin } ?? false }
    func use(_ a: Address?) { address = a; asked = nil; UserDefaults.standard.set(a.flatMap { try? JSONEncoder().encode($0) }, forKey: "address") }

    /// Says hello first, so a typing mistake or a strange certificate shows up before anyone signs in.
    func meet(_ a: Address) async throws -> Meeting {
        let guardian = Pinned(a); let session = URLSession(configuration: .ephemeral, delegate: guardian, delegateQueue: nil); defer { session.finishTasksAndInvalidate() }
        var r = URLRequest(url: a.url.appending(path: "api/hello")); r.timeoutInterval = 12
        do {
            let (data, _) = try await session.data(for: r)
            guard let hello = try? JSONSerialization.jsonObject(with: data) as? [String: Any], hello["name"] as? String == "qowdi" else { throw Trouble("Something answers at that address, but it is not Qowdi.") }
            return .ready(a)
        } catch let e as Trouble { throw e } catch {
            let seen = guardian.seen
            if !seen.isEmpty, a.pin.isEmpty { var b = a; b.pin = seen; return .unknown(b) }
            if !seen.isEmpty { throw Trouble("This is not the computer from the code. Its certificate is different. Scan a new code in Qowdi, Settings, Your phone.") }
            throw Trouble("Nothing answers at \(a.url.host() ?? "that address"). Check that the computer is on, that Qowdi runs, and that you are on the same Wi-Fi.")
        }
    }
}
