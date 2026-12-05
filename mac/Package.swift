// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "Aether",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "AetherBar", targets: ["AetherBar"]),
        .executable(name: "aether-hook", targets: ["aether-hook"]),
    ],
    targets: [
        .target(name: "AetherCore"),
        .executableTarget(name: "AetherBar", dependencies: ["AetherCore"]),
        .executableTarget(name: "aether-hook", dependencies: ["AetherCore"]),
    ]
)
