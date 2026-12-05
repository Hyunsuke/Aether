import Darwin
import Foundation

/// Découverte des IA du poste à partir de six indices croisés.
/// Aucune autorisation système spéciale : on lit des dossiers, la liste des processus
/// de l'utilisateur et ses connexions réseau. Jamais l'historique de navigation,
/// jamais le contenu des échanges ni des prompts.
public final class Scanner {
    private let fm = FileManager.default
    private let home = FileManager.default.homeDirectoryForCurrentUser

    public init() {}

    // MARK: - Catalogue des IA connues

    struct Known {
        let id: String
        let name: String
        let vendor: String
        let kind: String
        let apps: [String]
        let procs: [String]
    }

    static let catalog: [Known] = [
        Known(id: "chatgpt", name: "ChatGPT", vendor: "OpenAI", kind: "Application", apps: ["ChatGPT.app"], procs: ["ChatGPT"]),
        Known(id: "claude-desktop", name: "Claude (application)", vendor: "Anthropic", kind: "Application", apps: ["Claude.app"], procs: ["Claude"]),
        Known(id: "claude-code", name: "Claude Code", vendor: "Anthropic", kind: "Agent en ligne de commande", apps: [], procs: ["claude"]),
        Known(id: "codex", name: "Codex CLI", vendor: "OpenAI", kind: "Agent en ligne de commande", apps: ["Codex.app"], procs: ["codex"]),
        Known(id: "gemini-cli", name: "Gemini CLI", vendor: "Google", kind: "Agent en ligne de commande", apps: [], procs: ["gemini"]),
        Known(id: "aider", name: "Aider", vendor: "Open source", kind: "Agent en ligne de commande", apps: [], procs: ["aider"]),
        Known(id: "cursor", name: "Cursor", vendor: "Anysphere", kind: "Éditeur de code avec agent", apps: ["Cursor.app"], procs: ["Cursor", "cursor-agent"]),
        Known(id: "windsurf", name: "Windsurf", vendor: "Windsurf", kind: "Éditeur de code avec agent", apps: ["Windsurf.app"], procs: ["Windsurf"]),
        Known(id: "antigravity", name: "Antigravity", vendor: "Google", kind: "Éditeur de code avec agent", apps: ["Antigravity.app"], procs: ["Antigravity"]),
        Known(id: "copilot", name: "Microsoft Copilot", vendor: "Microsoft", kind: "Application", apps: ["Copilot.app", "Microsoft Copilot.app"], procs: ["Copilot"]),
        Known(id: "perplexity", name: "Perplexity", vendor: "Perplexity", kind: "Application", apps: ["Perplexity.app"], procs: ["Perplexity"]),
        Known(id: "grok", name: "Grok", vendor: "xAI", kind: "Application", apps: ["Grok.app"], procs: ["Grok"]),
        Known(id: "lechat", name: "Le Chat", vendor: "Mistral", kind: "Application", apps: ["Le Chat.app"], procs: ["Le Chat"]),
        Known(id: "ollama", name: "Ollama", vendor: "Modèles locaux", kind: "Serveur de modèles locaux", apps: ["Ollama.app"], procs: ["ollama", "Ollama"]),
        Known(id: "lmstudio", name: "LM Studio", vendor: "Modèles locaux", kind: "Application de modèles locaux", apps: ["LM Studio.app"], procs: ["LM Studio", "lms"]),
        Known(id: "jan", name: "Jan", vendor: "Modèles locaux", kind: "Application de modèles locaux", apps: ["Jan.app"], procs: ["Jan"]),
        Known(id: "gpt4all", name: "GPT4All", vendor: "Modèles locaux", kind: "Application de modèles locaux", apps: ["GPT4All.app"], procs: ["gpt4all", "GPT4All"]),
        Known(id: "msty", name: "Msty", vendor: "Modèles locaux", kind: "Application de modèles locaux", apps: ["Msty.app"], procs: ["Msty"]),
        Known(id: "llamacpp", name: "llama.cpp", vendor: "Modèles locaux", kind: "Serveur de modèles locaux", apps: [], procs: ["llama-server", "llama-cli"]),
    ]

