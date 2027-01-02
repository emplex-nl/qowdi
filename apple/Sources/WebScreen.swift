// Qowdi itself is one web app. This shows it, and hands it what a browser would: files, downloads and the microphone.
import SwiftUI
import WebKit

@Observable final class Page: NSObject {
    static let shared = Page()
    @ObservationIgnored let web: WKWebView
    @ObservationIgnored private var tint: NSKeyValueObservation?
    #if os(macOS)
    @ObservationIgnored private var system: NSKeyValueObservation?
    #endif
    var trouble: String?
    var saved: URL?
    private var address: Address?
    private var next: String?

    override private init() {
        let c = WKWebViewConfiguration()
        c.applicationNameForUserAgent = "Qowdi" // the server then never shows the page for visitors
        c.mediaTypesRequiringUserActionForPlayback = [] // a voice answer plays by itself
        #if os(iOS)
        c.allowsInlineMediaPlayback = true
        let kind = "ios"
        #else
        let kind = "mac"
        #endif
        c.userContentController.addUserScript(WKUserScript(source: "window.qowdiApp='\(kind)';window.qowdiBuild=\(Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 1)", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if os(macOS)
        c.userContentController.addScriptMessageHandler(Device.shared, contentWorld: .page, name: "device")
        #else
        c.userContentController.addScriptMessageHandler(Call.shared, contentWorld: .page, name: "call")
        #endif
        web = WKWebView(frame: .zero, configuration: c)
        super.init()
        web.navigationDelegate = self; web.uiDelegate = self
        #if os(macOS)
        web.allowsBackForwardNavigationGestures = true
        // A page that loads has no colour yet, and a sign-in page of someone else has its own: then the last one stays.
        tint = web.observe(\.themeColor, options: [.new]) { [weak self] w, _ in MainActor.assumeIsolated { if let c = w.themeColor, self?.atHome == true { Tint.shared.use(c) } } }
        Tint.shared.fill(web); web.alphaValue = 0 // until the page is there you see the window in its last colour, not a white page
        // The window follows the theme, but the page has to keep seeing how the Mac itself is set. Otherwise a theme that follows the system never changes back.
        system = NSApplication.shared.observe(\.effectiveAppearance, options: [.initial, .new]) { [weak web] app, _ in MainActor.assumeIsolated { web?.appearance = app.effectiveAppearance } }
        #endif
        // On a phone a swipe from the left opens the menu of the page.
        #if os(iOS)
        web.scrollView.contentInsetAdjustmentBehavior = .never; web.scrollView.bounces = false; web.isOpaque = false; web.backgroundColor = .black
        // Behind the page, next to the moving keyboard, you see the colour of the page itself.
        tint = web.observe(\.themeColor, options: [.new]) { w, _ in MainActor.assumeIsolated { w.backgroundColor = w.themeColor ?? .black; w.scrollView.backgroundColor = w.themeColor ?? .black } }
        #endif
    }
    /// The page on screen is Qowdi itself, not a sign-in page of someone else.
    var atHome: Bool { address?.isSame(web.url) == true }
    func show(_ a: Address) { guard a != address else { return }; address = a; load() }
    func load() { guard let address else { return }; trouble = nil; web.load(URLRequest(url: address.url.appending(path: ""))) }
    func go(_ path: String) {
        guard trouble == nil, !web.isLoading, address?.isSame(web.url) == true else { next = path; if trouble != nil { load() }; return }
        web.callAsyncJavaScript("dispatchEvent(new CustomEvent('qowdi:go', { detail: path }))", arguments: ["path": path], in: nil, in: .page)
    }
    private func fail(_ e: any Error) {
        let e = e as NSError
        if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && [102, 204].contains(e.code)) { return }
        trouble = [NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateHasBadDate].contains(e.code)
            ? "This computer now shows a different certificate, so the app did not connect. Connect again if you moved or reinstalled Qowdi." : "Your computer does not answer. Check that it is on, that Qowdi runs, and that you are on the same network."
    }
}

extension Page: WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    func webView(_ w: WKWebView, respondTo c: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        Trust.answer(c, host: address?.url.host(), pin: address?.pin ?? "")
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = a.request.url else { return .cancel }
        if a.shouldPerformDownload { return mine(url) || url.scheme == "blob" ? .download : .cancel }
        if address?.isSame(url) == true || ["about", "blob"].contains(url.scheme) { return .allow }
        // An app you made shows inside the page, on a port or a name of its own. The page itself says which, and what the app embeds is its own business.
        if a.targetFrame?.isMainFrame == false { return mine(url) || url.scheme == "https" ? .allow : .cancel }
        // Signing in to a connected app happens here, because the answer has to come back here. Every link opens in the browser.
        if a.navigationType == .other, a.targetFrame != nil, url.scheme == "https" { return .allow }
        if a.navigationType != .linkActivated, a.targetFrame != nil, url.scheme == "https", address?.isSame(w.url) != true { return .allow }
        outside(url); return .cancel
    }
    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse) async -> WKNavigationResponsePolicy { r.canShowMIMEType ? .allow : .download }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = a.request.url { if address?.isSame(url) == true { w.load(a.request) } else { outside(url) } }
        return nil
    }
    private func mine(_ url: URL) -> Bool { ["http", "https"].contains(url.scheme) && url.host() == address?.url.host() }
    func outside(_ url: URL) {
        // A newer version of this app, from the computer it is connected to. iOS asks before it installs.
        let update = url.scheme == "itms-services" && atHome && URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "url" }?.value.flatMap(URL.init).map { address?.isSame($0) == true } == true
        guard update || ["https", "http", "mailto"].contains(url.scheme) else { return }
        #if os(iOS)
        UIApplication.shared.open(url)
        #else
        NSWorkspace.shared.open(url)
        #endif
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { trouble = nil; if let path = next { next = nil; Task { try? await Task.sleep(for: .seconds(1)); go(path) } } }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: any Error) { fail(e) }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: any Error) { fail(e) }
    func webView(_ w: WKWebView, didCommit n: WKNavigation!) {
        hangUp()
        #if os(macOS)
        w.alphaValue = 1
        #endif
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { hangUp(); load() }
    private func hangUp() {
        #if os(iOS)
        Call.shared.end()
        #else
        Look.shared.off()
        #endif
    }
    func webView(_ w: WKWebView, decideMediaCapturePermissionsFor o: WKSecurityOrigin, initiatedBy f: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
        let port = o.port == 0 ? "" : ":\(o.port)"
        return type == .microphone && f.isMainFrame && address?.isSame(URL(string: "\(o.protocol)://\(o.host)\(port)")) == true ? .grant : .deny
    }

    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String) async -> URL? {
        let name = (name as NSString).lastPathComponent
        #if os(macOS)
        let folder = URL.downloadsDirectory
        #else
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString); try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        #endif
        var to = folder.appending(path: name); var n = 2; let base = to.deletingPathExtension().lastPathComponent; let ext = to.pathExtension
        while FileManager.default.fileExists(atPath: to.path) { to = folder.appending(path: "\(base) \(n)\(ext.isEmpty ? "" : ".\(ext)")"); n += 1 }
        d.progress.fileURL = to; return to
    }
    func download(_ d: WKDownload, respondTo c: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) { Trust.answer(c, host: address?.url.host(), pin: address?.pin ?? "") }
    func downloadDidFinish(_ d: WKDownload) {
        guard let url = d.progress.fileURL else { return }
        #if os(macOS)
        NSWorkspace.shared.activateFileViewerSelecting([url])
        #else
        saved = url
        #endif
    }
    #if os(macOS)
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo) async -> [URL]? {
        let panel = NSOpenPanel(); panel.allowsMultipleSelection = p.allowsMultipleSelection; panel.canChooseDirectories = p.allowsDirectories
        return await panel.begin() == .OK ? panel.urls : nil
    }
    #endif
}

