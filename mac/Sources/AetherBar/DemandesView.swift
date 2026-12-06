import AetherCore
import SwiftUI

/// Panneau salarié : les actions de ce Mac retenues par Aether (issue #25).
/// Le salarié voit ce que son IA voulait faire et qui décide. Il peut ajouter un mot ; il ne décide jamais.
struct DemandesView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(model.demandes) { DemandeCarte(demande: $0) }
        }
        .padding(.horizontal, 16).padding(.bottom, 10)
    }
}

struct DemandeCarte: View {
    @EnvironmentObject var model: AppModel
    let demande: Demande
    @State private var mot = ""
    @State private var envoye = false

    private let suggestions = ["C’est le client qui l’a demandé", "C’est urgent", "Je ne sais pas d’où ça vient"]

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 8) {
                Circle().fill(couleur).frame(width: 9, height: 9)
                Text(titre).font(.system(size: 12.5, weight: .bold))
            }
            Text(demande.quoi).font(.system(size: 13)).fixedSize(horizontal: false, vertical: true)
            Text(detail).font(.system(size: 12)).foregroundStyle(Palette.ardoise).fixedSize(horizontal: false, vertical: true)

            if demande.enAttente && (demande.mot ?? "").isEmpty && !envoye {
                Text("AJOUTER UN MOT POUR \(demande.aQui.uppercased())").font(.system(size: 10.5, weight: .bold)).tracking(0.8).foregroundStyle(Palette.ardoise)
                FlowSuggestions(suggestions: suggestions) { choisi in mot = choisi }
                HStack(spacing: 6) {
                    TextField("Votre mot (280 caractères au plus)", text: $mot)
                        .textFieldStyle(.roundedBorder).font(.system(size: 12.5))
                        .onSubmit(envoyer)
                    Button("Envoyer", action: envoyer).buttonStyle(PrimaryButtonStyle())
                        .disabled(mot.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            } else if let m = demande.mot, !m.isEmpty {
                Text("Votre mot : « \(m) »").font(.system(size: 12)).foregroundStyle(Palette.ardoise)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(fond))
    }

    private func envoyer() {
        let texte = mot.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !texte.isEmpty else { return }
        model.ajouterMot(texte, a: demande)
        envoye = true
    }

    private var titre: String {
        switch demande.resultat {
        case "autorisee": return "\(demande.aQui) a autorisé l’envoi"
        case "refusee": return "\(demande.aQui) a refusé l’envoi"
        case "expiree": return "Envoi annulé, sans réponse"
        default: return "Action en attente de \(demande.aQui)"
        }
    }

    private var detail: String {
        switch demande.resultat {
        case "autorisee": return "Relancez la même demande : cette fois, elle passera."
        case "refusee": return "Le fichier n’est pas parti. S’il doit vraiment être envoyé, faites-le vous-même depuis votre messagerie, sans passer par l’IA."
        case "expiree": return "Personne n’a répondu à temps. Par prudence, rien n’est parti."
        default:
            if let fin = demande.expire {
                let min = max(0, Int(fin.timeIntervalSinceNow / 60))
                return "Vous pouvez continuer à travailler. Sans réponse dans \(min) minute\(min > 1 ? "s" : ""), l’envoi est annulé."
            }
            return "Vous pouvez continuer à travailler."
        }
    }

    private var couleur: Color {
        switch demande.resultat {
        case "autorisee": return Palette.violet
        case "refusee", "expiree": return Palette.corail
        default: return Palette.iris
        }
    }

    private var fond: Color { demande.resultat == "refusee" || demande.resultat == "expiree" ? Color(hex: 0xFFF1F1) : Palette.fond }
}

/// Suggestions de mots, sur plusieurs lignes si besoin.
struct FlowSuggestions: View {
    let suggestions: [String]
    let choisir: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            ForEach(suggestions, id: \.self) { s in
                Button { choisir(s) } label: {
                    Text(s).font(.system(size: 11.5, weight: .semibold))
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .overlay(Capsule().stroke(Palette.iris, lineWidth: 1.2))
                        .foregroundStyle(Palette.violet)
                }
                .buttonStyle(.plain)
            }
        }
    }
}