    /// Fournisseurs d'IA et leurs adresses. Les hôtes partagés avec d'autres services
    /// (Google notamment) sont exclus : ils donneraient de faux positifs.
    static let providers: [(provider: String, hosts: [String])] = [
        ("OpenAI", ["api.openai.com", "chatgpt.com", "chat.openai.com", "ab.chatgpt.com"]),
        ("Anthropic", ["api.anthropic.com", "claude.ai", "statsig.anthropic.com"]),
        ("xAI", ["api.x.ai", "grok.com"]),
        ("Mistral", ["api.mistral.ai", "chat.mistral.ai"]),
        ("Perplexity", ["api.perplexity.ai", "www.perplexity.ai"]),
        ("DeepSeek", ["api.deepseek.com", "chat.deepseek.com"]),
        ("Groq", ["api.groq.com"]),
        ("OpenRouter", ["openrouter.ai"]),
        ("Cohere", ["api.cohere.com", "api.cohere.ai"]),
        ("GitHub Copilot", ["api.githubcopilot.com", "copilot-proxy.githubusercontent.com"]),
        ("Cursor", ["api2.cursor.sh", "api3.cursor.sh"]),
        ("Hugging Face", ["huggingface.co", "api-inference.huggingface.co"]),
    ]

    static let browserMarkers = ["Chrome", "Safari", "WebKit", "firefox", "Firefox", "Brave", "Microsoft Edge", "Arc", "Opera", "Vivaldi", "Orion"]
    static let interpreters = ["python", "python3", "node", "ruby", "bun", "deno", "perl", "java"]

    // MARK: - Accumulateur

    final class Builder {
        var id: String
        var name: String
        var vendor: String
        var kind: String
        var indices = Set<Int>()
        var details: [String] = []
        var pids = Set<Int32>()
        var risk: String?
        var label: String?
        var why: String?
        var fix: String?
        var control: String?
        var unknown = false
        var dossier: String?

        init(id: String, name: String, vendor: String, kind: String) {
            self.id = id; self.name = name; self.vendor = vendor; self.kind = kind
        }

        func note(_ s: String) { if !details.contains(s) { details.append(s) } }

        func flag(_ risk: String, _ label: String, why: String, fix: String? = nil) {
            // Le risque le plus grave l'emporte.
            let order = ["ok": 0, "pending": 1, "risk": 2]
            if let current = self.risk, order[current, default: 0] > order[risk, default: 0] { return }
            self.risk = risk; self.label = label; self.why = why; self.fix = fix
        }
    }

    private var builders: [String: Builder] = [:]
    private var claudePids: [Int32] = []
    private var sessionDirs: [Int32: String] = [:]
    private var orderOfDiscovery: [String] = []

    private func builder(_ known: Known) -> Builder {
        builder(id: known.id, name: known.name, vendor: known.vendor, kind: known.kind)
    }

    private func builder(id: String, name: String, vendor: String, kind: String) -> Builder {
        if let b = builders[id] { return b }
        let b = Builder(id: id, name: name, vendor: vendor, kind: kind)
        builders[id] = b
        orderOfDiscovery.append(id)
        return b
    }

    private func known(_ id: String) -> Known { Scanner.catalog.first { $0.id == id }! }

    // MARK: - Analyse

    public func scan() -> ScanResult {
        builders = [:]
        orderOfDiscovery = []
        claudePids = []
        sessionDirs = [:]

        scanApplications()                       // indice 1
        let processes = scanProcesses()          // indice 2
        loadSessionDirs()                        // une ligne par session Claude Code
        let flows = scanNetwork(processes)       // indice 3
        scanModels()                             // indice 4
        let hookInstalled = scanAgentConfigs()   // indice 5
        scanBrowserExtensions()                  // indice 6
        scanVSCodeExtensions()                   // indice 5 (extensions d'éditeur)

        let validated = Validated.load()
        let items = orderOfDiscovery.compactMap { builders[$0] }.map { b -> Finding in
            if b.risk == nil {
                b.flag("pending", "À valider", why: "\(b.name) est présente sur le poste. Personne ne l’a encore validée pour l’entreprise.")
            }
            if validated.contains(b.id), b.risk != "risk" {
                b.risk = "ok"; b.why = "Validée pour l’entreprise depuis l’application Aether."; b.fix = nil
            }
            let control = b.control ?? (b.pids.isEmpty
                ? "Aether la voit, mais ne peut ni vérifier ses actions ni l’arrêter."
                : "Aether peut la voir et l’arrêter, mais pas vérifier chacune de ses actions.")
            // Trois statuts seulement côté dirigeant : OK, À regarder, Bloqué (ce dernier vient de la console).
            let risk = b.risk ?? "pending"
            return Finding(
                id: b.id, name: b.name, vendor: b.vendor,
                summary: "\(b.kind) · \(b.vendor)",
                indices: b.indices.sorted(), risk: risk, label: risk == "ok" ? "OK" : "À regarder",
                why: b.why ?? "", fix: b.fix, control: control,
                details: b.details, pids: b.pids.sorted())
        }
        let order = ["risk": 0, "pending": 1, "ok": 2]
        let sorted = items.enumerated().sorted { a, b in
            let ra = order[a.element.risk, default: 1], rb = order[b.element.risk, default: 1]
            return ra != rb ? ra < rb : a.offset < b.offset
        }.map(\.element)

        return ScanResult(
            host: Host.current().localizedName ?? ProcessInfo.processInfo.hostName,
            user: NSUserName(),
            scannedAt: ISO8601DateFormatter().string(from: Date()),
            items: sorted, flows: flows, hookInstalled: hookInstalled)
    }

