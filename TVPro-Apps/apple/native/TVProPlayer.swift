import SwiftUI
import AVKit
import MobileVLCKit
import UIKit

func proL(_ ar: String, _ en: String) -> String { AppLanguage.selected.isArabic ? ar : en }

// MARK: - Playback preferences

enum ProPlaybackPrefs {
    static var engine: String { UserDefaults.standard.string(forKey: "pro.engine") ?? "auto" }
    static var buffer: Int {
        let n = UserDefaults.standard.integer(forKey: "pro.buffer")
        return [800, 1500, 3000, 5000].contains(n) ? n : 1500
    }
    static var hide: Int {
        let n = UserDefaults.standard.integer(forKey: "pro.hide")
        return [3, 4, 6, 10].contains(n) ? n : 4
    }
    static var skip: Int32 {
        let n = UserDefaults.standard.integer(forKey: "pro.skip")
        return [10, 15, 30].contains(n) ? Int32(n) : 10
    }
    static var aspect: Int { min(4, max(0, UserDefaults.standard.integer(forKey: "pro.aspect"))) }
    static var autoLandscape: Bool {
        UserDefaults.standard.object(forKey: "pro.autoLandscape") == nil
            ? true
            : UserDefaults.standard.bool(forKey: "pro.autoLandscape")
    }
}

// MARK: - Channel monogram & quality helpers

enum ProChannelMonogram {
    static func code(for raw: String) -> String {
        let cleaned = LiveName.clean(raw)
        let rawTokens = cleaned.split { $0.isWhitespace || $0 == "-" || $0 == "_" || $0 == "/" }
        let ignored: Set<String> = ["fhd", "hd", "uhd", "4k", "8k", "sd", "hevc", "h265", "h264", "raw", "vip", "tv"]
        let tokens = rawTokens.map(String.init).filter { !ignored.contains($0.lowercased()) && !$0.isEmpty }
        guard !tokens.isEmpty else { return String(cleaned.prefix(3)).uppercased() }
        if tokens.count == 1 {
            return String(tokens[0].prefix(4)).uppercased()
        }
        var out = ""
        for (idx, tok) in tokens.prefix(3).enumerated() {
            let isLast = idx == min(tokens.count, 3) - 1
            if isLast && tok.allSatisfy({ $0.isNumber }) {
                out += String(tok.prefix(3))
            } else if let ch = tok.first {
                out.append(ch)
            }
        }
        return out.uppercased()
    }

    static func qualityBadge(for resolution: CGSize, fallback item: Item?) -> String? {
        let h = max(resolution.height, 0)
        if h >= 2000 { return "4K" }
        if h >= 1000 { return "FHD" }
        if h >= 700 { return "HD" }
        if h > 0 { return "SD" }
        return item?.badges.first
    }
}

// MARK: - Native AirPlay picker

struct ProAirPlayButton: UIViewRepresentable {
    func makeUIView(context: Context) -> AVRoutePickerView {
        let view = AVRoutePickerView()
        view.tintColor = .white
        view.activeTintColor = UIColor(red: 0.38, green: 0.88, blue: 0.85, alpha: 1)
        view.prioritizesVideoDevices = true
        return view
    }
    func updateUIView(_ uiView: AVRoutePickerView, context: Context) {}
}

// MARK: - Live stream diagnostics & unified controller

final class ProPlaybackMonitor: ObservableObject {
    weak var av: AVModel?
    weak var vlc: VLCModel?
    weak var controller: AVPlayerViewController?

    @Published var aspect: Int = ProPlaybackPrefs.aspect
    @Published var rate: Float = 1
    @Published var volume: Double = 1
    @Published var audioDelayMs: Int = 0
    @Published var subDelayMs: Int = 0
    @Published var sampledFPS: String = "—"
    @Published var sampledFPSNumber: Int = 0
    @Published var sampledThroughput: String = "—"
    @Published var videoSize: CGSize = .zero

    private var sample: (time: Date, frames: Double, bytes: Double)?

    func resetSampling() {
        sample = nil
        sampledFPS = "—"
        sampledFPSNumber = 0
        sampledThroughput = "—"
        videoSize = .zero
    }

    func refreshSample() {
        if let av {
            let size = av.player.currentItem?.presentationSize ?? .zero
            if size.width > 0 && size.height > 0 { videoSize = size }
            let fps = av.player.currentItem?.tracks.compactMap { track -> Float? in
                guard let a = track.assetTrack, a.mediaType == .video else { return nil }
                return a.nominalFrameRate
            }.first ?? 0
            if fps > 0 {
                sampledFPSNumber = Int(fps.rounded())
                sampledFPS = String(format: "%.0f FPS", fps.rounded())
            }
            if let b = av.player.currentItem?.accessLog()?.events.last?.indicatedBitrate, b > 0, b.isFinite {
                sampledThroughput = String(format: "%.1f Mbps", b / 1_000_000)
            }
            return
        }

        guard let vlc else { return }
        let size = vlc.player.videoSize
        if size.width > 0 && size.height > 0 { videoSize = size }

        guard let stats = vlc.player.media?.stats as? [String: NSNumber] else { return }
        let frames = stats["displayedPictures"]?.doubleValue ?? 0
        let bytes = stats["readBytes"]?.doubleValue ?? 0
        let now = Date()
        if let prev = sample {
            let elapsed = now.timeIntervalSince(prev.time)
            if elapsed >= 0.4, frames >= prev.frames, bytes >= prev.bytes {
                let fps = (frames - prev.frames) / elapsed
                if fps > 0.5 && fps < 240 {
                    sampledFPSNumber = Int(fps.rounded())
                    sampledFPS = String(format: "%.0f FPS", fps.rounded())
                }
                let mbps = (bytes - prev.bytes) * 8 / elapsed / 1_000_000
                if mbps > 0.01 {
                    sampledThroughput = String(format: "%.1f Mbps", mbps)
                }
            }
        }
        if sampledThroughput == "—",
           let ib = (stats["inputBitrate"] ?? stats["demuxBitrate"])?.doubleValue, ib > 0 {
            sampledThroughput = String(format: "%.1f Mbps", ib * 8)
        }
        sample = (now, frames, bytes)
    }

    func picture(_ n: Int) {
        aspect = n
        if let vc = controller {
            vc.videoGravity = n == 1 ? .resizeAspectFill : n == 2 ? .resize : .resizeAspect
        }
        vlc?.setAspect(n)
    }

    func speed(_ n: Float) {
        rate = n
        if let av { av.player.rate = n }
        vlc?.setRate(n)
    }

    func sound(_ n: Double) {
        volume = n
        av?.player.volume = Float(min(1, max(0, n)))
        vlc?.setVolume(Int((n * 100).rounded()))
    }

    func setAudioDelay(_ ms: Int) {
        let clamped = min(2000, max(-2000, ms))
        audioDelayMs = clamped
        vlc?.setAudioDelay(ms: clamped)
    }

    func setSubDelay(_ ms: Int) {
        let clamped = min(2000, max(-2000, ms))
        subDelayMs = clamped
        vlc?.setSubDelay(ms: clamped)
    }

    func beginning() {
        av?.player.seek(to: .zero)
        vlc?.seek(to: 0)
    }

    func goLive() {
        if let player = av?.player, let item = player.currentItem,
           let range = item.seekableTimeRanges.last?.timeRangeValue {
            let end = CMTimeRangeGetEnd(range)
            if end.seconds.isFinite {
                player.seek(to: end)
                player.play()
                return
            }
        }
        vlc?.backToLive()
    }

    var canGoLiveAV: Bool {
        guard let range = av?.player.currentItem?.seekableTimeRanges.last?.timeRangeValue else { return false }
        return range.duration.seconds.isFinite && range.duration.seconds > 10
    }

    var resolutionText: String {
        let s = videoSize.width > 0 ? videoSize : (av?.player.currentItem?.presentationSize ?? vlc?.player.videoSize ?? .zero)
        guard s.width > 0, s.height > 0, s.width.isFinite, s.height.isFinite else { return "—" }
        return "\(Int(s.width)) × \(Int(s.height))"
    }

    var shortResolutionTag: String? {
        let s = videoSize.width > 0 ? videoSize : (av?.player.currentItem?.presentationSize ?? vlc?.player.videoSize ?? .zero)
        guard s.height > 0, s.height.isFinite else { return nil }
        return "\(Int(s.height))p"
    }

    var durationText: String {
        if let d = av?.player.currentItem?.duration.seconds, d.isFinite, d > 0 {
            let n = Int(d)
            let h = n / 3600
            let m = (n / 60) % 60
            return h > 0 ? "\(h)h \(m)m" : "\(m)m"
        }
        if let d = vlc?.durationText, !d.isEmpty { return d }
        return "—"
    }

    var statusText: String {
        if let av {
            return av.player.timeControlStatus == .playing
                ? proL("يعمل الآن", "Playing")
                : proL("متوقف / تحميل", "Paused / buffering")
        }
        if let vlc {
            return vlc.isPlaying
                ? proL("يعمل الآن", "Playing")
                : (vlc.message.isEmpty ? proL("متوقف مؤقتاً", "Paused") : vlc.message)
        }
        return "—"
    }

