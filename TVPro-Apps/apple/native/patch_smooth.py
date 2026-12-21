"""Native tab performance and single-layer playback controls."""
def apply(src):
    p = src / "Store.swift"
    s = p.read_text()
    s = s.replace('    private var itemsVersion = 0', '''    private var itemsVersion = 0
    var catalogRevision: Int { itemsVersion }
    private(set) var favoriteRevision = 0
    private(set) var movieGroups: [String] = []
    private(set) var seriesGroups: [String] = []
    private(set) var featuredItems: [Item] = []''', 1)
    s = s.replace('        defaults.set(Array(favorites), forKey: "favorites")', '        favoriteRevision += 1\n        defaults.set(Array(favorites), forKey: "favorites")', 1)
    start = s.index('    private func setItems(')
    end = s.index('    /// Search index', start)
    s = s[:start] + r'''    private struct CatalogSnapshot {
        var all: [Item] = []
        var live: [Item] = []
        var movies: [Item] = []
        var series: [Item] = []
        var liveGroups: [String] = []
        var movieGroups: [String] = []
        var seriesGroups: [String] = []
        var byGroup: [String: [Item]] = [:]
        var featured: [Item] = []

        nonisolated init(_ new: [Item]) {
            var ids = Set<String>(), lg = Set<String>(), mg = Set<String>(), sg = Set<String>()
            all.reserveCapacity(new.count)
            for item in new where ids.insert(item.id).inserted {
                all.append(item)
                switch item.kind {
                case .live:
                    live.append(item)
                    if lg.insert(item.group).inserted { liveGroups.append(item.group) }
                    byGroup[item.group, default: []].append(item)
                case .movie:
                    movies.append(item)
                    if mg.insert(item.group).inserted { movieGroups.append(item.group) }
                    if featured.count < 5 && item.logo != nil && item.url != nil { featured.append(item) }
                case .series:
                    series.append(item)
                    if sg.insert(item.group).inserted { seriesGroups.append(item.group) }
                }
            }
            if featured.isEmpty { featured = Array(live.prefix(5)) }
        }
    }

    private func applySnapshot(_ snapshot: CatalogSnapshot) {
        itemsVersion += 1
        movieGroups = snapshot.movieGroups
        seriesGroups = snapshot.seriesGroups
        featuredItems = snapshot.featured
        liveByGroup = snapshot.byGroup
        items = snapshot.all
        live = snapshot.live
        movies = snapshot.movies
        series = snapshot.series
        liveGroups = snapshot.liveGroups
    }

    private func setItems(_ new: [Item]) { applySnapshot(CatalogSnapshot(new)) }

    private func publishItems(_ new: [Item]) async {
        let version = itemsVersion
        let snapshot = await Task.detached(priority: .userInitiated) { CatalogSnapshot(new) }.value
        guard version == itemsVersion else { return }
        applySnapshot(snapshot)
    }

''' + s[end:]
    s = s.replace('setItems(cached.filter { active.contains($0.sourceId) })','await publishItems(cached.filter { active.contains($0.sourceId) })')
    s = s.replace('setItems(items.filter { $0.sourceId != src.id || $0.kind != kind } + result)','await publishItems(items.filter { $0.sourceId != src.id || $0.kind != kind } + result)')
    s = s.replace('setItems(items.filter { $0.sourceId != src.id } + result)','await publishItems(items.filter { $0.sourceId != src.id } + result)')
    p.write_text(s)

    p = src / "Player.swift"
    s = p.read_text()
    # Preserve AVKit's native controls and PiP; application actions are outside its drawing region.
    s = s.replace('ZStack(alignment: .top) {\n            Color.black.ignoresSafeArea()\n            Group {', '''VStack(spacing: 0) {
            if isAV || showChrome { topBar }
            Group {''', 1)
    s = s.replace('            .id(req.id)\n            topBar\n        }', '''            .id(engine)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color.black.ignoresSafeArea())''', 1)
    # Engine is Equatable but not Hashable. Explicit request / engine identity handles fallback.
    s = s.replace('.id(engine)', '.id("\\(req.id)|\\(isAV)")', 1)
    s = s.replace('AVPlayerView(model: model, onPiPStart: onPiPStart).ignoresSafeArea()', 'AVPlayerView(model: model, onPiPStart: onPiPStart)', 1)
    s = s.replace('VLCSurface(model: model).ignoresSafeArea()', 'VLCSurface(model: model)', 1)
    s = s.replace('            .ignoresSafeArea()\n\n            if let h = hud', '\n            if let h = hud', 1)
    # Keep header height stable on VLC to prevent resizing video each time controls hide.
    s = s.replace('            if isAV || showChrome { topBar }', '            topBar',1)
    start = s.index('    private var topBar: some View {')
    end = s.index('\n}\n\nstruct ChannelPickerSheet', start)
    s = s[:start] + r'''    private var topBar: some View {
        HStack(spacing: 10) {
            barButton("xmark") { dismiss() }.accessibilityLabel(t("Close"))
            VStack(alignment: .leading, spacing: 3) {
                Text(req.title).font(.headline).lineLimit(1)
                Text(req.isLive ? (AppLanguage.selected.isArabic ? "بث مباشر" : "Live") : (AppLanguage.selected.isArabic ? "فيديو حسب الطلب" : "On demand"))
                    .font(.caption).foregroundStyle(.white.opacity(0.65))
            }.frame(maxWidth: .infinity, alignment: .leading)
            if let item = req.item {
                barButton(store.isFavorite(item) ? "heart.fill" : "heart") { store.toggleFavorite(item) }
                    .foregroundStyle(store.isFavorite(item) ? Color.ram : Color.white)
                    .accessibilityLabel(t("Favorites"))
            }
            Menu {
                if store.canStep {
                    Button { zap(-1) } label: { Label(t("Previous channel"), systemImage: "backward.end.fill") }
                    Button { zap(1) } label: { Label(t("Next channel"), systemImage: "forward.end.fill") }
                }
                if req.isLive && store.queue.count > 1 {
                    Button { showList = true } label: { Label(t("Channel list"), systemImage: "list.bullet") }
                }
                if isAV {
                    Button { engine = .vlc(req.url) } label: { Label("VLC", systemImage: "play.rectangle") }
                } else {
                    Button {
                        let url = req.url
                        let candidate = req.isLive && url.pathExtension.lowercased() == "ts" && url.path.contains("/live/")
                            ? url.deletingPathExtension().appendingPathExtension("m3u8") : url
                        engine = .av(candidate, fallback: url)
                    } label: { Label(t("Apple player"), systemImage: "play.rectangle") }
                }
            } label: {
                Image(systemName: "ellipsis").font(.headline).frame(width: 40, height: 40).tvProGlassCircle()
            }.accessibilityLabel(t("Settings"))
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
        .background(Color.black)
    }
''' + s[end:]
    # Native TS, MKV and similar use VLC directly, without testing a different rendition first.
    start = s.index('        // Xtream commonly offers HLS')
    end = s.index('        // Apple', start)
    s = s[:start]+'''        if ["ts", "mkv", "avi", "webm", "flv", "mpeg", "mpg"].contains(ext) { return .vlc(url) }
        if ext.isEmpty && r.isLive { return .vlc(url) }
''' + s[end:]
    # Avoid duplicate loading/play overlays. Keep retry accessible instead of an infinite spin.
    s = s.replace('            if showChrome {\n                VStack {', '            if showChrome {\n                VStack {', 1)
    s = s.replace('                    HStack(spacing: 32) {\n                        if model.seekable', '                    if model.message.isEmpty {\n                    HStack(spacing: 32) {\n                        if model.seekable',1)
    s = s.replace('                    Spacer()\n                    controlPanel','                    }\n                    Spacer()\n                    controlPanel',1)
    s = s.replace('                    Text(model.message)\n                        .font(.footnote)\n                        .foregroundStyle(model.failed ? Color.red : Color.white)', '''                    Text(model.message)
                        .font(.footnote)
                        .foregroundStyle(model.failed ? Color.red : Color.white)
                    if model.failed {
                        Button(t("Retry")) { model.retry() }.font(.subheadline.bold())
                    }''',1)
    s = s.replace('    func toggle() {\n        if player.isPlaying', '''    func retry() {
        retries = 0
        failed = false
        message = t("Loading") + "..."
        player.media = makeMedia()
        player.play()
    }

    func toggle() {
        if player.isPlaying''',1)
    # Avoid a system AV control stack and VLC's glass panel consuming overlapping areas.
    s = s.replace('        .onAppear { scheduleHide() }','        .onAppear { scheduleHide() }',1)
    # Bound the VLC state publications to four times a second; live has no seek bar to update.
    s = s.replace('    private var lastBucket = -1','    private var lastBucket = -1\n    private var lastUIUpdate: CFTimeInterval = 0',1)
    s = s.replace('            self.seekable = self.player.isSeekable\n            self.position = Double(self.player.position)\n            self.timeText = self.player.time.stringValue ?? ""\n            self.durationText = self.player.media?.length.stringValue ?? ""', '''            let now = CFAbsoluteTimeGetCurrent()
            guard now - self.lastUIUpdate >= 0.25 else { return }
            self.lastUIUpdate = now
            let seekable = !self.isLive && self.player.isSeekable
            if self.seekable != seekable { self.seekable = seekable }
            if seekable {
                self.position = Double(self.player.position)
                let time = self.player.time.stringValue ?? ""
                let duration = self.player.media?.length.stringValue ?? ""
                if self.timeText != time { self.timeText = time }
                if self.durationText != duration { self.durationText = duration }
            }''',1)
    s = s.replace('    @State private var showList = false', '    @State private var showList = false\n    @State private var attemptedHLS = false', 1)
    s = s.replace('showChrome: $showChrome, onEnded: { ended() })', r'''showChrome: $showChrome, onEnded: { ended() }, onStartupFailure: {
                                      guard !attemptedHLS, req.isLive, url.pathExtension.lowercased() == "ts", url.path.contains("/live/") else { return false }
                                      attemptedHLS = true
                                      engine = .av(url.deletingPathExtension().appendingPathExtension("m3u8"), fallback: url)
                                      return true
                                  })''', 1)
    s = s.replace('        req = r\n        engine =', '        req = r\n        attemptedHLS = false\n        engine =', 1)
    s = s.replace('    private let onEnded: () -> Void\n    private var didResume', '    private let onEnded: () -> Void\n    private let onStartupFailure: () -> Bool\n    private var startupWatchdog: DispatchWorkItem?\n    private var didResume', 1)
    s = s.replace('init(url: URL, isLive: Bool, resumeKey: String?, onEnded: @escaping () -> Void) {', 'init(url: URL, isLive: Bool, resumeKey: String?, onEnded: @escaping () -> Void, onStartupFailure: @escaping () -> Bool = { false }) {', 1)
    s = s.replace('        self.onEnded = onEnded\n        super.init()', '        self.onEnded = onEnded\n        self.onStartupFailure = onStartupFailure\n        super.init()', 1)
    s = s.replace('        player.drawable = view\n        player.play()', r'''        player.drawable = view
        player.play()
        startupWatchdog?.cancel()
        let timeout = DispatchWorkItem { [weak self] in
            guard let self, !self.player.isPlaying else { return }
            if self.onStartupFailure() { return }
            self.failed = true
            self.message = t("Stream unavailable. Check your connection or try another channel.")
        }
        startupWatchdog = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: timeout)''', 1)
    s = s.replace('            case .playing:\n                self.logStart', '            case .playing:\n                self.startupWatchdog?.cancel()\n                self.logStart', 1)
    s = s.replace('    deinit { player.stop() }', '    deinit { startupWatchdog?.cancel(); player.stop() }', 1)
    s = s.replace('showChrome: Binding<Bool>, onEnded: @escaping () -> Void) {', 'showChrome: Binding<Bool>, onEnded: @escaping () -> Void, onStartupFailure: @escaping () -> Bool = { false }) {',1)
    s = s.replace('resumeKey: resumeKey, onEnded: onEnded))', 'resumeKey: resumeKey, onEnded: onEnded, onStartupFailure: onStartupFailure))',1)
    p.write_text(s)

    p = src / "Artwork.swift"
    s = p.read_text().replace('AsyncImage(url: url) { phase in', 'TVProCachedImage(url: url) { phase in',1)
    s = s.replace('if kind == .live { return LiveName.clean(name) }','if kind == .live { return name }',1)
    p.write_text(s)
