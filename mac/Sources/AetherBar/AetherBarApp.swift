import AetherCore
import AppKit
import SwiftUI

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        // Pas d'icône dans le Dock : Aether vit dans la barre de menus.
        NSApp.setActivationPolicy(.accessory)
    }
}

@main
struct AetherBarApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) var delegate
    @StateObject private var model: AppModel

    init() {
        // Mode ligne de commande : « AetherBar --scan » affiche l'inventaire en JSON et quitte.
        if CommandLine.arguments.contains("--scan") {
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            let r = Scanner().scan()
            if CommandLine.arguments.contains("--post") { _ = AppModel.post(r) }
            FileHandle.standardOutput.write((try? encoder.encode(r)) ?? Data())
            FileHandle.standardOutput.write(Data("\n".utf8))
            exit(0)
        }
        _model = StateObject(wrappedValue: AppModel())
    }

    var body: some Scene {
        MenuBarExtra {
            MenuView().environmentObject(model)
        } label: {
            HStack(spacing: 3) {
                Image(nsImage: Logo.menuBarImage())
                if model.riskCount > 0 { Text("\(model.riskCount)") }
            }
        }
        .menuBarExtraStyle(.window)
    }
}
