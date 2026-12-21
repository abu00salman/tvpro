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
    apply_player_experience(src)


def apply_player_experience(src):
    """Extend the already prepared native player; fail loudly on upstream drift."""
    p = src / "Player.swift"
    s = p.read_text()
    def edit(old, new):
        nonlocal s
        assert old in s, "Missing player anchor: " + old[:100]
        s = s.replace(old, new, 1)

    edit('        let ext = url.pathExtension.lowercased()', '''        let ext = url.pathExtension.lowercased()
        if ProPlaybackPrefs.engine == "vlc" { return .vlc(url) }
        if ProPlaybackPrefs.engine == "av" {
            let candidate = r.isLive && ext == "ts" && url.path.contains("/live/")
                ? url.deletingPathExtension().appendingPathExtension("m3u8") : url
            return .av(candidate, fallback: url)
        }''')
    edit('    @State private var attemptedHLS = false', '''    @State private var attemptedHLS = false
    @StateObject private var monitor = ProPlaybackMonitor()
    @State private var detailPanel = false
    @State private var detailTab = 0
    @State private var screenBrightness = Double(UIScreen.main.brightness)
    @State private var sleepMinutes = 0
    @State private var sleepTask: Task<Void, Never>?''')
    edit('            topBar\n            Group {', '            if isAV { topBar }\n            Group {')
    edit('onPiPStart: { dismiss() })', 'onPiPStart: { dismiss() }, monitor: monitor)')
    edit('                                      return true\n                                  })', '                                      return true\n                                  }, monitor: monitor)')
    edit('        .background(Color.black.ignoresSafeArea())\n        .tint(.white)', '''        .background(Color.black.ignoresSafeArea())
        .overlay(alignment: .top) {
            if !isAV && showChrome && !detailPanel && !showList { topBar }
        }
        .overlay(alignment: .trailing) {
            if showList {
                GeometryReader { geo in
                    HStack {
                        Spacer(minLength: 0)
                        ProChannelDrawer(currentId: req.item?.id, onPick: { item in
                            if let r = store.jump(to: item) { switchTo(r) }
                            showList = false
                        }, onClose: { showList = false })
                        .frame(width: min(geo.size.width - 20, 470), height: max(100, geo.size.height - 20))
                    }.padding(10)
                }
            }
        }
        .overlay(alignment: .bottomTrailing) {
            if detailPanel {
                GeometryReader { geo in
                    VStack {
                        Spacer(minLength: 0)
                        HStack {
                            Spacer(minLength: 0)
                            proDetails.frame(width: min(geo.size.width - 20, 520),
                                             height: min(max(100, geo.size.height - 20), 420))
                        }
                    }.padding(10)
                }
            }
        }
        .tint(.white)''')
    start = s.index('        .sheet(isPresented: $showList)')
    end = s.index('\n    }\n\n    private func switchTo', start)
    s = s[:start] + '        .onDisappear { sleepTask?.cancel() }' + s[end:]
    edit('        attemptedHLS = false\n        engine =', '        attemptedHLS = false\n        monitor.aspect = ProPlaybackPrefs.aspect\n        monitor.rate = 1\n        monitor.volume = 1\n        engine =')
    edit('            Menu {\n                if store.canStep', '''            if req.isLive {
                barButton("list.bullet.rectangle") { detailPanel = false; showList.toggle() }
                    .accessibilityLabel(t("Channel list"))
            }
            barButton("slider.horizontal.3") {\n                showList = false; detailPanel.toggle(); detailTab = 0\n                if let m = monitor.vlc { monitor.aspect = m.aspect; monitor.rate = m.rate; monitor.volume = Double(m.volume) / 100 }\n                if let p = monitor.av?.player { monitor.volume = Double(p.volume); if p.rate > 0 { monitor.rate = p.rate } }\n            }
                .accessibilityLabel(proL("خيارات التشغيل","Playback options"))
            Menu {
                if store.canStep''')
    edit('                if req.isLive && store.queue.count > 1 {', '                if req.isLive {')
    edit('        .background(Color.black)\n    }\n\n}', '        .background(isAV ? Color.black : Color.clear)\n    }\n' + PRO_PANEL + '\n}')
    # Apple player keeps native AVKit controls and PiP, but also exposes the same information panel.
    edit('    let onEnded: () -> Void\n\n    init(url: URL, resumeKey:', '    let onEnded: () -> Void\n    let monitor: ProPlaybackMonitor?\n\n    init(url: URL, resumeKey:')
    edit('onEnded: @escaping () -> Void, onPiPStart: @escaping () -> Void) {', 'onEnded: @escaping () -> Void, onPiPStart: @escaping () -> Void, monitor: ProPlaybackMonitor? = nil) {')
    edit('        self.onPiPStart = onPiPStart\n        self.onReady', '        self.onPiPStart = onPiPStart\n        self.monitor = monitor\n        self.onReady')
    edit('AVPlayerView(model: model, onPiPStart: onPiPStart)\n            .onAppear { model.updateHandlers(onReady: onReady, onFail: onFail, onEnded: onEnded) }', '''AVPlayerView(model: model, onPiPStart: onPiPStart, monitor: monitor)
            .onAppear {
                model.updateHandlers(onReady: onReady, onFail: onFail, onEnded: onEnded)
                monitor?.vlc = nil; monitor?.av = model
                monitor?.aspect = ProPlaybackPrefs.aspect; monitor?.rate = 1; monitor?.volume = 1
            }''')
    edit('    let onPiPStart: () -> Void\n\n    func makeCoordinator()', '    let onPiPStart: () -> Void\n    var monitor: ProPlaybackMonitor? = nil\n\n    func makeCoordinator()')
    edit('        vc.videoGravity = .resizeAspect', '''        let a = ProPlaybackPrefs.aspect
        vc.videoGravity = a == 1 ? .resizeAspectFill : a == 2 ? .resize : .resizeAspect
        monitor?.controller = vc''')
    edit('media.addOption(":network-caching=1500")', 'media.addOption(":network-caching=\\(ProPlaybackPrefs.buffer)")')
    edit('    let isLive: Bool\n    @State private var hideTask', '    let isLive: Bool\n    let monitor: ProPlaybackMonitor?\n    @State private var hideTask')
    edit('onStartupFailure: @escaping () -> Bool = { false }) {\n        _model = StateObject', 'onStartupFailure: @escaping () -> Bool = { false }, monitor: ProPlaybackMonitor? = nil) {\n        self.monitor = monitor\n        _model = StateObject')
    edit('Task.sleep(nanoseconds: 4_000_000_000)', 'Task.sleep(nanoseconds: UInt64(ProPlaybackPrefs.hide) * 1_000_000_000)')
    edit('model.skip(left ? -10 : 10)', 'model.skip(left ? -ProPlaybackPrefs.skip : ProPlaybackPrefs.skip)')
    edit('flash(left ? "gobackward.10" : "goforward.10", "")', 'flash(left ? "gobackward" : "goforward", "\\(ProPlaybackPrefs.skip)s")')
    edit('iconButton("gobackward.10", size: .title) { model.skip(-10) }', 'iconButton("gobackward.\\(ProPlaybackPrefs.skip)", size: .title) { model.skip(-ProPlaybackPrefs.skip) }')
    edit('iconButton("goforward.10", size: .title) { model.skip(10) }', 'iconButton("goforward.\\(ProPlaybackPrefs.skip)", size: .title) { model.skip(ProPlaybackPrefs.skip) }')
    edit('        .onAppear { scheduleHide() }', '''        .onAppear {
            monitor?.av = nil; monitor?.controller = nil; monitor?.vlc = model
            monitor?.aspect = ProPlaybackPrefs.aspect; monitor?.rate = 1; monitor?.volume = 1
            scheduleHide()
        }''')
    edit('                self.refreshTracks()', '                self.refreshTracks()\n                self.setAspect(self.aspect)')
    edit('    @Published var aspect = 0', '    @Published var aspect = ProPlaybackPrefs.aspect')
    # VLC can only seek live when the actual player exposes a meaningful window.
    # Keep the prior VOD-only seek behavior; AV HLS exposes a separate Back to Live action.
    p.write_text(s)

    p = src / "Store.swift"
    s = p.read_text()
    old = '        if let i = queue.firstIndex(where: { $0.id == item.id }) { queueIndex = i }\n        return startQueued(item)'
    assert old in s
    s = s.replace(old, '''        if let i = queue.firstIndex(where: { $0.id == item.id }) { queueIndex = i }
        else {
            queue = liveByGroup[item.group] ?? [item]
            queueIndex = queue.firstIndex(where: { $0.id == item.id }) ?? 0
        }
        return startQueued(item)''',1)
    p.write_text(s)

    p = src / "TVProInterface.swift"
    s = p.read_text()
    old = '    @State private var viewingFavorites = true'
    assert old in s
    s = s.replace(old, old + '\n    @State private var showDownloads = false',1)
    s = s.replace('        .fullScreenCover(item: $store.nowPlaying)', '''        .sheet(isPresented: $showDownloads) {
            NavigationStack {
                ProDownloadsView().environmentObject(store)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button(t("Close")) { showDownloads = false } } }
            }
        }
        .fullScreenCover(item: $store.nowPlaying)''',1)
    old = '            title(ar ? "مكتبتي" : "My Library")'
    assert old in s
    s = s.replace(old, old + '''
            Button { showDownloads = true } label: {
                HStack {
                    Label(proL("التنزيلات","Downloads"),systemImage:"arrow.down.circle.fill")
                    Spacer()
                    Image(systemName:"chevron.forward")
                }.font(.headline).padding(14).background(palette.surface,in:RoundedRectangle(cornerRadius:14))
            }.buttonStyle(.plain)''',1)
    old = '        }\n    }\n    private func libraryContent(_ page: ProSection)'
    assert old in s
    s = s.replace(old, '''        }
        .contextMenu {
            if item.kind == .movie, let req = store.makeRequest(item), ProDownloads.supports(req.url) {
                Button { ProDownloads.shared.start(req); showDownloads = true } label: { Label(proL("تنزيل","Download"),systemImage:"arrow.down.circle") }
            }
            Button { store.toggleFavorite(item) } label: { Label(t("Favorites"),systemImage:"bookmark") }
        }
    }
    private func libraryContent(_ page: ProSection)''',1)
    old = '            Text(t("Artwork")).font(.title3.bold())'
    assert old in s
    s = s.replace(old, '''            Text(proL("التخصيص المتقدم","Advanced preferences")).font(.title3.bold())
            NavigationLink { ProPlaybackSettings() } label: {
                HStack {
                    Label(proL("مشغل الفيديو","Video player"),systemImage:"play.rectangle")
                    Spacer()
                    Text(ProPlaybackPrefs.engine == "auto" ? proL("تلقائي","Automatic") : ProPlaybackPrefs.engine.uppercased()).font(.caption).foregroundStyle(.secondary)
                    Image(systemName:"chevron.forward")
                }.padding(14).background(palette.surface,in:RoundedRectangle(cornerRadius:14))
            }.buttonStyle(.plain)
            NavigationLink { ProDownloadsView().environmentObject(store) } label: {
                HStack {
                    Label(proL("التنزيلات والتخزين","Downloads & storage"),systemImage:"arrow.down.to.line")
                    Spacer()
                    Image(systemName:"chevron.forward")
                }.padding(14).background(palette.surface,in:RoundedRectangle(cornerRadius:14))
            }.buttonStyle(.plain)
''' + old,1)
    p.write_text(s)
    # Channel display preference, independent of player engine.
    p = src / "TVProInterface.swift"
    s = p.read_text()
    s = s.replace('    @State private var channelQuery = ""', '    @State private var channelQuery = ""\n    @AppStorage("pro.channelLayout") private var channelLayout = "grid"',1)
    s = s.replace('else { grid(filtered, limit: page == section ? visible : 90, wide: page == .live) }', '''else if page == .live && channelLayout == "list" {
                LazyVStack(spacing: 6) {
                    ForEach(filtered.prefix(visible)) { item in
                        HStack(spacing: 10) {
                            Button { play(item) } label: {
                                HStack(spacing: 10) {
                                    ArtThumb(item: item, fit: true).frame(width: 76, height: 48)
                                        .clipShape(RoundedRectangle(cornerRadius: 8))
                                    VStack(alignment: .leading) {
                                        Text(item.displayTitle).font(.subheadline.bold()).lineLimit(2)
                                        Text(item.group).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                    Spacer(minLength: 0)
                                }
                            }.buttonStyle(.plain)
                            Button { store.toggleFavorite(item) } label: {
                                Image(systemName: store.isFavorite(item) ? "bookmark.fill" : "bookmark")
                                    .frame(width: 44, height: 44).foregroundStyle(palette.accent)
                            }.buttonStyle(.plain).accessibilityLabel(t("Favorites"))
                        }.padding(8).background(palette.surface, in: RoundedRectangle(cornerRadius: 12))
                    }
                    if filtered.count > visible { Button(proL("عرض المزيد","Load more")) { visible += 90 }.padding(12) }
                }
            } else { grid(filtered, limit: page == section ? visible : 90, wide: page == .live) }''',1)
    s = s.replace('            Text(proL("التخصيص المتقدم","Advanced preferences")).font(.title3.bold())', '''            Text(proL("التخصيص المتقدم","Advanced preferences")).font(.title3.bold())
            Picker(proL("عرض القنوات","Channel layout"), selection: $channelLayout) {
                Text(proL("شبكة","Grid")).tag("grid")
                Text(proL("قائمة","List")).tag("list")
            }.pickerStyle(.segmented)''',1)
    p.write_text(s)
    (src / "TVProPlayerExtras.swift").write_text(PRO_EXTRAS)

