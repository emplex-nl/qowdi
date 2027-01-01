#if os(macOS)
// The app you are making on this Mac, at its own address on this Mac. A page from the internet may not show that inside itself, so the
// app lays a second view over the place the page keeps free for it. That view has its own cookies and only shows this Mac.
import Network
import WebKit

final class Look: NSObject {
    static let shared = Look()
    private var view: WKWebView?; private var port = 0; private var path = "/"; private var tries = 0; private var bad = ""; private var watch: NSKeyValueObservation?
    private static let store = UUID(uuidString: "6E0C6F0B-5D0B-4C1F-9B52-0E2A6E6D8F11")!
    private static let home: Set = ["localhost", "127.0.0.1", "[::1]", "::1"]
    private static let teller = "(()=>{const seen=new Set(),bad=(t)=>{t=String(t).slice(0,600);if(seen.size>9||seen.has(t))return;seen.add(t);webkit.messageHandlers.look.postMessage({text:t,path:location.pathname})};const str=(x)=>{if(!x||typeof x!=='object')return String(x);if(x.message){const m=(x.name||'Error')+': '+x.message,s=String(x.stack||'');return s.includes(x.message)?s:s?m+' at '+s:m}let j='{}';try{j=JSON.stringify(x)||j}catch{}return j==='{}'?String(x):j};addEventListener('error',(e)=>{const n=e.target;if(n&&n!==window&&n.tagName){const u=n.src||n.href;if(u)bad('Could not load '+u)}else bad(e.message+(e.filename?' ('+e.filename+':'+e.lineno+':'+e.colno+')':''))},true);addEventListener('unhandledrejection',(e)=>bad('Unhandled rejection: '+str(e.reason)));const ce=console.error;console.error=function(...a){bad(a.map(str).join(' '));return ce.apply(this,a)}})()"

    /// Where it goes on the page, and with `load` also what to open.
    func show(_ b: [String: Any]) throws {
        func n(_ k: String) -> Double { (b[k] as? NSNumber)?.doubleValue ?? 0 }
        let web = Page.shared.web; let p = Int(n("port")); guard (1...65535).contains(p), !ours(p) else { throw Oops("That is not the address of an app.") }
        let v = view ?? make(); let h = n("h")
        // The web view also lies under the title bar, where the page does not come.
        let y = n("y") + (b["page"] == nil ? 0 : max(0, web.bounds.height - n("page"))); v.frame = NSRect(x: n("x"), y: web.isFlipped ? y : web.bounds.height - y - h, width: n("w"), height: h)
        v.layer?.cornerRadius = n("radius"); v.layer?.maskedCorners = v.isFlipped ? [.layerMinXMaxYCorner, .layerMaxXMaxYCorner] : [.layerMinXMinYCorner, .layerMaxXMinYCorner]
        if v.superview !== web { web.addSubview(v) }; v.isHidden = false
        if b["load"] != nil || p != port { port = p; path = b["path"] as? String ?? "/"; tries = 0; load() }
    }
    func hide() { view?.isHidden = true }
    func off() { watch = nil; view?.stopLoading(); view?.configuration.userContentController.removeAllScriptMessageHandlers(); view?.removeFromSuperview(); view = nil; port = 0 }
    func picture() async -> String? {
        guard let view, !view.isHidden, let i = try? await view.takeSnapshot(configuration: nil), let d = i.tiffRepresentation, let jpg = NSBitmapImageRep(data: d)?.representation(using: .jpeg, properties: [.compressionFactor: 0.8]) else { return nil }
        return "data:image/jpeg;base64,\(jpg.base64EncodedString())"
    }

