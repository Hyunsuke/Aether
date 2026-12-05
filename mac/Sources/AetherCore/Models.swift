import Foundation

/// Une IA trouvée sur le poste.
public struct Finding: Codable, Identifiable, Hashable {
    public var id: String
    public var name: String
    public var vendor: String
    public var summary: String
    /// Indices qui l'ont repérée : 1 application, 2 programme, 3 réseau, 4 modèles, 5 configuration d'agent, 6 extension.
    public var indices: [Int]
    /// "ok", "pending" (à valider) ou "risk".
    public var risk: String
    public var label: String
    public var why: String
    public var fix: String?
    public var control: String
    public var details: [String]
    public var pids: [Int32]
}

/// Un programme qui parle à un fournisseur d'IA.
public struct Flow: Codable, Hashable {
    public var program: String
    public var pid: Int32
    public var provider: String
    public var remote: String
    public var hostname: String
    public var method: String
}

public struct ScanResult: Codable {
    public var host: String
    public var user: String
    public var scannedAt: String
    public var items: [Finding]
    public var flows: [Flow]
    public var hookInstalled: Bool
}

public enum IndexLabel {
    public static let all: [Int: String] = [
        1: "Application installée",
        2: "Programme en cours",
        3: "Connexion réseau",
        4: "Modèles sur le disque",
        5: "Configuration d’agent",
        6: "Extension navigateur",
    ]
}

/// IA validées par l'utilisateur depuis l'application (~/.aether/validated.json).
public enum Validated {
    static var url: URL { AetherConfig.directory.appendingPathComponent("validated.json") }

    public static func load() -> Set<String> {
        guard let data = try? Data(contentsOf: url),
              let ids = try? JSONDecoder().decode([String].self, from: data) else { return [] }
        return Set(ids)
    }

    public static func add(_ id: String) {
        var ids = load()
        ids.insert(id)
        try? FileManager.default.createDirectory(at: AetherConfig.directory, withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(ids.sorted()) { try? data.write(to: url) }
    }
}
