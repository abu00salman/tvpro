"""Adapt the pinned, native RaM TV iOS target without changing its upstream repo."""
from pathlib import Path
import shutil
import sys

root = Path(sys.argv[1]).resolve()
assets = Path(sys.argv[2]).resolve()
src = root / "RaMtv"
assert (src / "Player.swift").is_file()
def edit(p, old, new, count=1):
    s = p.read_text()
    assert s.count(old) >= count, f"Missing expected upstream anchor: {p.name}: {old[:80]}"
    p.write_text(s.replace(old, new, count))

# Keep the proven native player and application lifecycle; rebrand only the product.
project = root / "project.yml"
edit(project, 'MARKETING_VERSION: "1.2"', 'MARKETING_VERSION: "0.5.0"')
edit(project, 'CURRENT_PROJECT_VERSION: "3"', 'CURRENT_PROJECT_VERSION: "6"')
edit(project, 'PRODUCT_BUNDLE_IDENTIFIER: com.ramzi.ramtv\n', 'PRODUCT_BUNDLE_IDENTIFIER: app.tvpro.player\n')
edit(project, 'CFBundleDisplayName: RaM tv', 'CFBundleDisplayName: TV Pro')
for f in src.rglob("*.swift"):
    s = f.read_text()
    s = s.replace("RaM tv", "TV Pro").replace("RaM TV", "TV Pro")
    f.write_text(s)
edit(src / "Models.swift", 'Color(red: 0, green: 0.341, blue: 1)', 'Color(red: 0.22, green: 0.78, blue: 0.78)')
edit(src / "Models.swift", 'private static let service = "com.ramzi.ramtv"', 'private static let service = "app.tvpro.player"')
# Xtream live URL must retain the original TS as the fallback candidate.
edit(src / "Models.swift", '/\\(id).m3u8",', '/\\(id).ts",')
# Report HTTP failures, rather than treating an error page as a playlist.
for path in [src / "Models.swift", src / "Store.swift"]:
    edit(path, 'let (data, _) = try await URLSession.shared.data(for: req)', '''let (data, response) = try await URLSession.shared.data(for: req)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }''')
# Explicitly reject empty or invalid catalogues so existing cached items survive.
edit(src / "Store.swift", 'return await Task.detached(priority: .userInitiated) { M3UParser.parse(text, sourceId: id) }.value', '''let parsed = await Task.detached(priority: .userInitiated) { M3UParser.parse(text, sourceId: id) }.value
        guard !parsed.isEmpty else { throw URLError(.cannotParseResponse) }
        return parsed''')
edit(src / "Models.swift", '        return out\n    }\n\n    func episodes(seriesId:', '''        guard !out.isEmpty else { throw URLError(.cannotParseResponse) }
        return out
    }

    func episodes(seriesId:''')
store = src / "Store.swift"
edit(store, 'private let defaults = UserDefaults.standard', '''private let defaults = UserDefaults.standard
    private var refreshPending = false''')
edit(store, '        if let cached = loadCache() { setItems(cached) }\n', '')
edit(store, '        guard !sources.isEmpty else { return }\n        let age', '''        guard !sources.isEmpty else { return }
        if items.isEmpty {
            let url = cacheURL
            let cached = await Task.detached(priority: .userInitiated) {
                guard let data = try? Data(contentsOf: url) else { return [Item]() }
                return (try? JSONDecoder().decode([Item].self, from: data)) ?? []
            }.value
            if items.isEmpty && !loading {
                let active = Set(sources.map(\\.id))
                setItems(cached.filter { active.contains($0.sourceId) })
            }
        }
        let age''')
edit(store, '        guard !sources.isEmpty else { setItems([]); saveCache(); return }\n        loading = true', '''        if loading { refreshPending = true; return }
        guard !sources.isEmpty else { setItems([]); saveCache(); return }
        loading = true
        let snapshot = sources
        let previous = Dictionary(grouping: items, by: { $0.sourceId })
        defer {
            loading = false
            if refreshPending {
                refreshPending = false
                Task { await refresh() }
            }
        }''')
edit(store, '        for src in sources {\n            do {', '        for src in snapshot {\n            do {')
edit(store, 'self.error = "\\(src.name): \\(error.localizedDescription)"', '''self.error = "\\(src.name): \\(error.localizedDescription)"
                all += previous[src.id] ?? []''')
