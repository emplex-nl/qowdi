#if os(macOS)
// What an agent does in a project folder on this Mac: look at files, change them, run commands and apps.
// The same work as server/runner.js and server/shell.js.
import Foundation

nonisolated struct Oops: LocalizedError { let errorDescription: String?; init(_ text: String) { errorDescription = text } }

/// Stops work that is under way, from any thread.
nonisolated final class Stop: @unchecked Sendable {
    private let lock = NSLock(); private var gone = false; private var act: (() -> Void)?
    var stopped: Bool { lock.withLock { gone } }
    func on(_ f: @escaping () -> Void) { let now = lock.withLock { if !gone { act = f }; return gone }; if now { f() } }
    func stop() { let f = lock.withLock { gone = true; let f = act; act = nil; return f }; f?() }
}

/// Commands run in your project folder like you typed them: your shell, your tools, your settings. Only the cloud has a sandbox, and that is on the server.
nonisolated enum Shell {
    static let home = real(NSHomeDirectory())
    /// The shell you use yourself.
    static let mine = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
    static func real(_ path: String) -> String { Files.realpath(path) ?? path }
    /// Agents write for these two shells. With another one, commands go to the system's.
    static func words(_ line: String) -> [String] { [["zsh", "bash"].contains((mine as NSString).lastPathComponent) ? mine : "/bin/zsh", "-c", line] }
    /// An app gets a bare PATH from the system, so ask your own shell once where your tools are.
    static let path: String = {
        let box = Box()
        let mark = "qowdi-path:"; let child = try? Child([mine, "-ilc", "printf '\\n\(mark)%s\\n' \"$PATH\""], cwd: home, env: ProcessInfo.processInfo.environment, heard: { box.add($0) })
        if let child { DispatchQueue.global().asyncAfter(deadline: .now() + 6) { child.kill() }; _ = child.wait() }
        let places = box.text.split(separator: "\n").last { $0.hasPrefix(mark) }.map { String($0.dropFirst(mark.count)) } ?? ""
        var seen = Set<String>(); let all = "\(places):/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin".split(separator: ":").map(String.init)
        return all.filter { $0.hasPrefix("/") && seen.insert($0).inserted }.joined(separator: ":")
    }()
    static func environment(_ more: [String: String] = [:]) -> [String: String] {
        var env = ProcessInfo.processInfo.environment.filter { !$0.key.hasPrefix("QOWDI_") && !$0.key.hasPrefix("XPC_") && $0.key != "__CFBundleIdentifier" }
        env["LANG"] = env["LANG"] ?? "en_US.UTF-8"; env.merge(["PATH": path, "CI": "1", "NO_COLOR": "1"]) { $1 }
        return env.merging(more) { $1 }
    }
}

/// Gathers what a program prints, and leaves out the middle when it is a lot.
nonisolated final class Box: @unchecked Sendable {
    private let lock = NSLock(); private var out = Data()
    var text: String { lock.withLock { String(decoding: out, as: UTF8.self) } }
    func add(_ d: Data) { lock.withLock { out.append(d); if out.count > 60_000 { out = out.prefix(8000) + Data("\n[…]\n".utf8) + out.suffix(24_000) } } }
}

