import Foundation

/// Branche le hook d'Aether sur Claude Code (~/.claude/settings.json), comme install.sh.
/// install.sh ne le fait que sur un Mac déjà relié ; sinon il laisse le repère ~/.aether/brancher-claude,
/// et l'app branche Claude Code dès que le Mac est relié (avant, le hook refuserait tout).
public enum ClaudeCode {
    static var reglages: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude/settings.json")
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
        var liste = (hooks["PreToolUse"] as? [Any] ?? []).filter { element in
            guard let d = try? JSONSerialization.data(withJSONObject: element),
                  let texte = String(data: d, encoding: .utf8) else { return true }
            return !texte.contains("aether-hook")
        }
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
