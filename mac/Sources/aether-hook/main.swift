// aether-hook : hook PreToolUse de Claude Code.
//
// Claude Code l'appelle avant chaque action de l'agent, avec l'action en JSON sur l'entrée standard.
// Le hook la soumet au serveur Aether et applique la décision.
//
// Règle d'or : en cas de doute, on REFUSE. Claude Code laisse passer une action si un hook
// plante ou dépasse son délai ; ce binaire répond donc « refusé » de lui-même dans tous les cas
// d'échec (serveur injoignable, configuration absente, entrée illisible, délai atteint).
// La commande installée est « '<chemin>/aether-hook' || exit 2 » : si le binaire manque ou plante,
// le shell renvoie le code 2, que Claude Code traite aussi comme un refus.

import AetherCore
import Foundation

let env = ProcessInfo.processInfo.environment
/// Le hook abandonne et refuse avant le délai de Claude Code (réglé à 90 s à l'installation).
let deadlineSeconds = Double(env["AETHER_HOOK_DEADLINE"] ?? "") ?? 55
let started = Date()

let lock = NSLock()
var finished = false

func finish(_ output: [String: Any]?) -> Never {
    lock.lock()
    if finished {
        lock.unlock()
        // L'autre fil est déjà en train de répondre.
        Thread.sleep(forTimeInterval: 5)
        exit(0)
    }
    finished = true
    if let output, let data = try? JSONSerialization.data(withJSONObject: output) {
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
    exit(0)
}

func deny(_ reason: String) -> Never {
    finish([
        "hookSpecificOutput": [
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": "Aether : \(reason)",
        ]
    ])
}

/// Aucune réponse = Claude Code continue son fonctionnement normal (y compris ses propres demandes
/// d'autorisation). Aether ne fait qu'ajouter des restrictions, jamais en retirer.
func passThrough() -> Never { finish(nil) }

// Chien de garde : quoi qu'il arrive, on refuse avant que Claude Code ne coupe le hook.
DispatchQueue.global().asyncAfter(deadline: .now() + deadlineSeconds) {
    deny("pas de décision dans les \(Int(deadlineSeconds)) s, action refusée par défaut.")
}

let input = FileHandle.standardInput.readDataToEndOfFile()
guard var payload = (try? JSONSerialization.jsonObject(with: input)) as? [String: Any] else {
    deny("entrée illisible, action refusée par défaut.")
}

guard let config = AetherConfig.load(), let base = URL(string: config.serverURL) else {
    deny("Aether n'est pas configuré sur ce poste (lancez le serveur Aether). Action refusée par défaut.")
}

payload["host"] = Host.current().localizedName ?? ProcessInfo.processInfo.hostName
payload["user"] = NSUserName()
// On ne transmet pas le chemin du transcript : il pointe vers le contenu des conversations.
payload.removeValue(forKey: "transcript_path")

guard let body = try? JSONSerialization.data(withJSONObject: payload) else {
    deny("action impossible à transmettre, refusée par défaut.")
}

struct Answer: Decodable {
    let id: String?
    let status: String?
    let reason: String?
    let rule: String?
    let ruleLabel: String?
    let decidedBy: String?
}

func decode(_ data: Data) -> Answer? { try? JSONDecoder().decode(Answer.self, from: data) }

func apply(_ answer: Answer) -> Never? {
    switch answer.status {
    case "allowed":
        passThrough()
    case "denied":
        let by = answer.decidedBy.map { $0 == "Règle" ? "" : " (décision : \($0))" } ?? ""
        deny((answer.reason ?? "action bloquée par une règle.") + by)
    case "timeout":
        deny("personne n'a validé à temps, action refusée par défaut.")
    case "pending":
        return nil
    default:
        deny("réponse inattendue du serveur, action refusée par défaut.")
    }
}

// 1. Soumettre l'action.
switch HTTP.request("POST", base.appendingPathComponent("api/hook"), token: config.token, body: body, timeout: 10) {
case .failure(let error):
    deny("serveur injoignable (\(error.description)), action refusée par défaut.")
case .success(let (code, data)):
    guard code == 200, let answer = decode(data), let id = answer.id else {
        deny("le serveur a répondu \(code), action refusée par défaut.")
    }
    _ = apply(answer)

    // 2. Action retenue : attendre la décision prise sur le téléphone.
    FileHandle.standardError.write(Data("Aether : action retenue, validation demandée sur le téléphone…\n".utf8))
    while Date().timeIntervalSince(started) < deadlineSeconds - 1 {
        let left = deadlineSeconds - 1 - Date().timeIntervalSince(started)
        let wait = max(1, min(20, Int(left)))
        var comps = URLComponents(url: base.appendingPathComponent("api/actions/\(id)/wait"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "timeout", value: String(wait))]
        switch HTTP.request("GET", comps.url!, token: config.token, timeout: TimeInterval(wait) + 3) {
        case .failure:
            Thread.sleep(forTimeInterval: 1)
        case .success(let (code, data)):
            if code == 200, let next = decode(data) { _ = apply(next) } else { Thread.sleep(forTimeInterval: 1) }
        }
    }
    deny("pas de décision à temps, action refusée par défaut.")
}