    private func ours(_ p: Int) -> Bool { guard let u = Server.shared.address?.url, Self.home.contains(u.host() ?? "") else { return false }; return (u.port ?? 80) == p }
    private func load() { guard let u = URL(string: "http://localhost:\(port)\(path.hasPrefix("/") ? path : "/\(path)")") else { return }; view?.load(URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData)) }
    private func make() -> WKWebView {
        let c = WKWebViewConfiguration(); c.websiteDataStore = WKWebsiteDataStore(forIdentifier: Self.store); c.mediaTypesRequiringUserActionForPlayback = []
        c.userContentController.addUserScript(WKUserScript(source: Self.teller, injectionTime: .atDocumentStart, forMainFrameOnly: true)); c.userContentController.add(self, name: "look")
        let v = WKWebView(frame: .zero, configuration: c); v.navigationDelegate = self; v.uiDelegate = self; v.isInspectable = true; v.wantsLayer = true; v.layer?.masksToBounds = true; v.allowsBackForwardNavigationGestures = true
        watch = v.observe(\.url, options: [.new]) { [weak self] v, _ in MainActor.assumeIsolated { self?.tell(at: v.url) } }
        view = v; return v
    }
    private func tell(at u: URL?) { guard let u, Self.home.contains(u.host() ?? ""), var c = URLComponents(url: u, resolvingAgainstBaseURL: false) else { return }; c.scheme = nil; c.host = nil; c.port = nil; c.user = nil; c.password = nil; let p = c.string ?? "/"; say(["path": p.isEmpty ? "/" : p]) }
    private func say(_ m: [String: Any]) { let p = Page.shared; if p.atHome, view != nil { p.web.callAsyncJavaScript("dispatchEvent(new CustomEvent('qowdi:look', { detail: m }))", arguments: ["m": m], in: nil, in: .page) } }
    private func here(_ u: URL) -> Bool { u.scheme == "http" && Self.home.contains(u.host() ?? "") && !ours(u.port ?? 80) }
}
extension Look: WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, let b = m.body as? [String: Any], let text = b["text"] as? String else { return }; say(["text": String(text.prefix(600)), "at": String((b["path"] as? String ?? "").prefix(200))])
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let u = a.request.url else { return .cancel }
        if a.shouldPerformDownload { return .download }
        if a.targetFrame?.isMainFrame == false || ["about", "blob"].contains(u.scheme) || here(u) { return .allow }
        Page.shared.outside(u); return .cancel
    }
    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        if r.isForMainFrame, let s = (r.response as? HTTPURLResponse)?.statusCode, s >= 500 { bad = "GET \(r.response.url?.path() ?? "/") answered \(s)" }
        return r.canShowMIMEType ? .allow : .download
    }
    func webView(_ w: WKWebView, didCommit n: WKNavigation!) { tries = 0; say(["fresh": true]); tell(at: w.url); if !bad.isEmpty { say(["text": bad, "at": ""]); bad = "" } }
    // A server that was just started, or starts again after a change, needs a moment.
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: any Error) {
        guard [NSURLErrorCannotConnectToHost, NSURLErrorNetworkConnectionLost, NSURLErrorTimedOut].contains((e as NSError).code), tries < 60 else { return }
        tries += 1; let p = port; Task { try? await Task.sleep(for: .seconds(1)); if view === w, port == p, !w.isLoading { load() } }
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { load() }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { if let u = a.request.url { if here(u) { w.load(a.request) } else { Page.shared.outside(u) } }; return nil }
    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = Page.shared }
    func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = Page.shared }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage t: String, initiatedByFrame f: WKFrameInfo) async { _ = await ask(t, cancel: false) }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage t: String, initiatedByFrame f: WKFrameInfo) async -> Bool { await ask(t, cancel: true) }
    private func ask(_ t: String, cancel: Bool) async -> Bool {
        let a = NSAlert(); a.messageText = "localhost:\(port)"; a.informativeText = String(t.prefix(2000)); a.addButton(withTitle: "OK"); if cancel { a.addButton(withTitle: "Cancel") }
        guard let win = Page.shared.web.window else { return false }; return await a.beginSheetModal(for: win) == .alertFirstButtonReturn
    }
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo) async -> [URL]? { await Page.shared.webView(w, runOpenPanelWith: p, initiatedByFrame: f) }
}

