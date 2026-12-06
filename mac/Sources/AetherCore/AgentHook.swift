import Foundation

/// Les agents dont le hook passe par aether-hook (issues #19 et #29).
/// `aether-hook` sans option = Claude Code ; `--agent cursor` ou `--agent codex` pour les autres.
/// Détails et résultats des tests : docs/decisions/hooks-autres-agents.md.
public enum AgentHook: String {
    case claudeCode = "claude-code"
    case cursor
    case codex

    /// Lit `--agent <nom>` dans les arguments ; Claude Code sans l'option.
    /// nil si l'option est là mais le nom inconnu ou absent (faute de frappe dans un hooks.json) :
    /// le hook ne devine pas, il refuse (code 2, compris comme un refus par les trois agents).
    public static func depuis(_ arguments: [String]) -> AgentHook? {
        guard let i = arguments.firstIndex(of: "--agent") else { return .claudeCode }
        guard i + 1 < arguments.count else { return nil }
        return AgentHook(rawValue: arguments[i + 1])
    }

    public static let noms = [AgentHook.claudeCode, .cursor, .codex].map(\.rawValue).joined(separator: ", ")

    /// Réponse « refusé » dans le format de l'agent.
    public func refus(_ raison: String) -> [String: Any] {
        switch self {
        case .cursor:
            return ["permission": "deny", "user_message": raison, "agent_message": raison]
        case .claudeCode, .codex:
            return ["hookSpecificOutput": ["hookEventName": "PreToolUse",
                                           "permissionDecision": "deny",
                                           "permissionDecisionReason": raison]]
        }
    }

    /// Réponse « laisser passer ». Claude Code et Codex : rien (leurs propres demandes d'autorisation restent).
    /// Cursor avec failClosed traite une réponse vide comme une panne et bloque : il faut autoriser explicitement.
    public var passage: [String: Any]? {
        self == .cursor ? ["permission": "allow"] : nil
    }

    /// Traduit l'entrée du hook au format commun du service (docs/events.md). Jamais de contenu de fichier.
    public func traduire(_ p: [String: Any], maintenant: Date = Date()) -> [String: Any] {
        switch self {
        case .claudeCode:
            return ActionClaude.traduire(p, maintenant: maintenant)
        case .codex:
            // Même forme que Claude Code ; la commande peut être une liste (["bash", "-lc", "…"]).
            var q = p
            var entree = p["tool_input"] as? [String: Any] ?? [:]
            if let liste = entree["command"] as? [String] { entree["command"] = liste.joined(separator: " ") }
            q["tool_input"] = entree
            let outil = p["tool_name"] as? String ?? ""
            if outil == "exec_command" { q["tool_name"] = "Bash" }
            if outil == "apply_patch" { q["tool_name"] = "Edit" }
            var a = ActionClaude.traduire(q, maintenant: maintenant)
            a["agent"] = "codex"
            a["outil"] = String(outil.prefix(200))
            return a
        case .cursor:
            return Self.traduireCursor(p, maintenant: maintenant)
        }
    }

    static func traduireCursor(_ p: [String: Any], maintenant: Date) -> [String: Any] {
        let evenement = p["hook_event_name"] as? String ?? "preToolUse"
        let entree = p["tool_input"] as? [String: Any] ?? [:]
        let racines = p["workspace_roots"] as? [String] ?? []
        func texte(_ d: [String: Any], _ cles: String...) -> String? {
            for c in cles { if let v = d[c] as? String, !v.isEmpty { return v } }
            return nil
        }
        let dossier = texte(entree, "cwd") ?? texte(p, "cwd") ?? racines.first ?? ""
        let outil = texte(p, "tool_name") ?? evenement
        var a: [String: Any] = [
            "agent": "cursor",
            "session_id": texte(p, "conversation_id", "session_id") ?? NSNull(),
            "dossier": String(dossier.prefix(1000)),
            "outil": String(outil.prefix(200)),
            "envoye_le": ISO8601DateFormatter().string(from: maintenant),
        ]
        let commande = texte(entree, "command") ?? texte(p, "command")
        let chemin = texte(entree, "file_path", "target_file", "path") ?? texte(p, "file_path")
        let o = outil.lowercased()
        if evenement == "beforeMCPExecution" || o.hasPrefix("mcp") {
            a["type"] = "outil_mcp"
            a["outil_mcp"] = ["serveur": String((texte(p, "mcp_server_name") ?? "inconnu").prefix(200)),
                              "outil": String(outil.prefix(200))]
        } else if commande != nil || evenement == "beforeShellExecution" || o.contains("shell") || o.contains("terminal") {
            a["type"] = "commande"
            a["commande"] = String((commande ?? "").prefix(20000))
        } else if evenement == "beforeReadFile" || o.contains("read") || o.contains("grep") || o.contains("search") || o.contains("list") {
            a["type"] = "lecture"
            a["chemin"] = String((chemin ?? dossier).prefix(2000))
        } else if o.contains("edit") || o.contains("write") || o.contains("delete") || o.contains("create") {
            a["type"] = "ecriture"
            a["chemin"] = String((chemin ?? dossier).prefix(2000))
        } else if o.contains("web") || o.contains("fetch") {
            a["type"] = "web"
            if let url = texte(entree, "url") { a["url"] = String(url.prefix(2000)) }
        } else {
            a["type"] = "autre"
        }
        return a
    }
}
