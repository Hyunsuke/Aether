import AetherCore
import AppKit
import SwiftUI

final class AppDelegate: NSObject, NSApplicationDelegate {
    /// Liens aether://rejoindre?code=… (page d'invitation). Gardés jusqu'à ce que le modèle les prenne.
    nonisolated(unsafe) static var liensEnAttente: [URL] = []
    static let lienRecu = Notification.Name("fr.aether.lien")

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Pas d'icône dans le Dock : Aether vit dans la barre de menus.
        NSApp.setActivationPolicy(.accessory)
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        AppDelegate.liensEnAttente.append(contentsOf: urls)
        NotificationCenter.default.post(name: AppDelegate.lienRecu, object: nil)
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
        // « AetherBar --preparer » : l'installation que fait l'app téléchargée seule, sans écran (essais, CI).
        if CommandLine.arguments.contains("--preparer") {
            print(InstallationApp.preparer() == .aDeplacer ? "a_deplacer" : "pret")
            exit(0)
        }
        // « AetherBar --verifier » : demande une fois au service si ce Mac est toujours dans l'entreprise,
        // et le libère s'il a été retiré, comme l'app le fait toutes les 3 s (essais, CI).
        if CommandLine.arguments.contains("--verifier") {
            let config = AetherConfig.loadOuDefaut()
            if let c = Service.commandes(config: config), c.libere {
                _ = ClaudeCode.liberer(config)
                print("libere")
            } else {
                print(config.relie ? "relie" : "non_relie")
            }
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
