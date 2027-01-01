#if os(macOS)
// Puts the newest Mac app in place of this one, with the same script as the first installation. It comes from the computer that the app
// is connected to, over the connection that only trusts that computer. The script checks the new app, closes this one and opens the new one.
import Foundation

enum Update {
    static func run() async throws {
        guard let (r, s) = await Listener.shared.request("/api/install") else { throw Oops("Sign in first.") }
        defer { s.finishTasksAndInvalidate() }
        guard let (script, res) = try? await s.data(for: r), (res as? HTTPURLResponse)?.statusCode == 200, script.starts(with: Data("#!/bin/sh".utf8)) else { throw Oops("The new app could not be downloaded.") }
        let file = FileManager.default.temporaryDirectory.appending(path: "qowdi-update-\(UUID().uuidString).sh"); try script.write(to: file, options: .atomic)
        let p = Process(); p.executableURL = URL(filePath: "/bin/sh"); p.arguments = [file.path]; p.environment = ProcessInfo.processInfo.environment.merging(["QOWDI_KEEP": "1"]) { $1 }; p.standardInput = FileHandle.nullDevice; p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        // When it works, this app is gone before the script ends.
        let code = try await withCheckedThrowingContinuation { (done: CheckedContinuation<Int32, any Error>) in
            p.terminationHandler = { done.resume(returning: $0.terminationStatus) }
            do { try p.run() } catch { done.resume(throwing: error) }
        }
        try? FileManager.default.removeItem(at: file)
        if code != 0 { throw Oops("The new app could not be installed. Use the line for Terminal in Get the app.") }
    }
}
#endif
