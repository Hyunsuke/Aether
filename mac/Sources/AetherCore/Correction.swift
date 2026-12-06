import Foundation

/// « Corriger pour moi » (issue #26) : ce que l'agent sait réparer tout seul.
/// Une correction ne touche qu'à un réglage réversible de l'utilisateur ; jamais à des fichiers de travail.
public enum Correction {
    public struct Resultat {
        public let reussie: Bool
        public let message: String
        /// Programmes à relancer par l'utilisateur pour que la correction compte.
        public let aRelancer: [String]
    }

    /// Agent de session qui refait le réglage à chaque ouverture de session : `launchctl setenv` seul est perdu
    /// à la déconnexion ou au redémarrage, et Ollama se rouvrirait au réseau.
    /// Réversible : supprimer ce fichier, puis `launchctl unsetenv OLLAMA_HOST` (install.sh --desinstaller le fait).
    /// Même dossier que les autres tâches d'Aether (AETHER_LAUNCHAGENTS pour les essais).
    public static var agentOllama: URL { InstallationApp.agents.appendingPathComponent("fr.aether.ollama-local.plist") }

    static func plistOllama() -> Data {
        let plist: [String: Any] = [
            "Label": "fr.aether.ollama-local",
            "ProgramArguments": ["/bin/launchctl", "setenv", "OLLAMA_HOST", "127.0.0.1"],
            "RunAtLoad": true,
        ]
        return (try? PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)) ?? Data()
    }

    /// Corrections connues, par clé d'IA. Les autres ne sont pas corrigeables sans risque : l'agent le dit.
    public static func appliquer(iaCle: String, executer: (String, [String]) -> Int32 = lancer,
                                 agent: URL = agentOllama) -> Resultat {
        switch iaCle {
        case "ollama":
            // Tout de suite pour cette session, et à chaque ouverture de session ensuite.
            let code = executer("/bin/launchctl", ["setenv", "OLLAMA_HOST", "127.0.0.1"])
            guard code == 0 else {
                return Resultat(reussie: false, message: "Aether n'a pas pu limiter Ollama à cet ordinateur (code \(code)).", aRelancer: [])
            }
            do {
                try FileManager.default.createDirectory(at: agent.deletingLastPathComponent(), withIntermediateDirectories: true)
                try plistOllama().write(to: agent, options: .atomic)
            } catch {
                return Resultat(reussie: false,
                                message: "Ollama est limité à cet ordinateur jusqu'au prochain redémarrage seulement : Aether n'a pas pu enregistrer le réglage.",
                                aRelancer: ["Ollama"])
            }
            return Resultat(reussie: true,
                            message: "Ollama est limité à cet ordinateur. Il faut le relancer pour que ce soit pris en compte.",
                            aRelancer: ["Ollama"])
        default:
            return Resultat(reussie: false,
                            message: "Aether ne sait pas encore corriger celle-ci tout seul : à faire à la main (voir le détail).",
                            aRelancer: [])
        }
    }

    public static func lancer(_ chemin: String, _ arguments: [String]) -> Int32 {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: chemin)
        p.arguments = arguments
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return -1 }
        p.waitUntilExit()
        return p.terminationStatus
    }
}