    var engineLabel: String {
        av != nil ? "Apple AVPlayer" : "Alternative (VLC / FFmpeg)"
    }
}

// MARK: - Detail Panel Tabs (Native IPTV Bottom Sheet)

enum ProDetailTab: Int, CaseIterable, Identifiable {
    case info = 0
    case picture = 1
    case audio = 2
    case speed = 3

    var id: Int { rawValue }

    var title: String {
        switch self {
        case .info: return proL("معلومات", "Info")
        case .picture: return proL("الصورة", "Picture")
        case .audio: return proL("تحسين الصوت", "Audio Enhancement")
        case .speed: return proL("السرعة", "Speed")
        }
    }
}

// MARK: - Native IPTV-Inspired Cinema Player Screen

struct TVProPlayerScreen: View {
    @EnvironmentObject var store: AppStore
    @Environment(\.dismiss) private var dismiss

    @State private var req: PlayRequest
    @State private var engine: Engine
    @State private var showChrome = true
    @State private var showChannels = false
    @State private var activeTab: ProDetailTab? = nil
    @State private var showQuickSettings = false
    @State private var attemptedHLS = false

    @StateObject private var monitor = ProPlaybackMonitor()
    @State private var screenBrightness = Double(UIScreen.main.brightness)
    @State private var sleepMinutes = 0
    @State private var sleepTask: Task<Void, Never>?

    init(req: PlayRequest) {
        _req = State(initialValue: req)
        _engine = State(initialValue: Engine.initial(for: req))
    }

    private var isAV: Bool {
        if case .av = engine { return true }
        return false
    }

    private var visibleTabs: [ProDetailTab] {
        req.isLive ? [.info, .picture, .audio] : [.info, .picture, .audio, .speed]
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            // Full-bleed playback surface
            Group {
                switch engine {
                case .av(let url, let fb):
                    AVPlayerScreen(
                        url: url,
                        resumeKey: req.resumeKey,
                        onReady: { if url != fb { EnginePrefs.recordAVSuccess(host: fb.host) } },
                        onFail: {
                            if url != fb { EnginePrefs.recordAVFailure(host: fb.host) }
                            engine = .vlc(fb)
                        },
                        onEnded: { ended() },
                        onPiPStart: { dismiss() },
                        monitor: monitor
                    )
                case .vlc(let url):
                    TVProVLCPlayerView(
                        req: req,
                        url: url,
                        isLive: req.isLive,
                        resumeKey: req.resumeKey,
                        showChrome: $showChrome,
                        showChannels: $showChannels,
                        activeTab: $activeTab,
                        showQuickSettings: $showQuickSettings,
                        sleepMinutes: $sleepMinutes,
                        monitor: monitor,
                        canStep: store.canStep,
                        isFavorite: req.item.map { store.isFavorite($0) } ?? false,
                        onClose: { dismiss() },
                        onToggleFavorite: { if let it = req.item { store.toggleFavorite(it) } },
                        onZap: { zap($0) },
                        onSwitchToAV: { switchToAV() },
                        onSleepChanged: { startSleepTimer() },
                        onRotate: { rotateScreen() },
                        onEnded: { ended() },
                        onStartupFailure: {
                            guard !attemptedHLS, req.isLive,
                                  url.pathExtension.lowercased() == "ts",
                                  url.path.contains("/live/") else { return false }
                            attemptedHLS = true
                            engine = .av(url.deletingPathExtension().appendingPathExtension("m3u8"), fallback: url)
                            return true
                        }
                    )
                }
            }
            .id("\(req.id)|\(isAV)")
            .ignoresSafeArea()

            // Floating compact glass pill for AVPlayer (never shrinks video or covers AVKit corners)
            if isAV && activeTab == nil && !showChannels {
                VStack {
                    avFloatingBar
                        .padding(.top, 10)
                        .padding(.horizontal, 16)
                    Spacer()
                }
            }

            // Native IPTV Bottom Glass Sheet (Info / Picture / Audio Enhancement / Speed)
            if let tab = activeTab {
                Color.black.opacity(0.32)
                    .ignoresSafeArea()
                    .onTapGesture { withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) { activeTab = nil } }

                VStack {
                    Spacer(minLength: 0)
                    bottomDetailSheet(selected: tab)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 12)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }

            // Native IPTV Right-side Floating Glass Channel Drawer
            if showChannels {
                Color.black.opacity(0.28)
                    .ignoresSafeArea()
                    .onTapGesture { withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) { showChannels = false } }

