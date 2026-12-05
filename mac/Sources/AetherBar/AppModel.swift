import AetherCore
import AppKit
import Foundation

@MainActor
final class AppModel: ObservableObject {
    @Published var result: ScanResult?
    @Published var scanning = false
    @Published var serverReachable: Bool?
    @Published var breaker = false
    @Published var selectedID: String?
    @Published var tab: Tab = .ai

    enum Tab { case ai, flows }

    private var scanTimer: Timer?
    private var commandTimer: Timer?

    init() {
        refresh()
        scanTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refresh() }
        }
        commandTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.pollCommands() }
        }
    }

    var selected: Finding? { result?.items.first { $0.id == selectedID } }
    var riskCount: Int { result?.items.filter { $0.risk == "risk" }.count ?? 0 }

    func refresh() {
        guard !scanning else { return }
        scanning = true
        Task.detached(priority: .utility) {
            let r = Scanner().scan()
            let posted = AppModel.post(r)
            await MainActor.run {
                self.result = r
                self.scanning = false
                self.serverReachable = posted
            }
        }
    }

    nonisolated static func post(_ r: ScanResult) -> Bool {
        guard let cfg = AetherConfig.load(), let base = URL(string: cfg.serverURL),
              let body = try? JSONEncoder().encode(r) else { return false }
        if case .success(let (code, _)) = HTTP.request("POST", base.appendingPathComponent("api/inventory"), token: cfg.token, body: body, timeout: 5) {
            return code == 200
        }
        return false
    }

    func pollCommands() {
        Task.detached(priority: .utility) {
            guard let cfg = AetherConfig.load(), let base = URL(string: cfg.serverURL) else { return }
            guard case .success(let (code, data)) = HTTP.request("GET", base.appendingPathComponent("api/commands"), token: cfg.token, timeout: 3),
                  code == 200,
                  let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
                await MainActor.run { self.serverReachable = false }
                return
            }
            let open = obj["breaker"] as? Bool ?? false
            await MainActor.run {
                self.serverReachable = true
                if open && !self.breaker { self.tripBreaker() }
                self.breaker = open
            }
        }
    }

    /// Disjoncteur : arrête tous les programmes d'IA du poste.
    private func tripBreaker() {
        let pids = result?.items.flatMap(\.pids) ?? []
        for pid in Set(pids) where pid != getpid() { kill(pid, SIGTERM) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.refresh() }
    }

    func stop(_ f: Finding) {
        for pid in f.pids where pid != getpid() { kill(pid, SIGTERM) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.refresh() }
    }

    func validate(_ f: Finding) {
        Validated.add(f.id)
        refresh()
    }

    func openConsole() {
        guard let cfg = AetherConfig.load(),
              let url = URL(string: "\(cfg.serverURL.replacingOccurrences(of: "127.0.0.1", with: "localhost"))/console?k=\(cfg.token)") else { return }
        NSWorkspace.shared.open(url)
    }
}
