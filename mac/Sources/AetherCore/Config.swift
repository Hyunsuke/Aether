import Foundation

/// Configuration partagée avec le serveur : ~/.aether/config.json (écrite par le serveur au premier lancement).
public struct AetherConfig: Codable {
    public var token: String
    public var serverURL: String

    public static var directory: URL {
        if let custom = ProcessInfo.processInfo.environment["AETHER_HOME"] {
            return URL(fileURLWithPath: custom)
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".aether")
    }

    public static func load() -> AetherConfig? {
        let url = directory.appendingPathComponent("config.json")
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(AetherConfig.self, from: data)
    }
}

/// Petit client HTTP synchrone (le hook et l'application n'ont besoin de rien de plus).
public enum HTTP {
    public struct Failure: Error, CustomStringConvertible {
        public let description: String
    }

    public static func request(
        _ method: String, _ url: URL, token: String, body: Data? = nil, timeout: TimeInterval
    ) -> Result<(Int, Data), Failure> {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        req.setValue(token, forHTTPHeaderField: "x-aether-token")
        req.httpBody = body

        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = timeout
        config.timeoutIntervalForResource = timeout
        config.connectionProxyDictionary = [:]  // le serveur est local : jamais de proxy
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