                GeometryReader { geo in
                    HStack {
                        Spacer(minLength: 0)
                        ProChannelDrawer(
                            currentId: req.item?.id,
                            onPick: { item in
                                if let r = store.jump(to: item) { switchTo(r) }
                                withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) { showChannels = false }
                            },
                            onClose: {
                                withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) { showChannels = false }
                            }
                        )
                        .frame(
                            width: min(max(300, geo.size.width * 0.44), min(geo.size.width - 20, 440)),
                            height: max(180, geo.size.height - 20)
                        )
                    }
                    .padding(10)
                }
                .environment(\.layoutDirection, .leftToRight)
                .transition(.move(edge: .trailing).combined(with: .opacity))
            }
        }
        .tint(.white)
        .preferredColorScheme(.dark)
        .statusBarHidden(true)
        .task(id: "\(req.id)|\(isAV)") {
            monitor.resetSampling()
            while !Task.isCancelled {
                monitor.refreshSample()
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
        .onAppear {
            PlayerHub.shared.finishRestore()
            if ProPlaybackPrefs.autoLandscape && UIDevice.current.userInterfaceIdiom == .phone {
                requestOrientation(.landscapeRight)
            }
        }
        .onDisappear {
            sleepTask?.cancel()
            if ProPlaybackPrefs.autoLandscape && UIDevice.current.userInterfaceIdiom == .phone {
                requestOrientation(.portrait)
            }
        }
    }

    // MARK: - AVPlayer floating pill

    private var avFloatingBar: some View {
        HStack(spacing: 8) {
            Button { dismiss() } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 14, weight: .bold))
                    .frame(width: 34, height: 34)
                    .tvProGlassCircle()
            }.buttonStyle(.plain).accessibilityLabel(t("Close"))

            HStack(spacing: 6) {
                Text(req.title).font(.caption.weight(.semibold)).lineLimit(1)
                if let q = ProChannelMonogram.qualityBadge(for: monitor.videoSize, fallback: req.item) {
                    Text(q)
                        .font(.system(size: 9, weight: .heavy))
                        .padding(.horizontal, 5).padding(.vertical, 2)
                        .background(Color.white.opacity(0.18), in: RoundedRectangle(cornerRadius: 4))
                }
                if monitor.sampledFPSNumber > 0 {
                    Text("\(monitor.sampledFPSNumber) FPS")
                        .font(.system(size: 9, weight: .bold))
                        .padding(.horizontal, 5).padding(.vertical, 2)
                        .background(Color.white.opacity(0.14), in: RoundedRectangle(cornerRadius: 4))
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 7)
            .tvProGlassCapsule()
            .frame(maxWidth: 260)

            HStack(spacing: 2) {
                if req.isLive {
                    Button {
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) {
                            activeTab = nil
                            showChannels.toggle()
                        }
                    } label: {
                        Image(systemName: "list.bullet.rectangle")
                            .font(.system(size: 14, weight: .semibold))
                            .frame(width: 34, height: 34)
                    }.buttonStyle(.plain).accessibilityLabel(t("Channel list"))
                }

                Button { openDetail(.info) } label: {
                    Image(systemName: "slider.horizontal.3")
                        .font(.system(size: 14, weight: .semibold))
                        .frame(width: 34, height: 34)
                }.buttonStyle(.plain).accessibilityLabel(proL("خيارات التشغيل", "Playback options"))

                if let item = req.item {
                    Button { store.toggleFavorite(item) } label: {
                        Image(systemName: store.isFavorite(item) ? "heart.fill" : "heart")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(store.isFavorite(item) ? Color(red: 1, green: 0.36, blue: 0.48) : .white)
                            .frame(width: 34, height: 34)
                    }.buttonStyle(.plain)
                }

                Menu {
                    if store.canStep {
                        Button { zap(-1) } label: { Label(t("Previous channel"), systemImage: "backward.end.fill") }
                        Button { zap(1) } label: { Label(t("Next channel"), systemImage: "forward.end.fill") }
                    }
                    Button { engine = .vlc(req.url) } label: {
                        Label(proL("التبديل إلى VLC", "Switch to VLC (FFmpeg)"), systemImage: "play.rectangle")
                    }
                    Button { rotateScreen() } label: {
                        Label(proL("تدوير الشاشة", "Rotate screen"), systemImage: "rotate.right")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 14, weight: .semibold))
                        .frame(width: 34, height: 34)
                }
            }
            .padding(.horizontal, 4)
            .tvProGlassCapsule()
        }
        .foregroundStyle(.white)
        .environment(\.layoutDirection, .leftToRight)
    }

    // MARK: - Native IPTV Bottom Glass Sheet (photo-5.png)

    private func bottomDetailSheet(selected: ProDetailTab) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            // Pill selector row + Close X circle (exact Native IPTV photo-5 layout)
            HStack(spacing: 8) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(visibleTabs) { tab in
                            let isSelected = tab == selected
                            Button {
                                withAnimation(.easeInOut(duration: 0.18)) { activeTab = tab }
                            } label: {
                                Text(tab.title)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(isSelected ? Color.black : Color.white)
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 9)
                                    .background {
                                        if isSelected {
                                            Capsule().fill(Color.white)
                                        } else {
                                            Capsule().fill(Color.clear).tvProGlassCapsule()
                                        }
                                    }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                Spacer(minLength: 8)

                Button {
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) { activeTab = nil }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 38, height: 38)
                        .tvProGlassCircle()
                }
                .buttonStyle(.plain)
            }

            // Frosted glass content card
            VStack(alignment: .leading, spacing: 14) {
                // Grabber bar
                HStack {
                    Spacer()
                    Capsule().fill(Color.white.opacity(0.32)).frame(width: 38, height: 4)
                    Spacer()
                }
                .padding(.top, 2)

                ScrollView(showsIndicators: false) {
                    VStack(alignment: .leading, spacing: 14) {
                        switch selected {
                        case .info:
                            infoTabContent
                        case .picture:
                            pictureTabContent
                        case .audio:
                            audioTabContent
                        case .speed:
                            speedTabContent
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 230)
            }
            .padding(.horizontal, 20)
            .padding(.top, 10)
            .padding(.bottom, 18)
            .tvProGlassPanel(26)
        }
        .foregroundStyle(.white)
        .frame(maxWidth: 740)
    }

    private var infoTabContent: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(req.title)
                        .font(.title3.weight(.bold))
                        .lineLimit(2)

                    HStack(spacing: 6) {
                        if let q = ProChannelMonogram.qualityBadge(for: monitor.videoSize, fallback: req.item) {
                            infoBadge(q)
                        }
                        if monitor.sampledFPSNumber > 0 {
                            infoBadge("\(monitor.sampledFPSNumber) FPS")
                        }
                        if req.isLive {
                            HStack(spacing: 4) {
                                Circle().fill(Color.red).frame(width: 6, height: 6)
                                Text("LIVE").font(.system(size: 11, weight: .heavy))
                            }
                            .padding(.horizontal, 8).padding(.vertical, 3)
                            .background(Color.red.opacity(0.22), in: RoundedRectangle(cornerRadius: 6))
                        }
                    }

                    // Compact technical summary line (like Native IPTV photo-5)
                    let summaryParts: [String] = [
                        req.isLive ? nil : (monitor.durationText != "—" ? monitor.durationText : nil),
                        req.item?.year,
                        monitor.shortResolutionTag.map { "(\($0))" },
                        monitor.sampledThroughput != "—" ? monitor.sampledThroughput : nil,
                        monitor.sampledFPSNumber > 0 ? "\(monitor.sampledFPSNumber) fps" : nil
                    ].compactMap { $0 }

                    if !summaryParts.isEmpty {
                        Text(summaryParts.joined(separator: "  ·  "))
                            .font(.subheadline)
                            .foregroundStyle(.white.opacity(0.85))
                    }

                    Text("\(proL("مشغّل الفيديو", "Video Player")): \(monitor.engineLabel) · \(monitor.resolutionText) · \(monitor.statusText)")
                        .font(.footnote)
                        .foregroundStyle(.white.opacity(0.70))
                }

                Spacer(minLength: 8)

                VStack(alignment: .trailing, spacing: 8) {
                    if !req.isLive {
                        Button {
                            monitor.beginning()
                            activeTab = nil
                        } label: {
                            Label(proL("من البداية", "From Beginning"), systemImage: "play.fill")
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 16)
                                .padding(.vertical, 10)
                                .tvProGlassCapsule()
                        }
                        .buttonStyle(.plain)
                    } else if monitor.canGoLiveAV || !isAV {
                        Button {
                            monitor.goLive()
                            activeTab = nil
                        } label: {
                            Label(proL("العودة للمباشر", "Back to Live"), systemImage: "dot.radiowaves.left.and.right")
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 10)
                                .tvProGlassCapsule()
                        }
                        .buttonStyle(.plain)
                    }

                    if !req.isLive && ProDownloads.supports(req.url) {
                        Button {
                            let request = req
                            dismiss()
                            Task {
                                try? await Task.sleep(nanoseconds: 400_000_000)
                                ProDownloads.shared.start(request)
                            }
                        } label: {
                            Label(proL("تنزيل", "Download"), systemImage: "arrow.down.circle")
                                .font(.caption.weight(.semibold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .tvProGlassCapsule()
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            Divider().overlay(Color.white.opacity(0.14))

            HStack(spacing: 18) {
                statPill(proL("الدقة", "Resolution"), monitor.resolutionText)
                statPill(proL("الإطارات", "Frame Rate"), monitor.sampledFPS)
                statPill(proL("التدفق", "Bitrate"), monitor.sampledThroughput)
            }
        }
    }

    private var pictureTabContent: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(proL("أبعاد الصورة", "Aspect Ratio")).font(.subheadline.weight(.semibold)).foregroundStyle(.white.opacity(0.8))
            let aspectLabels: [(Int, String)] = isAV
                ? [(0, proL("احتواء", "Fit")), (1, proL("ملء", "Fill")), (2, proL("تمديد", "Stretch"))]
                : [(0, proL("احتواء", "Fit")), (1, proL("ملء", "Fill")), (2, proL("تمديد", "Stretch")), (3, "16:9"), (4, "4:3")]

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(aspectLabels, id: \.0) { idx, label in
                        let active = monitor.aspect == idx
                        Button { monitor.picture(idx) } label: {
                            Text(label)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(active ? .black : .white)
                                .padding(.horizontal, 16).padding(.vertical, 9)
                                .background(active ? Color.white : Color.white.opacity(0.14), in: Capsule())
                        }.buttonStyle(.plain)
                    }
                }
            }

            HStack(spacing: 12) {
                Image(systemName: "sun.max.fill").foregroundStyle(.white.opacity(0.85))
                Slider(value: $screenBrightness, in: 0.05...1)
                    .tint(.white)
                    .onChange(of: screenBrightness) { newValue in
                        UIScreen.main.brightness = CGFloat(newValue)
                    }
                Text("\(Int(screenBrightness * 100))%")
                    .font(.caption.monospacedDigit())
                    .frame(width: 42, alignment: .trailing)
            }

            HStack(spacing: 10) {
                Button {
                    activeTab = nil
                    rotateScreen()
                } label: {
                    Label(proL("تدوير الشاشة", "Rotate Screen"), systemImage: "rotate.right")
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 14).padding(.vertical, 9)
                        .tvProGlassCapsule()
                }.buttonStyle(.plain)

                Button {
                    if isAV { engine = .vlc(req.url) } else { switchToAV() }
                    activeTab = nil
                } label: {
                    Label(isAV ? proL("التبديل إلى VLC", "Switch to VLC") : proL("التبديل إلى Apple", "Switch to Apple Player"),
                          systemImage: "arrow.triangle.2.circlepath")
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 14).padding(.vertical, 9)
                        .tvProGlassCapsule()
                }.buttonStyle(.plain)
            }
        }
    }

    private var audioTabContent: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Image(systemName: monitor.volume <= 0.01 ? "speaker.slash.fill" : "speaker.wave.2.fill")
                Slider(value: Binding(get: { monitor.volume }, set: { monitor.sound($0) }), in: 0...(isAV ? 1 : 2))
                    .tint(monitor.volume > 1.0 ? Color(red: 0.38, green: 0.88, blue: 0.85) : .white)
                Text("\(Int((monitor.volume * 100).rounded()))%")
                    .font(.caption.monospacedDigit().weight(.semibold))
                    .frame(width: 46, alignment: .trailing)
            }

            if !isAV {
                // Real VLC audio & subtitle sync controls (Native IPTV "Sync")
                HStack(spacing: 14) {
                    syncControl(
                        title: proL("مزامنة الصوت", "Audio Sync"),
                        valueMs: monitor.audioDelayMs,
                        onStep: { monitor.setAudioDelay(monitor.audioDelayMs + $0) },
                        onReset: { monitor.setAudioDelay(0) }
                    )
                    syncControl(
                        title: proL("مزامنة الترجمة", "Subtitle Sync"),
                        valueMs: monitor.subDelayMs,
                        onStep: { monitor.setSubDelay(monitor.subDelayMs + $0) },
                        onReset: { monitor.setSubDelay(0) }
                    )
                }

                if let model = monitor.vlc {
                    if !model.audioNames.isEmpty {
                        Text(proL("المسارات الصوتية", "Audio Tracks")).font(.caption.weight(.bold)).foregroundStyle(.white.opacity(0.7))
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(Array(model.audioNames.enumerated()), id: \.offset) { i, name in
                                    if i < model.audioIndexes.count {
                                        let active = model.currentAudio == model.audioIndexes[i]
                                        Button { model.selectAudio(model.audioIndexes[i]) } label: {
                                            Text(name)
                                                .font(.caption.weight(.semibold))
                                                .foregroundStyle(active ? .black : .white)
                                                .padding(.horizontal, 12).padding(.vertical, 7)
                                                .background(active ? Color.white : Color.white.opacity(0.14), in: Capsule())
                                        }.buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                    }

                    if !model.subNames.isEmpty {
                        Text(proL("الترجمة", "Subtitles")).font(.caption.weight(.bold)).foregroundStyle(.white.opacity(0.7))
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(Array(model.subNames.enumerated()), id: \.offset) { i, name in
                                    if i < model.subIndexes.count {
                                        let active = model.currentSub == model.subIndexes[i]
                                        Button { model.selectSub(model.subIndexes[i]) } label: {
                                            Text(name)
                                                .font(.caption.weight(.semibold))
                                                .foregroundStyle(active ? .black : .white)
                                                .padding(.horizontal, 12).padding(.vertical, 7)
                                                .background(active ? Color.white : Color.white.opacity(0.14), in: Capsule())
                                        }.buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                Text(proL("اختر المسارات الصوتية والترجمة من أدوات Apple، أو بدّل إلى VLC لدعم تعزيز الصوت حتى 200% ومزامنة الصوت والترجمة.", "Use Apple player controls for tracks, or switch to VLC for 200% volume boost and audio/subtitle sync."))
                    .font(.caption)
                    .foregroundStyle(.white.opacity(0.7))
            }
        }
    }

    private var speedTabContent: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(proL("سرعة التشغيل", "Playback Speed")).font(.subheadline.weight(.semibold)).foregroundStyle(.white.opacity(0.8))
            HStack(spacing: 8) {
                ForEach([Float(0.5), 0.75, 1.0, 1.25, 1.5, 2.0], id: \.self) { r in
                    let active = abs(monitor.rate - r) < 0.01
                    Button { monitor.speed(r) } label: {
                        Text(String(format: "%g×", r))
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(active ? .black : .white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(active ? Color.white : Color.white.opacity(0.14), in: Capsule())
                    }.buttonStyle(.plain)
                }
            }

            HStack {
                Text(proL("مؤقت النوم", "Sleep Timer")).font(.subheadline.weight(.semibold)).foregroundStyle(.white.opacity(0.8))
                Spacer()
                ForEach([0, 15, 30, 60, 90], id: \.self) { m in
                    let active = sleepMinutes == m
                    Button {
                        sleepMinutes = m
                        startSleepTimer()
                    } label: {
                        Text(m == 0 ? proL("إيقاف", "Off") : "\(m)m")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(active ? .black : .white)
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(active ? Color.white : Color.white.opacity(0.14), in: Capsule())
                    }.buttonStyle(.plain)
                }
            }
        }
    }

    private func syncControl(title: String, valueMs: Int, onStep: @escaping (Int) -> Void, onReset: @escaping () -> Void) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(title).font(.caption.weight(.semibold)).foregroundStyle(.white.opacity(0.75))
                Spacer()
                Button(action: onReset) {
                    Text(valueMs == 0 ? "0 ms" : String(format: "%+d ms", valueMs))
                        .font(.caption.monospacedDigit().weight(.bold))
                        .foregroundStyle(valueMs == 0 ? .white.opacity(0.7) : Color(red: 0.38, green: 0.88, blue: 0.85))
                }.buttonStyle(.plain)
            }
            HStack(spacing: 8) {
                Button { onStep(-50) } label: {
                    Text("-50ms").font(.caption.weight(.semibold)).frame(maxWidth: .infinity).padding(.vertical, 7)
                        .background(Color.white.opacity(0.14), in: Capsule())
                }.buttonStyle(.plain)
                Button { onStep(50) } label: {
                    Text("+50ms").font(.caption.weight(.semibold)).frame(maxWidth: .infinity).padding(.vertical, 7)
                        .background(Color.white.opacity(0.14), in: Capsule())
                }.buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func infoBadge(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 11, weight: .bold))
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(Color.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(Color.white.opacity(0.22), lineWidth: 0.75))
    }

    private func statPill(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption2).foregroundStyle(.white.opacity(0.6))
            Text(value).font(.footnote.monospacedDigit().weight(.semibold))
        }
    }

    // MARK: - Helpers

    private func openDetail(_ tab: ProDetailTab) {
        if let m = monitor.vlc {
            monitor.aspect = m.aspect
            monitor.rate = m.rate
            monitor.volume = Double(m.volume) / 100
            monitor.audioDelayMs = m.audioDelayMs
            monitor.subDelayMs = m.subDelayMs
        }
        if let p = monitor.av?.player {
            monitor.volume = Double(p.volume)
            if p.rate > 0 { monitor.rate = p.rate }
        }
        screenBrightness = Double(UIScreen.main.brightness)
        withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) {
            showChannels = false
            showQuickSettings = false
            activeTab = tab
        }
    }

    private func switchToAV() {
        let url = req.url
        let candidate = req.isLive && url.pathExtension.lowercased() == "ts" && url.path.contains("/live/")
            ? url.deletingPathExtension().appendingPathExtension("m3u8")
            : url
        engine = .av(candidate, fallback: url)
    }

    private func switchTo(_ r: PlayRequest) {
        req = r
        attemptedHLS = false
        activeTab = nil
        showQuickSettings = false
        monitor.aspect = ProPlaybackPrefs.aspect
        monitor.rate = 1
        monitor.volume = 1
        monitor.audioDelayMs = 0
        monitor.subDelayMs = 0
        engine = Engine.initial(for: r)
        showChrome = true
    }

    private func zap(_ delta: Int) {
        if let r = store.zap(by: delta) { switchTo(r) }
    }

    private func ended() {
        if req.isEpisode, let r = store.zap(by: 1) { switchTo(r) }
    }

    private func startSleepTimer() {
        sleepTask?.cancel()
        guard sleepMinutes > 0 else { return }
        let seconds = UInt64(sleepMinutes * 60)
        sleepTask = Task {
            try? await Task.sleep(nanoseconds: seconds * 1_000_000_000)
            if !Task.isCancelled { await MainActor.run { dismiss() } }
        }
    }

    private func rotateScreen() {
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { return }
        let target: UIInterfaceOrientationMask = scene.interfaceOrientation.isLandscape ? .portrait : .landscapeRight
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: target)) { _ in }
    }

    private func requestOrientation(_ mask: UIInterfaceOrientationMask) {
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { return }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { _ in }
    }
}