/// Plain pages have no program of their own, so this Mac serves them: only to itself, and only from a folder that is open here.
final class Pages {
    static let shared = Pages()
    private var made: [String: (NWListener, Int)] = [:]
    func port(_ cwd: String, _ root: String) async throws -> Int {
        let key = "\(cwd)\n\(root)"; if let m = made[key] { return m.1 }
        let p = NWParameters.tcp; p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any); let l = try NWListener(using: p)
        l.newConnectionHandler = { c in Task { await Self.answer(c, cwd, root) } }
        let once = Flag(); let port: Int = try await withCheckedThrowingContinuation { ok in
            l.stateUpdateHandler = { s in switch s { case .ready: if once.first() { ok.resume(returning: Int(l.port?.rawValue ?? 0)) }; case .failed(let e): if once.first() { ok.resume(throwing: e) }; default: break } }
            l.start(queue: .global())
        }
        made[key] = (l, port); return port
    }
    func keep(_ ok: (String) -> Bool) { for (k, v) in made where !ok(String(k.split(separator: "\n")[0])) { v.0.cancel(); made[k] = nil } }

    private nonisolated static let types = ["html": "text/html; charset=utf-8", "htm": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json", "map": "application/json", "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "avif": "image/avif", "ico": "image/x-icon", "woff": "font/woff", "woff2": "font/woff2", "ttf": "font/ttf", "mp3": "audio/mpeg", "wav": "audio/wav", "mp4": "video/mp4", "webm": "video/webm", "wasm": "application/wasm", "txt": "text/plain; charset=utf-8", "md": "text/plain; charset=utf-8", "csv": "text/csv; charset=utf-8", "pdf": "application/pdf", "webmanifest": "application/manifest+json", "glb": "model/gltf-binary"]
    private nonisolated static func answer(_ c: NWConnection, _ cwd: String, _ root: String) async {
        c.start(queue: .global()); defer { c.cancel() }; var head = Data()
        while head.range(of: Data("\r\n\r\n".utf8)) == nil {
            guard head.count < 32_000, let d = await withCheckedContinuation({ ok in c.receive(minimumIncompleteLength: 1, maximumLength: 16_384) { d, _, _, _ in ok.resume(returning: d) } }) else { return }; head.append(d)
        }
        let lines = String(decoding: head, as: UTF8.self).components(separatedBy: "\r\n"); let first = lines[0].split(separator: " "); var h: [String: String] = [:]
        for l in lines.dropFirst() { if let i = l.firstIndex(of: ":") { h[l[..<i].lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces) } }
        func send(_ d: Data) async -> Bool { await withCheckedContinuation { ok in c.send(content: d, completion: .contentProcessed { ok.resume(returning: $0 == nil) }) } }
        func say(_ status: String, _ text: String) async { _ = await send(Data("HTTP/1.1 \(status)\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: \(text.utf8.count)\r\nConnection: close\r\n\r\n\(text)".utf8)) }
        // Another website cannot read your files by pointing its own name at this Mac.
        guard let host = h["host"]?.split(separator: ":").first, ["localhost", "127.0.0.1"].contains(host) else { return await say("403 Forbidden", "Not here.") }
        guard first.count == 3, first[0] == "GET" || first[0] == "HEAD", let path = first[1].split(separator: "?").first.map(String.init)?.removingPercentEncoding, path.hasPrefix("/"), !path.contains("\0") else { return await say("405 Method Not Allowed", "A page cannot receive this.") }
        let end = (path as NSString).pathExtension; let tries = [path] + (path.hasSuffix("/") ? ["\(path)index.html"] : end.isEmpty ? ["\(path).html", "\(path)/index.html"] : [])
        func piece(_ p: String, _ from: Int, _ to: Int) -> (Int, Data)? { guard let r = try? Files.work("bytes", cwd, ["root": root, "path": p, "from": from, "to": to], Stop()) as? [String: Any], let size = r["size"] as? Int, let t = r["data"] as? String, let d = Data(base64Encoded: t) else { return nil }; return (size, d) }
        if path.split(separator: "/").allSatisfy({ !$0.hasPrefix(".") }) {
            for p in tries {
                guard let (size, start) = piece(p, 0, Files.slice) else { continue }
                if p.hasSuffix("/index.html"), !path.hasSuffix("/"), p != path { _ = await send(Data("HTTP/1.1 302 Found\r\nLocation: \(first[1].split(separator: "?")[0])/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8)); return }
                var from = 0; var to = size - 1; var status = "200 OK"; var extra = ""
                if size > 0, let r = h["range"]?.wholeMatch(of: /bytes=(\d*)-(\d*)/), !r.1.isEmpty || !r.2.isEmpty {
                    if let a = Int(r.1) { from = a; to = min(size - 1, Int(r.2) ?? size - 1) } else { from = max(0, size - (Int(r.2) ?? 0)) }
                    guard from <= to else { return await say("416 Range Not Satisfiable", "") }; status = "206 Partial Content"; extra = "Content-Range: bytes \(from)-\(to)/\(size)\r\n"
                }
                guard await send(Data("HTTP/1.1 \(status)\r\nContent-Type: \(types[(p as NSString).pathExtension.lowercased()] ?? "application/octet-stream")\r\nContent-Length: \(size == 0 ? 0 : to - from + 1)\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\(extra)Connection: close\r\n\r\n".utf8)), first[0] == "GET" else { return }
                var part: Data? = from == 0 ? start : nil
                while from <= to { guard let d = (part ?? piece(p, from, to + 1)?.1)?.prefix(to + 1 - from), !d.isEmpty, await send(Data(d)) else { return }; from += d.count; part = nil }
                return
            }
        }
        await say("404 Not Found", "There is no such page.")
    }
}
nonisolated final class Flag: @unchecked Sendable { private let lock = NSLock(); private var done = false; func first() -> Bool { lock.withLock { let f = !done; done = true; return f } } }
#endif