PRO_PANEL = r'''
    private var proDetails: some View {
        VStack(alignment:.leading,spacing:12) {
            HStack {
                Text(req.title).font(.headline).lineLimit(2)
                Spacer()
                Button { detailPanel = false } label: { Image(systemName:"xmark").frame(width:40,height:40).tvProGlassCircle() }.buttonStyle(.plain)
            }
            Picker("",selection:$detailTab) {
                Text(proL("معلومات","Info")).tag(0)
                Text(proL("الصورة","Picture")).tag(1)
                Text(proL("الصوت","Audio")).tag(2)
                Text(proL("التشغيل","Playback")).tag(3)
            }.pickerStyle(.segmented)
            ScrollView {
                VStack(alignment:.leading,spacing:12) {
                    switch detailTab {
                    case 0:
                        TimelineView(.periodic(from:.now,by:1)) { _ in
                            VStack(alignment:.leading,spacing:9) {
                                infoRow(proL("المحرك","Engine"),isAV ? "AVPlayer" : "VLC")
                                infoRow(proL("الدقة الفعلية","Video resolution"),monitor.resolution)
                                infoRow(isAV ? proL("معدل الإطارات","Frame rate") : proL("الإطارات المعروضة / ثانية","Displayed frames / second"),monitor.format)
                                infoRow(isAV ? proL("معدل البث المعلن","Stream bitrate") : proL("معدل استقبال البيانات","Input throughput"),monitor.bitrate)
                                if !req.isLive { infoRow(proL("المدة","Duration"),monitor.duration) }
                                infoRow(proL("الحالة","Status"),monitor.status)
                                Text(proL("— تعني أن المحرك لم يوفّر القيمة.","— means the engine has not reported a value.")).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        if !req.isLive { Button { monitor.beginning(); detailPanel = false } label: { Label(proL("من البداية","From beginning"),systemImage:"backward.end") } }
                        if !req.isLive && ProDownloads.supports(req.url) {
                            Button {
                                let request = req
                                dismiss()
                                Task { try? await Task.sleep(nanoseconds:400_000_000); ProDownloads.shared.start(request) }
                            } label: { Label(proL("تنزيل وإغلاق المشغل","Download and close player"),systemImage:"arrow.down.circle") }
                        }
                    case 1:
                        Picker(proL("أبعاد الصورة","Aspect ratio"),selection:Binding(get:{monitor.aspect},set:{monitor.picture($0)})) {
                            Text(proL("احتواء","Fit")).tag(0)
                            Text(proL("ملء","Fill")).tag(1)
                            Text(proL("تمديد","Stretch")).tag(2)
                        }.pickerStyle(.segmented)
                        HStack {
                            Image(systemName:"sun.max")
                            Slider(value:$screenBrightness,in:0...1)
                                .onChange(of:screenBrightness) { UIScreen.main.brightness = CGFloat($0) }
                        }
                    case 2:
                        Text(proL("مستوى صوت المشغل","Player volume")).font(.subheadline)
                        HStack {
                            Image(systemName:"speaker.wave.2")
                            Slider(value:Binding(get:{monitor.volume},set:{monitor.sound($0)}),in:0...(isAV ? 1 : 2))
                            Text("\(Int(monitor.volume*100))%").font(.caption.monospacedDigit())
                        }
                        if !isAV, let model = monitor.vlc {
                            Text(proL("المسارات الصوتية","Audio tracks")).font(.subheadline.bold())
                            ForEach(Array(model.audioNames.enumerated()),id:\.offset) { i,name in
                                if i < model.audioIndexes.count {
                                    Button { model.selectAudio(model.audioIndexes[i]); detailPanel = false } label: {
                                        Label(name,systemImage:model.currentAudio == model.audioIndexes[i] ? "checkmark.circle.fill" : "circle")
                                    }
                                }
                            }
                            Text(proL("الترجمة","Subtitles")).font(.subheadline.bold())
                            ForEach(Array(model.subNames.enumerated()),id:\.offset) { i,name in
                                if i < model.subIndexes.count {
                                    Button { model.selectSub(model.subIndexes[i]); detailPanel = false } label: {
                                        Label(name,systemImage:model.currentSub == model.subIndexes[i] ? "checkmark.circle.fill" : "circle")
                                    }
                                }
                            }
                        } else { Text(proL("اختر المسارات والترجمة من أدوات Apple الأصلية.","Use the native Apple controls for audio tracks and subtitles.")).font(.caption).foregroundStyle(.secondary) }
                    default:
                        if !req.isLive {
                            Picker(proL("السرعة","Speed"),selection:Binding(get:{monitor.rate},set:{monitor.speed($0)})) {
                                ForEach([Float(0.5),0.75,1,1.25,1.5,2],id:\.self) { n in Text(String(format:"%g×",n)).tag(n) }
                            }.pickerStyle(.segmented)
                        }
                        if req.isLive && monitor.canGoLive { Button { monitor.goLive(); detailPanel = false } label: { Label(proL("العودة للمباشر","Back to live"),systemImage:"dot.radiowaves.left.and.right") } }
                        Picker(proL("مؤقت النوم","Sleep timer"),selection:$sleepMinutes) {
                            Text(proL("إيقاف","Off")).tag(0)
                            ForEach([15,30,60,90],id:\.self) { n in Text("\(n) min").tag(n) }
                        }
                        .onChange(of:sleepMinutes) { _ in startSleepTimer() }
                        Button { detailPanel = false; rotateScreen() } label: { Label(proL("تدوير الشاشة","Rotate screen"),systemImage:"rotate.right") }
                    }
                }.frame(maxWidth:.infinity,alignment:.leading)
            }
        }.padding(16).foregroundStyle(.white)
            .task(id:detailTab) {
                monitor.resetSampling()
                guard detailTab == 0 else { return }
                while !Task.isCancelled {
                    monitor.sampleVLC()
                    try? await Task.sleep(nanoseconds:1_000_000_000)
                }
            }
            .background(.regularMaterial,in:RoundedRectangle(cornerRadius:22))
            .environment(\.colorScheme,.dark)
    }

    private func infoRow(_ label:String,_ value:String) -> some View {
        HStack(alignment:.top) {
            Text(label).foregroundStyle(.secondary)
            Spacer()
            Text(value).multilineTextAlignment(.trailing)
        }.font(.subheadline)
    }

    private func startSleepTimer() {
        sleepTask?.cancel()
        guard sleepMinutes > 0 else { return }
        let seconds = UInt64(sleepMinutes * 60)
        sleepTask = Task {
            try? await Task.sleep(nanoseconds:seconds * 1_000_000_000)
            if !Task.isCancelled { dismiss() }
        }
    }

    private func rotateScreen() {
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { return }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations:scene.interfaceOrientation.isLandscape ? .portrait : .landscape)) { _ in }
    }
'''
PRO_EXTRAS = r'''import SwiftUI
import AVKit
import MobileVLCKit

func proL(_ ar: String, _ en: String) -> String { AppLanguage.selected.isArabic ? ar : en }

enum ProPlaybackPrefs {
    static var engine: String { UserDefaults.standard.string(forKey: "pro.engine") ?? "auto" }
    static var buffer: Int { let n = UserDefaults.standard.integer(forKey: "pro.buffer"); return [800,1500,3000,5000].contains(n) ? n : 1500 }
    static var hide: Int { let n = UserDefaults.standard.integer(forKey: "pro.hide"); return [3,4,6,10].contains(n) ? n : 4 }
    static var skip: Int32 { let n = UserDefaults.standard.integer(forKey: "pro.skip"); return [10,15,30].contains(n) ? Int32(n) : 10 }
    static var aspect: Int { min(2, max(0, UserDefaults.standard.integer(forKey: "pro.aspect"))) }
}

struct ProPlaybackSettings: View {
    @AppStorage("pro.engine") private var engine = "auto"
    @AppStorage("pro.buffer") private var buffer = 1500
    @AppStorage("pro.hide") private var hide = 4
    @AppStorage("pro.skip") private var skip = 10
    @AppStorage("pro.aspect") private var aspect = 0
    var body: some View {
        Form {
            Section(proL("محرك الفيديو","Playback engine")) {
                Picker(proL("المحرك المفضل","Preferred engine"), selection: $engine) {
                    Text(proL("تلقائي","Automatic")).tag("auto")
                    Text("Apple AVPlayer").tag("av")
                    Text("VLC").tag("vlc")
                }
                Picker(proL("ذاكرة البث VLC","VLC network buffer"), selection: $buffer) {
                    ForEach([800,1500,3000,5000], id: \.self) { n in Text("\(n) ms").tag(n) }
                }
                Text(proL("الذاكرة الأكبر قد تقلل التقطيع لكنها تزيد التأخير. تُطبق عند بدء التشغيل.","Larger buffers may reduce stalls but increase delay. Applied on the next stream.")).font(.footnote).foregroundStyle(.secondary)
            }
            Section(proL("أدوات التحكم","Controls")) {
                Picker(proL("إخفاء الأدوات (VLC)","Hide controls (VLC)"), selection: $hide) {
                    ForEach([3,4,6,10], id: \.self) { n in Text("\(n) s").tag(n) }
                }
                Picker(proL("مدة التخطي (VLC)","Skip interval (VLC)"), selection: $skip) {
                    ForEach([10,15,30], id: \.self) { n in Text("\(n) s").tag(n) }
                }
                Picker(proL("أبعاد الصورة الافتراضية","Default picture fit"), selection: $aspect) {
                    Text(proL("احتواء","Fit")).tag(0)
                    Text(proL("ملء","Fill")).tag(1)
                    Text(proL("تمديد","Stretch")).tag(2)
                }
            }
            Section {
                Button(proL("استعادة الإعدادات الافتراضية","Reset playback settings")) {
                    engine = "auto"; buffer = 1500; hide = 4; skip = 10; aspect = 0
                }
            }
        }.navigationTitle(proL("مشغل الفيديو","Video player"))
    }
}

final class ProPlaybackMonitor: ObservableObject {
    weak var av: AVModel?
    weak var vlc: VLCModel?
    weak var controller: AVPlayerViewController?
    @Published var aspect = ProPlaybackPrefs.aspect
    @Published var rate: Float = 1
    @Published var volume: Double = 1
    @Published var sampledFPS = "—"
    @Published var sampledThroughput = "—"
    private var sample: (time: Date, frames: Double, bytes: Double)?

    func resetSampling() { sample = nil; sampledFPS = "—"; sampledThroughput = "—" }
    func sampleVLC() {
        guard let stats = vlc?.player.media?.stats as? [String:NSNumber],
              let frames = stats["displayedPictures"]?.doubleValue,
              let bytes = stats["readBytes"]?.doubleValue else { resetSampling(); return }
        let now = Date()
        if let prev = sample {
            let elapsed = now.timeIntervalSince(prev.time)
            if elapsed > 0, frames >= prev.frames, bytes >= prev.bytes {
                sampledFPS = String(format:"%.1f FPS",(frames-prev.frames)/elapsed)
                sampledThroughput = String(format:"%.2f Mbps",(bytes-prev.bytes)*8/elapsed/1_000_000)
            }
        }
        sample = (now, frames, bytes)
    }

    func picture(_ n: Int) {
        aspect = n
        if let vc = controller { vc.videoGravity = n == 1 ? .resizeAspectFill : n == 2 ? .resize : .resizeAspect }
        vlc?.setAspect(n)
    }
    func speed(_ n: Float) {
        rate = n
        if let av { av.player.rate = n }
        vlc?.setRate(n)
    }
    func sound(_ n: Double) {
        volume = n
        av?.player.volume = Float(min(1,n))
        vlc?.setVolume(Int(n * 100))
    }
    func beginning() {
        av?.player.seek(to: .zero)
        vlc?.seek(to: 0)
    }
    func goLive() {
        guard let player = av?.player, let item = player.currentItem,
              let range = item.seekableTimeRanges.last?.timeRangeValue else { return }
        let end = CMTimeRangeGetEnd(range)
        guard end.seconds.isFinite else { return }
        player.seek(to: end)
        player.play()
    }
    var canGoLive: Bool {
        guard let range = av?.player.currentItem?.seekableTimeRanges.last?.timeRangeValue else { return false }
        return range.duration.seconds.isFinite && range.duration.seconds > 10
    }
    var resolution: String {
        let s = av?.player.currentItem?.presentationSize ?? vlc?.player.videoSize ?? CGSize.zero
        guard s.width > 0, s.height > 0, s.width.isFinite, s.height.isFinite else { return "—" }
        return "\(Int(s.width)) × \(Int(s.height))"
    }
    var format: String {
        if vlc != nil { return sampledFPS }
        let fps = av?.player.currentItem?.tracks.compactMap { track -> Float? in
            guard let a = track.assetTrack, a.mediaType == .video else { return nil }
            return a.nominalFrameRate
        }.first ?? 0
        return fps > 0 ? String(format: "%.1f FPS", fps) : "—"
    }
    var bitrate: String {
        if vlc != nil { return sampledThroughput }
        guard let b = av?.player.currentItem?.accessLog()?.events.last?.indicatedBitrate, b > 0, b.isFinite else { return "—" }
        return String(format: "%.2f Mbps", b / 1_000_000)
    }
    var duration: String {
        if let d = av?.player.currentItem?.duration.seconds, d.isFinite, d > 0 {
            let n = Int(d)
            return String(format: "%02d:%02d:%02d", n/3600, (n/60)%60, n%60)
        }
        if let d = vlc?.durationText, !d.isEmpty { return d }
        return "—"
    }
    var status: String {
        if let av { return av.player.timeControlStatus == .playing ? proL("يعمل","Playing") : proL("متوقف أو ينتظر البيانات","Paused / buffering") }
        if let vlc { return vlc.isPlaying ? proL("يعمل","Playing") : (vlc.message.isEmpty ? proL("متوقف","Paused") : vlc.message) }
        return "—"
    }
}

struct ProChannelDrawer: View {
    @EnvironmentObject private var store: AppStore
    let currentId: String?
    let onPick: (Item) -> Void
    let onClose: () -> Void
    @State private var query = ""
    @State private var filter = 0
    @State private var results: [Item] = []
    @State private var limit = 100
    @State private var busy = true
    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Label(proL("القنوات","Channels"), systemImage: "tv").font(.headline)
                Spacer()
                Button(action: onClose) { Image(systemName: "xmark").frame(width: 40,height: 40).tvProGlassCircle() }.buttonStyle(.plain)
            }
            TextField(proL("ابحث عن قناة","Find a channel"), text: $query)
                .padding(10).background(Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
            Picker("", selection: $filter) {
                Text(proL("الحالية","Group")).tag(0)
                Text(proL("المفضلة","Saved")).tag(1)
                Text(proL("الأخيرة","Recent")).tag(2)
                Text(proL("الكل","All")).tag(3)
            }.pickerStyle(.segmented)
            if busy { ProgressView().frame(maxWidth:.infinity) }
            ScrollView {
                LazyVStack(spacing: 4) {
                    ForEach(results.prefix(limit)) { item in
                        Button { onPick(item) } label: {
                            HStack(spacing:10) {
                                ArtThumb(item:item,fit:true).frame(width:54,height:38).clipShape(RoundedRectangle(cornerRadius:8))
                                Text(item.displayTitle).font(.subheadline).lineLimit(2)
                                Spacer(minLength:0)
                                if currentId == item.id { Image(systemName:"speaker.wave.2.fill").foregroundStyle(Color.ram) }
                            }.padding(7).background(currentId == item.id ? Color.white.opacity(0.18) : Color.clear,in: RoundedRectangle(cornerRadius:10))
                        }.buttonStyle(.plain)
                    }
                    if results.count > limit { Button(proL("عرض المزيد","Load more")) { limit += 100 }.padding(8) }
                    if !busy && results.isEmpty { Text(proL("لا توجد قنوات","No channels")).foregroundStyle(.secondary).padding() }
                }
            }
        }.padding(14).foregroundStyle(.white)
            .background(.regularMaterial,in:RoundedRectangle(cornerRadius:22))
            .environment(\.colorScheme,.dark)
            .task(id:"\(query)|\(filter)|\(store.catalogRevision)|\(store.favoriteRevision)") {
                busy = true; limit = 100
                let source = filter == 0 ? store.queue : filter == 2 ? store.recents : store.live
                let favorites = store.favorites
                let onlySaved = filter == 1
                let term = query.trimmed
                try? await Task.sleep(nanoseconds:150_000_000)
                guard !Task.isCancelled else { return }
                let found = await Task.detached(priority:.userInitiated) {
                    source.filter { $0.kind == .live && (!onlySaved || favorites.contains($0.id)) && (term.isEmpty || $0.name.localizedStandardContains(term)) }
                }.value
                guard !Task.isCancelled else { return }
                results = found; busy = false
            }
    }
}

struct ProOfflineFile: Codable, Identifiable {
    let id: UUID
    let name: String
    let filename: String
    let bytes: Int64
}

@MainActor final class ProDownloads: ObservableObject {
    static let shared = ProDownloads()
    @Published private(set) var files: [ProOfflineFile] = []
    @Published private(set) var pending: String?
    @Published private(set) var error: String?
    private var running: Task<Void,Never>?
    private let folder: URL
    private init() {
        folder = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("TVProDownloads",isDirectory:true)
        try? FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
        var dir = folder
        var values = URLResourceValues(); values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
        if let d = try? Data(contentsOf:folder.appendingPathComponent("index.json")),
           let list = try? JSONDecoder().decode([ProOfflineFile].self,from:d) {
            files = list.filter { FileManager.default.fileExists(atPath:folder.appendingPathComponent($0.filename).path) }
        }
    }
    static func supports(_ url: URL) -> Bool {
        ["http","https"].contains(url.scheme?.lowercased() ?? "") &&
        ["mp4","m4v","mov","mkv","avi","webm"].contains(url.pathExtension.lowercased())
    }
    private func save() {
        if let d = try? JSONEncoder().encode(files) {
            try? d.write(to:folder.appendingPathComponent("index.json"),options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
        }
    }
    func start(_ request: PlayRequest) {
        guard !request.isLive, Self.supports(request.url), running == nil else { return }
        pending = request.title; error = nil
        running = Task {
            defer { pending = nil; running = nil }
            do {
                let (temp,response) = try await URLSession.shared.download(from:request.url)
                defer { try? FileManager.default.removeItem(at:temp) }
                try Task.checkCancellation()
                guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                      !(http.mimeType ?? "").hasPrefix("text/"),
                      !(http.mimeType ?? "").contains("json") else { throw URLError(.badServerResponse) }
                let id = UUID(), name = id.uuidString + "." + request.url.pathExtension.lowercased()
                let target = folder.appendingPathComponent(name)
                let bytes = Int64((try temp.resourceValues(forKeys:[.fileSizeKey])).fileSize ?? 0)
                guard bytes > 0 else { throw URLError(.zeroByteResource) }
                try FileManager.default.moveItem(at:temp,to:target)
                try? FileManager.default.setAttributes([.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication],ofItemAtPath:target.path)
                files.insert(ProOfflineFile(id:id,name:request.title,filename:name,bytes:bytes),at:0); save()
            } catch {
                if !Task.isCancelled { self.error = proL("تعذر تنزيل الفيديو. تحقق من الرابط والمساحة المتاحة.","Download failed. Check the source and available storage.") }
            }
        }
    }
    func cancel() { running?.cancel() }
    func remove(_ file: ProOfflineFile) {
        try? FileManager.default.removeItem(at:folder.appendingPathComponent(file.filename))
        files.removeAll { $0.id == file.id }; save()
    }
    func request(_ file: ProOfflineFile) -> PlayRequest {
        PlayRequest(title:file.name,url:folder.appendingPathComponent(file.filename),resumeKey:"offline|\(file.id)")
    }
}

struct ProDownloadsView: View {
    @ObservedObject private var library = ProDownloads.shared
    @EnvironmentObject private var store: AppStore
    @State private var offline: PlayRequest?
    var body: some View {
        List {
            if let name = library.pending {
                Section(proL("التحميل الجاري","Downloading")) {
                    ProgressView(name)
                    Button(proL("إلغاء التحميل","Cancel download"),role:.destructive) { library.cancel() }
                }
            }
            if let error = library.error { Text(error).foregroundStyle(.red) }
            Section(proL("ملفات الجهاز","On this device")) {
                ForEach(library.files) { file in
                    Button {
                        let req = library.request(file)
                        store.lastRequest = req
                        offline = req
                    } label: {
                        VStack(alignment:.leading) {
                            Label(file.name,systemImage:"play.circle")
                            Text(ByteCountFormatter.string(fromByteCount:file.bytes,countStyle:.file)).font(.caption).foregroundStyle(.secondary)
                        }
                    }.swipeActions { Button(role:.destructive) { library.remove(file) } label: { Label(proL("حذف","Delete"),systemImage:"trash") } }
                }
                if library.files.isEmpty { Text(proL("اضغط مطولاً على فيلم قابل للتنزيل في المكتبة أو استخدم خيارات المشغل.","Long-press a downloadable movie or use the player options.")).foregroundStyle(.secondary) }
            }
            Text(proL("تنزيل الملفات المباشرة المصرح بها فقط أثناء بقاء التطبيق نشطاً. البث المباشر وHLS غير مشمولين.","Authorized direct files only, while the app remains active. Live and HLS downloads are not supported.")).font(.footnote).foregroundStyle(.secondary)
        }.navigationTitle(proL("التنزيلات","Downloads"))
            .fullScreenCover(item:$offline) { PlayerScreen(req:$0).environmentObject(store) }
    }
}
'''
