// AetherScan · application du scan gratuit (propriétaire : Victor, issue #28).
// Point de départ posé en phase 0 : la cible est déclarée dans mac/Package.swift et compile.
// Elle réutilise le scanner d'AetherCore sans le modifier.

import AetherCore
import Foundation

let result = Scanner().scan()
print("Aether · scan gratuit (version de départ)")
print("\(result.items.count) IA trouvées sur \(result.host).")
for item in result.items {
    print("· \(item.name) — \(item.label)")
}
