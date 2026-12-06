import Foundation

/// Traduit une action de Claude Code (entrée du hook PreToolUse) au format commun du service
/// (POST /v1/actions : agent, dossier, outil, type, commande, chemin, url, outil_mcp, envoye_le).
public enum ActionClaude {
    public static func traduire(_ p: [String: Any], maintenant: Date = Date()) -> [String: Any] {
        let outil = p["tool_name"] as? String ?? "inconnu"
        let entree = p["tool_input"] as? [String: Any] ?? [:]
        let dossier = p["cwd"] as? String ?? ""
        func texte(_ cles: String...) -> String? {
            for c in cles { if let v = entree[c] as? String, !v.isEmpty { return v } }
            return nil
        }

        var a: [String: Any] = [
            "agent": "claude-code",
            "session_id": p["session_id"] as? String ?? NSNull(),
            "dossier": String(dossier.prefix(1000)),
            "outil": String(outil.prefix(200)),
            "envoye_le": ISO8601DateFormatter().string(from: maintenant),
        ]

        switch outil {
        case "Bash":
            a["type"] = "commande"
            a["commande"] = String((texte("command") ?? "").prefix(20000))
        case "Read", "NotebookRead":
            a["type"] = "lecture"
            a["chemin"] = texte("file_path", "notebook_path", "path") ?? dossier
        case "Glob", "Grep", "LS":
            a["type"] = "lecture"
            a["chemin"] = texte("path") ?? dossier
        case "Write", "Edit", "MultiEdit", "NotebookEdit":
            a["type"] = "ecriture"
            a["chemin"] = texte("file_path", "notebook_path", "path") ?? dossier
        case "WebFetch":
            a["type"] = "web"
            a["url"] = texte("url")
        case "WebSearch":
            a["type"] = "web"
        case "Task", "Agent":
            a["type"] = "sous_agent"
        default:
            // mcp__<serveur>__<outil>
            let morceaux = outil.components(separatedBy: "__")
            if outil.hasPrefix("mcp__"), morceaux.count >= 3 {
                a["type"] = "outil_mcp"
                a["outil_mcp"] = ["serveur": String(morceaux[1].prefix(200)),
                                  "outil": String(morceaux[2...].joined(separator: "__").prefix(200))]
            } else {
                a["type"] = "autre"
            }
        }
        if let chemin = a["chemin"] as? String { a["chemin"] = String(chemin.prefix(2000)) }
        if let url = a["url"] as? String { a["url"] = String(url.prefix(2000)) }
        return a
    }
}
