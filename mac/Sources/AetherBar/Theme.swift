import AppKit
import SwiftUI

/// Charte Aether.
enum Palette {
    static let nuit = Color(hex: 0x0E0B1D)
    static let indigo = Color(hex: 0x2A1E4D)
    static let violet = Color(hex: 0x5A3B8C)
    static let iris = Color(hex: 0x8B7CC7)
    static let lilas = Color(hex: 0xC9C2E3)
    static let corail = Color(hex: 0xFF6B6B)
    static let ardoise = Color(hex: 0x3A3A52)
    static let fond = Color(hex: 0xF2F1F6)
    static let trait = Color(hex: 0xE4E1EE)
    static let corailPale = Color(hex: 0xFFE3E3)
    static let lilasPale = Color(hex: 0xECE9F5)
    static let selection = Color(hex: 0xF1EEF9)
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255,
                  opacity: 1)
    }
}

/// Le logo en orbites.
struct LogoView: View {
    var size: CGFloat = 30
    var body: some View {
        ZStack {
            Circle().stroke(Palette.lilas, lineWidth: size * 0.052).frame(width: size * 0.875, height: size * 0.875)
            Circle().stroke(Palette.iris, lineWidth: size * 0.052).frame(width: size * 0.5, height: size * 0.5)
            Circle().fill(Palette.iris).frame(width: size * 0.21, height: size * 0.21)
            Circle().fill(Palette.corail).frame(width: size * 0.17, height: size * 0.17).offset(x: size * 0.25)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

enum Logo {
    /// Icône « template » de la barre de menus (s'adapte au mode clair ou sombre).
    static func menuBarImage() -> NSImage {
        let size = NSSize(width: 18, height: 18)
        let image = NSImage(size: size, flipped: false) { rect in
            NSColor.black.setStroke()
            NSColor.black.setFill()
            let outer = NSBezierPath(ovalIn: rect.insetBy(dx: 1.2, dy: 1.2)); outer.lineWidth = 1.4; outer.stroke()
            let mid = NSBezierPath(ovalIn: rect.insetBy(dx: 4.6, dy: 4.6)); mid.lineWidth = 1.4; mid.stroke()
            NSBezierPath(ovalIn: rect.insetBy(dx: 7.4, dy: 7.4)).fill()
            NSBezierPath(ovalIn: NSRect(x: 11.6, y: 7.6, width: 2.8, height: 2.8)).fill()
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Aether"
        return image
    }
}

/// Pastille de statut : Validée, À valider, Risque…
struct StatusChip: View {
    let risk: String
    let label: String

    var body: some View {
        let (bg, fg, border, dot): (Color, Color, Color, Color) = {
            switch risk {
            case "ok": return (Palette.lilasPale, Palette.indigo, Palette.lilasPale, Palette.violet)
            case "risk", "bloque": return (Palette.corailPale, Palette.nuit, Palette.corailPale, Palette.corail)
            default: return (.white, Palette.violet, Palette.iris, Palette.iris)
            }
        }()
        HStack(spacing: 5) {
            Circle().fill(dot).frame(width: 6, height: 6)
            Text(label).font(.system(size: 11.5, weight: .semibold))
        }
        .padding(.horizontal, 9).padding(.vertical, 4)
        .foregroundStyle(fg)
        .background(Capsule().fill(bg))
        .overlay(Capsule().stroke(border, lineWidth: 1.5))
        .fixedSize()
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    var color: Color = Palette.violet
    var text: Color = .white
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(text)
            .padding(.horizontal, 14).frame(height: 32)
            .background(RoundedRectangle(cornerRadius: 8).fill(color.opacity(configuration.isPressed ? 0.85 : 1)))
    }
}

struct OutlineButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Palette.nuit)
            .padding(.horizontal, 14).frame(height: 32)
            .background(RoundedRectangle(cornerRadius: 8).fill(configuration.isPressed ? Palette.fond : .white))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Palette.nuit, lineWidth: 1.5))
    }
}