// MARK: - Native IPTV-Style VLC Cinema Overlay View (photo-6.jpg & photo-7.jpg)

struct TVProVLCPlayerView: View {
    let req: PlayRequest
    let isLive: Bool
    @Binding var showChrome: Bool
    @Binding var showChannels: Bool
    @Binding var activeTab: ProDetailTab?
    @Binding var showQuickSettings: Bool
    @Binding var sleepMinutes: Int

    @ObservedObject var monitor: ProPlaybackMonitor
    let canStep: Bool
    let isFavorite: Bool
    let onClose: () -> Void
    let onToggleFavorite: () -> Void
    let onZap: (Int) -> Void
    let onSwitchToAV: () -> Void
    let onSleepChanged: () -> Void
    let onRotate: () -> Void

    @StateObject private var model: VLCModel
    @State private var hideTask: Task<Void, Never>?
    @State private var hud: (icon: String, text: String)?
    @State private var hudTask: Task<Void, Never>?
    @State private var lastDragY: CGFloat = 0
    @State private var pausedSince: Date?
    @State private var liveDelaySeconds: Int = 0
    @State private var quickSettingsSubmenu: Int = 0 // 0 root, 1 aspect, 2 sleep, 3 sync

    init(
        req: PlayRequest,
        url: URL,
        isLive: Bool,
        resumeKey: String?,
        showChrome: Binding<Bool>,
        showChannels: Binding<Bool>,
        activeTab: Binding<ProDetailTab?>,
        showQuickSettings: Binding<Bool>,
        sleepMinutes: Binding<Int>,
        monitor: ProPlaybackMonitor,
        canStep: Bool,
        isFavorite: Bool,
        onClose: @escaping () -> Void,
        onToggleFavorite: @escaping () -> Void,
        onZap: @escaping (Int) -> Void,
        onSwitchToAV: @escaping () -> Void,
        onSleepChanged: @escaping () -> Void,
        onRotate: @escaping () -> Void,
        onEnded: @escaping () -> Void,
        onStartupFailure: @escaping () -> Bool
    ) {
        self.req = req
        self.isLive = isLive
        _showChrome = showChrome
        _showChannels = showChannels
        _activeTab = activeTab
        _showQuickSettings = showQuickSettings
        _sleepMinutes = sleepMinutes
        self.monitor = monitor
        self.canStep = canStep
        self.isFavorite = isFavorite
        self.onClose = onClose
        self.onToggleFavorite = onToggleFavorite
        self.onZap = onZap
        self.onSwitchToAV = onSwitchToAV
        self.onSleepChanged = onSleepChanged
        self.onRotate = onRotate
        _model = StateObject(wrappedValue: VLCModel(
            url: url,
            isLive: isLive,
            resumeKey: resumeKey,
            onEnded: onEnded,
            onStartupFailure: onStartupFailure
        ))
    }

    private var chromeVisible: Bool {
        showChrome && activeTab == nil && !showChannels
    }

