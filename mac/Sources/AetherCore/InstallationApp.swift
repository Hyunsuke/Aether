import Foundation

/// L'app téléchargée seule depuis un navigateur (Aether.zip), sans install.sh : elle fait elle-même
/// ce que fait install.sh. Elle installe le hook (il voyage dans Contents/MacOS), branche Claude Code
/// dès que le Mac est relié, démarre à l'ouverture de session et se met à jour toutes les 6 heures.
///
/// Elle ne touche à rien si install.sh est déjà passé (le hook est alors déjà là), et respecte donc
/// ses options (--sans-claude, --sans-demarrage, --sans-mise-a-jour). Mêmes noms de tâches
/// qu'install.sh (fr.aether.app, fr.aether.mise-a-jour) : jamais deux fois la même.
public enum InstallationApp {
    static let labelApp = "fr.aether.app"
    static let labelMiseAJour = "fr.aether.mise-a-jour"
    static let depot = "Hyunsuke/Aether"

    static var dossier: URL { AetherConfig.directory }
    static var hook: URL { dossier.appendingPathComponent("bin/aether-hook") }
    /// Repère : installation commencée par l'app, tâches de démarrage encore à créer.
    static var aFinir: URL { dossier.appendingPathComponent("installation-app") }
    static var env: [String: String] { ProcessInfo.processInfo.environment }
    /// AETHER_LAUNCHAGENTS et AETHER_APPLICATIONS : pour les essais (comme install.sh), jamais en vrai.
    static var agents: URL {
        if let d = env["AETHER_LAUNCHAGENTS"], !d.isEmpty { return URL(fileURLWithPath: d) }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents")
    }

    public enum Etat: Equatable {
        /// Rien à faire (installé par install.sh, compilé par un développeur, ou déjà fini).
        case pret
        /// L'app tourne hors du dossier Applications (Téléchargements…) : à y glisser pour finir.
        case aDeplacer
    }

    /// À appeler au lancement. Ne lève jamais d'erreur : au pire, rien n'est fait.
    @discardableResult
    public static func preparer(bundle: URL = Bundle.main.bundleURL) -> Etat {
        let fm = FileManager.default
        let source = bundle.appendingPathComponent("Contents/MacOS/aether-hook")
        guard let binaire = try? Data(contentsOf: source) else { return .pret }

        let premiereFois = !fm.fileExists(atPath: hook.path)
        // Le hook suit la version de l'app (une mise à jour de l'app met le hook à jour).
        if premiereFois || (try? Data(contentsOf: hook)) != binaire {
            try? fm.createDirectory(at: hook.deletingLastPathComponent(), withIntermediateDirectories: true,
                                    attributes: [.posixPermissions: 0o700])
            // Écrit octet par octet : le fichier n'hérite pas de la quarantaine du téléchargement.
            if (try? binaire.write(to: hook, options: .atomic)) != nil {
                try? fm.setAttributes([.posixPermissions: 0o755], ofItemAtPath: hook.path)
            }
        }
        if premiereFois {
            // Comme install.sh sans --sans-claude : Claude Code sera branché dès que le Mac est relié.
            fm.createFile(atPath: ClaudeCode.repere.path, contents: nil)
            fm.createFile(atPath: aFinir.path, contents: nil)
            // Même repère de version qu'install.sh (v2026.12.06-5) : la mise à jour sait où on en est.
            if let v = Bundle(url: bundle)?.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String, v.first?.isNumber == true {
                try? "v\(v)\n".write(to: dossier.appendingPathComponent("version"), atomically: true, encoding: .utf8)
            }
        }

        guard fm.fileExists(atPath: aFinir.path) else { return .pret }
        guard dansApplications(bundle) else { return .aDeplacer }
        creerTaches(app: bundle)
        try? fm.removeItem(at: aFinir)
        return .pret
    }

    /// /Applications ou ~/Applications, et pas la copie temporaire que macOS crée pour une app
    /// téléchargée lancée sur place (« App Translocation »).
    static func dansApplications(_ bundle: URL) -> Bool {
        let chemin = bundle.resolvingSymlinksInPath().path
        if chemin.contains("/AppTranslocation/") { return false }
        let perso = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications").path
        if let essai = env["AETHER_APPLICATIONS"], !essai.isEmpty,
           chemin.hasPrefix(URL(fileURLWithPath: essai).resolvingSymlinksInPath().path + "/") { return true }
        return chemin.hasPrefix("/Applications/") || chemin.hasPrefix(perso + "/")
    }

    static func creerTaches(app: URL) {
        let fm = FileManager.default
        try? fm.createDirectory(at: agents, withIntermediateDirectories: true)

        // Démarrage à l'ouverture de session (pas chargé maintenant : l'app tourne déjà).
        let plistApp = agents.appendingPathComponent("\(labelApp).plist")
        if !fm.fileExists(atPath: plistApp.path) {
            ecrirePlist(plistApp, label: labelApp, programme: ["/usr/bin/open", "-a", app.path], intervalle: nil)
        }

        // Mise à jour toutes les 6 heures, par le même script qu'install.sh.
        let plistMaj = agents.appendingPathComponent("\(labelMiseAJour).plist")
        if !fm.fileExists(atPath: plistMaj.path) {
            let script = dossier.appendingPathComponent("bin/aether-mise-a-jour")
            let texte = """
            #!/bin/bash
            # Mise à jour automatique d'Aether (toutes les 6 heures). Pour l'arrêter :
            # launchctl bootout gui/$(id -u)/\(labelMiseAJour)
            curl -fsSL "https://github.com/\(depot)/releases/latest/download/install.sh" | bash -s -- --mise-a-jour

            """
            if (try? texte.write(to: script, atomically: true, encoding: .utf8)) != nil {
                try? fm.setAttributes([.posixPermissions: 0o755], ofItemAtPath: script.path)
                ecrirePlist(plistMaj, label: labelMiseAJour, programme: ["/bin/bash", script.path], intervalle: 21600, runAtLoad: false)
                charger(plistMaj)
            }
        }
    }

    static func ecrirePlist(_ url: URL, label: String, programme: [String], intervalle: Int?, runAtLoad: Bool = true) {
        var d: [String: Any] = [
            "Label": label, "ProgramArguments": programme, "RunAtLoad": runAtLoad,
            "StandardOutPath": dossier.appendingPathComponent("\(label).log").path,
            "StandardErrorPath": dossier.appendingPathComponent("\(label).log").path,
        ]
        if let intervalle { d["StartInterval"] = intervalle }
        if let data = try? PropertyListSerialization.data(fromPropertyList: d, format: .xml, options: 0) {
            try? data.write(to: url, options: .atomic)
        }
    }

    static func charger(_ plist: URL) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        // En essai, rien n'est chargé dans la vraie session.
        if env["AETHER_LAUNCHAGENTS"] != nil { return }
        p.arguments = ["bootstrap", "gui/\(getuid())", plist.path]
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        try? p.run()
        p.waitUntilExit()
    }
}