    // MARK: Indice 1 : applications installées

    private func scanApplications() {
        let dirs = ["/Applications", home.appendingPathComponent("Applications").path]
        var installed = Set<String>()
        for dir in dirs {
            for name in (try? fm.contentsOfDirectory(atPath: dir)) ?? [] { installed.insert(name) }
        }
        for k in Scanner.catalog {
            for app in k.apps where installed.contains(app) {
                let b = builder(k)
                b.indices.insert(1)
                b.note("Application : /Applications/\(app)")
            }
        }
    }

    // MARK: Indice 2 : programmes en cours

    struct Proc {
        let pid: Int32
        let path: String
        let args: String
        var display: String
    }

    private func scanProcesses() -> [Int32: Proc] {
        let commOut = run("/bin/ps", ["-x", "-o", "pid=,comm="])
        let argsOut = run("/bin/ps", ["-x", "-ww", "-o", "pid=,args="])
        var args: [Int32: String] = [:]
        for line in argsOut.split(separator: "\n") {
            let (pid, rest) = splitPid(String(line))
            if let pid { args[pid] = rest }
        }
        var procs: [Int32: Proc] = [:]
        for line in commOut.split(separator: "\n") {
            let (pidOpt, path) = splitPid(String(line))
            guard let pid = pidOpt else { continue }
            let a = args[pid] ?? path
            procs[pid] = Proc(pid: pid, path: path, args: a, display: displayName(path: path, args: a))
        }

        for p in procs.values {
            let base = (p.path as NSString).lastPathComponent
            let firstArg = p.args.split(separator: " ").first.map(String.init) ?? ""
            let argBase = (firstArg as NSString).lastPathComponent
            for k in Scanner.catalog {
                let mainBinary = k.apps.contains { p.path.contains("/\($0)/Contents/MacOS/") }
                var isCLI = k.procs.contains(base) || k.procs.contains(argBase)
                if k.id == "claude-code" {
                    isCLI = isCLI || p.path.contains("/claude/versions/") || p.args.contains("@anthropic-ai/claude-code")
                }
                // « Claude » (l'application) et « claude » (Claude Code) ne doivent pas se confondre.
                if k.id == "claude-desktop" { isCLI = base == "Claude" && p.path.contains("Claude.app") }
                if mainBinary || isCLI {
                    // Claude Code : une ligne par session, créée plus loin avec son dossier de travail.
                    if k.id == "claude-code" { claudePids.append(p.pid); continue }
                    let b = builder(k)
                    b.indices.insert(2)
                    b.pids.insert(p.pid)
                    b.note("Programme en cours : \(p.display) (pid \(p.pid))")
                }
            }
        }
        return procs
    }

    private func splitPid(_ line: String) -> (Int32?, String) {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard let space = trimmed.firstIndex(of: " ") else { return (nil, "") }
        let pid = Int32(trimmed[..<space])
        let rest = trimmed[space...].trimmingCharacters(in: .whitespaces)
        return (pid, rest)
    }

