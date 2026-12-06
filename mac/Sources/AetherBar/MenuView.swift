import AetherCore
import AppKit
import SwiftUI

struct MenuView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            if model.aDeplacer {
                // App téléchargée lancée depuis Téléchargements : elle ne peut ni démarrer seule ni se mettre à jour.
                Text("Pour finir l’installation : quittez Aether, glissez-le dans le dossier Applications, puis rouvrez-le.")
                    .font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.nuit)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(red: 1, green: 0.89, blue: 0.89))
            }
            if !model.relie {
                RelierView()
            } else if let f = model.selected {
                DetailView(finding: f)
            } else {
                if !model.demandes.isEmpty { DemandesView() }
                tabs
                Group {
                    switch model.tab {
                    case .ai: aiList
                    case .flows: flowList
                    }
                }
                .frame(maxHeight: 440)
            }
            footer
        }
        .frame(width: 410)
        .background(Color.white)
        .foregroundStyle(Palette.nuit)
        .environment(\.colorScheme, .light)
    }

    // MARK: En-tête

    private var header: some View {
        HStack(spacing: 10) {
            LogoView(size: 30)
            VStack(alignment: .leading, spacing: 1) {
                Text("Aether").font(.system(size: 16, weight: .bold, design: .rounded))
                Text(model.config.organisation.map { "\($0) · \(model.result?.host ?? "")" } ?? model.result?.host ?? "Analyse en cours…")
                    .font(.system(size: 12)).foregroundStyle(Palette.ardoise).lineLimit(1)
            }
            Spacer()
            if model.breaker {
                chip("Disjoncteur ouvert", bg: Palette.corail)
            } else if model.suspendu {
                chip("Suspendu par le dirigeant", bg: Palette.corailPale)
            } else if model.riskCount > 0 {
                chip("\(model.riskCount) point\(model.riskCount > 1 ? "s" : "") à regarder", bg: Palette.corailPale)
            } else if model.result != nil {
                chip("Rien d’urgent", bg: Palette.lilasPale, icon: "checkmark")
            }
        }
        .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 12)
    }

    private func chip(_ text: String, bg: Color, icon: String = "exclamationmark.triangle.fill") -> some View {
        HStack(spacing: 5) {
            Image(systemName: icon).font(.system(size: 10, weight: .bold))
            Text(text).font(.system(size: 12, weight: .semibold))
        }
        .padding(.horizontal, 10).padding(.vertical, 5)
        .background(Capsule().fill(bg))
        .foregroundStyle(Palette.nuit)
    }

    // MARK: Onglets

    private var tabs: some View {
        HStack(spacing: 4) {
            tabButton("IA du poste · \(model.result?.items.count ?? 0)", .ai)
            tabButton("Échanges · \(model.result?.flows.count ?? 0)", .flows)
        }
        .padding(4)
        .background(RoundedRectangle(cornerRadius: 9).fill(Palette.fond))
        .padding(.horizontal, 16).padding(.bottom, 6)
    }

    private func tabButton(_ title: String, _ tab: AppModel.Tab) -> some View {
        let on = model.tab == tab
        return Button { model.tab = tab } label: {
            Text(title).font(.system(size: 12.5, weight: .semibold))
                .frame(maxWidth: .infinity).frame(height: 28)
                .foregroundStyle(on ? .white : Palette.ardoise)
                .background(RoundedRectangle(cornerRadius: 6).fill(on ? Palette.violet : .clear))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    // MARK: Liste des IA

    private var aiList: some View {
        ScrollView {
            VStack(spacing: 2) {
                if let items = model.result?.items {
                    if items.isEmpty {
                        Text("Aucune IA trouvée sur ce poste.").font(.system(size: 13)).foregroundStyle(Palette.ardoise).padding(20)
                    }
                    ForEach(items) { item in
                        Button { model.selectedID = item.id } label: { row(item) }.buttonStyle(.plain)
                    }
                } else {
                    ProgressView().padding(30)
                }
            }
            .padding(.horizontal, 8).padding(.vertical, 4)
        }
    }

    private func row(_ item: Finding) -> some View {
        HStack(spacing: 11) {
            Text(initials(item.name))
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .foregroundStyle(Color(hex: 0xF4F2FA))
                .frame(width: 34, height: 34)
                .background(RoundedRectangle(cornerRadius: 8).fill(Palette.indigo))
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name).font(.system(size: 13.5, weight: .semibold)).lineLimit(1)
                Text(item.summary).font(.system(size: 11.5)).foregroundStyle(Palette.ardoise).lineLimit(1)
            }
            Spacer(minLength: 6)
            StatusChip(risk: item.risk, label: item.label)
        }
        .padding(9)
        .background(RoundedRectangle(cornerRadius: 9).fill(Color.white))
        .contentShape(Rectangle())
    }

    private func initials(_ name: String) -> String {
        let cleaned = name.replacingOccurrences(of: "Programme « ", with: "").replacingOccurrences(of: "Extension « ", with: "")
        let words = cleaned.split(whereSeparator: { !$0.isLetter && !$0.isNumber })
        if words.count >= 2, let a = words[0].first, let b = words[1].first { return "\(a)\(b)".uppercased() }
        return String(cleaned.prefix(2))
    }

    // MARK: Échanges

    private var flowList: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                let flows = model.result?.flows ?? []
                if flows.isEmpty {
                    Text("Aucun programme ne parle à un fournisseur d’IA en ce moment.")
                        .font(.system(size: 13)).foregroundStyle(Palette.ardoise).padding(.vertical, 16)
                }
                ForEach(Array(flows.enumerated()), id: \.offset) { _, f in
                    HStack(alignment: .top, spacing: 8) {
                        Text(f.program).font(.system(size: 13, weight: .semibold)).frame(width: 118, alignment: .leading).lineLimit(2)
                        Image(systemName: "arrow.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.iris).padding(.top, 2)
                        VStack(alignment: .leading, spacing: 3) {
                            HStack {
                                Text(f.provider).font(.system(size: 13, weight: .semibold))
                                Spacer()
                                Text("Estimation").font(.system(size: 10.5, weight: .semibold))
                                    .padding(.horizontal, 7).padding(.vertical, 2)
                                    .foregroundStyle(Palette.violet)
                                    .overlay(Capsule().stroke(Palette.iris, lineWidth: 1))
                            }
                            Text("\(f.hostname) · \(f.remote)").font(.system(size: 11)).foregroundStyle(Palette.ardoise).lineLimit(1)
                        }
                    }
                    .padding(.vertical, 9)
                    Divider().overlay(Palette.trait)
                }
                Text("Aether voit à qui parle chaque programme, jamais le contenu. « Estimation » : seule l’adresse IP est connue. Les navigateurs sont exclus.")
                    .font(.system(size: 11)).foregroundStyle(Palette.ardoise).padding(.top, 10)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 16).padding(.vertical, 4)
        }
    }

    // MARK: Pied

    private var footer: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 14) {
                statusLine("Claude Code protégé", model.result?.hookInstalled == true ? "oui" : "non", ok: model.result?.hookInstalled == true)
                statusLine("Service", !model.relie ? "pas relié" : model.serverReachable == true ? "relié" : model.serverReachable == false ? "injoignable" : "…", ok: model.relie && model.serverReachable == true)
            }
            HStack(spacing: 8) {
                Button(model.scanning ? "Analyse…" : "Analyser") { model.refresh() }
                    .buttonStyle(OutlineButtonStyle()).disabled(model.scanning)
                Button("Ouvrir la console") { model.openConsole() }
                    .buttonStyle(PrimaryButtonStyle())
                Spacer()
                if model.relie {
                    Button("Délier") { model.delier() }
                        .buttonStyle(.plain).font(.system(size: 12)).foregroundStyle(Palette.ardoise)
                        .help("Ce Mac ne sera plus relié à l’entreprise : les actions des IA seront refusées jusqu’à une nouvelle connexion.")
                }
                Button("Quitter") { model.quitter() }
                    .buttonStyle(.plain).font(.system(size: 12)).foregroundStyle(Palette.ardoise)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 12)
        .background(Color(hex: 0xFAFAFC))
        .overlay(Rectangle().fill(Palette.trait).frame(height: 1), alignment: .top)
    }

    private func statusLine(_ label: String, _ value: String, ok: Bool) -> some View {
        HStack(spacing: 5) {
            Circle().fill(ok ? Palette.violet : Palette.corail).frame(width: 6, height: 6)
            Text("\(label) : ").font(.system(size: 11.5, weight: .semibold)) + Text(value).font(.system(size: 11.5))
        }
        .foregroundStyle(Palette.ardoise)
    }
}