/// A program in a group of its own, so that everything it starts stops with it.
nonisolated final class Child: @unchecked Sendable {
    let pid: pid_t
    /// The screen it runs on, when it has one.
    let screen: Int32; let tty: String
    private let over = DispatchGroup(); private let quiet = DispatchGroup(); private let lock = NSLock(); private var status: Int32 = 0

    init(_ words: [String], cwd: String, env: [String: String], size: winsize? = nil, talk: Bool = false, heard: @escaping @Sendable (Data) -> Void, ended: (@Sendable (Int) -> Void)? = nil) throws {
        var ends: [Int32] = [0, -1]; var name = ""
        if var size {
            ends[0] = posix_openpt(O_RDWR | O_NOCTTY); var b = [CChar](repeating: 0, count: 128)
            guard ends[0] >= 0, grantpt(ends[0]) == 0, unlockpt(ends[0]) == 0, ptsname_r(ends[0], &b, b.count) == 0 else { if ends[0] >= 0 { close(ends[0]) }; throw Oops("The terminal could not start.") }
            name = String(decoding: b.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self); ends[1] = Darwin.open(name, O_RDWR | O_NOCTTY); _ = ioctl(ends[0], TIOCSWINSZ, &size)
        } else { guard pipe(&ends) == 0 else { throw Oops("The command could not start.") } }
        // A program you talk to without a screen gets a pipe, and what it mutters to itself is left out.
        var mouth: [Int32] = [-1, -1]; if talk { guard pipe(&mouth) == 0 else { close(ends[0]); close(ends[1]); throw Oops("The command could not start.") }; _ = fcntl(mouth[1], F_SETNOSIGPIPE, 1) }
        screen = talk ? mouth[1] : name.isEmpty ? -1 : ends[0]; tty = name
        var files: posix_spawn_file_actions_t?; posix_spawn_file_actions_init(&files); defer { posix_spawn_file_actions_destroy(&files) }
        if talk { posix_spawn_file_actions_adddup2(&files, mouth[0], 0) } else { posix_spawn_file_actions_addopen(&files, 0, "/dev/null", O_RDONLY, 0) }; posix_spawn_file_actions_adddup2(&files, ends[1], 1); if talk { posix_spawn_file_actions_addopen(&files, 2, "/dev/null", O_WRONLY, 0) } else { posix_spawn_file_actions_adddup2(&files, ends[1], 2) }
        posix_spawn_file_actions_addchdir_np(&files, cwd)
        var how: posix_spawnattr_t?; posix_spawnattr_init(&how); defer { posix_spawnattr_destroy(&how) }
        var none = sigset_t(); sigemptyset(&none); var every = sigset_t(); sigfillset(&every); posix_spawnattr_setsigmask(&how, &none); posix_spawnattr_setsigdefault(&how, &every)
        posix_spawnattr_setflags(&how, Int16(POSIX_SPAWN_SETSID | POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF))
        // A program that starts a session gets the first screen it opens as its own, which is what makes Ctrl-C work.
        let words = name.isEmpty ? words : ["/bin/sh", "-c", "exec \"$@\" <>\"$0\" >&0 2>&0", name] + words
        var argv = words.map { strdup($0) } + [nil]; var envp = env.map { strdup("\($0.key)=\($0.value)") } + [nil]; defer { for p in argv + envp { free(p) } }
        var made: pid_t = 0; let bad = posix_spawn(&made, words[0], &files, &how, &argv, &envp); close(ends[1]); if talk { close(mouth[0]) }
        guard bad == 0 else { close(ends[0]); if talk { close(mouth[1]) }; throw Oops(String(cString: strerror(bad))) }
        pid = made; let from = ends[0]; over.enter(); quiet.enter()
        let read = Thread { [quiet] in
            var b = [UInt8](repeating: 0, count: 65_536)
            while true { let n = Darwin.read(from, &b, b.count); if n > 0 { heard(Data(b[0..<n])) } else if n == 0 || errno != EINTR { break } }
            if name.isEmpty { close(from) }; quiet.leave()
        }; read.start()
        let watch = Thread { [self] in
            var s: Int32 = 0; while waitpid(made, &s, 0) < 0 && errno == EINTR {}
            let code = s & 0x7f == 0 ? (s >> 8) & 0xff : 1; lock.withLock { status = code }; over.leave(); ended?(Int(code))
        }; watch.start()
    }
    /// Waits until it is done and everything it printed is in.
    func wait() -> Int { over.wait(); quiet.wait(); return Int(lock.withLock { status }) }
    func drain() { _ = quiet.wait(timeout: .now() + 0.3) }
    func kill(_ signal: Int32 = SIGKILL) { killpg(pid, signal) }
    func halt() { kill(SIGTERM); DispatchQueue.global().asyncAfter(deadline: .now() + 1.5) { self.kill() } }
}

