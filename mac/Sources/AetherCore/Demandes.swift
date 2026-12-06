import Foundation

/// Une action de ce Mac retenue par Aether, vue du salarié (issue #25).
/// Le salarié voit ce que son IA voulait faire et qui décide ; il ne décide jamais lui-même.
public struct Demande: Identifiable, Equatable {
    public let id: String
    public let quoi: String
    public let aQui: String
    public let expire: Date?
    /// "en_attente", "autorisee", "refusee" ou "expiree".
    public let resultat: String
    public let mot: String?

    public var enAttente: Bool { resultat == "en_attente" }
}

extension Service {
    /// GET /v1/postes/moi/demandes : les actions en attente de ce poste et celles décidées dans l'heure.
    public static func demandes(config: AetherConfig) -> [Demande]? {
        guard let base = config.base, config.relie,
              case .success(let (code, data)) = appel("GET", "v1/postes/moi/demandes", base: base, token: config.token, timeout: 5),
              code == 200,
              let liste = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return nil }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let simple = ISO8601DateFormatter()
        return liste.compactMap { d in
            guard let id = d["decision_id"] as? String, let quoi = d["ce_que_l_ia_voulait_faire"] as? String else { return nil }
            let fin = (d["expire_le"] as? String).flatMap { iso.date(from: $0) ?? simple.date(from: $0) }
            return Demande(id: id, quoi: quoi, aQui: d["a_qui"] as? String ?? "votre responsable", expire: fin,
                           resultat: d["resultat"] as? String ?? "en_attente", mot: d["mot_du_salarie"] as? String)
        }
    }

    /// POST /v1/decisions/{id}/mot : « C'est le client qui l'a demandé ». 280 caractères au plus.
    public static func ajouterMot(_ mot: String, decision: String, config: AetherConfig) -> Bool {
        guard let base = config.base, config.relie else { return false }
        let propre = String(mot.trimmingCharacters(in: .whitespacesAndNewlines).prefix(280))
        guard !propre.isEmpty,
              case .success(let (code, _)) = appel("POST", "v1/decisions/\(decision)/mot", base: base, token: config.token,
                                                   corps: ["mot": propre], timeout: 8) else { return false }
        return code == 204 || code == 200
    }
}