    var body: some View {
        ZStack {
            VLCSurface(model: model)
                .ignoresSafeArea()

            // Interactive brightness/volume & tap zones
            HStack(spacing: 0) {
                gestureZone(left: true)
                gestureZone(left: false)
            }
            .ignoresSafeArea()

            // Cinema scrims when controls are visible
            if chromeVisible {
                VStack(spacing: 0) {
                    LinearGradient(colors: [Color.black.opacity(0.68), .clear], startPoint: .top, endPoint: .bottom)
                        .frame(height: 110)
                    Spacer()
                    LinearGradient(colors: [.clear, Color.black.opacity(0.82)], startPoint: .top, endPoint: .bottom)
                        .frame(height: 220)
                }
                .ignoresSafeArea()
                .allowsHitTesting(false)
                .transition(.opacity)
            }

            // Gesture HUD (brightness / volume / double-tap skip)
            if let h = hud {
                VStack(spacing: 6) {
                    Image(systemName: h.icon).font(.title2.weight(.semibold))
                    if !h.text.isEmpty {
                        Text(h.text).font(.headline.monospacedDigit())
                    }
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 22).padding(.vertical, 16)
                .tvProGlassPanel(20)
                .allowsHitTesting(false)
            }

            // Loading / error toast
            if !model.message.isEmpty {
                HStack(spacing: 10) {
                    if !model.failed { ProgressView().tint(.white) }
                    Text(model.message)
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(model.failed ? Color.red : Color.white)
                    if model.failed {
                        Button(t("Retry")) { model.retry() }
                            .font(.subheadline.bold())
                            .padding(.horizontal, 12).padding(.vertical, 6)
                            .background(Color.white.opacity(0.18), in: Capsule())
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 12)
                .tvProGlassPanel(16)
                .padding(.horizontal, 24)
            }

            // Main Native IPTV Chrome (LTR transport layout)
            if chromeVisible {
                VStack(spacing: 0) {
                    topBar
                    Spacer(minLength: 8)
                    if model.message.isEmpty {
                        centerTransport
                    }
                    Spacer(minLength: 8)
                    bottomCinemaControls
                }
                .padding(.horizontal, 20)
                .padding(.top, 12)
                .padding(.bottom, 14)
                .environment(\.layoutDirection, .leftToRight)
                .transition(.opacity)
            }

            // Native IPTV Floating Settings Popover (photo-7.jpg)
            if showQuickSettings && chromeVisible {
                Color.black.opacity(0.001)
                    .ignoresSafeArea()
                    .onTapGesture {
                        withAnimation(.easeInOut(duration: 0.18)) {
                            showQuickSettings = false
                            quickSettingsSubmenu = 0
                        }
                    }

                VStack {
                    Spacer()
                    HStack {
                        Spacer()
                        quickSettingsPopover
                            .padding(.trailing, 20)
                            .padding(.bottom, 108)
                    }
                }
                .environment(\.layoutDirection, .leftToRight)
                .transition(.scale(scale: 0.94, anchor: .bottomTrailing).combined(with: .opacity))
            }
        }
        .onAppear {
            monitor.av = nil
            monitor.controller = nil
            monitor.vlc = model
            monitor.aspect = ProPlaybackPrefs.aspect
            monitor.rate = model.rate
            monitor.volume = Double(model.volume) / 100
            scheduleHide()
        }
        .onDisappear {
            hideTask?.cancel()
            hudTask?.cancel()
        }
        .onChange(of: model.isPlaying) { playing in
            if playing {
                pausedSince = nil
                scheduleHide()
            } else {
                if isLive && pausedSince == nil { pausedSince = Date() }
                hideTask?.cancel()
                withAnimation { showChrome = true }
            }
        }
        .onChange(of: activeTab) { tab in
            if tab != nil { hideTask?.cancel() } else { scheduleHide() }
        }
        .onChange(of: showChannels) { open in
            if open { hideTask?.cancel() } else { scheduleHide() }
        }
        .task(id: isLive) {
            guard isLive else { return }
            while !Task.isCancelled {
                if let pausedSince, !model.isPlaying {
                    liveDelaySeconds = Int(Date().timeIntervalSince(pausedSince))
                }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    // MARK: - Top Bar (photo-6.jpg: Close + PiP/AirPlay capsule on left, Volume capsule on right)

    private var topBar: some View {
        HStack(spacing: 10) {
            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 42, height: 42)
                    .tvProGlassCircle()
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("Close"))

            // PiP (Apple Player handoff) + AirPlay + Channels capsule
            HStack(spacing: 2) {
                Button {
                    scheduleHide()
                    onSwitchToAV()
                } label: {
                    Image(systemName: "pip.enter")
                        .font(.system(size: 16, weight: .semibold))
                        .frame(width: 42, height: 40)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("Apple player"))

                ProAirPlayButton()
                    .frame(width: 42, height: 40)
                    .accessibilityLabel("AirPlay")

                if isLive {
                    Button {
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) {
                            showQuickSettings = false
                            activeTab = nil
                            showChannels = true
                        }
                    } label: {
                        Image(systemName: "list.bullet.rectangle")
                            .font(.system(size: 16, weight: .semibold))
                            .frame(width: 42, height: 40)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(t("Channel list"))
                }
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 4)
            .tvProGlassCapsule()

            Spacer(minLength: 10)

            // Liquid Glass Volume Slider Capsule (photo-6.jpg top-right)
            HStack(spacing: 10) {
                Text("\(model.volume)%")
                    .font(.caption.monospacedDigit().weight(.semibold))
                    .foregroundStyle(model.volume > 100 ? Color(red: 0.38, green: 0.88, blue: 0.85) : .white)
                    .frame(width: 40, alignment: .trailing)

                Slider(
                    value: Binding(
                        get: { Double(model.volume) },
                        set: { val in
                            model.setVolume(Int(val.rounded()))
                            monitor.volume = val / 100
                            scheduleHide()
                        }
                    ),
                    in: 0...200
                )
                .tint(.white)
                .frame(width: 110)

                Button {
                    if model.volume > 0 { model.setVolume(0) } else { model.setVolume(100) }
                    monitor.volume = Double(model.volume) / 100
                    scheduleHide()
                } label: {
                    Image(systemName: model.volume == 0 ? "speaker.slash.fill" : "speaker.wave.2.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 7)
            .tvProGlassCapsule()
        }
    }

    // MARK: - Center Transport (photo-6.jpg: -10s / Pause / +10s glass circles)

    private var centerTransport: some View {
        HStack(spacing: 30) {
            if model.seekable {
                Button {
                    model.skip(-ProPlaybackPrefs.skip)
                    flash("gobackward", "\(ProPlaybackPrefs.skip)s")
                    scheduleHide()
                } label: {
                    Image(systemName: "gobackward.\(ProPlaybackPrefs.skip)")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 56, height: 56)
                        .tvProGlassCircle()
                }
                .buttonStyle(.plain)
            } else if isLive && canStep {
                Button {
                    onZap(-1)
                    scheduleHide()
                } label: {
                    Image(systemName: "backward.end.fill")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 54, height: 54)
                        .tvProGlassCircle()
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("Previous channel"))
            }

            Button {
                model.toggle()
                scheduleHide()
            } label: {
                Image(systemName: model.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 74, height: 74)
                    .tvProGlassCircle()
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t(model.isPlaying ? "Pause" : "Play"))

            if model.seekable {
                Button {
                    model.skip(ProPlaybackPrefs.skip)
                    flash("goforward", "\(ProPlaybackPrefs.skip)s")
                    scheduleHide()
                } label: {
                    Image(systemName: "goforward.\(ProPlaybackPrefs.skip)")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 56, height: 56)
                        .tvProGlassCircle()
                }
                .buttonStyle(.plain)
            } else if isLive && canStep {
                Button {
                    onZap(1)
                    scheduleHide()
                } label: {
                    Image(systemName: "forward.end.fill")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 54, height: 54)
                        .tvProGlassCircle()
                }
                .buttonStyle(.plain)
                .accessibilityLabel(t("Next channel"))
            }
        }
    }

    // MARK: - Bottom Cinema Controls (photo-6.jpg & photo-7.jpg)

    private var bottomCinemaControls: some View {
        VStack(alignment: .leading, spacing: 10) {
            // Row 1: Title + Live Badges on Left, Quick Capsule on Right
            HStack(alignment: .bottom, spacing: 12) {
                HStack(spacing: 8) {
                    Text(req.title)
                        .font(.title3.weight(.bold))
                        .foregroundStyle(.white)
                        .lineLimit(1)
                        .shadow(color: .black.opacity(0.6), radius: 4, y: 1)

                    if let q = ProChannelMonogram.qualityBadge(for: monitor.videoSize, fallback: req.item) {
                        badgeChip(q)
                    }
                    if monitor.sampledFPSNumber > 0 {
                        badgeChip("\(monitor.sampledFPSNumber) FPS")
                    }
                    if req.item != nil {
                        Button(action: onToggleFavorite) {
                            Image(systemName: isFavorite ? "heart.fill" : "heart")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(isFavorite ? Color(red: 1, green: 0.36, blue: 0.48) : .white.opacity(0.85))
                                .frame(width: 30, height: 30)
                        }.buttonStyle(.plain)
                    }
                }

                Spacer(minLength: 8)

                // Right glass action capsule (Settings ⚙️ · Audio tracks · Subtitles)
                HStack(spacing: 4) {
                    Button {
                        withAnimation(.easeInOut(duration: 0.18)) {
                            quickSettingsSubmenu = 0
                            showQuickSettings.toggle()
                        }
                        if showQuickSettings { hideTask?.cancel() } else { scheduleHide() }
                    } label: {
                        Image(systemName: "gearshape")
                            .font(.system(size: 16, weight: .semibold))
                            .frame(width: 40, height: 38)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(t("Settings"))

                    Menu {
                        if model.audioNames.isEmpty {
                            Text(proL("مسار الصوت الافتراضي", "Default audio track"))
                        } else {
                            ForEach(Array(model.audioNames.enumerated()), id: \.offset) { i, name in
                                if i < model.audioIndexes.count {
                                    Button {
                                        model.selectAudio(model.audioIndexes[i])
                                        scheduleHide()
                                    } label: {
                                        Label(name, systemImage: model.currentAudio == model.audioIndexes[i] ? "checkmark" : "")
                                    }
                                }
                            }
                        }
                    } label: {
                        Image(systemName: "waveform")
                            .font(.system(size: 16, weight: .semibold))
                            .frame(width: 40, height: 38)
                    }
                    .accessibilityLabel(t("Audio"))

                    Menu {
                        if model.subNames.isEmpty {
                            Text(proL("لا توجد ترجمة متاحة", "No subtitles available"))
                        } else {
                            ForEach(Array(model.subNames.enumerated()), id: \.offset) { i, name in
                                if i < model.subIndexes.count {
                                    Button {
                                        model.selectSub(model.subIndexes[i])
                                        scheduleHide()
                                    } label: {
                                        Label(name, systemImage: model.currentSub == model.subIndexes[i] ? "checkmark" : "")
                                    }
                                }
                            }
                        }
                    } label: {
                        Image(systemName: "captions.bubble")
                            .font(.system(size: 16, weight: .semibold))
                            .frame(width: 40, height: 38)
                    }
                    .accessibilityLabel(t("Subtitles"))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 6)
                .tvProGlassCapsule()
            }

            // Row 2: Progress scrub bar (VOD) or Red Live Bar + Back to Live pill (Live TV)
            if model.seekable {
                VStack(spacing: 4) {
                    Slider(
                        value: Binding(
                            get: { model.position },
                            set: { model.seek(to: $0); scheduleHide() }
                        ),
                        in: 0...1
                    )
                    .tint(.white)

                    HStack {
                        Text(model.timeText)
                        Spacer()
                        Text(model.remainingText.isEmpty ? model.durationText : model.remainingText)
                    }
                    .font(.caption.monospacedDigit().weight(.medium))
                    .foregroundStyle(.white.opacity(0.85))
                }
            } else if isLive {
                VStack(alignment: .leading, spacing: 8) {
                    // Sleek red live bar like Native IPTV photo-7.jpg
                    GeometryReader { g in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.white.opacity(0.22))
                            Capsule()
                                .fill(Color(red: 1.0, green: 0.34, blue: 0.34))
                                .frame(width: liveDelaySeconds > 2 ? g.size.width * 0.72 : g.size.width)
                        }
                    }
                    .frame(height: 5)

                    if liveDelaySeconds > 2 || !model.isPlaying {
                        Button {
                            liveDelaySeconds = 0
                            pausedSince = nil
                            model.backToLive()
                            scheduleHide()
                        } label: {
                            HStack(spacing: 6) {
                                Circle().fill(Color(red: 1.0, green: 0.34, blue: 0.34)).frame(width: 8, height: 8)
                                Text(liveDelaySeconds > 0
                                     ? String(format: "%@ -%02d:%02d · %@", proL("متأخر", "Delayed"), liveDelaySeconds / 60, liveDelaySeconds % 60, proL("العودة للمباشر", "Back to Live"))
                                     : proL("متوقف · العودة للمباشر", "Paused · Back to Live"))
                                    .font(.caption.monospacedDigit().weight(.semibold))
                            }
                            .foregroundStyle(.white)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 7)
                            .tvProGlassCapsule()
                        }
                        .buttonStyle(.plain)
                    } else {
                        HStack(spacing: 6) {
                            Circle().fill(Color(red: 1.0, green: 0.34, blue: 0.34)).frame(width: 7, height: 7)
                            Text(proL("مباشر الآن", "LIVE"))
                                .font(.caption2.weight(.heavy))
                                .foregroundStyle(.white)
                            if sleepMinutes > 0 {
                                Text("· 🌙 \(sleepMinutes)m")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(.white.opacity(0.8))
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .tvProGlassCapsule()
                    }
                }
            }

            // Row 3: Direct Liquid Glass Pill Buttons (Info · Picture · Audio Enhancement · Speed / Channels)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(isLive ? [ProDetailTab.info, .picture, .audio] : ProDetailTab.allCases) { tab in
                        Button {
                            monitor.aspect = model.aspect
                            monitor.rate = model.rate
                            monitor.volume = Double(model.volume) / 100
                            monitor.audioDelayMs = model.audioDelayMs
                            monitor.subDelayMs = model.subDelayMs
                            withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) {
                                showQuickSettings = false
                                showChannels = false
                                activeTab = tab
                            }
                        } label: {
                            Text(tab.title)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 9)
                                .tvProGlassCapsule()
                        }
                        .buttonStyle(.plain)
                    }

