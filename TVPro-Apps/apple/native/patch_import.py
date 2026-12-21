"""Progressive, per-kind import for the native TV Pro app."""
def apply(src):
    models = src / "Models.swift"
    s = models.read_text()
    s = s.replace('    init(source: Source) {\n        var b = source.url.trimmed', '''    static func embeddedCredentials(_ source: Source) -> (String, String)? {
        guard source.type == .m3u, let c = URLComponents(string: source.url.trimmed),
              c.path.lowercased().hasSuffix("/get.php"),
              let user = c.queryItems?.first(where: { $0.name == "username" })?.value, !user.isEmpty,
              let pass = c.queryItems?.first(where: { $0.name == "password" })?.value, !pass.isEmpty
        else { return nil }
        return (user, pass)
    }

    init(source: Source) {
        let credentials = Self.embeddedCredentials(source)
        var b = source.url.trimmed''', 1)
    s = s.replace('user = source.username\n        pass = source.password', 'user = credentials?.0 ?? source.username\n        pass = credentials?.1 ?? source.password', 1)
    s = s.replace('timeoutInterval: 90', 'timeoutInterval: 35', 1)
    anchor = '    func fetchAll(sourceId: UUID)'
    assert anchor in s
    s = s.replace(anchor, r'''    // Each section completes independently. Do not wait for a full M3U episode dump.
    func fetchKind(_ kind: Kind, sourceId: UUID) async throws -> [Item] {
        let actions: (String, String, String, String)
        switch kind {
        case .live: actions = ("get_live_categories", "get_live_streams", "live", "Live")
        case .movie: actions = ("get_vod_categories", "get_vod_streams", "vod", "Movies")
        case .series: actions = ("get_series_categories", "get_series", "series", "Series")
        }
        async let categoryResult = try? call(actions.0)
        async let listResult = call(actions.1)
        guard let rows = try await listResult as? [[String: Any]] else { throw URLError(.cannotParseResponse) }
        let map = categories(await categoryResult)
        let tag = String(sourceId.uuidString.prefix(8))
        let allowed = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "/?#%"))
        let u = user.addingPercentEncoding(withAllowedCharacters: allowed) ?? user
        let p = pass.addingPercentEncoding(withAllowedCharacters: allowed) ?? pass
        return rows.compactMap { d in
            let id = s(d[kind == .series ? "series_id" : "stream_id"])
            guard !id.isEmpty else { return nil }
            let logo = ArtworkLookup.providerURL(s(d[kind == .series ? "cover" : "stream_icon"]), base: base)
                ?? ArtworkLookup.providerURL(s(d["stream_icon"]), base: base)
            let ext = s(d["container_extension"]).isEmpty ? "mp4" : s(d["container_extension"])
            let url: String?
            switch kind {
            case .live: url = "\(base)/live/\(u)/\(p)/\(id).ts"
            case .movie: url = "\(base)/movie/\(u)/\(p)/\(id).\(ext)"
            case .series: url = nil
            }
            return Item(id: "\(tag)-\(actions.2)-\(id)", name: s(d["name"]), logo: logo,
                        group: map[s(d["category_id"])] ?? actions.3, url: url, kind: kind,
                        seriesId: kind == .series ? id : nil, sourceId: sourceId)
        }
    }

''' + anchor, 1)
    models.write_text(s)
    store = src / "Store.swift"
    s = store.read_text()
    s = s.replace('Task { await refresh() }\n    }\n\n    func addDemo', 'Task { await refresh(only: s.id) }\n    }\n\n    func addDemo', 1)
    s = s.replace('sources.remove(atOffsets: offsets)\n        saveSources()\n        Task { await refresh() }',
                  'sources.remove(atOffsets: offsets)\n        saveSources()\n        let active = Set(sources.map(\\.id))\n        setItems(items.filter { active.contains($0.sourceId) })\n        saveCache()', 1)
    start = s.index('    func refresh() async')
    end = s.index('    private func loadM3U', start)
    s = s[:start] + r'''    func refresh(only sourceId: UUID? = nil) async {
        if loading { refreshPending = true; return }
        guard !sources.isEmpty else { setItems([]); saveCache(); return }
        loading = true
        error = nil
        let snapshot = sources.filter { sourceId == nil || $0.id == sourceId }
        defer {
            loading = false
            if refreshPending {
                refreshPending = false
                Task { await refresh() }
            }
        }

        for src in snapshot {
            guard sources.contains(where: { $0.id == src.id }) else { continue }
            if src.type == .xtream || XtreamClient.embeddedCredentials(src) != nil {
                let client = XtreamClient(source: src)
                var total = 0
                var failures = 0
                await withTaskGroup(of: (Kind, [Item]?).self) { group in
                    for kind in [Kind.live, .movie, .series] {
                        group.addTask { (kind, try? await client.fetchKind(kind, sourceId: src.id)) }
                    }
                    for await (kind, result) in group {
                        guard sources.contains(where: { $0.id == src.id }) else { continue }
                        if let result {
                            total += result.count
                            // Keep previous data if provider returns a temporary empty section.
                            if !result.isEmpty {
                                setItems(items.filter { $0.sourceId != src.id || $0.kind != kind } + result)
                            }
                        } else { failures += 1 }
                    }
                }
                if total > 0 {
                    if failures > 0 {
                        error = "\(src.name): " + (AppLanguage.selected.isArabic ? "بعض الأقسام لم تستجب. حاول التحديث لاحقًا." : "Some sections did not respond. Try refreshing later.")
                    }
                    continue
                }
                if src.type == .xtream {
                    error = "\(src.name): " + (AppLanguage.selected.isArabic ? "تعذر استيراد الاشتراك. تحقق من البيانات والمزود." : "Could not import subscription. Check your provider and credentials.")
                    continue
                }
                // A get.php link may not expose Xtream API; retain regular M3U fallback.
            }
            do {
                let result = src.type == .demo ? Demo.items(sourceId: src.id) : try await loadM3U(src)
                if sources.contains(where: { $0.id == src.id }) {
                    setItems(items.filter { $0.sourceId != src.id } + result)
                }
            } catch {
                self.error = "\(src.name): " + (AppLanguage.selected.isArabic ? "تعذر الاستيراد من المزود." : "Could not import from provider.")
            }
        }
        saveCache()
        if error == nil && (sourceId == nil || sources.count == 1) {
            defaults.set(Date().timeIntervalSince1970, forKey: "lastRefresh")
            defaults.set(4, forKey: "dataVersion")
        }
    }

''' + s[end:]
    s = s.replace('!= 3 {', '!= 4 {', 1)
    s = s.replace('        let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)\n        let id = src.id\n        let parsed = await Task.detached(priority: .userInitiated) { M3UParser.parse(text, sourceId: id) }.value', '''        let id = src.id
        let parsed = await Task.detached(priority: .userInitiated) {
            let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
            return M3UParser.parse(text, sourceId: id)
        }.value''')
    store.write_text(s)