struct DetailView: View {
    @EnvironmentObject var model: AppModel
    let finding: Finding

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Button { model.selectedID = nil } label: {
                    Label("Toutes les IA", systemImage: "chevron.left").font(.system(size: 12.5, weight: .semibold))
                }
                .buttonStyle(.plain).foregroundStyle(Palette.violet)

                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(finding.name).font(.system(size: 20, weight: .bold, design: .rounded))
                            .fixedSize(horizontal: false, vertical: true)
                        Text(finding.summary).font(.system(size: 12)).foregroundStyle(Palette.ardoise)
                    }
                    Spacer()
                    StatusChip(risk: finding.risk, label: finding.label)
                }

                if !finding.why.isEmpty {
                    VStack(alignment: .leading, spacing: 5) {
                        Text("POURQUOI").font(.system(size: 10.5, weight: .bold)).tracking(0.8).foregroundStyle(Palette.ardoise)
                        Text(finding.why).font(.system(size: 13)).fixedSize(horizontal: false, vertical: true)
                        if let fix = finding.fix {
                            (Text("Correction proposée : ").bold() + Text(fix))
                                .font(.system(size: 12.5)).foregroundStyle(Palette.ardoise)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 9).fill(finding.risk == "risk" ? Color(hex: 0xFFF1F1) : Palette.fond))
                }

                VStack(alignment: .leading, spacing: 7) {
                    Text("INDICES DÉTECTÉS · \(finding.indices.count) SUR 6").font(.system(size: 10.5, weight: .bold)).tracking(0.8).foregroundStyle(Palette.ardoise)
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 2), spacing: 6) {
                        ForEach(1...6, id: \.self) { n in
                            let on = finding.indices.contains(n)
                            HStack(spacing: 6) {
                                Text(on ? "✓" : "–").font(.system(size: 11, weight: .bold)).frame(width: 12)
                                Text(IndexLabel.all[n] ?? "").font(.system(size: 11.5)).lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 8).frame(height: 28)
                            .foregroundStyle(on ? Palette.indigo : Color(hex: 0x6B6B80))
                            .background(RoundedRectangle(cornerRadius: 6).fill(on ? Palette.lilasPale : Color(hex: 0xF7F7FA)))
                        }
                    }
                }

                if !finding.details.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("CE QU’AETHER A VU").font(.system(size: 10.5, weight: .bold)).tracking(0.8).foregroundStyle(Palette.ardoise)
                        ForEach(finding.details.prefix(8), id: \.self) { d in
                            Text("· " + d).font(.system(size: 11.5)).foregroundStyle(Palette.ardoise)
                                .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                        }
                    }
                }

                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "shield").foregroundStyle(Palette.violet)
                    (Text("Contrôle possible : ").bold() + Text(finding.control))
                        .font(.system(size: 12.5)).fixedSize(horizontal: false, vertical: true)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(RoundedRectangle(cornerRadius: 9).stroke(Palette.trait))

                HStack(spacing: 8) {
                    Spacer()
                    if !finding.pids.isEmpty {
                        Button("Arrêter le programme") { model.stop(finding) }.buttonStyle(OutlineButtonStyle())
                    }
                    if finding.risk != "ok" {
                        Button("Marquer comme validée") { model.validate(finding); model.selectedID = nil }.buttonStyle(PrimaryButtonStyle())
                    }
                }
            }
            .padding(16)
        }
        .frame(maxHeight: 520)
    }
}