#if os(iOS)
struct WebHost: UIViewRepresentable { func makeUIView(context: Context) -> WKWebView { Page.shared.web }; func updateUIView(_ v: WKWebView, context: Context) {} }
struct Share: UIViewControllerRepresentable { let url: URL; func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: [url], applicationActivities: nil) }; func updateUIViewController(_ v: UIActivityViewController, context: Context) {} }
#else
struct WebHost: NSViewRepresentable { func makeNSView(context: Context) -> WKWebView { Page.shared.web }; func updateNSView(_ v: WKWebView, context: Context) {} }

/// The title bar has the colour of the theme, and a light or dark title and menus that fit it. Remembered, so the window already opens in it.
@Observable final class Tint {
    static let shared = Tint()
    private(set) var color: NSColor?
    @ObservationIgnored private let windows = NSHashTable<NSWindow>.weakObjects()
    private init() { if let c = UserDefaults.standard.array(forKey: "tint") as? [Double], c.count == 3 { color = NSColor(srgbRed: c[0], green: c[1], blue: c[2], alpha: 1) } }
    func use(_ new: NSColor) {
        guard let c = new.usingColorSpace(.sRGB)?.withAlphaComponent(1), c != color else { return }
        color = c; UserDefaults.standard.set([c.redComponent, c.greenComponent, c.blueComponent].map(Double.init), forKey: "tint")
        for w in windows.allObjects { paint(w) }; fill(Page.shared.web)
    }
    func dress(_ w: NSWindow) { windows.add(w); paint(w) }
    func fill(_ web: WKWebView) { if let color { web.underPageBackgroundColor = color } }
    private func paint(_ w: NSWindow) {
        guard let c = color else { return }
        func part(_ x: CGFloat) -> Double { let x = Double(x); return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4) }
        let light = 0.2126 * part(c.redComponent) + 0.7152 * part(c.greenComponent) + 0.0722 * part(c.blueComponent)
        w.appearance = NSAppearance(named: light > 0.18 ? .aqua : .darkAqua); w.backgroundColor = c; w.titlebarAppearsTransparent = true
    }
}
/// Put behind a view, it gives the window of that view the colour. A sheet is a window too.
struct Tinted: NSViewRepresentable {
    final class Spot: NSView { override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); if let window { Tint.shared.dress(window) } } }
    func makeNSView(context: Context) -> Spot { Spot() }
    func updateNSView(_ v: Spot, context: Context) {}
}
#endif