    /// Nom lisible : « agent.py » pour un script lancé par un interpréteur, sinon le nom du programme.
    private func displayName(path: String, args: String) -> String {
        let base = (path as NSString).lastPathComponent
        // « Python » (Homebrew), « python3.14 », « node »…
        let lower = base.lowercased()
        let isInterpreter = Scanner.interpreters.contains { lower == $0 || lower.hasPrefix($0 + ".") || lower.hasPrefix($0 + "3") }
        if isInterpreter {
            for token in args.split(separator: " ").dropFirst() where !token.hasPrefix("-") {
                let t = String(token)
                if [".py", ".js", ".mjs", ".ts", ".rb", ".pl"].contains(where: { t.hasSuffix($0) }) {
                    return (t as NSString).lastPathComponent
                }
            }
        }
        if let range = path.range(of: ".app/Contents/MacOS/") {
            return ((String(path[..<range.lowerBound])) as NSString).lastPathComponent
        }
        return base
    }

    // MARK: Indice 3 : connexions réseau

    private func scanNetwork(_ procs: [Int32: Proc]) -> [Flow] {
        // Adresses actuelles des fournisseurs, d'après le DNS.
        var ipToProvider: [String: (provider: String, host: String)] = [:]
        let lock = NSLock()
        let all = Scanner.providers.flatMap { p in p.hosts.map { (p.provider, $0) } }
        DispatchQueue.concurrentPerform(iterations: all.count) { i in
            let (provider, host) = all[i]
            for ip in resolve(host) {
                lock.lock(); ipToProvider[ip] = (provider, host); lock.unlock()
            }
        }

        let out = run("/usr/sbin/lsof", ["+c", "0", "-nP", "-iTCP", "-sTCP:ESTABLISHED", "-Fpcn"])
        var flows: [Flow] = []
        var seen = Set<String>()
        var pid: Int32 = 0
        var command = ""
        for line in out.split(separator: "\n") {
            guard let tag = line.first else { continue }
            let value = String(line.dropFirst())
            switch tag {
            case "p": pid = Int32(value) ?? 0
            case "c": command = value
            case "n":
                guard let arrow = value.range(of: "->") else { continue }
                let remote = String(value[arrow.upperBound...])
                let ip = remoteIP(remote)
                guard let match = ipToProvider[ip] else { continue }
                if Scanner.browserMarkers.contains(where: { command.contains($0) }) { continue }  // pas d'historique de navigation
                let finding = owner(pid: pid, command: command, procs: procs)
                let key = "\(finding.id)|\(match.provider)"
                finding.indices.insert(3)
                finding.pids.insert(pid)
                finding.note("Parle à \(match.provider) (\(match.host))")
                if seen.insert(key).inserted {
                    flows.append(Flow(program: finding.name, pid: pid, provider: match.provider, remote: remote,
                                      hostname: match.host, method: "Correspondance d’adresse IP"))
                }
            default: break
            }
        }
        return flows
    }

    /// Rattache une connexion à une IA connue (application et ses processus « Helper »), sinon crée un programme inconnu.
    private func owner(pid: Int32, command: String, procs: [Int32: Proc]) -> Builder {
        let proc = procs[pid]
        let path = proc?.path ?? ""
        // lsof peut donner un autre nom que ps : le binaire de Claude Code s'appelle par sa version (« 2.1.272 »).
        let psName = (path as NSString).lastPathComponent
        let argName = ((proc?.args.split(separator: " ").first.map(String.init) ?? "") as NSString).lastPathComponent
        for k in Scanner.catalog {
            if !k.procs.isEmpty, k.procs.contains(psName) || k.procs.contains(argName) {
                if k.id == "claude-desktop" && !path.contains("Claude.app") { continue }
                return k.id == "claude-code" ? session(pid) : builder(k)
            }
            if k.apps.contains(where: { path.contains("/\($0)/") }) { return builder(k) }
            if k.procs.contains(where: { command == $0 || command.hasPrefix($0 + " Helper") }) {
                if k.id == "claude-desktop" && !path.contains("Claude.app") { continue }
                return k.id == "claude-code" ? session(pid) : builder(k)
            }
            if k.id == "claude-code" && (path.contains("/claude/versions/") || (proc?.args.contains("@anthropic-ai/claude-code") ?? false)) {
                return session(pid)
            }
        }
        let name = proc?.display ?? command
        let b = builder(id: "unknown-\(name)", name: "Programme « \(name) »", vendor: "Inconnu", kind: "Programme non déclaré")
        b.unknown = true
        b.indices.insert(2)
        if let proc { b.note("Commande : \(String(proc.args.prefix(160)))") }
        b.flag("risk", "Inconnu",
               why: "Un programme que personne n’a déclaré parle à un fournisseur d’IA.",
               fix: "Demander à l’utilisateur du poste à quoi il sert, puis le valider ou l’arrêter.")
        return b
    }