/// Relier ce Mac à une entreprise : avec le compte du dirigeant, ou avec le code d'une invitation.
struct RelierView: View {
    @EnvironmentObject var model: AppModel
    @State private var email = ""
    @State private var motDePasse = ""
    @State private var code = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Reliez ce Mac à votre entreprise").font(.system(size: 15, weight: .bold, design: .rounded))
            Text("Tant qu’il n’est pas relié, Aether refuse les actions des IA sur ce Mac.")
                .font(.system(size: 12)).foregroundStyle(Palette.ardoise).fixedSize(horizontal: false, vertical: true)

            VStack(alignment: .leading, spacing: 6) {
                Text("AVEC VOTRE COMPTE").font(.system(size: 10.5, weight: .bold)).tracking(0.8).foregroundStyle(Palette.ardoise)
                TextField("Email", text: $email).textFieldStyle(.roundedBorder).textContentType(.username)
                SecureField("Mot de passe", text: $motDePasse).textFieldStyle(.roundedBorder)
                    .onSubmit(connecter)
                HStack {
                    Button(model.enCours ? "Connexion…" : "Se connecter", action: connecter)
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(model.enCours || email.isEmpty || motDePasse.isEmpty)
                    Spacer()
                    Button("Créer un compte") { model.creerUnCompte() }
                        .buttonStyle(.plain).font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.violet)
                }
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("AVEC UN CODE D’INVITATION").font(.system(size: 10.5, weight: .bold)).tracking(0.8).foregroundStyle(Palette.ardoise)
                HStack {
                    TextField("MOREL-7K2QX9AB", text: $code).textFieldStyle(.roundedBorder)
                        .onSubmit(rejoindre)
                    Button("Rejoindre", action: rejoindre)
                        .buttonStyle(OutlineButtonStyle())
                        .disabled(model.enCours || code.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                Text("Le code est dans l’e-mail d’invitation, ou dans la console : Ordinateurs → « Installer Aether sur un Mac ».")
                    .font(.system(size: 11)).foregroundStyle(Palette.ardoise).fixedSize(horizontal: false, vertical: true)
            }

            if let e = model.erreur {
                Text(e).font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.corail)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(16)
        .onAppear { NSApp.activate(ignoringOtherApps: true) }
    }

    private func connecter() {
        guard !email.isEmpty, !motDePasse.isEmpty, !model.enCours else { return }
        model.seConnecter(email: email, motDePasse: motDePasse)
        motDePasse = ""
    }

    private func rejoindre() {
        guard !code.isEmpty, !model.enCours else { return }
        model.rejoindre(code: code)
    }
}
