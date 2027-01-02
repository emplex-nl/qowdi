import SwiftUI

struct Root: View {
    @State private var server = Server.shared
    @State private var page = Page.shared
    @State private var changing = false

    private var behind: AnyShapeStyle {
        #if os(macOS)
        if let c = Tint.shared.color { return AnyShapeStyle(Color(nsColor: c)) }
        #endif
        return AnyShapeStyle(.background)
    }

    /// On a Mac the page starts below the title bar. Under it, WebKit paints that strip itself, in a colour that lags behind the theme.
    private var host: some View {
        #if os(macOS)
        WebHost().ignoresSafeArea(edges: [.horizontal, .bottom])
        #else
        WebHost().ignoresSafeArea()
        #endif
    }

    var body: some View {
        Group {
            if let a = server.address {
                host.onAppear { page.show(a) }.onChange(of: a) { page.show(a) }
                    .overlay { if let t = page.trouble { Away(text: t, change: { changing = true }).background(behind) } }
            } else { Connect() }
        }
        #if os(macOS)
        .background(Tinted())
        .background { Rectangle().fill(behind).ignoresSafeArea() }
        .toolbarBackground(.hidden, for: .windowToolbar).toolbar(removing: .title)
        #endif
        .onOpenURL {
            // qowdi://open/code/… shows that session, from a link in the browser
            if $0.scheme == "qowdi", $0.host() == "open" { if $0.path().wholeMatch(of: /\/(code|chat)\/[\w-]+/) != nil { Page.shared.go($0.path()) }; return }
            if let a = Address(link: $0) { server.asked = a; changing = server.address != nil }
        }
        .sheet(isPresented: $changing) { Connect(done: { changing = false }).frame(minWidth: 340, minHeight: 420)
            #if os(macOS)
            .background(Tinted())
            #endif
        }
        #if os(iOS)
        .sheet(isPresented: Binding(get: { page.saved != nil }, set: { if !$0 { page.saved = nil } })) { if let u = page.saved { Share(url: u).presentationDetents([.medium, .large]) } }
        #endif
    }
}

struct Away: View {
    let text: String; let change: () -> Void
    var body: some View {
        ContentUnavailableView {
            Label("Nobody home", systemImage: "house")
        } description: { Text(text) } actions: {
            Button("Try again") { Page.shared.load() }.buttonStyle(.borderedProminent)
            #if os(macOS)
            if Service.installed { Button("Start Qowdi on this Mac") { Task { await Service.start(); Page.shared.load() } } }
            #endif
            Button("Use another computer", action: change)
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct Connect: View {
    var done: (() -> Void)?
    @State private var text = ""
    @State private var stranger: Address?
    @State private var trouble = ""
    @State private var busy = false
    private var server: Server { .shared }

    var body: some View {
        NavigationStack {
            Form {
                if let a = server.asked {
                    Section { Button("Connect") { meet(a) }.disabled(busy); Button("Cancel", role: .cancel) { server.asked = nil; done?() } }
                        header: { Text("Connect to \(a.url.host() ?? "")?") } footer: { Text(server.isNewPin(a) ? "Careful: you already use this address, but the code has a different fingerprint. That is right only if Qowdi was installed again on your computer." : "Only continue if you just scanned the code on your own computer.") }
                } else if let a = stranger {
                    Section { Text(pairs(a.pin)).font(.system(.callout, design: .monospaced)).textSelection(.enabled)
                        Button("It is the same, connect") { finish(a) }; Button("Cancel", role: .cancel) { stranger = nil } }
                        header: { Text("Is this your computer?") } footer: { Text("Compare this fingerprint with the one in Qowdi on your computer, under Settings, Account. If it is different, someone else may be answering.") }
                } else {
                    Section {
                        TextField("my-mac.example.ts.net", text: $text).autocorrectionDisabled().onSubmit(send)
                        #if os(iOS)
                            .keyboardType(.URL).textInputAutocapitalization(.never)
                        #endif
                        Button("Connect", action: send).disabled(busy || text.isEmpty)
                    } header: { Text("Address of your computer") } footer: { Text("Easier: open Qowdi on your computer, go to Settings, Account, and scan the code with the camera.") }
                }
                if busy { ProgressView("Saying hello…") }
                if !trouble.isEmpty { Text(trouble).foregroundStyle(.red) }
            }
            .formStyle(.grouped).navigationTitle("Qowdi")
            .toolbar { if let done { ToolbarItem(placement: .cancellationAction) { Button("Close") { server.asked = nil; done() } } } }
        }
    }
    private func pairs(_ s: String) -> String { stride(from: 0, to: s.count, by: 2).map { String(s.dropFirst($0).prefix(2)) }.joined(separator: ":") }
    private func send() { guard let a = Address(text: text) else { trouble = "That is not an https address."; return }; meet(a) }
    private func finish(_ a: Address) { server.use(a); done?() }
    private func meet(_ a: Address) {
        busy = true; trouble = ""
        Task {
            defer { busy = false }
            do { switch try await server.meet(a) { case .ready(let a): finish(a); case .unknown(let a): server.asked = nil; stranger = a } } catch { trouble = error.localizedDescription }
        }
    }
}
