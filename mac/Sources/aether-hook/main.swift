// aether-hook : hook PreToolUse de Claude Code.
//
// Claude Code l'appelle avant chaque action de l'agent, avec l'action en JSON sur l'entrée standard.
// Le hook la traduit au format du service Aether (POST /v1/actions, docs/api/openapi.yaml), avec le
// jeton du poste, et applique la décision.
//
// Règle d'or : en cas de doute, on REFUSE. Claude Code laisse passer une action si un hook
// plante ou dépasse son délai ; ce binaire répond donc « refusé » de lui-même dans tous les cas
// d'échec (service injoignable, poste non relié, entrée illisible, délai atteint).
// Seule exception : le Mac a été retiré de l'entreprise depuis la console (réponse 410, ou repère
// « libere » posé par l'app). Aether lâche alors ce Mac et laisse tout passer.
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

/// Agent servi : Claude Code par défaut, `--agent cursor` ou `--agent codex` (#19, #29).
/// Nom inconnu (faute de frappe dans le hooks.json) : on ne devine pas le format de réponse, on refuse
/// avec le code 2, que Claude Code, Cursor et Codex comprennent tous comme un refus.
guard let agent = AgentHook.depuis(CommandLine.arguments) else {
    FileHandle.standardError.write(Data("Aether : agent inconnu dans « --agent » (attendu : \(AgentHook.noms)). Action refusée par défaut.\n".utf8))
    exit(2)
}

func deny(_ reason: String) -> Never {
    finish(agent.refus("Aether : \(reason)"))
}

/// Laisser passer. Claude Code et Codex : aucune réponse, leurs propres demandes d'autorisation restent ;
/// Aether ne fait qu'ajouter des restrictions. Cursor (failClosed) exige un « allow » explicite.
func passThrough() -> Never { finish(agent.passage) }

// Chien de garde : quoi qu'il arrive, on refuse avant que Claude Code ne coupe le hook.
DispatchQueue.global().asyncAfter(deadline: .now() + deadlineSeconds) {
    deny("pas de décision dans les \(Int(deadlineSeconds)) s, action refusée par défaut.")
}

let input = FileHandle.standardInput.readDataToEndOfFile()
guard let payload = (try? JSONSerialization.jsonObject(with: input)) as? [String: Any] else {
    deny("entrée illisible, action refusée par défaut.")
}

let configLue = AetherConfig.load()
if configLue?.estLibere == true { passThrough() }
guard let config = configLue, config.relie, let base = config.base else {
    deny("ce Mac n'est relié à aucune entreprise : ouvrez Aether dans la barre de menus et connectez-vous. Action refusée par défaut.")
}

let action = agent.traduire(payload)
guard let body = try? JSONSerialization.data(withJSONObject: action) else {
    deny("action impossible à transmettre, refusée par défaut.")
}

struct Reponse: Decodable {
    let action_id: String?
    let etat: String?
    let raison: String?
    let relancer_apres_accord: Bool?
}

func decode(_ data: Data) -> Reponse? { try? JSONDecoder().decode(Reponse.self, from: data) }

func apply(_ r: Reponse) -> Never? {
    switch r.etat {
    case "autorisee":
        passThrough()
    case "refusee":
        deny(r.raison ?? "action bloquée par une règle de l'entreprise.")
    case "en_attente":
        return nil
    default:
        deny("réponse inattendue du service, action refusée par défaut.")
    }
}

func refusParCode(_ code: Int) -> Never {
    if code == 410 { passThrough() }  // Retiré de l'entreprise : Aether ne contrôle plus ce Mac.
    if code == 401 {
        deny("ce Mac n'est plus relié à l'entreprise (retiré dans la console ?) : reconnectez-vous dans le menu Aether. Action refusée par défaut.")
    }
    deny("le service a répondu \(code), action refusée par défaut.")
}

// 1. Soumettre l'action.
switch HTTP.request("POST", base.appendingPathComponent("v1/actions"), token: config.token, body: body, timeout: 10) {
case .failure(let error):
    deny("service injoignable (\(error.description)), action refusée par défaut.")
case .success(let (code, data)):
    guard code == 200, let reponse = decode(data), let id = reponse.action_id else { refusParCode(code) }
    _ = apply(reponse)

    // 2. Action retenue : attendre la décision du dirigeant (téléphone ou console).
    FileHandle.standardError.write(Data("Aether : action retenue, décision demandée…\n".utf8))
    var relancer = reponse.relancer_apres_accord ?? false
    while Date().timeIntervalSince(started) < deadlineSeconds - 1 {
        let left = deadlineSeconds - 1 - Date().timeIntervalSince(started)
        let wait = max(1, min(20, Int(left)))
        var comps = URLComponents(url: base.appendingPathComponent("v1/actions/\(id)/attente"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "timeout", value: String(wait))]
        switch HTTP.request("GET", comps.url!, token: config.token, timeout: TimeInterval(wait) + 3) {
        case .failure:
            Thread.sleep(forTimeInterval: 1)
        case .success(let (code, data)):
            if code == 200, let next = decode(data) {
                relancer = next.relancer_apres_accord ?? relancer
                _ = apply(next)
            } else if code == 410 {
                passThrough()
            } else {
                Thread.sleep(forTimeInterval: 1)
            }
        }
    }
    deny(relancer
         ? "pas encore de décision : si elle est accordée, relancez la même demande."
         : "pas de décision à temps, action refusée par défaut.")
}
