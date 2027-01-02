import SwiftUI

@main struct QowdiApp: App {
    #if os(iOS)
    var body: some Scene { WindowGroup { Root().task { await Listener.shared.run() } } }
    #else
    @Environment(\.openWindow) private var openWindow
    @State private var listener = Listener.shared
    @State private var device = Device.shared
    @NSApplicationDelegateAdaptor(Keeper.self) private var keeper

    var body: some Scene {
        Window("Qowdi", id: "main") { Root().frame(minWidth: 420, minHeight: 480).task { Listener.shared.open = { path in show(path) }; Task { await Listener.shared.run() } } }
            .defaultSize(width: 1180, height: 780)
            .commands {
                CommandGroup(replacing: .newItem) { Button("New Chat") { show("/chat/new") }.keyboardShortcut("n") }
                CommandGroup(replacing: .appSettings) { Button("Settings…") { show("/settings") }.keyboardShortcut(",") }
                CommandGroup(before: .toolbar) {
                    ForEach(Array([("Chat", "/"), ("Tasks", "/tasks"), ("Code", "/code"), ("Pictures", "/pictures"), ("API", "/platform")].enumerated()), id: \.offset) { i, p in
                        Button(p.0) { show(p.1) }.keyboardShortcut(KeyEquivalent(Character("\(i + 1)")))
                    }
                    Divider()
                    Button("Reload") { Page.shared.load() }.keyboardShortcut("r")
                    Divider()
                }
            }
        MenuBarExtra("Qowdi", systemImage: "house") {
            Button("Open Qowdi") { show(nil) }
            Button("New Chat") { show("/chat/new") }
            Button("Tasks") { show("/tasks") }
            Divider()
            if let engine = listener.engine {
                Picker("Models", selection: Binding(get: { engine }, set: { e in Task { await listener.use(e) } })) { Text("Local").tag("local"); Text("OpenRouter").tag("openrouter"); Text("Venice").tag("venice") }
            } else { Text("Not connected") }
            if device.on { Text("Your agents can use \(device.folders.count == 1 ? "1 folder" : "\(device.folders.count) folders") on this Mac") }
            Divider()
            Button("Quit") { NSApp.terminate(nil) }
        }
    }
    private func show(_ path: String?) { openWindow(id: "main"); NSApp.activate(); if let path { Page.shared.go(path) } }
    #endif
}
