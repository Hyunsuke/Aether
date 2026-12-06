// Dessine l'icône de l'app Mac (mac/Resources/AppIcon.icns) à partir du logo (ui/logo.svg) :
// les orbites et le point corail sur un carré arrondi sombre, à la façon des icônes macOS.
//
//   swift scripts/icone-mac.swift
//
// Le fichier .icns est versionné : ne relancer que si le logo change.
import AppKit

let racine = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let sortie = racine.appendingPathComponent("mac/Resources/AppIcon.icns")

func couleur(_ hex: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
}

/// Une icône de `taille` pixels, dessinée à cette taille (nette même en 16 × 16).
func png(_ taille: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: taille, pixelsHigh: taille, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                               bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let t = CGFloat(taille)

    // Grille des icônes macOS : un carré arrondi de 824/1024, centré.
    let cote = t * 824 / 1024
    let carre = NSRect(x: (t - cote) / 2, y: (t - cote) / 2, width: cote, height: cote)
    let forme = NSBezierPath(roundedRect: carre, xRadius: cote * 0.225, yRadius: cote * 0.225)
    NSGradient(starting: couleur(0x2A2250), ending: couleur(0x0E0B1D))!.draw(in: forme, angle: -90)

    // Le logo (viewBox 48 × 48), sur 70 % du carré.
    let echelle = cote * 0.70 / 48
    let origine = NSPoint(x: t / 2 - 24 * echelle, y: t / 2 - 24 * echelle)
    func cercle(_ cx: CGFloat, _ cy: CGFloat, _ r: CGFloat) -> NSBezierPath {
        NSBezierPath(ovalIn: NSRect(x: origine.x + (cx - r) * echelle, y: origine.y + (48 - cy - r) * echelle,
                                    width: 2 * r * echelle, height: 2 * r * echelle))
    }
    let epaisseur = max(1, 2.5 * echelle)
    couleur(0xC9C2E3).setStroke(); let ext = cercle(24, 24, 21); ext.lineWidth = epaisseur; ext.stroke()
    couleur(0x8B7CC7).setStroke(); let mil = cercle(24, 24, 12); mil.lineWidth = epaisseur; mil.stroke()
    couleur(0x8B7CC7).setFill(); cercle(24, 24, 5).fill()
    couleur(0xFF6B6B).setFill(); cercle(36, 24, 4).fill()

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

let jeu = FileManager.default.temporaryDirectory.appendingPathComponent("AppIcon-\(UUID().uuidString).iconset")
try FileManager.default.createDirectory(at: jeu, withIntermediateDirectories: true)
for base in [16, 32, 128, 256, 512] {
    try png(base).write(to: jeu.appendingPathComponent("icon_\(base)x\(base).png"))
    try png(base * 2).write(to: jeu.appendingPathComponent("icon_\(base)x\(base)@2x.png"))
}
try FileManager.default.createDirectory(at: sortie.deletingLastPathComponent(), withIntermediateDirectories: true)
let iconutil = Process()
iconutil.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
iconutil.arguments = ["-c", "icns", jeu.path, "-o", sortie.path]
try iconutil.run()
iconutil.waitUntilExit()
try? FileManager.default.removeItem(at: jeu)
guard iconutil.terminationStatus == 0 else { fatalError("iconutil a échoué") }
print("✓ \(sortie.path)")