    private func remoteIP(_ remote: String) -> String {
        if remote.hasPrefix("["), let end = remote.firstIndex(of: "]") {
            return String(remote[remote.index(after: remote.startIndex)..<end])
        }
        return remote.split(separator: ":").first.map(String.init) ?? remote
    }

    private func resolve(_ host: String) -> [String] {
        var hints = addrinfo(ai_flags: 0, ai_family: AF_UNSPEC, ai_socktype: SOCK_STREAM, ai_protocol: 0,
                             ai_addrlen: 0, ai_canonname: nil, ai_addr: nil, ai_next: nil)
        var res: UnsafeMutablePointer<addrinfo>?
        guard getaddrinfo(host, "443", &hints, &res) == 0 else { return [] }
        defer { freeaddrinfo(res) }
        var ips: [String] = []
        var cur = res
        while let ai = cur {
            var buf = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            if getnameinfo(ai.pointee.ai_addr, ai.pointee.ai_addrlen, &buf, socklen_t(buf.count), nil, 0, NI_NUMERICHOST) == 0 {
                ips.append(String(cString: buf))
            }
            cur = ai.pointee.ai_next
        }
        return ips
    }

    // MARK: Indice 4 : modèles sur le disque

    private func scanModels() {
        // Ollama
        let library = home.appendingPathComponent(".ollama/models/manifests/registry.ollama.ai/library")
        var ollamaModels: [String] = []
        for model in (try? fm.contentsOfDirectory(atPath: library.path)) ?? [] where !model.hasPrefix(".") {
            let tags = (try? fm.contentsOfDirectory(atPath: library.appendingPathComponent(model).path)) ?? []
            for tag in tags where !tag.hasPrefix(".") { ollamaModels.append("\(model):\(tag)") }
        }
        let ollamaListening = listeningAddress(port: 11434)
        if !ollamaModels.isEmpty || builders["ollama"] != nil || ollamaListening != nil {
            let b = builder(known("ollama"))
            if !ollamaModels.isEmpty {
                b.indices.insert(4)
                b.name = "Ollama · \(ollamaModels.count) modèle\(ollamaModels.count > 1 ? "s" : "")"
                b.note("Modèles : \(ollamaModels.joined(separator: ", "))")
            }
            if let addr = ollamaListening {
                b.indices.insert(2)
                if addr.hasPrefix("*") || addr.hasPrefix("0.0.0.0") || addr.hasPrefix("[::]") {
                    b.flag("risk", "Risque",
                           why: "Ollama accepte des connexions de tout le réseau, sans mot de passe. N’importe quel appareil du Wi-Fi peut utiliser ces modèles.",
                           fix: "Limiter Ollama à cet ordinateur (OLLAMA_HOST=127.0.0.1).")
                } else {
                    b.note("Écoute uniquement sur cet ordinateur (\(addr))")
                }
            }
        }

        // LM Studio
        var lmModels: [String] = []
        for root in [".lmstudio/models", ".cache/lm-studio/models"] {
            let dir = home.appendingPathComponent(root)
            for publisher in (try? fm.contentsOfDirectory(atPath: dir.path)) ?? [] where !publisher.hasPrefix(".") {
                for m in (try? fm.contentsOfDirectory(atPath: dir.appendingPathComponent(publisher).path)) ?? [] where !m.hasPrefix(".") {
                    lmModels.append("\(publisher)/\(m)")
                }
            }
        }
        if !lmModels.isEmpty {
            let b = builder(known("lmstudio"))
            b.indices.insert(4)
            b.note("Modèles : \(lmModels.prefix(8).joined(separator: ", "))")
        }

        // Hugging Face
        let hub = home.appendingPathComponent(".cache/huggingface/hub")
        let hf = ((try? fm.contentsOfDirectory(atPath: hub.path)) ?? []).filter { $0.hasPrefix("models--") }
            .map { $0.dropFirst("models--".count).replacingOccurrences(of: "--", with: "/") }
        if !hf.isEmpty {
            let b = builder(id: "huggingface", name: "Modèles Hugging Face · \(hf.count)", vendor: "Modèles locaux", kind: "Modèles téléchargés")
            b.indices.insert(4)
            b.note("Modèles : \(hf.prefix(8).joined(separator: ", "))")
        }
    }