                    if isLive {
                        Button {
                            withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) {
                                showQuickSettings = false
                                activeTab = nil
                                showChannels = true
                            }
                        } label: {
                            Label(proL("القنوات", "Channels"), systemImage: "tv")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 9)
                                .tvProGlassCapsule()
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    // MARK: - Native IPTV Floating Settings Popover (photo-7.jpg)

    private var quickSettingsPopover: some View {
        VStack(alignment: .leading, spacing: 2) {
            switch quickSettingsSubmenu {
            case 1:
                popoverBackHeader(proL("أبعاد الصورة", "Aspect ratio"))
                ForEach(Array(model.aspectNames.enumerated()), id: \.offset) { idx, name in
                    popoverRow(icon: model.aspect == idx ? "checkmark" : "aspectratio", title: t(name), chevron: false) {
                        model.setAspect(idx)
                        monitor.aspect = idx
                        showQuickSettings = false
                        quickSettingsSubmenu = 0
                        scheduleHide()
                    }
                }
            case 2:
                popoverBackHeader(proL("مؤقت النوم", "Sleep timer"))
                ForEach([0, 15, 30, 60, 90], id: \.self) { m in
                    let label = m == 0 ? proL("إيقاف", "Off") : "\(m) " + proL("دقيقة", "min")
                    popoverRow(icon: sleepMinutes == m ? "checkmark" : "moon.zzz", title: label, chevron: false) {
                        sleepMinutes = m
                        onSleepChanged()
                        showQuickSettings = false
                        quickSettingsSubmenu = 0
                        scheduleHide()
                    }
                }
            case 3:
                popoverBackHeader(proL("المزامنة", "Sync"))
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text(proL("الصوت", "Audio")).font(.subheadline)
                        Spacer()
                        Button("-50ms") {
                            let v = max(-2000, model.audioDelayMs - 50)
                            model.setAudioDelay(ms: v)
                            monitor.audioDelayMs = v
                        }.font(.caption.weight(.bold)).padding(.horizontal, 8).padding(.vertical, 5).background(Color.white.opacity(0.14), in: Capsule())
                        Text("\(model.audioDelayMs)ms").font(.caption.monospacedDigit()).frame(width: 52)
                        Button("+50ms") {
                            let v = min(2000, model.audioDelayMs + 50)
                            model.setAudioDelay(ms: v)
                            monitor.audioDelayMs = v
                        }.font(.caption.weight(.bold)).padding(.horizontal, 8).padding(.vertical, 5).background(Color.white.opacity(0.14), in: Capsule())
                    }
                    HStack {
                        Text(proL("الترجمة", "Subtitles")).font(.subheadline)
                        Spacer()
                        Button("-50ms") {
                            let v = max(-2000, model.subDelayMs - 50)
                            model.setSubDelay(ms: v)
                            monitor.subDelayMs = v
                        }.font(.caption.weight(.bold)).padding(.horizontal, 8).padding(.vertical, 5).background(Color.white.opacity(0.14), in: Capsule())
                        Text("\(model.subDelayMs)ms").font(.caption.monospacedDigit()).frame(width: 52)
                        Button("+50ms") {
                            let v = min(2000, model.subDelayMs + 50)
                            model.setSubDelay(ms: v)
                            monitor.subDelayMs = v
                        }.font(.caption.weight(.bold)).padding(.horizontal, 8).padding(.vertical, 5).background(Color.white.opacity(0.14), in: Capsule())
                    }
                    Button(proL("إعادة تعيين المزامنة", "Reset Sync")) {
                        model.setAudioDelay(ms: 0)
                        model.setSubDelay(ms: 0)
                        monitor.audioDelayMs = 0
                        monitor.subDelayMs = 0
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color(red: 0.38, green: 0.88, blue: 0.85))
                }
                .padding(.horizontal, 12).padding(.vertical, 8)
            default:
                popoverRow(icon: "aspectratio", title: proL("أبعاد الصورة", "Aspect ratio"), chevron: true) {
                    quickSettingsSubmenu = 1
                }
                popoverRow(icon: "moon.zzz", title: proL("مؤقت النوم", "Sleep timer"), chevron: true) {
                    quickSettingsSubmenu = 2
                }
                popoverRow(icon: "chart.bar.xaxis", title: proL("إحصائيات تقنية", "Technical stats"), chevron: false) {
                    showQuickSettings = false
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.88)) { activeTab = .info }
                }
                Divider().overlay(Color.white.opacity(0.16)).padding(.vertical, 4)
                popoverRow(icon: "arrow.triangle.2.circlepath", title: proL("المزامنة", "Sync"), chevron: true) {
                    quickSettingsSubmenu = 3
                }
                popoverRow(icon: "play.rectangle", title: t("Apple player"), chevron: false) {
                    showQuickSettings = false
                    onSwitchToAV()
                }
                popoverRow(icon: "rotate.right", title: proL("تدوير الشاشة", "Rotate screen"), chevron: false) {
                    showQuickSettings = false
                    onRotate()
                }
            }
        }
        .foregroundStyle(.white)
        .padding(10)
        .frame(width: 248)
        .tvProGlassPanel(22)
    }

    private func popoverBackHeader(_ title: String) -> some View {
        Button { quickSettingsSubmenu = 0 } label: {
            HStack(spacing: 6) {
                Image(systemName: "chevron.left").font(.caption.weight(.bold))
                Text(title).font(.subheadline.weight(.bold))
                Spacer()
            }
            .padding(.horizontal, 10).padding(.vertical, 8)
        }
        .buttonStyle(.plain)
    }

    private func popoverRow(icon: String, title: String, chevron: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 15, weight: .medium))
                    .frame(width: 22)
                Text(title).font(.subheadline.weight(.medium))
                Spacer()
                if chevron {
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.white.opacity(0.55))
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 9)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func badgeChip(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 10, weight: .heavy))
            .foregroundStyle(.white)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(Color.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 5, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 5, style: .continuous).strokeBorder(Color.white.opacity(0.24), lineWidth: 0.75))
    }

    // MARK: - Gestures & timers

    private func gestureZone(left: Bool) -> some View {
        Color.black.opacity(0.001)
            .contentShape(Rectangle())
            .onTapGesture(count: 2) {
                guard model.seekable else { return }
                model.skip(left ? -ProPlaybackPrefs.skip : ProPlaybackPrefs.skip)
                flash(left ? "gobackward" : "goforward", "\(ProPlaybackPrefs.skip)s")
            }
            .onTapGesture {
                withAnimation(.easeInOut(duration: 0.2)) {
                    showQuickSettings = false
                    showChrome.toggle()
                }
                if showChrome { scheduleHide() }
            }
            .gesture(
                DragGesture(minimumDistance: 16)
                    .onChanged { drag in
                        let dy = drag.translation.height - lastDragY
                        lastDragY = drag.translation.height
                        let delta = -Double(dy) / 300
                        if left {
                            let b = min(1, max(0.05, Double(UIScreen.main.brightness) + delta))
                            UIScreen.main.brightness = CGFloat(b)
                            flash("sun.max.fill", "\(Int((b * 100).rounded()))%")
                        } else {
                            let nv = min(200, max(0, model.volume + Int((delta * 200).rounded())))
                            model.setVolume(nv)
                            monitor.volume = Double(nv) / 100
                            flash(nv == 0 ? "speaker.slash.fill" : "speaker.wave.2.fill", "\(nv)%")
                        }
                    }
                    .onEnded { _ in lastDragY = 0 }
            )
    }

    private func scheduleHide() {
        hideTask?.cancel()
        guard activeTab == nil, !showChannels, !showQuickSettings else { return }
        hideTask = Task {
            try? await Task.sleep(nanoseconds: UInt64(ProPlaybackPrefs.hide) * 1_000_000_000)
            if !Task.isCancelled && model.isPlaying && activeTab == nil && !showChannels && !showQuickSettings {
                await MainActor.run { withAnimation(.easeInOut(duration: 0.22)) { showChrome = false } }
            }
        }
    }

    private func flash(_ icon: String, _ text: String) {
        hud = (icon, text)
        hudTask?.cancel()
        hudTask = Task {
            try? await Task.sleep(nanoseconds: 900_000_000)
            if !Task.isCancelled { await MainActor.run { hud = nil } }
        }
    }
}