private nonisolated final class Late: @unchecked Sendable { let ready = DispatchSemaphore(value: 0); var clear: (() -> Void)? }
/// Keeps the start of a letter until the rest of it is in.
private nonisolated final class Runes: @unchecked Sendable {
    private var left = Data()
    func add(_ d: Data) -> String {
        left.append(d); var keep = 0
        for i in 1...4 where i <= left.count { let c = left[left.index(left.endIndex, offsetBy: -i)]; if c & 0xC0 != 0x80 { let size = c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 1; if size > i { keep = i }; break } }
        let s = String(decoding: left.dropLast(keep), as: UTF8.self); left = Data(left.suffix(keep)); return s
    }
}

/// An app that keeps running. `ports` are the ones that belong to it and to nobody else.
nonisolated final class Running: @unchecked Sendable {
    struct Port: Sendable { let host: String, port: Int }
    let want: Int; private let child: Child; private let lock = NSLock(); private var found: [Port] = []; private var closed = false; private let keys = DispatchQueue(label: "qowdi.keys"); private var gone = false
    var seen: [Port] { lock.withLock { found } }

    init(_ cwd: String, _ line: String, log: @escaping @Sendable (String) -> Void, exit: @escaping @Sendable (Int) -> Void) throws {
        want = try Self.freePort()
        child = try Child(Shell.words(line), cwd: cwd, env: Shell.environment(["PORT": String(want), "HOST": "127.0.0.1", "BROWSER": "none"]), heard: { log(String(decoding: $0, as: UTF8.self)) }, ended: exit)
    }
    /// Your own shell, with your own settings.
    init(_ cwd: String, size: winsize, log: @escaping @Sendable (String) -> Void, exit: @escaping @Sendable (Int) -> Void) throws {
        want = 0; var env = Shell.environment(["TERM": "xterm-256color", "COLORTERM": "truecolor", "CLICOLOR": "1"]); env["CI"] = nil; env["NO_COLOR"] = nil; let me = Late(); let text = Runes()
        child = try Child([Shell.mine, "-l", "-i"], cwd: cwd, env: env, size: size, heard: { let s = text.add($0); if !s.isEmpty { log(s) } }, ended: { code in me.ready.wait(); me.clear?(); exit(code) })
        me.clear = { [self] in child.drain(); clear() }; me.ready.signal()
    }
    /// Claude Code, Codex or OpenCode, with the sign-in it has on this Mac. Which program runs is fixed in the app; a server only picks one of them.
    init(_ cwd: String, partner kind: String, log: @escaping @Sendable (String) -> Void, exit: @escaping @Sendable (Int) -> Void) throws {
        guard Partner.all.contains(kind), let file = Bundle.main.path(forResource: "partner", ofType: "sh") else { throw Oops("Update Qowdi on this Mac first.") }
        want = 0; let text = Runes(); let me = Late(); let env = ProcessInfo.processInfo.environment.filter { ["HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR"].contains($0.key) }.merging(["PATH": Shell.path]) { $1 }
        child = try Child(["/bin/sh", file, kind], cwd: cwd, env: env, talk: true, heard: { let s = text.add($0); if !s.isEmpty { log(s) } }, ended: { code in me.ready.wait(); me.clear?(); exit(code) })
        me.clear = { [self] in child.kill(SIGTERM); child.drain(); keys.sync { if !gone { gone = true; close(child.screen) } } }; me.ready.signal()
    }
    /// Everything on that screen stops, also what was sent to the background.
    private func clear() {
        guard lock.withLock({ let first = !closed; closed = true; return first }) else { return }
        let box = Box(); if let ask = try? Child(["/bin/ps", "-t", child.tty.replacingOccurrences(of: "/dev/", with: ""), "-o", "pid="], cwd: "/", env: [:], heard: { box.add($0) }) { _ = ask.wait() }
        for p in box.text.split(whereSeparator: \.isWhitespace).compactMap({ pid_t($0) }) where p > 1 { Darwin.kill(p, SIGKILL) }
        child.kill(); child.drain(); keys.sync { gone = true; close(child.screen) }
    }
    func feed(_ text: String) { keys.async { [self] in let d = Array(text.utf8); var at = 0; while !gone, at < d.count { let n = d[at...].withUnsafeBytes { Darwin.write(child.screen, $0.baseAddress, $0.count) }; if n > 0 { at += n } else if errno != EINTR { break } } } }
    func size(_ s: winsize) { keys.async { [self] in var s = s; if !gone { _ = ioctl(child.screen, TIOCSWINSZ, &s) } } }
    static func size(_ m: [String: Any]) -> winsize { func n(_ k: String, _ or: UInt16) -> UInt16 { let v = (m[k] as? NSNumber)?.intValue ?? 0; return v < 1 ? or : UInt16(min(500, max(2, v))) }; return winsize(ws_row: n("rows", 24), ws_col: n("cols", 80), ws_xpixel: 0, ws_ypixel: 0) }

    func halt() { child.tty.isEmpty ? child.halt() : Thread.detachNewThread { self.clear() } }
    func now() { child.tty.isEmpty ? child.kill() : clear() }
    func ports() -> [[String: Any]] {
        if !child.tty.isEmpty { return [] }
        let box = Box(); guard let ask = try? Child(["/usr/sbin/lsof", "-nP", "-a", "-g", String(child.pid), "-iTCP", "-sTCP:LISTEN", "-Fn"], cwd: "/", env: [:], heard: { box.add($0) }) else { return [] }
        DispatchQueue.global().asyncAfter(deadline: .now() + 5) { ask.kill() }; _ = ask.wait()
        var all: [Int: String] = [:]; for m in box.text.matches(of: /(?m)^n(.+):(\d+)$/) { if let p = Int(m.2), all[p] == nil || m.1 != "[::1]" { all[p] = m.1 == "[::1]" ? "::1" : "127.0.0.1" } }
        lock.withLock { found = all.map { Port(host: $0.value, port: $0.key) } }
        return all.map { ["host": $0.value, "port": $0.key] }
    }
    private static func freePort() throws -> Int {
        let s = socket(AF_INET, SOCK_STREAM, 0); defer { close(s) }; var a = sockaddr_in(); a.sin_family = sa_family_t(AF_INET); a.sin_addr.s_addr = inet_addr("127.0.0.1"); var size = socklen_t(MemoryLayout<sockaddr_in>.size)
        let ok = withUnsafeMutablePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(s, $0, size) == 0 && getsockname(s, $0, &size) == 0 } }
        guard ok else { throw Oops("There is no free port.") }; return Int(UInt16(bigEndian: a.sin_port))
    }
}

