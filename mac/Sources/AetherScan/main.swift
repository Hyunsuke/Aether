// AetherScan · l'application du scan gratuit (issue #28).
//
// Elle réutilise le scanner d'AetherCore sans le modifier, puis ouvre la page de résultat du site.
// Le résultat voyage dans l'adresse de la page, après le « # » : il n'est jamais envoyé à un serveur.
// Elle ne lit aucun email ni aucun fichier, ne garde rien et n'installe rien.
//
//   aether-scan                 scan, puis ouverture de la page de résultat
//   aether-scan --texte         affiche seulement le résultat
//   AETHER_SITE=http://localhost:8766/site/scan/ aether-scan     autre adresse pour les essais

import AetherCore
import Foundation

let result = Scanner().scan()

// Seulement ce qu'il faut à la page : le nom, le statut et une phrase. Jamais de chemin, de commande ni de dossier.
let ias: [[String: Any]] = result.items.map {
    ["n": $0.name, "s": $0.risk == "ok" ? "ok" : "a_regarder", "p": String($0.why.prefix(160)), "e": $0.indices]
}
let charge: [String: Any] = ["v": 1, "ias": ias]

print("Aether · scan gratuit : \(result.items.count) IA trouvée\(result.items.count > 1 ? "s" : "") sur ce Mac.")
for item in result.items { print("· \(item.name) — \(item.label)") }
if CommandLine.arguments.contains("--texte") { exit(0) }

guard let json = try? JSONSerialization.data(withJSONObject: charge) else { exit(1) }
let fragment = json.base64EncodedString()
    .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
let site = ProcessInfo.processInfo.environment["AETHER_SITE"] ?? "https://aether.hyunsuke.fr/site/scan/"
let adresse = (site.hasSuffix("/") ? site : site + "/") + "resultat.html#" + fragment

let ouvrir = Process()
ouvrir.executableURL = URL(fileURLWithPath: "/usr/bin/open")
ouvrir.arguments = [adresse]
do {
    try ouvrir.run()
    print("Le résultat s'ouvre dans votre navigateur. Il n'a été envoyé à personne.")
} catch {
    print("Ouvrez ce lien pour voir le résultat :\n\(adresse)")
}
