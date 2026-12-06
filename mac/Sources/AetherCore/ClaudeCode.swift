import Foundation

/// Branche le hook d'Aether sur Claude Code (~/.claude/settings.json), comme install.sh.
/// install.sh ne le fait que sur un Mac déjà relié ; sinon il laisse le repère ~/.aether/brancher-claude,
/// et l'app branche Claude Code dès que le Mac est relié (avant, le hook refuserait tout).
public enum ClaudeCode {
    static var reglages: URL {
        // AETHER_REGLAGES_CLAUDE : un autre fichier, pour les essais (sans toucher aux vrais réglages).
        if let f = ProcessInfo.processInfo.environment["AETHER_REGLAGES_CLAUDE"], !f.isEmpty { return URL(fileURLWithPath: f) }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude/settings.json")
    }
    static var repere: URL { AetherConfig.directory.appendingPathComponent("brancher-claude") }
    static var hook: URL { AetherConfig.directory.appendingPathComponent("bin/aether-hook") }

    /// À faire après la connexion : branche le hook si install.sh l'a demandé. Vrai si c'est fait.
    @discardableResult
    public static func brancherSiDemande() -> Bool {
        let fm = FileManager.default
        guard fm.fileExists(atPath: repere.path), fm.isExecutableFile(atPath: hook.path) else { return false }
        guard brancher() else { return false }
        try? fm.removeItem(at: repere)
        return true
    }

    /// Retire le hook d'Aether de Claude Code (Mac libéré par l'entreprise) : Claude Code refonctionne
    /// comme avant Aether. Le repère est remis : une nouvelle connexion rebranchera le hook.
    @discardableResult
    public static func debrancher() -> Bool {
        let fm = FileManager.default
        try? fm.createDirectory(at: AetherConfig.directory, withIntermediateDirectories: true)
        fm.createFile(atPath: repere.path, contents: nil)
        guard let data = try? Data(contentsOf: reglages), !data.isEmpty else { return true }
        // Un fichier illisible n'est jamais écrasé (le hook, lui, laisse de toute façon tout passer).
        guard var s = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return false }
        guard var hooks = s["hooks"] as? [String: Any], let avant = hooks["PreToolUse"] as? [Any] else { return true }
        let liste = avant.filter { !contientHook($0) }
        guard liste.count != avant.count else { return true }
        if liste.isEmpty { hooks.removeValue(forKey: "PreToolUse") } else { hooks["PreToolUse"] = liste }
        if hooks.isEmpty { s.removeValue(forKey: "hooks") } else { s["hooks"] = hooks }
        guard let sortie = try? JSONSerialization.data(withJSONObject: s, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]) else { return false }
        return (try? sortie.write(to: reglages, options: .atomic)) != nil
    }

    /// Le Mac a été retiré de l'entreprise (réponse 410) : oublie le jeton, note « libéré » pour le hook,
    /// et débranche Claude Code. Renvoie la nouvelle configuration.
    public static func liberer(_ config: AetherConfig) -> AetherConfig {
        var c = config
        c.token = nil
        c.organisation = nil
        c.libere = true
        try? c.save()
        debrancher()
        return c
    }

    static func contientHook(_ element: Any) -> Bool {
        guard let d = try? JSONSerialization.data(withJSONObject: element),
              let texte = String(data: d, encoding: .utf8) else { return false }
        return texte.contains("aether-hook")
    }

    static func brancher() -> Bool {
        let fm = FileManager.default
        var s: [String: Any] = [:]
        if let data = try? Data(contentsOf: reglages), !data.isEmpty {
            // Un fichier illisible n'est jamais écrasé.
            guard let lu = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return false }
            s = lu
            let sauvegarde = reglages.appendingPathExtension("aether-backup")
            if !fm.fileExists(atPath: sauvegarde.path) { try? data.write(to: sauvegarde) }
        }
        var hooks = s["hooks"] as? [String: Any] ?? [:]
        var liste = (hooks["PreToolUse"] as? [Any] ?? []).filter { !contientHook($0) }
        liste.append([
            "matcher": "*",
            "hooks": [["type": "command", "command": "'\(hook.path)' || exit 2", "timeout": 90]],
        ])
        hooks["PreToolUse"] = liste
        s["hooks"] = hooks
        guard let data = try? JSONSerialization.data(withJSONObject: s, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]) else { return false }
        try? fm.createDirectory(at: reglages.deletingLastPathComponent(), withIntermediateDirectories: true)
        return (try? data.write(to: reglages, options: .atomic)) != nil
    }
}