edit(store, '        setItems(all)\n        saveCache()', '''        let active = Set(sources.map(\\.id))
        setItems(all.filter { active.contains($0.sourceId) })
        saveCache()''')
edit(store, '        loading = false\n    }\n\n    private func loadM3U', '    }\n\n    private func loadM3U')
edit(store, 'try? d.write(to: url)', 'try? d.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])')
# Native navigation gets system Liquid Glass on iOS 26; custom controls use real glass.
glass = '''import SwiftUI

extension View {
    @ViewBuilder
    func tvProGlassCircle() -> some View {
        if #available(iOS 26.0, *) {
            self.glassEffect(.regular.interactive(), in: .circle)
        } else {
            self.background(.ultraThinMaterial, in: Circle())
        }
    }

    @ViewBuilder
    func tvProGlassPanel(_ radius: CGFloat) -> some View {
        if #available(iOS 26.0, *) {
            self.glassEffect(.regular, in: .rect(cornerRadius: radius))
        } else {
            self.background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
        }
    }
}
'''
(src / "TVProGlass.swift").write_text(glass)
player = src / "Player.swift"
s = player.read_text().replace('.background(.ultraThinMaterial, in: Circle())', '.tvProGlassCircle()')
for radius in [14, 18, 22]:
    s = s.replace(f'.background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: {radius}, style: .continuous))', f'.tvProGlassPanel({radius})')
# A native favorite control in both playback engines.
anchor = '            Text(req.title)\n'
assert anchor in s
s = s.replace(anchor, '''            if let item = req.item {
                barButton(store.isFavorite(item) ? "heart.fill" : "heart") { store.toggleFavorite(item) }
                    .foregroundStyle(store.isFavorite(item) ? Color.ram : Color.white)
                    .accessibilityLabel(t("Favorites"))
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(req.title).font(.headline).lineLimit(1)
                Text(req.isLive ? (AppLanguage.selected.isArabic ? "بث مباشر" : "Live") : (AppLanguage.selected.isArabic ? "فيديو حسب الطلب" : "On demand"))
                    .font(.caption).foregroundStyle(.white.opacity(0.65))
            }
''', 1)
player.write_text(s)
screens = src / "Screens.swift"
edit(screens, '@AppStorage("liveLayout") private var liveLayout = "list"', '@AppStorage("liveLayout") private var liveLayout = "grid"', 2)
edit(screens, '.background(.ultraThinMaterial, in: Capsule())', '.tvProGlassPanel(22)')
# Bound grid construction for huge subscription catalogues; increment while scrolling.
edit(screens, '    @State private var tab = 0\n    @State private var group: String? = nil', '''    @State private var tab = 0
    @State private var group: String? = nil
    @State private var visibleCount = 120''')
edit(screens, 'let w = (geo.size.width - 32 - 24) / 3', '''let columns = max(2, Int((geo.size.width - 20) / 124))
                let w = (geo.size.width - 32 - CGFloat(columns - 1) * 12) / CGFloat(columns)''')
edit(screens, 'count: 3), spacing: 16) {\n                        ForEach(shown) { PosterCard(item: $0, width: w) }', '''count: columns), spacing: 16) {
                        ForEach(shown.prefix(visibleCount)) { PosterCard(item: $0, width: w) }
                        if visibleCount < shown.count {
                            ProgressView().frame(height: 60)
                                .onAppear { visibleCount += 120 }
                        }''')
edit(screens, '.onChange(of: tab) { _ in group = nil }', '''.onChange(of: tab) { _ in group = nil; visibleCount = 120 }
            .onChange(of: group) { _ in visibleCount = 120 }''')
# Replace native launcher icon, leaving launch background and other upstream assets intact.
dest = src / "Assets.xcassets" / "AppIcon.appiconset"
if dest.exists():
    shutil.rmtree(dest)
shutil.copytree(assets, dest)
from patch_import import apply
apply(src)
shutil.copyfile(Path(__file__).with_name("TVProInterface.swift"), src / "TVProInterface.swift")
edit(src / "RaMtvApp.swift", "RootView()", "TVProRootView()")
from patch_smooth import apply as smooth
smooth(src)
shutil.copyfile(Path(__file__).with_name("TVProCachedImage.swift"), src / "TVProCachedImage.swift")
print("TV Pro native 0.5 target prepared:", src)