// MARK: - Native IPTV Right-Side Channel Drawer (photo-8.jpg)

struct ProChannelDrawer: View {
    @EnvironmentObject private var store: AppStore
    let currentId: String?
    let onPick: (Item) -> Void
    let onClose: () -> Void

    @State private var query = ""
    @State private var filter = 0 // 0 On Now (group), 1 Favourites, 2 Recents, 3 All
    @State private var results: [Item] = []
    @State private var limit = 120
    @State private var busy = true

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Text(proL("القنوات", "Channels"))
                    .font(.title3.weight(.bold))
                Spacer()
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.system(size: 14, weight: .bold))
                        .frame(width: 36, height: 36)
                        .tvProGlassCircle()
                }
                .buttonStyle(.plain)
            }

            // Glass search bar
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(.white.opacity(0.65))
                TextField(proL("ابحث عن قناة", "Search channels"), text: $query)
                    .autocorrectionDisabled()
                if !query.isEmpty {
                    Button { query = "" } label: {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(.white.opacity(0.6))
                    }.buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 9)
            .background(Color.white.opacity(0.11), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.white.opacity(0.15), lineWidth: 0.75))

            // Pill tabs matching Native IPTV photo-8.jpg
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    drawerPill(0, title: proL("الآن", "On Now"), icon: nil)
                    drawerPill(1, title: proL("المفضلة", "Favourites"), icon: "star.fill", iconColor: .yellow)
                    drawerPill(2, title: proL("الأخيرة", "Recents"), icon: "clock.fill", iconColor: .white.opacity(0.8))
                    drawerPill(3, title: proL("الكل", "All"), icon: "globe", iconColor: .white.opacity(0.8))
                }
            }

            Divider().overlay(Color.white.opacity(0.12))

            if busy {
                Spacer()
                ProgressView().tint(.white)
                Spacer()
            } else {
                ScrollView(showsIndicators: false) {
                    LazyVStack(spacing: 6) {
                        ForEach(results.prefix(limit)) { item in
                            let isCurrent = currentId == item.id
                            Button { onPick(item) } label: {
                                HStack(spacing: 12) {
                                    ProChannelLogoBadge(item: item, width: 56, height: 40)

                                    HStack(spacing: 6) {
                                        Text(item.displayTitle)
                                            .font(.subheadline.weight(isCurrent ? .bold : .medium))
                                            .lineLimit(1)
                                        if let badge = item.badges.first {
                                            Text(badge)
                                                .font(.system(size: 9, weight: .bold))
                                                .padding(.horizontal, 5).padding(.vertical, 2)
                                                .background(Color.white.opacity(0.14), in: RoundedRectangle(cornerRadius: 4))
                                        }
                                    }

                                    Spacer(minLength: 4)

                                    if isCurrent {
                                        Image(systemName: "play.fill")
                                            .font(.caption.weight(.bold))
                                            .foregroundStyle(.white)
                                    }
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 8)
                                .background(
                                    isCurrent ? Color.white.opacity(0.20) : Color.clear,
                                    in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                                )
                            }
                            .buttonStyle(.plain)
                        }

                        if results.count > limit {
                            Button { limit += 120 } label: {
                                Text(proL("عرض المزيد", "Load more"))
                                    .font(.caption.weight(.bold))
                                    .padding(.vertical, 10)
                                    .frame(maxWidth: .infinity)
                                    .background(Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)
                            .padding(.top, 4)
                        }

                        if results.isEmpty {
                            Text(proL("لا توجد قنوات", "No channels"))
                                .font(.subheadline)
                                .foregroundStyle(.white.opacity(0.6))
                                .padding(.top, 28)
                        }
                    }
                }
            }
        }
        .padding(16)
        .foregroundStyle(.white)
        .tvProGlassPanel(26)
        .environment(\.colorScheme, .dark)
        .task(id: "\(query)|\(filter)|\(store.catalogRevision)|\(store.favoriteRevision)") {
            busy = true
            limit = 120
            let source: [Item] = {
                switch filter {
                case 0: return store.queue.isEmpty ? store.live : store.queue
                case 2: return store.recents
                default: return store.live
                }
            }()
            let favorites = store.favorites
            let onlySaved = filter == 1
            let term = query.trimmed
            if !term.isEmpty {
                try? await Task.sleep(nanoseconds: 140_000_000)
                guard !Task.isCancelled else { return }
            }
            let found = await Task.detached(priority: .userInitiated) {
                source.filter {
                    $0.kind == .live &&
                    (!onlySaved || favorites.contains($0.id)) &&
                    (term.isEmpty || $0.name.localizedStandardContains(term))
                }
            }.value
            guard !Task.isCancelled else { return }
            results = found
            busy = false
        }
    }

    private func drawerPill(_ tag: Int, title: String, icon: String?, iconColor: Color = .white) -> some View {
        let active = filter == tag
        return Button { filter = tag } label: {
            HStack(spacing: 5) {
                if let icon {
                    Image(systemName: icon)
                        .font(.caption)
                        .foregroundStyle(active ? .black : iconColor)
                }
                Text(title).font(.caption.weight(.semibold))
            }
            .foregroundStyle(active ? Color.black : Color.white)
            .padding(.horizontal, 13)
            .padding(.vertical, 8)
            .background(active ? Color.white : Color.white.opacity(0.14), in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Clean Native IPTV Channel Logo / Monogram Badge

struct ProChannelLogoBadge: View {
    let item: Item
    var width: CGFloat = 56
    var height: CGFloat = 40
    @ObservedObject private var artwork = ArtworkService.shared
    @State private var resolved: String?
    @State private var failedURLs = Set<String>()

    private var lookupID: String {
        "\(item.id)|\(item.logo ?? "")|\(artwork.generation)|\(failedURLs.sorted().joined(separator: "|"))"
    }

    private var imageURL: URL? {
        if let provider = ArtworkLookup.validURL(item.logo), !failedURLs.contains(provider.absoluteString) {
            return provider
        }
        if let fallback = ArtworkLookup.validURL(resolved), !failedURLs.contains(fallback.absoluteString) {
            return fallback
        }
        return nil
    }

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color(white: 0.13))
            if let url = imageURL {
                TVProCachedImage(url: url) { phase in
                    switch phase {
                    case .success(let image):
                        image.resizable().scaledToFit().padding(4)
                    case .failure:
                        monogram.onAppear { failedURLs.insert(url.absoluteString) }
                    default:
                        monogram
                    }
                }
            } else {
                monogram
            }
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .task(id: lookupID) {
            if let provider = ArtworkLookup.validURL(item.logo), !failedURLs.contains(provider.absoluteString) { return }
            resolved = await artwork.artwork(for: item, excluding: failedURLs)
        }
        .onChange(of: item.id) { _ in resolved = nil; failedURLs.removeAll() }
    }

    private var monogram: some View {
        Text(ProChannelMonogram.code(for: item.name))
            .font(.system(size: max(11, height * 0.34), weight: .heavy, design: .rounded))
            .foregroundStyle(.white)
            .minimumScaleFactor(0.55)
            .lineLimit(1)
            .padding(.horizontal, 4)
    }
}

// MARK: - Playback Settings & Offline Downloads

struct ProPlaybackSettings: View {
    @AppStorage("pro.engine") private var engine = "auto"
    @AppStorage("pro.buffer") private var buffer = 1500
    @AppStorage("pro.hide") private var hide = 4
    @AppStorage("pro.skip") private var skip = 10
    @AppStorage("pro.aspect") private var aspect = 0
    @AppStorage("pro.autoLandscape") private var autoLandscape = true

    var body: some View {
        Form {
            Section(proL("محرك الفيديو", "Playback engine")) {
                Picker(proL("المحرك المفضل", "Preferred engine"), selection: $engine) {
                    Text(proL("تلقائي (موصى به)", "Automatic (Recommended)")).tag("auto")
                    Text("Apple AVPlayer").tag("av")
                    Text("VLC (FFmpeg)").tag("vlc")
                }
                Picker(proL("ذاكرة البث VLC", "VLC network buffer"), selection: $buffer) {
                    ForEach([800, 1500, 3000, 5000], id: \.self) { n in Text("\(n) ms").tag(n) }
                }
                Text(proL("الذاكرة الأكبر تقلل التقطيع على البث 4K لكنها تزيد التأخير قليلاً.", "Larger buffers reduce stalls on 4K streams with slightly higher latency."))
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section(proL("تجربة المشغّل", "Player experience")) {
                Toggle(proL("فتح بالعرض تلقائياً (iPhone)", "Auto-landscape on iPhone"), isOn: $autoLandscape)
                Picker(proL("إخفاء الأدوات تلقائياً", "Auto-hide controls"), selection: $hide) {
                    ForEach([3, 4, 6, 10], id: \.self) { n in Text("\(n) s").tag(n) }
                }
                Picker(proL("مدة التقديم والتأخير", "Skip interval"), selection: $skip) {
                    ForEach([10, 15, 30], id: \.self) { n in Text("\(n) s").tag(n) }
                }
                Picker(proL("أبعاد الصورة الافتراضية", "Default aspect ratio"), selection: $aspect) {
                    Text(proL("احتواء", "Fit")).tag(0)
                    Text(proL("ملء", "Fill")).tag(1)
                    Text(proL("تمديد", "Stretch")).tag(2)
                    Text("16:9").tag(3)
                    Text("4:3").tag(4)
                }
            }
            Section {
                Button(proL("استعادة الإعدادات الافتراضية", "Reset playback settings")) {
                    engine = "auto"; buffer = 1500; hide = 4; skip = 10; aspect = 0; autoLandscape = true
                }
            }
        }
        .navigationTitle(proL("مشغل الفيديو", "Video player"))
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
    private var running: Task<Void, Never>?
    private let folder: URL

    private init() {
        folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("TVProDownloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var dir = folder
        var values = URLResourceValues(); values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
        if let d = try? Data(contentsOf: folder.appendingPathComponent("index.json")),
           let list = try? JSONDecoder().decode([ProOfflineFile].self, from: d) {
            files = list.filter { FileManager.default.fileExists(atPath: folder.appendingPathComponent($0.filename).path) }
        }
    }

    static func supports(_ url: URL) -> Bool {
        ["http", "https"].contains(url.scheme?.lowercased() ?? "") &&
        ["mp4", "m4v", "mov", "mkv", "avi", "webm"].contains(url.pathExtension.lowercased())
    }

    private func save() {
        if let d = try? JSONEncoder().encode(files) {
            try? d.write(to: folder.appendingPathComponent("index.json"),
                         options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
    }

    func start(_ request: PlayRequest) {
        guard !request.isLive, Self.supports(request.url), running == nil else { return }
        pending = request.title
        error = nil
        running = Task {
            defer { pending = nil; running = nil }
            do {
                let (temp, response) = try await URLSession.shared.download(from: request.url)
                defer { try? FileManager.default.removeItem(at: temp) }
                try Task.checkCancellation()
                guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                      !(http.mimeType ?? "").hasPrefix("text/"),
                      !(http.mimeType ?? "").contains("json") else { throw URLError(.badServerResponse) }
                let id = UUID()
                let name = id.uuidString + "." + request.url.pathExtension.lowercased()
                let target = folder.appendingPathComponent(name)
                let bytes = Int64((try temp.resourceValues(forKeys: [.fileSizeKey])).fileSize ?? 0)
                guard bytes > 0 else { throw URLError(.zeroByteResource) }
                try FileManager.default.moveItem(at: temp, to: target)
                try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: target.path)
                files.insert(ProOfflineFile(id: id, name: request.title, filename: name, bytes: bytes), at: 0)
                save()
            } catch {
                if !Task.isCancelled {
                    self.error = proL("تعذر تنزيل الفيديو. تحقق من الرابط والمساحة المتاحة.", "Download failed. Check the source and available storage.")
                }
            }
        }
    }

    func cancel() { running?.cancel() }

    func remove(_ file: ProOfflineFile) {
        try? FileManager.default.removeItem(at: folder.appendingPathComponent(file.filename))
        files.removeAll { $0.id == file.id }
        save()
    }

    func request(_ file: ProOfflineFile) -> PlayRequest {
        PlayRequest(title: file.name, url: folder.appendingPathComponent(file.filename), resumeKey: "offline|\(file.id)")
    }
}

struct ProDownloadsView: View {
    @ObservedObject private var library = ProDownloads.shared
    @EnvironmentObject private var store: AppStore
    @State private var offline: PlayRequest?

    var body: some View {
        List {
            if let name = library.pending {
                Section(proL("التحميل الجاري", "Downloading")) {
                    ProgressView(name)
                    Button(proL("إلغاء التحميل", "Cancel download"), role: .destructive) { library.cancel() }
                }
            }
            if let error = library.error {
                Text(error).foregroundStyle(.red)
            }
            Section(proL("ملفات الجهاز", "On this device")) {
                ForEach(library.files) { file in
                    Button {
                        let req = library.request(file)
                        store.lastRequest = req
                        offline = req
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Label(file.name, systemImage: "play.circle.fill")
                            Text(ByteCountFormatter.string(fromByteCount: file.bytes, countStyle: .file))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .swipeActions {
                        Button(role: .destructive) { library.remove(file) } label: {
                            Label(proL("حذف", "Delete"), systemImage: "trash")
                        }
                    }
                }
                if library.files.isEmpty {
                    Text(proL("اضغط مطولاً على فيلم قابل للتنزيل أو استخدم زر التنزيل من داخل المشغل.", "Long-press a downloadable movie or use Download from inside the player."))
                        .foregroundStyle(.secondary)
                }
            }
            Text(proL("تنزيل الملفات المباشرة المصرح بها فقط أثناء بقاء التطبيق نشطاً. البث المباشر وHLS غير مشمولين.", "Authorized direct files only while the app remains active. Live and HLS downloads are not supported."))
                .font(.footnote).foregroundStyle(.secondary)
        }
        .navigationTitle(proL("التنزيلات", "Downloads"))
        .fullScreenCover(item: $offline) { TVProPlayerScreen(req: $0).environmentObject(store) }
    }
}
