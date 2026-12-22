"""Native tab performance, VLC/AV engine hooks, and bug fixes for TV Pro."""


def edit_once(text, old, new, label=""):
    assert old in text, f"Missing expected anchor ({label}): {old[:100]}"
    return text.replace(old, new, 1)


def apply(src):
    # 1. Store.swift: background catalog snapshots, revisions, and group-aware live jump.
    p = src / "Store.swift"
    s = p.read_text()
    s = edit_once(s, '    private var itemsVersion = 0', '''    private var itemsVersion = 0
    var catalogRevision: Int { itemsVersion }
    private(set) var favoriteRevision = 0
    private(set) var movieGroups: [String] = []
    private(set) var seriesGroups: [String] = []
    private(set) var featuredItems: [Item] = []''', "Store.itemsVersion")
    s = edit_once(
        s,
        '        defaults.set(Array(favorites), forKey: "favorites")',
        '        favoriteRevision += 1\n        defaults.set(Array(favorites), forKey: "favorites")',
        "Store.favorites",
    )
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
                    if featured.count < 10 && item.logo != nil && item.url != nil { featured.append(item) }
                case .series:
                    series.append(item)
                    if sg.insert(item.group).inserted { seriesGroups.append(item.group) }
                }
            }
            if featured.count < 5 {
                for ch in live where ch.logo != nil && featured.count < 8 {
                    featured.append(ch)
                }
            }
            if featured.isEmpty { featured = Array(live.prefix(8)) }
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
    s = s.replace('setItems(cached.filter { active.contains($0.sourceId) })', 'await publishItems(cached.filter { active.contains($0.sourceId) })')
    s = s.replace('setItems(items.filter { $0.sourceId != src.id || $0.kind != kind } + result)', 'await publishItems(items.filter { $0.sourceId != src.id || $0.kind != kind } + result)')
    s = s.replace('setItems(items.filter { $0.sourceId != src.id } + result)', 'await publishItems(items.filter { $0.sourceId != src.id } + result)')
    s = edit_once(
        s,
        '            queue = list ?? (liveByGroup[item.group] ?? [])',
        '''            let grp = liveByGroup[item.group] ?? []
            queue = list ?? (grp.count > 1 ? grp : live)''',
        "Store.playQueue",
    )
    s = edit_once(
        s,
        '        if let i = queue.firstIndex(where: { $0.id == item.id }) { queueIndex = i }\n        return startQueued(item)',
        '''        if let i = queue.firstIndex(where: { $0.id == item.id }) { queueIndex = i }
        else {
            let grp = liveByGroup[item.group] ?? []
            queue = grp.count > 1 ? grp : live
            queueIndex = queue.firstIndex(where: { $0.id == item.id }) ?? 0
        }
        return startQueued(item)''',
        "Store.jump",
    )
    p.write_text(s)

    # 2. Player.swift: delegate PlayerScreen to TVProPlayerScreen and upgrade AVModel/VLCModel.
    p = src / "Player.swift"
    s = p.read_text()

    # Engine routing: respect user preference & Auto-PiP on exit, with instant VLC fallback.
    s = edit_once(
        s,
        '        let ext = url.pathExtension.lowercased()',
        '''        let ext = url.pathExtension.lowercased()
        if ProPlaybackPrefs.engine == "vlc" { return .vlc(url) }
        if ProPlaybackPrefs.engine == "av" || ProPlaybackPrefs.autoPiP {
            if ["mkv", "avi", "webm", "flv"].contains(ext) { return .vlc(url) }
            if r.isLive && ext == "ts" && url.path.contains("/live/") {
                if ProPlaybackPrefs.engine != "av" && EnginePrefs.get(url.host) == "vlc" { return .vlc(url) }
                return .av(url.deletingPathExtension().appendingPathExtension("m3u8"), fallback: url)
            }
            if r.isLive && ext.isEmpty {
                if ProPlaybackPrefs.engine != "av" && EnginePrefs.get(url.host) == "vlc" { return .vlc(url) }
                return .av(url.appendingPathExtension("m3u8"), fallback: url)
            }
            return .av(url, fallback: url)
        }''',
        "Engine.initial.prefs",
    )
    start = s.index('        // Xtream commonly offers HLS')
    end = s.index('        // Apple', start)
    s = s[:start] + '''        if ["ts", "mkv", "avi", "webm", "flv", "mpeg", "mpg"].contains(ext) { return .vlc(url) }
        if ext.isEmpty && r.isLive { return .vlc(url) }
''' + s[end:]

    # Route any PlayerScreen presentation directly to TVProPlayerScreen.
    start = s.index('struct PlayerScreen: View {')
    end = s.index('struct ChannelPickerSheet: View {', start)
    s = s[:start] + '''struct PlayerScreen: View {
    let req: PlayRequest
    var body: some View {
        TVProPlayerScreen(req: req)
    }
}

''' + s[end:]

    # Keep AVPlayer background playback & automatic PiP alive on iPhone home screen exit.
    s = edit_once(
        s,
        '        player.allowsExternalPlayback = true',
        '''        player.allowsExternalPlayback = true
        player.audiovisualBackgroundPlaybackPolicy = .continuesIfPossible''',
        "AVModel.backgroundPolicy",
    )

    # Wire AVPlayerScreen & AVPlayerView with ProPlaybackMonitor (keeping full-bleed ignoresSafeArea).
    s = edit_once(
        s,
        '    let onEnded: () -> Void\n\n    init(url: URL, resumeKey:',
        '    let onEnded: () -> Void\n    let monitor: ProPlaybackMonitor?\n\n    init(url: URL, resumeKey:',
        "AVPlayerScreen.prop",
    )
    s = edit_once(
        s,
        'onEnded: @escaping () -> Void, onPiPStart: @escaping () -> Void) {',
        'onEnded: @escaping () -> Void, onPiPStart: @escaping () -> Void, monitor: ProPlaybackMonitor? = nil) {',
        "AVPlayerScreen.init",
    )
    s = edit_once(
        s,
        '        self.onPiPStart = onPiPStart\n        self.onReady',
        '        self.onPiPStart = onPiPStart\n        self.monitor = monitor\n        self.onReady',
        "AVPlayerScreen.assign",
    )
    s = edit_once(
        s,
        'AVPlayerView(model: model, onPiPStart: onPiPStart).ignoresSafeArea()\n            .onAppear { model.updateHandlers(onReady: onReady, onFail: onFail, onEnded: onEnded) }',
        '''AVPlayerView(model: model, onPiPStart: onPiPStart, monitor: monitor).ignoresSafeArea()
            .onAppear {
                model.updateHandlers(onReady: onReady, onFail: onFail, onEnded: onEnded)
                monitor?.vlc = nil
                monitor?.av = model
                monitor?.aspect = ProPlaybackPrefs.aspect
                monitor?.rate = 1
                monitor?.volume = 1
            }''',
        "AVPlayerScreen.body",
    )
    s = edit_once(
        s,
        '    let onPiPStart: () -> Void\n\n    func makeCoordinator()',
        '    let onPiPStart: () -> Void\n    var monitor: ProPlaybackMonitor? = nil\n\n    func makeCoordinator()',
        "AVPlayerView.prop",
    )
    s = edit_once(
        s,
        '        vc.videoGravity = .resizeAspect',
        '''        let a = ProPlaybackPrefs.aspect
        vc.videoGravity = a == 1 ? .resizeAspectFill : a == 2 ? .resize : .resizeAspect
        monitor?.controller = vc''',
        "AVPlayerView.gravity",
    )
    s = edit_once(
        s,
        '        vc.canStartPictureInPictureAutomaticallyFromInline = true',
        '        vc.canStartPictureInPictureAutomaticallyFromInline = ProPlaybackPrefs.autoPiP',
        "AVPlayerView.autoPiP",
    )
    s = edit_once(
        s,
        '    func updateUIViewController(_ vc: AVPlayerViewController, context: Context) {\n        context.coordinator.onPiPStart = onPiPStart\n    }',
        '''    func updateUIViewController(_ vc: AVPlayerViewController, context: Context) {
        context.coordinator.onPiPStart = onPiPStart
        vc.canStartPictureInPictureAutomaticallyFromInline = ProPlaybackPrefs.autoPiP
    }''',
        "AVPlayerView.updateAutoPiP",
    )
    s = edit_once(
        s,
        '        func playerViewControllerDidStartPictureInPicture(_ vc: AVPlayerViewController) {\n            DispatchQueue.main.async { self.onPiPStart() }\n        }',
        '''        func playerViewControllerDidStartPictureInPicture(_ vc: AVPlayerViewController) {
            DispatchQueue.main.async {
                if UIApplication.shared.applicationState == .active {
                    self.onPiPStart()
                }
            }
        }''',
        "AVPlayerView.didStartPiP",
    )

    # Upgrade VLCModel: configurable buffer, watchdog, retry, backToLive, sync delays, remainingText, safe aspect, layout observer.
    s = edit_once(
        s,
        '    private let onEnded: () -> Void\n    private var didResume',
        '''    private let onEnded: () -> Void
    private let onStartupFailure: () -> Bool
    private var startupWatchdog: DispatchWorkItem?
    private var didResume''',
        "VLCModel.fields",
    )
    s = edit_once(
        s,
        '    private var lastBucket = -1',
        '    private var lastBucket = -1\n    private var lastUIUpdate: CFTimeInterval = 0',
        "VLCModel.lastUIUpdate",
    )
    s = edit_once(
        s,
        '    @Published var durationText = ""',
        '''    @Published var durationText = ""
    @Published var remainingText = ""
    @Published var audioDelayMs = 0
    @Published var subDelayMs = 0''',
        "VLCModel.published",
    )
    s = edit_once(
        s,
        '    @Published var aspect = 0',
        '    @Published var aspect = ProPlaybackPrefs.aspect',
        "VLCModel.aspect",
    )
    s = edit_once(
        s,
        'init(url: URL, isLive: Bool, resumeKey: String?, onEnded: @escaping () -> Void) {',
        'init(url: URL, isLive: Bool, resumeKey: String?, onEnded: @escaping () -> Void, onStartupFailure: @escaping () -> Bool = { false }) {',
        "VLCModel.init",
    )
    s = edit_once(
        s,
        '        self.onEnded = onEnded\n        super.init()',
        '        self.onEnded = onEnded\n        self.onStartupFailure = onStartupFailure\n        super.init()',
        "VLCModel.initAssign",
    )
    s = edit_once(
        s,
        'media.addOption(":network-caching=1500")',
        'media.addOption(":network-caching=\\(ProPlaybackPrefs.buffer)")',
        "VLCModel.buffer",
    )
    s = edit_once(
        s,
        '        player.drawable = view\n        player.play()',
        '''        player.drawable = view
        player.play()
        startupWatchdog?.cancel()
        let timeout = DispatchWorkItem { [weak self] in
            guard let self, !self.player.isPlaying else { return }
            if self.onStartupFailure() { return }
            self.failed = true
            self.message = t("Stream unavailable. Check your connection or try another channel.")
        }
        startupWatchdog = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: timeout)''',
        "VLCModel.watchdog",
    )
    s = edit_once(
        s,
        '    func toggle() {\n        if player.isPlaying',
        '''    func retry() {
        retries = 0
        failed = false
        message = t("Loading") + "..."
        player.media = makeMedia()
        player.play()
    }

    func backToLive() {
        retries = 0
        failed = false
        message = t("Loading") + "..."
        player.stop()
        player.media = makeMedia()
        player.play()
    }

    func setAudioDelay(ms: Int) {
        audioDelayMs = ms
        player.currentAudioPlaybackDelay = ms * 1000
    }

    func setSubDelay(ms: Int) {
        subDelayMs = ms
        player.currentVideoSubTitleDelay = ms * 1000
    }

    func toggle() {
        if player.isPlaying''',
        "VLCModel.helpers",
    )
    s = edit_once(
        s,
        '''    func setAspect(_ index: Int) {
        aspect = index
        setCString(nil) { self.player.videoAspectRatio = $0 }
        setCString(nil) { self.player.videoCropGeometry = $0 }
        let b = surface?.bounds ?? .zero
        let screen = "\\(Int(b.width)):\\(Int(b.height))"
        switch index {
        case 1: setCString(screen) { self.player.videoCropGeometry = $0 }
        case 2: setCString(screen) { self.player.videoAspectRatio = $0 }
        case 3: setCString("16:9") { self.player.videoAspectRatio = $0 }
        case 4: setCString("4:3") { self.player.videoAspectRatio = $0 }
        default: break
        }
    }''',
        '''    func setAspect(_ index: Int) {
        aspect = index
        setCString(nil) { self.player.videoAspectRatio = $0 }
        setCString(nil) { self.player.videoCropGeometry = $0 }
        let b = surface?.bounds ?? .zero
        let validBounds = b.width > 10 && b.height > 10
        let screen = "\\(Int(b.width)):\\(Int(b.height))"
        switch index {
        case 1: if validBounds { setCString(screen) { self.player.videoCropGeometry = $0 } }
        case 2: if validBounds { setCString(screen) { self.player.videoAspectRatio = $0 } }
        case 3: setCString("16:9") { self.player.videoAspectRatio = $0 }
        case 4: setCString("4:3") { self.player.videoAspectRatio = $0 }
        default: break
        }
    }''',
        "VLCModel.setAspect",
    )
    s = edit_once(
        s,
        '            case .playing:\n                self.logStart',
        '            case .playing:\n                self.startupWatchdog?.cancel()\n                self.logStart',
        "VLCModel.playing",
    )
    s = edit_once(
        s,
        '                self.refreshTracks()',
        '                self.refreshTracks()\n                self.setAspect(self.aspect)',
        "VLCModel.refreshTracks",
    )
    s = edit_once(
        s,
        '''            self.seekable = self.player.isSeekable
            self.position = Double(self.player.position)
            self.timeText = self.player.time.stringValue ?? ""
            self.durationText = self.player.media?.length.stringValue ?? ""''',
        '''            let now = CFAbsoluteTimeGetCurrent()
            guard now - self.lastUIUpdate >= 0.25 else { return }
            self.lastUIUpdate = now
            let seekable = !self.isLive && self.player.isSeekable
            if self.seekable != seekable { self.seekable = seekable }
            let secsNow = Double(self.player.time.value?.intValue ?? 0) / 1000
            let durNow = Double(self.player.media?.length.value?.intValue ?? 0) / 1000
            if seekable {
                self.position = Double(self.player.position)
                let time = self.player.time.stringValue ?? ""
                let duration = self.player.media?.length.stringValue ?? ""
                let remSec = max(0, Int((durNow - secsNow).rounded()))
                let remaining = durNow > 0
                    ? (remSec >= 3600
                       ? String(format: "-%d:%02d:%02d", remSec / 3600, (remSec / 60) % 60, remSec % 60)
                       : String(format: "-%02d:%02d", remSec / 60, remSec % 60))
                    : ""
                if self.timeText != time { self.timeText = time }
                if self.durationText != duration { self.durationText = duration }
                if self.remainingText != remaining { self.remainingText = remaining }
            }''',
        "VLCModel.timeChanged",
    )
    s = edit_once(
        s,
        '    deinit { player.stop() }',
        '    deinit { startupWatchdog?.cancel(); player.stop() }',
        "VLCModel.deinit",
    )

    # Reapply aspect automatically when orientation/bounds change on VLCSurface.
    s = edit_once(
        s,
        '''struct VLCSurface: UIViewRepresentable {
    let model: VLCModel

    func makeUIView(context: Context) -> UIView {
        let v = UIView()
        v.backgroundColor = .black
        model.attach(to: v)
        return v
    }

    func updateUIView(_ uiView: UIView, context: Context) {}
}''',
        '''final class VLCContainerView: UIView {
    var onBoundsChanged: (() -> Void)?
    private var lastSize: CGSize = .zero
    override func layoutSubviews() {
        super.layoutSubviews()
        if bounds.size != lastSize && bounds.width > 10 && bounds.height > 10 {
            lastSize = bounds.size
            onBoundsChanged?()
        }
    }
}

struct VLCSurface: UIViewRepresentable {
    let model: VLCModel

    func makeUIView(context: Context) -> VLCContainerView {
        let v = VLCContainerView()
        v.backgroundColor = .black
        v.onBoundsChanged = { [weak model] in
            guard let model, model.aspect == 1 || model.aspect == 2 else { return }
            model.setAspect(model.aspect)
        }
        model.attach(to: v)
        return v
    }

    func updateUIView(_ uiView: VLCContainerView, context: Context) {}
}''',
        "VLCSurface.container",
    )
    p.write_text(s)

    # 3. Artwork.swift: use shared memory/disk-friendly image cache.
    p = src / "Artwork.swift"
    s = p.read_text()
    s = edit_once(s, 'AsyncImage(url: url) { phase in', 'TVProCachedImage(url: url) { phase in', "Artwork.cache")
    s = edit_once(s, 'if kind == .live { return LiveName.clean(name) }', 'if kind == .live { return name }', "Artwork.liveTitle")
    p.write_text(s)
