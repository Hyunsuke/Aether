import CryptoKit
import Foundation
import IOKit

/// Le service Aether (backend/, docs/api/openapi.yaml) vu depuis le Mac :
/// relier le poste à une entreprise, envoyer l'inventaire, lire les commandes.
public enum Service {
    public struct Erreur: Error, CustomStringConvertible {
        public let description: String
        public init(_ d: String) { description = d }
    }

    static let iso = ISO8601DateFormatter()

    static func json(_ data: Data) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// Le message d'erreur du service ({"erreur": …}), sinon un message générique.
    static func message(_ code: Int, _ data: Data) -> String {
        if let e = json(data)?["erreur"] as? String { return e }
        return "le service a répondu \(code)"
    }

    static func appel(_ method: String, _ chemin: String, base: URL, token: String?, corps: [String: Any]? = nil,
                      timeout: TimeInterval = 15) -> Result<(Int, Data), Erreur> {
        let body = corps.flatMap { try? JSONSerialization.data(withJSONObject: $0) }
        guard let url = URL(string: chemin, relativeTo: base.appendingPathComponent("/")) else {
            return .failure(Erreur("adresse invalide"))
        }
        switch HTTP.request(method, url.absoluteURL, token: token, body: body, timeout: timeout) {
        case .failure(let f): return .failure(Erreur("service injoignable (\(f.description))"))
        case .success(let r): return .success(r)
        }
    }

    // MARK: Relier le poste