nonisolated enum Partner {
    static let all = ["claude", "codex", "opencode"]
    static func here() -> [String] { all.filter { name in ["\(NSHomeDirectory())/.local/bin", "\(NSHomeDirectory())/.claude/local", "\(NSHomeDirectory())/.opencode/bin", "/opt/homebrew/bin", "/usr/local/bin"].contains { FileManager.default.isExecutableFile(atPath: "\($0)/\(name)") } } }
}

nonisolated enum Files {
    static let slice = 1_000_000
    private static let skip: Set = ["node_modules", ".git", "dist", "build", ".next", "DerivedData", ".venv", "target", "__pycache__"]
    private static let starts = ["package.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "index.html"]

    static func realpath(_ path: String) -> String? { guard let p = Darwin.realpath(path, nil) else { return nil }; defer { free(p) }; return String(cString: p) }
    private static func within(_ p: String, _ base: String) -> Bool { p == base || p.hasPrefix(base == "/" ? "/" : base + "/") }
    private static func resolve(_ base: String, _ path: String) -> String {
        var out: [Substring] = []; for c in (path.hasPrefix("/") ? path : "\(base)/\(path)").split(separator: "/") where c != "." { if c == ".." { _ = out.popLast() } else { out.append(c) } }
        return "/" + out.joined(separator: "/")
    }
    /// Resolves a path inside a root. Links that lead outside, or nowhere yet, are refused.
    static func inside(_ root: String, _ path: String) throws -> String {
        guard !path.contains("\0") else { throw Oops("That path is not valid.") }
        guard let base = realpath(root) else { throw Oops("The project folder is gone.") }
        let wanted = resolve(base, path); guard within(wanted, base) else { throw Oops("That path is outside the project folder.") }
        var probe = wanted; var rest: [String] = []
        while true {
            if let r = realpath(probe) { let full = ([r] + rest).joined(separator: "/"); guard within(full, base) else { throw Oops("That path leads outside the project folder.") }; return full }
            guard errno == ENOENT else { throw Oops(String(cString: strerror(errno))) }
            var s = stat(); if lstat(probe, &s) == 0 { throw Oops("That path is a link to something that does not exist.") }
            rest.insert((probe as NSString).lastPathComponent, at: 0); probe = (probe as NSString).deletingLastPathComponent
        }
    }
    private static func short(_ root: String, _ path: String) -> String { let base = realpath(root) ?? root; return path == base ? "." : String(path.dropFirst(base.count + 1)) }
    private static func secret(_ p: String) -> Bool { p.firstMatch(of: /(?i)(^|[\/\\])(\.env(\..+)?|.*\.pem|id_[a-z0-9]+|\.netrc|credentials(\.json)?|secrets?\.json)$/) != nil && !p.hasSuffix(".example") }
    private static func git(_ p: String) -> Bool { p.firstMatch(of: /(?i)(^|[\/\\])\.git([\/\\]|$)/) != nil }
    private static func open(_ p: String) throws { if secret(p) { throw Oops("That file may hold secrets, so it is closed to agents.") } }
    private static func editable(_ cwd: String, _ path: String) throws -> String { let p = try inside(cwd, path); let r = short(cwd, p); if git(r) { throw Oops("Files inside .git are closed to agents.") }; try open(r); return p }
    private static func look(_ p: String) -> stat? { var s = stat(); return stat(p, &s) == 0 ? s : nil }
    private static func isFile(_ s: stat) -> Bool { s.st_mode & S_IFMT == S_IFREG }
    private static func isFolder(_ s: stat) -> Bool { s.st_mode & S_IFMT == S_IFDIR }
    private static func text(_ p: String, _ max: Int = 1_000_000) throws -> String {
        guard let s = look(p) else { throw Oops("There is no such file.") }; guard isFile(s) else { throw Oops("That is not a file.") }; guard s.st_size <= max else { throw Oops("That file is too large to read.") }
        let d = try Data(contentsOf: URL(filePath: p)); if d.contains(0) { throw Oops("That is not a text file.") }; return String(decoding: d, as: UTF8.self)
    }
    private static func walk(_ cwd: String, _ path: String, _ limit: Int, _ stop: Stop) throws -> [String] {
        let top = try inside(cwd, path); guard let s = look(top) else { throw Oops("There is no such file.") }; guard isFolder(s) else { throw Oops("That is not a folder.") }
        var out: [String] = []; var queue = [top]; var at = 0
        while at < queue.count, out.count < limit, !stop.stopped {
            let d = queue[at]; at += 1; let names: [String]; do { names = try FileManager.default.contentsOfDirectory(atPath: d) } catch { if d == top { throw error }; continue }
            for n in names.sorted(by: { $0.localizedStandardCompare($1) == .orderedAscending }) where !skip.contains(n) {
                let p = "\(d)/\(n)"; var s = stat(); guard lstat(p, &s) == 0 else { continue }
                if isFolder(s) { queue.append(p) } else if isFile(s), out.count < limit { out.append(short(cwd, p)) }
            }
        }
        return out
    }

    /// One piece of work. What comes back can go into JSON.
    static func work(_ op: String, _ cwd: String, _ a: [String: Any], _ stop: Stop) throws -> Any {
        func word(_ k: String) -> String { a[k] as? String ?? (a[k] as? NSNumber)?.stringValue ?? "" }
        func number(_ k: String) -> Int? { ((a[k] as? NSNumber)?.doubleValue ?? Double(word(k))).flatMap { $0.isFinite ? Int(min(max($0, 0), 1e15)) : nil } }
        switch op {
        case "list": return try walk(cwd, word("path"), min(2000, number("limit").flatMap { $0 > 0 ? $0 : nil } ?? 400), stop)
        case "read": let p = try inside(cwd, word("path")); let r = short(cwd, p); try open(r); return ["path": r, "text": try text(p, min(1_000_000, number("max").flatMap { $0 > 0 ? $0 : nil } ?? 1_000_000))]
        case "check": let p = try editable(cwd, word("path")); return ["path": short(cwd, p), "exists": look(p) != nil]
        case "write":
            let p = try editable(cwd, word("path")); try FileManager.default.createDirectory(atPath: (p as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
            let f = Darwin.open(p, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0o644); guard f >= 0 else { throw Oops(String(cString: strerror(errno))) }
            let h = FileHandle(fileDescriptor: f, closeOnDealloc: true); try h.write(contentsOf: Data(word("text").utf8)); try h.close(); return ["ok": true]
        case "search":
            let q = word("text"); var hits: [String] = []; if q.isEmpty { return hits }
            for p in try walk(cwd, word("path"), 2000, stop) where hits.count < 80 && !secret(p) && !stop.stopped {
                guard let full = try? inside(cwd, p), let t = try? text(full), t.contains(q) else { continue }
                for (i, l) in t.split(separator: "\n", omittingEmptySubsequences: false).enumerated() where hits.count < 80 && l.contains(q) { hits.append("\(p):\(i + 1): \(l.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(200))") }
            }
            return hits
        case "run": return try run(cwd, word("command"), min(600_000, number("timeout").flatMap { $0 > 0 ? $0 : nil } ?? 120_000), stop)
        case "peek":
            guard let names = try? FileManager.default.contentsOfDirectory(atPath: cwd) else { return [] }
            let dirs = ["."] + names.filter { n in !n.hasPrefix(".") && n != "node_modules" && { var s = stat(); return lstat("\(cwd)/\(n)", &s) == 0 && isFolder(s) }() }.sorted().prefix(40)
            return dirs.compactMap { d -> [String: Any]? in
                let has = starts.filter { f in (try? inside(cwd, "\(d)/\(f)")).flatMap(look).map(isFile) ?? false }; if has.isEmpty { return nil }; var scripts: [String] = []
                if has.contains("package.json"), let p = try? inside(cwd, "\(d)/package.json"), let t = try? text(p), let j = try? JSONSerialization.jsonObject(with: Data(t.utf8)) as? [String: Any], let s = j["scripts"] as? [String: Any] { scripts = s.filter { $0.value is String }.map(\.key) }
                return ["dir": d, "has": has, "scripts": scripts]
            }
        case "bytes":
            guard let top = try? inside(cwd, word("root")), let p = try? inside(top, ".\(word("path"))"), !secret(p), !git(short(cwd, p)), let s = look(p), isFile(s) else { return NSNull() }
            let f = Darwin.open(p, O_RDONLY | O_NOFOLLOW); guard f >= 0 else { return NSNull() }; let h = FileHandle(fileDescriptor: f, closeOnDealloc: true)
            let size = Int(s.st_size); let from = number("from") ?? 0; let to = number("to") ?? slice; try h.seek(toOffset: UInt64(from))
            return ["size": size, "data": (try h.read(upToCount: max(0, min(slice, to - from, size - from))) ?? Data()).base64EncodedString()]
        default: throw Oops("This computer has an older Qowdi. Download the app again.")
        }
    }
    private static func run(_ cwd: String, _ line: String, _ ms: Int, _ stop: Stop) throws -> Any {
        let box = Box(); let note = Box(); let child: Child
        do { child = try Child(Shell.words(line), cwd: cwd, env: Shell.environment(), heard: { box.add($0) }) } catch { return ["code": 1, "out": error.localizedDescription] }
        stop.on { note.add(Data("\nStopped by the user.".utf8)); child.kill() }
        let late = DispatchWorkItem { note.add(Data("\nStopped after \(ms / 1000) seconds.".utf8)); child.kill() }; DispatchQueue.global().asyncAfter(deadline: .now() + .milliseconds(ms), execute: late)
        let code = child.wait(); late.cancel(); return ["code": code, "out": box.text.trimmingCharacters(in: .whitespacesAndNewlines) + note.text]
    }
}
#endif