    private func listeningAddress(port: Int) -> String? {
        let out = run("/usr/sbin/lsof", ["-nP", "-iTCP:\(port)", "-sTCP:LISTEN", "-Fn"])
        for line in out.split(separator: "\n") where line.hasPrefix("n") { return String(line.dropFirst()) }
        return nil
    }

    // MARK: Indice 5 : configurations d'agents (serveurs MCP)

    /// Renvoie vrai si le hook Aether est branché sur Claude Code.
    private func scanAgentConfigs() -> Bool {
        let support = home.appendingPathComponent("Library/Application Support")

        func mcp(_ file: URL, key: String = "mcpServers", into k: Known) {
            guard let obj = readJSON(file), let servers = obj[key] as? [String: Any], !servers.isEmpty else { return }
            let b = builder(k)
            b.indices.insert(5)
            addServers(servers, to: b, source: file.path.replacingOccurrences(of: home.path, with: "~"))
        }

        mcp(support.appendingPathComponent("Claude/claude_desktop_config.json"), into: known("claude-desktop"))
        mcp(home.appendingPathComponent(".cursor/mcp.json"), into: known("cursor"))
        mcp(home.appendingPathComponent(".codeium/windsurf/mcp_config.json"), into: known("windsurf"))
        mcp(home.appendingPathComponent(".gemini/settings.json"), into: known("gemini-cli"))
        mcp(home.appendingPathComponent(".gemini/antigravity/mcp_config.json"), into: known("antigravity"))
        let vscodeMCP = support.appendingPathComponent("Code/User/mcp.json")
        if let obj = readJSON(vscodeMCP), let servers = obj["servers"] as? [String: Any], !servers.isEmpty {
            let b = builder(id: "vscode-mcp", name: "VS Code · serveurs MCP", vendor: "Microsoft", kind: "Éditeur de code avec agent")
            b.indices.insert(5)
            addServers(servers, to: b, source: "~/Library/Application Support/Code/User/mcp.json")
        }

        // Claude Code
        let claudeJSON = home.appendingPathComponent(".claude.json")
        let claudeDir = home.appendingPathComponent(".claude")
        var anyHooked = false
        let sessions = orderOfDiscovery.compactMap { builders[$0] }.filter { $0.id.hasPrefix("claude-code:") }
        let installed = fm.fileExists(atPath: claudeJSON.path) || fm.fileExists(atPath: claudeDir.path)
        guard installed || !sessions.isEmpty else { return false }

        // Hook pour tout le poste (réglages utilisateur ou gérés) et bypassPermissions.
        var globalHook = false
        var bypassFile: String?
        for f in [claudeDir.appendingPathComponent("settings.json"), claudeDir.appendingPathComponent("settings.local.json"),
                  URL(fileURLWithPath: "/Library/Application Support/ClaudeCode/managed-settings.json")] {
            guard let raw = try? String(contentsOf: f, encoding: .utf8) else { continue }
            if raw.contains("aether-hook") { globalHook = true }
            if let obj = readJSON(f), let perms = obj["permissions"] as? [String: Any],
               (perms["defaultMode"] as? String) == "bypassPermissions" { bypassFile = f.lastPathComponent }
        }
        // Dossiers branchés par scripts/install-hook.sh
        var hookedDirs: [String] = []
        if let data = try? Data(contentsOf: AetherConfig.directory.appendingPathComponent("hooked-projects.json")),
           let projects = try? JSONDecoder().decode([String].self, from: data) {
            hookedDirs = projects.filter { (try? String(contentsOfFile: $0 + "/.claude/settings.json", encoding: .utf8))?.contains("aether-hook") == true }
        }
        var servers: [String: Any] = [:]
        if let obj = readJSON(claudeJSON) {
            servers = obj["mcpServers"] as? [String: Any] ?? [:]
            for (_, project) in obj["projects"] as? [String: Any] ?? [:] {
                for (k, v) in (project as? [String: Any])?["mcpServers"] as? [String: Any] ?? [:] { servers[k] = v }
            }
        }

        // Aucune session en cours : une seule ligne « Claude Code », protégée seulement par un hook pour tout le poste.
        let targets = sessions.isEmpty ? [builder(known("claude-code"))] : sessions
        for b in targets {
            b.indices.insert(5)
            addServers(servers, to: b, source: "~/.claude.json")
            let dir = b.dossier
            let hooked = globalHook || (dir != nil && hookedDirs.contains { dir! == $0 || dir!.hasPrefix($0 + "/") })
            anyHooked = anyHooked || hooked
            if let bypassFile {
                b.flag("risk", "À regarder", why: "Claude Code est réglé pour tout accepter sans demander.",
                       fix: "Retirer « defaultMode: bypassPermissions » de \(bypassFile).")
            }
            if hooked {
                b.control = "Aether vérifie chaque action avant qu’elle parte."
                b.note(globalHook ? "Aether branché pour tout l’ordinateur" : "Aether branché dans ce dossier")
                b.flag("ok", "OK", why: "Chaque action de cette session passe par Aether avant de s’exécuter. En cas de panne, l’action est refusée.")
            } else {
                b.flag("pending", "À regarder",
                       why: dir == nil ? "Claude Code peut lire, écrire et lancer des commandes, mais Aether n’est branché sur aucun dossier."
                                       : "Cette session peut lire, écrire et lancer des commandes, mais Aether n’est pas branché sur ce dossier.",
                       fix: "Brancher Aether sur ce dossier (scripts/install-hook.sh).")
            }
        }
        return anyHooked
    }

