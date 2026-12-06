import AetherCore
import AppKit
import Foundation

@MainActor
final class AppModel: ObservableObject {
    @Published var result: ScanResult?
    @Published var scanning = false
    @Published var serverReachable: Bool?
    @Published var breaker = false
    @Published var suspendu = false
    /// Actions de ce Mac retenues par Aether (panneau salarié, #25).
    @Published var demandes: [Demande] = []
    @Published var selectedID: String?
    @Published var tab: Tab = .ai

    /// Relier ce Mac : connexion du dirigeant, ou code d'installation (lien d'invitation).
    @Published var config = AetherConfig.loadOuDefaut()
    @Published var enCours = false
    @Published var erreur: String?
    /// App téléchargée lancée hors du dossier Applications : à y glisser pour finir l'installation.
    @Published var aDeplacer = false

    enum Tab { case ai, flows }

    private var scanTimer: Timer?
    private var commandTimer: Timer?

    init() {
        // App téléchargée seule (sans install.sh) : hook, démarrage, mises à jour.
        aDeplacer = InstallationApp.preparer() == .aDeplacer
        if config.relie { ClaudeCode.brancherSiDemande() }
        refresh()
        scanTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refresh() }
        }
        commandTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.pollCommands() }
        }
        NotificationCenter.default.addObserver(forName: AppDelegate.lienRecu, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.prendreLiens() }
        }
        prendreLiens()
    }

    private func prendreLiens() {
        let liens = AppDelegate.liensEnAttente
        AppDelegate.liensEnAttente.removeAll()
        liens.forEach(ouvrir)
    }

    var selected: Finding? { result?.items.first { $0.id == selectedID } }
    var riskCount: Int { result?.items.filter { $0.risk == "risk" }.count ?? 0 }
    var relie: Bool { config.relie }

    // MARK: Relier le Mac

    func seConnecter(email: String, motDePasse: String) {
        relier { Service.seConnecter(email: email, motDePasse: motDePasse, config: $0) }
    }

    func rejoindre(code: String) {
        relier { Service.rejoindre(code: code, config: $0) }
    }

    private func relier(_ faire: @escaping @Sendable (AetherConfig) -> Result<AetherConfig, Service.Erreur>) {
        enCours = true
        erreur = nil
        let depart = config
        Task.detached(priority: .userInitiated) {
            let r = faire(depart)
            await MainActor.run {
                self.enCours = false
                switch r {
                case .failure(let e):
                    self.erreur = e.description.prefix(1).uppercased() + e.description.dropFirst()
                case .success(var c):
                    c.libere = nil
                    do {
                        try c.save()
                        self.config = c
                        ClaudeCode.brancherSiDemande()
                        self.refresh()
                    } catch {
                        self.erreur = "Impossible d’enregistrer la configuration : \(error.localizedDescription)"
                    }
                }
            }
        }
    }

    /// Délie ce Mac : il n'envoie plus rien, et le hook refuse les actions jusqu'à une nouvelle connexion.
    /// Le dirigeant est prévenu (« Aether arrêté »), tant que le jeton vaut encore quelque chose.
    func delier(prevenir: Bool = true) {
        let ancien = config
        if prevenir && ancien.relie {
            Task.detached(priority: .utility) {
                Service.evenements([(type: "agent.arret", donnees: ["raison": "arret_utilisateur"])], config: ancien)
            }
        }
        var c = config
        c.token = nil
        c.organisation = nil
        try? c.save()
        config = c
        serverReachable = nil
        breaker = false
    }

    /// Retiré de l'entreprise depuis la console (le Mac, ou la personne partie de l'équipe) :
    /// Aether lâche ce Mac. Claude Code est débranché et refonctionne comme avant Aether.
    func liberer() {
        config = ClaudeCode.liberer(config)
        serverReachable = nil
        breaker = false
        suspendu = false
        erreur = "Ce Mac ne fait plus partie de l’entreprise : Aether ne contrôle plus vos IA. Pour le relier à nouveau, connectez-vous."
        refresh()
    }

    /// Lien « aether://rejoindre?code=… » (page d'invitation) : relie le Mac avec ce code.
    func ouvrir(_ url: URL) {
        guard url.scheme == "aether",
              let code = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value,
              !code.isEmpty else { return }
        rejoindre(code: code)
    }

    // MARK: Inventaire et signal

    func refresh() {
        guard !scanning else { return }
        scanning = true
        let cfg = config
        Task.detached(priority: .utility) {
            let r = Scanner().scan()
            let posted = AppModel.post(r, config: cfg)
            await MainActor.run {
                self.result = r
                self.scanning = false
                if cfg.relie { self.serverReachable = posted }
            }
        }
    }

    /// Signal de vie et inventaire du poste. Faux si le service ne les a pas acceptés.
    nonisolated static func post(_ r: ScanResult, config: AetherConfig = AetherConfig.loadOuDefaut()) -> Bool {
        guard config.relie else { return false }
        let code = Service.evenements([
            (type: "poste.signal", donnees: ["version_agent": Service.versionAgent, "systeme": Service.systeme,
                                            "agents_branches": r.hookInstalled ? ["claude-code"] : [String]()]),
            (type: "poste.inventaire", donnees: ["ias": Service.inventaire(r.items)]),
        ], config: config)
        return code == 200
    }

    // MARK: Commandes de la console

    func ajouterMot(_ mot: String, a demande: Demande) {
        let cfg = config
        Task.detached(priority: .utility) {
            _ = Service.ajouterMot(mot, decision: demande.id, config: cfg)
            let liste = Service.demandes(config: cfg)
            await MainActor.run { if let liste { self.demandes = liste } }
        }
    }

    func pollCommands() {
        let cfg = config
        guard cfg.relie else { return }
        Task.detached(priority: .utility) {
            if let liste = Service.demandes(config: cfg) { await MainActor.run { if liste != self.demandes { self.demandes = liste } } }
        }
        Task.detached(priority: .utility) {
            guard let c = Service.commandes(config: cfg) else {
                await MainActor.run { self.serverReachable = false }
                return
            }
            await MainActor.run {
                if c.libere {
                    self.liberer()
                    return
                }
                if c.retire {
                    // Retiré dans la console : le jeton ne vaut plus rien.
                    self.delier(prevenir: false)
                    self.erreur = "Ce Mac a été retiré de l’entreprise. Reconnectez-vous pour le relier à nouveau."
                    return
                }
                self.serverReachable = true
                self.suspendu = c.protectionSuspendue
                if c.disjoncteurOuvert && !self.breaker { self.tripBreaker() }
                self.breaker = c.disjoncteurOuvert
                for commande in c.commandes { self.appliquer(commande) }
            }
        }
    }

    private func appliquer(_ commande: [String: Any]) {
        guard let id = commande["id"] as? String, let type = commande["type"] as? String else { return }
        let parametres = commande["parametres"] as? [String: Any] ?? [:]
        var etat = "appliquee"
        var resultat = ""
        switch type {
        case "couper_tout":
            tripBreaker()
            resultat = "programmes d’IA arrêtés"
        case "retablir":
            resultat = "rien à faire sur le poste"
        case "arreter_programme", "retirer_ia":
            let cle = parametres["ia_cle"] as? String
            // « claude-code » côté service = toutes les sessions Claude Code de ce Mac.
            let cibles = result?.items.filter { $0.id == cle || (cle == "claude-code" && $0.id.hasPrefix("claude-code:")) } ?? []
            if let f = cibles.first {
                for c in cibles { stop(c, confirmer: false) }  // ordre du dirigeant : pas de boîte de dialogue sur le Mac du salarié
                resultat = cibles.count > 1 ? "\(cibles.count) sessions de Claude Code arrêtées" : "\(f.name) arrêté"
                if type == "retirer_ia" { resultat += " (à désinstaller à la main si besoin)" }
            } else {
                etat = "echec"
                resultat = "IA introuvable sur le poste"
            }
        case "corriger":
            let cle = parametres["ia_cle"] as? String ?? ""
            let r = Correction.appliquer(iaCle: cle)
            etat = r.reussie ? "appliquee" : "echec"
            resultat = r.message
            // Arrêter le programme corrigé : il repart avec le bon réglage quand l'utilisateur le rouvre.
            if r.reussie, let f = result?.items.first(where: { $0.id == cle }) { stop(f, confirmer: false) }
        default:
            etat = "echec"
            resultat = "commande « \(type) » pas encore gérée par l’app Mac"
        }
        let cfg = config
        let donnees: [String: Any] = ["commande_id": id, "etat": etat, "resultat": resultat]
        Task.detached(priority: .utility) { Service.evenements([(type: "commande.resultat", donnees: donnees)], config: cfg) }
    }

    /// Disjoncteur : arrête tous les programmes d'IA du poste.
    private func tripBreaker() {
        let pids = result?.items.flatMap(\.pids) ?? []
        for pid in Set(pids) where pid != getpid() { kill(pid, SIGTERM) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.refresh() }
    }

    /// `confirmer` : vrai pour un clic local (arrêter peut faire perdre un travail non enregistré),
    /// faux pour un ordre du dirigeant venu de la console (rien ne doit bloquer en attendant un clic).
    func stop(_ f: Finding, confirmer: Bool = true) {
        if confirmer {
            let alert = NSAlert()
            alert.messageText = "Arrêter « \(f.name) » ?"
            alert.informativeText = "Le programme se ferme tout de suite. Le travail non enregistré peut être perdu. Les autres sessions et applications ne sont pas touchées."
            alert.addButton(withTitle: "Arrêter")
            alert.addButton(withTitle: "Annuler")
            alert.buttons.first?.hasDestructiveAction = true
            NSApp.activate(ignoringOtherApps: true)
            guard alert.runModal() == .alertFirstButtonReturn else { return }
        }
        for pid in f.pids where pid != getpid() { kill(pid, SIGTERM) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.refresh() }
    }

    func validate(_ f: Finding) {
        Validated.add(f.id)
        refresh()
    }

    /// Quitter l'app : le dirigeant est prévenu (« Aether arrêté » dans la console et sur son téléphone).
    func quitter() {
        let cfg = config
        if cfg.relie {
            Service.evenements([(type: "agent.arret", donnees: ["raison": "arret_utilisateur"])], config: cfg)
        }
        NSApp.terminate(nil)
    }

    // MARK: Liens

    func openConsole() { ouvrirPage("") }
    func creerUnCompte() { ouvrirPage("/inscription") }

    private func ouvrirPage(_ chemin: String) {
        guard let base = config.base, let url = URL(string: base.absoluteString + chemin) else { return }
        NSWorkspace.shared.open(url)
    }
}
