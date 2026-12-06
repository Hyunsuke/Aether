import Foundation

/// Configuration du poste : ~/.aether/config.json.
/// `serverURL` : l'adresse du service Aether (écrite par install.sh, sinon celle par défaut).
/// `token` : le jeton du poste, reçu quand le Mac est relié à une entreprise (connexion ou code).
/// Sans jeton, le Mac n'est relié à rien.
public struct AetherConfig: Codable {
    public var serverURL: String
    public var token: String?
    /// Nom de l'entreprise, pour l'affichage.
    public var organisation: String?
    /// Retiré de l'entreprise depuis la console (le Mac, ou la personne partie de l'équipe) :
    /// Aether ne contrôle plus les IA de ce Mac, le hook laisse tout passer jusqu'à une nouvelle connexion.
    public var libere: Bool?

    public init(serverURL: String, token: String? = nil, organisation: String? = nil, libere: Bool? = nil) {
        self.serverURL = serverURL
        self.token = token
        self.organisation = organisation
        self.libere = libere
    }

    /// Le service par défaut : AETHER_SERVEUR, sinon celui inscrit dans l'app à la release, sinon aether.hyunsuke.fr.
    public static var serveurParDefaut: String {
        if let s = ProcessInfo.processInfo.environment["AETHER_SERVEUR"], !s.isEmpty { return s }
        if let s = Bundle.main.object(forInfoDictionaryKey: "AetherServeur") as? String, !s.isEmpty { return s }
        return "https://aether.hyunsuke.fr"
    }

    public static var directory: URL {
        if let custom = ProcessInfo.processInfo.environment["AETHER_HOME"] {
            return URL(fileURLWithPath: custom)
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".aether")
    }

    static var fichier: URL { directory.appendingPathComponent("config.json") }

    public static func load() -> AetherConfig? {
        guard let data = try? Data(contentsOf: fichier) else { return nil }
        return try? JSONDecoder().decode(AetherConfig.self, from: data)
    }

    /// La configuration, ou une configuration vide vers le service par défaut.
    public static func loadOuDefaut() -> AetherConfig {
        load() ?? AetherConfig(serverURL: serveurParDefaut)
    }

    /// Le poste est relié à une entreprise.
    public var relie: Bool { !(token ?? "").isEmpty }

    /// Libéré par l'entreprise et pas relié depuis : Aether n'intervient plus.
    public var estLibere: Bool { !relie && libere == true }

    public var base: URL? { URL(string: serverURL.hasSuffix("/") ? String(serverURL.dropLast()) : serverURL) }

    /// Écrit la configuration, lisible par l'utilisateur seul (le jeton du poste est un secret).
    public func save() throws {
        try FileManager.default.createDirectory(at: Self.directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try encoder.encode(self).write(to: Self.fichier, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: Self.fichier.path)
    }
}

/// Petit client HTTP synchrone (le hook et l'application n'ont besoin de rien de plus).
public enum HTTP {
    public struct Failure: Error, CustomStringConvertible {
        public let description: String
    }

    public static func request(
        _ method: String, _ url: URL, token: String?, body: Data? = nil, timeout: TimeInterval
    ) -> Result<(Int, Data), Failure> {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "accept")
        if body != nil { req.setValue("application/json", forHTTPHeaderField: "content-type") }
        if let token, !token.isEmpty { req.setValue("Bearer \(token)", forHTTPHeaderField: "authorization") }
        req.httpBody = body

        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = timeout
        config.timeoutIntervalForResource = timeout
        let session = URLSession(configuration: config)
        defer { session.finishTasksAndInvalidate() }

        let sem = DispatchSemaphore(value: 0)
        var result: Result<(Int, Data), Failure> = .failure(Failure(description: "pas de réponse"))
        session.dataTask(with: req) { data, response, error in
            if let error {
                result = .failure(Failure(description: error.localizedDescription))
            } else if let http = response as? HTTPURLResponse {
                result = .success((http.statusCode, data ?? Data()))
            }
            sem.signal()
        }.resume()
        if sem.wait(timeout: .now() + timeout + 2) == .timedOut {
            return .failure(Failure(description: "délai dépassé"))
        }
        return result
    }
}