    // MARK: Sessions Claude Code

    /// Dossiers de travail des sessions Claude Code, en un seul appel à lsof.
    private func loadSessionDirs() {
        guard !claudePids.isEmpty else { return }
        let out = run("/usr/sbin/lsof", ["-a", "-d", "cwd", "-Fn", "-p", claudePids.map(String.init).joined(separator: ",")])
        var pid: Int32 = 0
        for line in out.split(separator: "\n") {
            if line.hasPrefix("p") { pid = Int32(line.dropFirst()) ?? 0 }
            if line.hasPrefix("n") { sessionDirs[pid] = String(line.dropFirst()) }
        }
        for p in claudePids { _ = session(p) }
    }

    /// Ligne « Claude Code · <dossier> » d'une session ; plusieurs processus d'un même dossier sont regroupés.
    private func session(_ pid: Int32) -> Builder {
        let dir = sessionDirs[pid]
        let short = dir.map { ($0 as NSString).lastPathComponent } ?? "session"
        let b = builder(id: "claude-code:\(dir ?? String(pid))", name: "Claude Code · \(short)", vendor: "Anthropic", kind: "Session d’agent")
        b.dossier = dir
        b.indices.insert(2)
        b.pids.insert(pid)
        if let dir { b.note("Dossier : \(dir.replacingOccurrences(of: home.path, with: "~"))") }
        return b
    }

    private func addServers(_ servers: [String: Any], to b: Builder, source: String) {
        for (name, raw) in servers.sorted(by: { $0.key < $1.key }) {
            let def = raw as? [String: Any] ?? [:]
            let command = def["command"] as? String ?? def["url"] as? String ?? def["type"] as? String ?? "?"
            let args = (def["args"] as? [Any] ?? []).compactMap { $0 as? String }
            b.note("Serveur MCP « \(name) » : \(([command] + args).joined(separator: " ").prefix(140))  [\(source)]")
            if args.contains(where: { $0.contains("server-filesystem") }) {
                let paths = args.filter { $0.hasPrefix("/") || $0.hasPrefix("~") }
                let wide = paths.contains { $0 == home.path || $0 == "~" || $0 == "/" || $0.hasSuffix("/Documents") }
                b.flag("pending", "À valider",
                       why: "Un serveur MCP donne à l’agent l’accès aux fichiers\(paths.isEmpty ? "" : " de " + paths.joined(separator: ", ")).",
                       fix: wide ? "Restreindre le serveur filesystem au seul dossier du projet." : nil)
            }
        }
    }

    // MARK: Indice 6 : extensions d'IA du navigateur (jamais l'historique)