    /// Nom, système et version présentés au service quand le poste est relié.
    public static var nomDuPoste: String { Host.current().localizedName ?? ProcessInfo.processInfo.hostName }
    public static var systeme: String {
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return "macOS \(v.majorVersion).\(v.minorVersion)"
    }
    public static var versionAgent: String {
        (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "dev"
    }

    /// Empreinte de ce Mac : sha256 (hex) de « aether: » + IOPlatformUUID. Toujours la même pour ce Mac,
    /// elle ne révèle pas l'identifiant. Le service s'en sert pour garder une seule ligne par Mac.
    /// Même calcul dans distribution/install.sh.
    public static var identifiantMateriel: String? {
        let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOPlatformExpertDevice"))
        guard service != 0 else { return nil }
        defer { IOObjectRelease(service) }
        guard let uuid = IORegistryEntryCreateCFProperty(service, "IOPlatformUUID" as CFString, kCFAllocatorDefault, 0)?
            .takeRetainedValue() as? String, !uuid.isEmpty else { return nil }
        return SHA256.hash(data: Data("aether:\(uuid)".utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// Avec un code d'installation (lien d'invitation, ou console « Ajouter un ordinateur »).
    public static func rejoindre(code: String, config: AetherConfig) -> Result<AetherConfig, Erreur> {
        guard let base = config.base else { return .failure(Erreur("adresse du service invalide")) }
        var corps: [String: Any] = ["code_installation": code.trimmingCharacters(in: .whitespacesAndNewlines),
                                    "nom": nomDuPoste, "systeme": systeme, "version_agent": versionAgent]
        if let id = identifiantMateriel { corps["identifiant_materiel"] = id }
        switch appel("POST", "v1/postes/enrolement", base: base, token: nil, corps: corps) {
        case .failure(let e): return .failure(e)
        case .success(let (code, data)):
            guard code == 201, let jeton = json(data)?["jeton"] as? String else {
                return .failure(Erreur(code == 404 ? "code inconnu ou expiré" : message(code, data)))
            }
            var c = config
            c.token = jeton
            return .success(c)
        }
    }

    /// Avec le compte du dirigeant (ou du prestataire) : connexion, lien d'installation, puis le poste est relié.
    public static func seConnecter(email: String, motDePasse: String, config: AetherConfig) -> Result<AetherConfig, Erreur> {
        guard let base = config.base else { return .failure(Erreur("adresse du service invalide")) }
        let session: String
        switch appel("POST", "v1/auth/connexion", base: base, token: nil, corps: ["email": email, "mot_de_passe": motDePasse]) {
        case .failure(let e): return .failure(e)
        case .success(let (code, data)):
            let r = json(data)
            if code == 200, let jeton = r?["jeton"] as? String {
                session = jeton
            } else if code == 200, r?["etat"] as? String == "en_attente" {
                return .failure(Erreur("confirmez la connexion sur votre téléphone, puis réessayez"))
            } else {
                return .failure(Erreur(message(code, data)))
            }
        }
        defer { _ = appel("POST", "v1/auth/deconnexion", base: base, token: session, timeout: 5) }

        // L'entreprise de la personne (la sienne d'abord ; un prestataire en a peut-être plusieurs).
        guard case .success(let (codeMoi, dataMoi)) = appel("GET", "v1/moi", base: base, token: session),
              codeMoi == 200, let moi = json(dataMoi),
              let orgs = moi["organisations"] as? [[String: Any]], !orgs.isEmpty else {
            return .failure(Erreur("impossible de lire votre compte"))
        }
        let sienne = (moi["personne"] as? [String: Any])?["organisation_id"] as? String
        let org = orgs.first { $0["id"] as? String == sienne } ?? orgs[0]
        guard let orgId = org["id"] as? String else { return .failure(Erreur("entreprise introuvable")) }

        switch appel("POST", "v1/postes/liens-installation?organisation_id=\(orgId)", base: base, token: session) {
        case .failure(let e): return .failure(e)
        case .success(let (code, data)):
            guard code == 201, let codeInstallation = json(data)?["code_installation"] as? String else {
                return .failure(Erreur(message(code, data)))
            }
            var c = config
            c.organisation = org["nom"] as? String
            return rejoindre(code: codeInstallation, config: c)
        }
    }

    // MARK: Côté poste (jeton du poste)

    /// Envoie des événements (poste.signal, poste.inventaire, commande.resultat…). Renvoie le code HTTP
    /// de l'envoi qui contient ces événements, ou nil si le service n'a pas pu les recevoir.
    ///
    /// Réseau coupé ou service en panne : les événements attendent dans ~/.aether/file-attente.json
    /// et partent, dans l'ordre, avec le prochain envoi réussi (#16). Le service ignore un événement
    /// déjà reçu (même id), donc un renvoi ne crée jamais de doublon.
    @discardableResult
    public static func evenements(_ liste: [(type: String, donnees: [String: Any])], config: AetherConfig) -> Int? {
        guard let base = config.base, config.relie, let jeton = config.token else { return nil }
        let maintenant = iso.string(from: Date())
        let neufs: [[String: Any]] = liste.map {
            ["id": UUID().uuidString.lowercased(), "type": $0.type, "version": 1, "emis_le": maintenant, "donnees": $0.donnees]
        }
        verrouAttente.lock()
        defer { verrouAttente.unlock() }
        var reste = lireAttente(jeton: jeton) + neufs
        var dernierCode: Int?
        while !reste.isEmpty {
            let lot = Array(reste.prefix(lotMax))
            guard case .success(let (code, _)) = appel("POST", "v1/evenements", base: base, token: jeton,
                                                        corps: ["evenements": lot], timeout: 10),
                  code < 500, code != 429 else {
                // Injoignable ou en panne : tout ce qui n'est pas parti attend le prochain envoi.
                ecrireAttente(reste, jeton: jeton)
                return nil
            }
            // 2xx : reçu. 4xx : refusé pour de bon (jeton retiré, événement invalide) ; le renvoyer
            // échouerait de la même façon, on ne le garde pas.
            dernierCode = code
            reste.removeFirst(lot.count)
        }
        ecrireAttente([], jeton: jeton)
        return dernierCode
    }

    // MARK: File d'attente locale (#16)

    static let verrouAttente = NSLock()
    /// Le service accepte 100 événements par envoi (docs/api/openapi.yaml).
    static let lotMax = 100
    /// Au-delà, les plus anciens sont oubliés : un Mac hors ligne des semaines ne remplit pas le disque.
    static let attenteMax = 500
    /// Remplacés par le suivant : seul le plus récent de chaque type vaut d'être renvoyé.
    static let remplacables: Set<String> = ["poste.signal", "poste.inventaire"]

    static var fichierAttente: URL { AetherConfig.directory.appendingPathComponent("file-attente.json") }

    /// Empreinte du jeton : une file écrite pour un autre jeton (Mac relié depuis à une autre entreprise)
    /// n'est jamais envoyée avec celui-ci. Le jeton lui-même n'est pas écrit dans le fichier.
    static func empreinte(_ jeton: String) -> String {
        SHA256.hash(data: Data(jeton.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func lireAttente(jeton: String) -> [[String: Any]] {
        guard let data = try? Data(contentsOf: fichierAttente), let f = json(data),
              f["jeton"] as? String == empreinte(jeton) else { return [] }
        return f["evenements"] as? [[String: Any]] ?? []
    }

    static func ecrireAttente(_ liste: [[String: Any]], jeton: String) {
        guard !liste.isEmpty else {
            try? FileManager.default.removeItem(at: fichierAttente)
            return
        }
        // Un seul poste.signal et un seul poste.inventaire : les plus récents.
        var vus = Set<String>()
        var gardes: [[String: Any]] = []
        for e in liste.reversed() {
            let type = e["type"] as? String ?? ""
            if remplacables.contains(type) {
                if vus.contains(type) { continue }
                vus.insert(type)
            }
            gardes.append(e)
        }
        let fichier: [String: Any] = ["jeton": empreinte(jeton), "evenements": Array(gardes.prefix(attenteMax).reversed())]
        guard let data = try? JSONSerialization.data(withJSONObject: fichier) else { return }
        try? FileManager.default.createDirectory(at: AetherConfig.directory, withIntermediateDirectories: true,
                                                 attributes: [.posixPermissions: 0o700])
        try? data.write(to: fichierAttente, options: .atomic)
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: fichierAttente.path)
    }

    /// Nombre d'événements en attente d'envoi (affichage, diagnostic).
    public static func enAttente(config: AetherConfig) -> Int {
        guard let jeton = config.token else { return 0 }
        verrouAttente.lock()
        defer { verrouAttente.unlock() }
        return lireAttente(jeton: jeton).count
    }

    public struct Commandes {
        public var disjoncteurOuvert: Bool
        /// Le dirigeant a suspendu Aether sur ce poste depuis la console.
        public var protectionSuspendue: Bool
        public var commandes: [[String: Any]]
        /// 401 : le jeton n'est plus reconnu (remplacé par une nouvelle connexion de ce Mac, par exemple).
        public var retire: Bool
        /// 410 : retiré de l'entreprise depuis la console. Aether lâche ce Mac.
        public var libere: Bool = false
    }

    public static func commandes(config: AetherConfig) -> Commandes? {
        guard let base = config.base, config.relie,
              case .success(let (code, data)) = appel("GET", "v1/postes/moi/commandes", base: base, token: config.token, timeout: 5) else { return nil }
        if code == 410 { return Commandes(disjoncteurOuvert: false, protectionSuspendue: false, commandes: [], retire: false, libere: true) }
        if code == 401 { return Commandes(disjoncteurOuvert: false, protectionSuspendue: false, commandes: [], retire: true) }
        guard code == 200, let r = json(data) else { return nil }
        return Commandes(disjoncteurOuvert: r["disjoncteur_ouvert"] as? Bool ?? false,
                         protectionSuspendue: r["protection_suspendue"] as? Bool ?? false,
                         commandes: r["commandes"] as? [[String: Any]] ?? [], retire: false)
    }

    // MARK: Inventaire

    /// Ce que le service reçoit : les sessions Claude Code (une ligne par dossier dans l'app) n'y font qu'une
    /// seule IA « claude-code », sans chemin de dossier : le dirigeant n'a pas à voir l'arborescence du salarié,
    /// et une session terminée ne laisse pas de ligne derrière elle.
    public static func inventaire(_ items: [Finding]) -> [[String: Any]] {
        let sessions = items.filter { $0.id.hasPrefix("claude-code:") }
        var reste = items.filter { !$0.id.hasPrefix("claude-code:") }
        if !sessions.isEmpty {
            // La session la moins protégée donne le statut et l'explication de la ligne.
            let rang = ["risk": 0, "pending": 1, "ok": 2]
            var c = sessions.min { rang[$0.risk, default: 1] < rang[$1.risk, default: 1] }!
            c.id = "claude-code"
            c.name = "Claude Code"
            c.indices = Array(Set(sessions.flatMap(\.indices))).sorted()
            c.details = c.details.filter { !$0.hasPrefix("Dossier : ") }
            if sessions.count > 1 { c.details.insert("\(sessions.count) sessions en cours", at: 0) }
            c.why = c.why.replacingOccurrences(of: "Cette session", with: "Une session de Claude Code")
                         .replacingOccurrences(of: "ce dossier", with: "son dossier")
            reste.removeAll { $0.id == "claude-code" }
            reste.append(c)
        }
        return reste.map(iaInventaire)
    }

    /// Une IA de l'inventaire, au format du service (poste.inventaire).
    public static func iaInventaire(_ f: Finding) -> [String: Any] {
        [
            "cle": f.id, "nom": f.name, "editeur": f.vendor, "categorie": categorie(f),
            "indices": f.indices.filter { (1...6).contains($0) },
            "statut_propose": f.risk == "ok" ? "ok" : "a_regarder",
            "pourquoi": f.why, "correction": f.fix.map { $0 as Any } ?? NSNull(), "controle": f.control,
            "details_techniques": Array(f.details.prefix(20)), "fournisseurs": [String](),
        ]
    }

    static func categorie(_ f: Finding) -> String {
        if f.id.hasPrefix("claude-code:") { return "agent_ligne_de_commande" }
        switch f.id {
        case "claude-code", "codex", "gemini-cli", "aider": return "agent_ligne_de_commande"
        case "cursor", "windsurf", "antigravity", "copilot", "vscode-mcp": return "editeur_de_code"
        case "ollama", "lmstudio", "jan", "gpt4all", "msty", "llamacpp", "huggingface": return "modele_local"
        default:
            if f.id.hasPrefix("vscode-ext") || f.indices.contains(6) { return "extension" }
            if f.indices.contains(1) { return "application" }
            if f.indices.contains(4) { return "modele_local" }
            return "programme_inconnu"
        }
    }
}
