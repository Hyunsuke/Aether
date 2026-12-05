// swift-tools-version:5.9
import PackageDescription

// Propriétaire : Léo. La cible AetherScan appartient à Victor (#28) : il écrit dans
// mac/Sources/AetherScan/ sans jamais modifier ce fichier.
// La bibliothèque AetherCore est publiée pour les adaptateurs de Victor (adapters/, #19 et #29),
// qui la réutilisent telle quelle.

let package = Package(
    name: "Aether",
    platforms: [.macOS(.v13)],
    products: [
        .library(name: "AetherCore", targets: ["AetherCore"]),
        .executable(name: "AetherBar", targets: ["AetherBar"]),
        .executable(name: "aether-hook", targets: ["aether-hook"]),
        .executable(name: "aether-scan", targets: ["AetherScan"]),
    ],
    targets: [
        .target(name: "AetherCore"),
        .executableTarget(name: "AetherBar", dependencies: ["AetherCore"]),
        .executableTarget(name: "aether-hook", dependencies: ["AetherCore"]),
        .executableTarget(name: "AetherScan", dependencies: ["AetherCore"]),
    ]
)