    private func scanBrowserExtensions() {
        let support = home.appendingPathComponent("Library/Application Support")
        let browsers: [(String, String)] = [
            ("Chrome", "Google/Chrome"), ("Brave", "BraveSoftware/Brave-Browser"),
            ("Edge", "Microsoft Edge"), ("Arc", "Arc/User Data"), ("Chromium", "Chromium"),
        ]
        let pattern = try! NSRegularExpression(
            pattern: "\\b(AI|IA|GPT|ChatGPT|Claude|Gemini|Copilot|LLM|OpenAI|Perplexity|Grok|Mistral|Monica|Sider|Merlin|MaxAI|HARPA|Anthropic)\\b",
            options: [.caseInsensitive])

        for (browser, rel) in browsers {
            let base = support.appendingPathComponent(rel)
            let profiles = ((try? fm.contentsOfDirectory(atPath: base.path)) ?? []).filter { $0 == "Default" || $0.hasPrefix("Profile ") }
            for profile in profiles {
                let extDir = base.appendingPathComponent(profile).appendingPathComponent("Extensions")
                for id in (try? fm.contentsOfDirectory(atPath: extDir.path)) ?? [] where !id.hasPrefix(".") {
                    let versions = ((try? fm.contentsOfDirectory(atPath: extDir.appendingPathComponent(id).path)) ?? []).filter { !$0.hasPrefix(".") }.sorted()
                    guard let version = versions.last else { continue }
                    let dir = extDir.appendingPathComponent(id).appendingPathComponent(version)
                    guard let manifest = readJSON(dir.appendingPathComponent("manifest.json")) else { continue }
                    let name = localized(manifest["name"] as? String ?? "", dir: dir, manifest: manifest)
                    let desc = localized(manifest["description"] as? String ?? "", dir: dir, manifest: manifest)
                    let text = name + " " + desc
                    guard pattern.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil else { continue }
                    let b = builder(id: "ext-\(id)", name: "Extension « \(name.prefix(40)) » · \(browser)", vendor: "Extension navigateur", kind: "Extension d’IA")
                    b.indices.insert(6)
                    b.note("Navigateur : \(browser), profil \(profile)")
                    let perms = ((manifest["permissions"] as? [Any] ?? []) + (manifest["host_permissions"] as? [Any] ?? [])).compactMap { $0 as? String }
                    let readsAll = perms.contains { $0 == "<all_urls>" || $0.hasPrefix("*://*/") || $0 == "https://*/*" || $0 == "http://*/*" }
                    if readsAll {
                        b.flag("pending", "À valider", why: "L’extension peut lire le contenu de toutes les pages ouvertes dans \(browser). Aether ne lit pas l’historique de navigation.")
                    }
                }
            }
        }
    }

    private func scanVSCodeExtensions() {
        let markers = ["copilot", "continue", "cline", "claude", "codeium", "tabnine", "roo-cline", "kilocode", "chatgpt", "gemini", "amazon-q", "windsurf", "supermaven", "cody"]
        let dir = home.appendingPathComponent(".vscode/extensions")
        let names = ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? []).filter { n in markers.contains { n.lowercased().contains($0) } }
        guard !names.isEmpty else { return }
        let clean = Set(names.map { n -> String in
            // « github.copilot-chat-0.22.1 » → « github.copilot-chat »
            if let r = n.range(of: "-[0-9]+\\.[0-9]+.*$", options: .regularExpression) { return String(n[..<r.lowerBound]) }
            return n
        }).sorted()
        let b = builder(id: "vscode-ext", name: "VS Code · \(clean.count) extension\(clean.count > 1 ? "s" : "") d’IA", vendor: "Microsoft et autres", kind: "Éditeur de code")
        b.indices.insert(5)
        b.note("Extensions : \(clean.joined(separator: ", "))")
    }

    // MARK: - Outils

    private func localized(_ value: String, dir: URL, manifest: [String: Any]) -> String {
        guard value.hasPrefix("__MSG_"), value.hasSuffix("__") else { return value }
        let key = String(value.dropFirst(6).dropLast(2)).lowercased()
        let locales = ["fr", "en", "en_US", manifest["default_locale"] as? String ?? "en"]
        for loc in locales {
            guard let messages = readJSON(dir.appendingPathComponent("_locales/\(loc)/messages.json")) else { continue }
            for (k, v) in messages where k.lowercased() == key {
                if let m = (v as? [String: Any])?["message"] as? String { return m }
            }
        }
        return value
    }

    private func readJSON(_ url: URL) -> [String: Any]? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    private func run(_ path: String, _ args: [String]) -> String {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: path)
        p.arguments = args
        let pipe = Pipe()
        p.standardOutput = pipe
        p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return "" }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        return String(decoding: data, as: UTF8.self)
    }
}
