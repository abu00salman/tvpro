import SwiftUI

private enum ProSection: String, CaseIterable {
    case home, live, catalog, library, search

    var title: String {
        let ar = AppLanguage.selected.isArabic
        switch self {
        case .home: return t("Home")
        case .live: return ar ? "مباشر" : "Live TV"
        case .catalog: return ar ? "المكتبة" : "Catalog"
        case .library: return ar ? "مكتبتي" : "Library"
        case .search: return t("Search")
        }
    }

    var icon: String {
        switch self {
        case .home: return "house.fill"
        case .live: return "tv.fill"
        case .catalog: return "film.stack"
        case .library: return "books.vertical.fill"
        case .search: return "magnifyingglass"
        }
    }
}

private enum ProCatalogKind: Int, CaseIterable {
    case movies = 0
    case series = 1
}

private enum ProLibraryFilter: Int, CaseIterable {
    case all = 0
    case live = 1
    case movies = 2
    case series = 3
}

private struct ProPalette {
    let dark: Bool
    var background: Color { dark ? Color.black : Color(red: 0.94, green: 0.96, blue: 0.98) }
    var surface: Color { dark ? Color(white: 0.11) : Color.white }
    var elevated: Color { dark ? Color(white: 0.17) : Color(red: 0.90, green: 0.93, blue: 0.96) }
    var border: Color { dark ? Color.white.opacity(0.09) : Color.black.opacity(0.08) }
    var text: Color { dark ? Color.white : Color(white: 0.08) }
    var secondaryText: Color { dark ? Color.white.opacity(0.66) : Color(white: 0.42) }
    var badgeBG: Color { dark ? Color.white.opacity(0.14) : Color.black.opacity(0.08) }
    var badgeFG: Color { dark ? Color.white.opacity(0.92) : Color(white: 0.16) }
    var accent: Color { dark ? Color(red: 0.34, green: 0.86, blue: 0.84) : Color(red: 0.0, green: 0.44, blue: 0.46) }
    var pillActiveBG: Color { dark ? Color.white : Color(red: 0.06, green: 0.10, blue: 0.14) }
    var pillActiveFG: Color { dark ? Color.black : Color.white }
    var favoriteAccent: Color { dark ? .yellow : Color(red: 0.53, green: 0.34, blue: 0.0) }
    var success: Color { dark ? .green : Color(red: 0.08, green: 0.46, blue: 0.20) }
}

// MARK: - Home & Navigation Customization Settings

private struct ProHomeNavSettingsView: View {
    @AppStorage("pro.home.hero") private var homeHero = true
    @AppStorage("pro.home.heroSource") private var homeHeroSource = "all"
    @AppStorage("pro.home.recents") private var homeRecents = true
    @AppStorage("pro.home.live") private var homeLive = true
    @AppStorage("pro.home.movies") private var homeMovies = true
    @AppStorage("pro.home.series") private var homeSeries = true

    @AppStorage("pro.tab.live") private var tabLive = true
    @AppStorage("pro.tab.catalog") private var tabCatalog = true
    @AppStorage("pro.tab.library") private var tabLibrary = true
    @AppStorage("pro.tab.search") private var tabSearch = true

    @AppStorage("pro.cat.movies") private var catMovies = true
    @AppStorage("pro.cat.series") private var catSeries = true

    var body: some View {
        Form {
            Section(proL("الصفحة الرئيسية", "Home Screen")) {
                Toggle(proL("البانر السينمائي المميز", "Featured Hero Banner"), isOn: $homeHero)
                if homeHero {
                    Picker(proL("محتوى البانر المميز", "Hero Content"), selection: $homeHeroSource) {
                        Text(proL("تلقائي (الكل)", "Automatic (All)")).tag("all")
                        Text(t("Movies")).tag("movies")
                        Text(t("Series")).tag("series")
                        Text(proL("القنوات المباشرة", "Live TV")).tag("live")
                    }
                }
                Toggle(proL("متابعة المشاهدة", "Continue Watching"), isOn: $homeRecents)
                Toggle(proL("مباشر الآن (القنوات)", "Live Now"), isOn: $homeLive)
                Toggle(proL("صف الأفلام", "Movies Row"), isOn: $homeMovies)
                Toggle(proL("صف المسلسلات", "Series Row"), isOn: $homeSeries)
            }

            Section {
                Toggle(proL("تبويب مباشر (القنوات)", "Live TV Tab"), isOn: $tabLive)
                Toggle(proL("تبويب المكتبة (أفلام ومسلسلات)", "Catalog Tab"), isOn: $tabCatalog)
                Toggle(proL("تبويب مكتبتي (المفضلة والتنزيلات)", "Library Tab"), isOn: $tabLibrary)
                Toggle(proL("تبويب البحث", "Search Tab"), isOn: $tabSearch)
            } header: {
                Text(proL("التنقلات السفلية", "Navigation Tabs"))
            } footer: {
                Text(proL("تبقى الصفحة الرئيسية ظاهرة دائماً، ويمكنك إخفاء أو إظهار أي تبويب آخر حسب رغبتك.", "Home always stays visible; show or hide any other tab anytime."))
            }

            Section(proL("أقسام المكتبة", "Catalog Sections")) {
                Toggle(proL("إظهار الأفلام", "Show Movies"), isOn: $catMovies)
                    .onChange(of: catMovies) { val in if !val && !catSeries { catSeries = true } }
                Toggle(proL("إظهار المسلسلات", "Show Series"), isOn: $catSeries)
                    .onChange(of: catSeries) { val in if !val && !catMovies { catMovies = true } }
            }

            Section {
                Button(proL("استعادة الافتراضي", "Reset to Defaults")) {
                    homeHero = true; homeHeroSource = "all"; homeRecents = true
                    homeLive = true; homeMovies = true; homeSeries = true
                    tabLive = true; tabCatalog = true; tabLibrary = true; tabSearch = true
                    catMovies = true; catSeries = true
                }
            }
        }
        .navigationTitle(proL("الرئيسية والتنقلات", "Home & Navigation"))
    }
}

// MARK: - Series Detail View with Episode Downloads

private struct ProSeriesDetailView: View {
    @EnvironmentObject private var store: AppStore
    @ObservedObject private var downloads = ProDownloads.shared
    let item: Item
    let palette: ProPalette
    let ar: Bool
    let onOpenDownloads: () -> Void

    @State private var episodes: [Episode] = []
    @State private var loading = true
    @State private var selectedSeason: Int? = nil

    private var seasons: [Int] {
        Array(Set(episodes.map(\.season))).sorted()
    }

    private var visibleEpisodes: [Episode] {
        if let s = selectedSeason {
            return episodes.filter { $0.season == s }
        }
        return episodes
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                // Header card
                HStack(alignment: .top, spacing: 14) {
                    ArtThumb(item: item, fit: false)
                        .frame(width: 112, height: 164)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))

                    VStack(alignment: .leading, spacing: 8) {
                        Text(item.displayTitle)
                            .font(.title2.weight(.bold))
                            .foregroundStyle(palette.text)
                            .lineLimit(3)

                        if let year = item.year {
                            Text(year).font(.subheadline).foregroundStyle(palette.secondaryText)
                        }

                        Text(item.group)
                            .font(.caption)
                            .foregroundStyle(palette.secondaryText)
                            .lineLimit(2)

                        Spacer(minLength: 4)

                        HStack(spacing: 10) {
                            Button { store.toggleFavorite(item) } label: {
                                Label(
                                    store.isFavorite(item) ? (ar ? "في المفضلة" : "Saved") : t("Favorites"),
                                    systemImage: store.isFavorite(item) ? "heart.fill" : "heart"
                                )
                                .font(.caption.weight(.bold))
                                .foregroundStyle(store.isFavorite(item) ? Color(red: 1, green: 0.42, blue: 0.52) : palette.text)
                                .padding(.horizontal, 14).padding(.vertical, 9)
                                .background(palette.surface, in: Capsule())
                                .overlay(Capsule().strokeBorder(palette.border).allowsHitTesting(false))
                            }.buttonStyle(.plain)

                            if downloads.pending != nil {
                                Button(action: onOpenDownloads) {
                                    HStack(spacing: 5) {
                                        ProgressView().scaleEffect(0.7).tint(palette.accent)
                                        if let f = downloads.progressFraction {
                                            Text("\(Int((f * 100).rounded()))%")
                                                .font(.caption.monospacedDigit().bold())
                                        }
                                    }
                                    .foregroundStyle(palette.accent)
                                    .padding(.horizontal, 12).padding(.vertical, 8)
                                    .background(palette.surface, in: Capsule())
                                    .overlay(Capsule().strokeBorder(palette.border).allowsHitTesting(false))
                                }.buttonStyle(.plain)
                            }
                        }
                    }
                    Spacer(minLength: 0)
                }

                // Season pills
                if seasons.count > 1 {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(seasons, id: \.self) { s in
                                let active = (selectedSeason ?? seasons.first) == s
                                Button { selectedSeason = s } label: {
                                    Text("\(t("Season")) \(s)")
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(active ? palette.pillActiveFG : palette.text)
                                        .padding(.horizontal, 14).padding(.vertical, 8)
                                        .background(active ? palette.pillActiveBG : palette.surface, in: Capsule())
                                        .overlay(Capsule().strokeBorder(palette.border).allowsHitTesting(false))
                                }.buttonStyle(.plain)
                            }
                        }
                    }
                } else if let s = seasons.first {
                    Text("\(t("Season")) \(s)")
                        .font(.headline)
                        .foregroundStyle(palette.text)
                }

                // Episodes list with Play & Download buttons
                if loading {
                    HStack { Spacer(); ProgressView().tint(palette.accent); Spacer() }
                        .padding(.vertical, 36)
                } else if episodes.isEmpty {
                    Text(t("No episodes"))
                        .foregroundStyle(palette.secondaryText)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 36)
                } else {
                    let list = seasons.count > 1
                        ? episodes.filter { $0.season == (selectedSeason ?? seasons.first) }
                        : visibleEpisodes

                    VStack(spacing: 0) {
                        ForEach(Array(list.enumerated()), id: \.element.id) { idx, ep in
                            let epName = downloads.episodeDisplayName(ep, series: item.displayTitle)
                            let isDownloading = downloads.pending == epName
                            let isSaved = downloads.isDownloaded(name: epName)
                            let canDownload = makeURL(ep.url).map { ProDownloads.supports($0) } ?? false

                            HStack(spacing: 12) {
                                Button {
                                    store.play(episode: ep, in: episodes, series: item.displayTitle)
                                } label: {
                                    HStack(spacing: 12) {
                                        Image(systemName: "play.circle.fill")
                                            .font(.title2)
                                            .foregroundStyle(palette.accent)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text("\(ep.number). \(ep.title)")
                                                .font(.subheadline.weight(.semibold))
                                                .foregroundStyle(palette.text)
                                                .lineLimit(2)
                                                .multilineTextAlignment(.leading)
                                            if isDownloading {
                                                let pct = downloads.progressFraction.map { "\(Int(($0 * 100).rounded()))%" } ?? (ar ? "جارٍ التنزيل…" : "Downloading…")
                                                Text(pct)
                                                    .font(.caption2.monospacedDigit().weight(.bold))
                                                    .foregroundStyle(palette.accent)
                                            }
                                        }
                                        Spacer(minLength: 4)
                                    }
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)

                                if canDownload {
                                    Button {
                                        if isDownloading || isSaved {
                                            onOpenDownloads()
                                        } else {
                                            downloads.startEpisode(ep, series: item.displayTitle)
                                        }
                                    } label: {
                                        Group {
                                            if isDownloading {
                                                ProgressView().scaleEffect(0.8).tint(palette.accent)
                                            } else if isSaved {
                                                Image(systemName: "checkmark.circle.fill")
                                                    .font(.title3)
                                                    .foregroundStyle(palette.success)
                                            } else {
                                                Image(systemName: "arrow.down.circle")
                                                    .font(.title3)
                                                    .foregroundStyle(palette.accent)
                                            }
                                        }
                                        .frame(width: 40, height: 40)
                                        .contentShape(Rectangle())
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel(proL("تنزيل الحلقة", "Download episode"))
                                }
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)

                            if idx < list.count - 1 {
                                Divider().padding(.leading, 52)
                            }
                        }
                    }
                    .background(palette.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
                }
            }
            .padding(16)
        }
        .background(palette.background)
        .task(id: item.id) {
            loading = true
            selectedSeason = nil
            episodes = await store.episodes(for: item)
            selectedSeason = seasons.first
            loading = false
        }
    }
}

// MARK: - Main Root View

struct TVProRootView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.colorScheme) private var systemScheme
    @AppStorage("appAppearance") private var appearance = AppAppearance.dark.rawValue
    @AppStorage("appLanguage") private var language = AppLanguage.system.rawValue
    @AppStorage("pro.channelLayout") private var channelLayout = "grid"
    @AppStorage("pro.autoPiP") private var autoPiP = true
    @AppStorage("tmdbKey") private var tmdbKey = ""

    // Home & Navigation visibility preferences
    @AppStorage("pro.home.hero") private var homeHero = true
    @AppStorage("pro.home.heroSource") private var homeHeroSource = "all"
    @AppStorage("pro.home.recents") private var homeRecents = true
    @AppStorage("pro.home.live") private var homeLive = true
    @AppStorage("pro.home.movies") private var homeMovies = true
    @AppStorage("pro.home.series") private var homeSeries = true

    @AppStorage("pro.tab.live") private var tabLive = true
    @AppStorage("pro.tab.catalog") private var tabCatalog = true
    @AppStorage("pro.tab.library") private var tabLibrary = true
    @AppStorage("pro.tab.search") private var tabSearch = true

    @AppStorage("pro.cat.movies") private var catMovies = true
    @AppStorage("pro.cat.series") private var catSeries = true

    @ObservedObject private var downloads = ProDownloads.shared

    @State private var section: ProSection = .home
    @State private var catalogKind: ProCatalogKind = .movies
    @State private var libraryFilter: ProLibraryFilter = .all
    @State private var showAdd = false
    @State private var showSettings = false
    @State private var showSettingsAdd = false
    @State private var showDownloads = false
    @State private var libraryFavorites: [Item] = []
    @State private var libraryReady = false
    @State private var viewingFavorites = true
    @State private var channelQuery = ""
    @State private var movieQuery = ""
    @State private var seriesQuery = ""
    @State private var selectedSeries: Item?
    @State private var query = ""
    @State private var results: [Item] = []
    @State private var group: String? = nil
    @State private var favoriteOnly = false
    @State private var visible = 120
    @State private var alphabetical = false
    @State private var heroIndex = 0
    @State private var displayed: [Item] = []
    @State private var filterReady = false

    private var resolvedScheme: ColorScheme? {
        (AppAppearance(rawValue: appearance) ?? .dark).colorScheme
    }

    private var isDark: Bool {
        switch AppAppearance(rawValue: appearance) ?? .dark {
        case .dark: return true
        case .light: return false
        case .system: return systemScheme == .dark
        }
    }

    private var palette: ProPalette { ProPalette(dark: isDark) }
    private var ar: Bool { AppLanguage.selected.isArabic }

    private var visibleTabs: [ProSection] {
        var list: [ProSection] = [.home]
        if tabLive { list.append(.live) }
        if tabCatalog { list.append(.catalog) }
        if tabLibrary { list.append(.library) }
        if tabSearch { list.append(.search) }
        return list
    }

    private var effectiveCatalogKind: ProCatalogKind {
        if catMovies && !catSeries { return .movies }
        if catSeries && !catMovies { return .series }
        return catalogKind
    }

    private var activeSearchTerm: String {
        switch section {
        case .live: return channelQuery.trimmed
        case .catalog: return effectiveCatalogKind == .movies ? movieQuery.trimmed : seriesQuery.trimmed
        default: return ""
        }
    }

    private func currentItems(for page: ProSection) -> [Item] {
        switch page {
        case .live: return store.live
        case .catalog: return effectiveCatalogKind == .movies ? store.movies : store.series
        default: return []
        }
    }

    private func currentGroups(for page: ProSection) -> [String] {
        switch page {
        case .live: return store.liveGroups
        case .catalog: return effectiveCatalogKind == .movies ? store.movieGroups : store.seriesGroups
        default: return []
        }
    }

    private var heroes: [Item] {
        switch homeHeroSource {
        case "movies":
            let m = store.movies.filter { $0.logo != nil && $0.url != nil }.prefix(10)
            return m.isEmpty ? Array(store.movies.prefix(8)) : Array(m)
        case "series":
            let s = store.series.filter { $0.logo != nil }.prefix(10)
            return s.isEmpty ? Array(store.series.prefix(8)) : Array(s)
        case "live":
            let l = store.live.filter { $0.logo != nil }.prefix(10)
            return l.isEmpty ? Array(store.live.prefix(8)) : Array(l)
        default:
            return store.featuredItems
        }
    }

    private var filterKey: String {
        "\(section.rawValue)|\(effectiveCatalogKind.rawValue)|\(group ?? "")|\(favoriteOnly)|\(alphabetical)|\(store.catalogRevision)|\(store.favoriteRevision)|\(activeSearchTerm)"
    }

    private var needsFilter: Bool {
        group != nil || favoriteOnly || alphabetical || !activeSearchTerm.isEmpty
    }

    var body: some View {
        ZStack {
            palette.background.ignoresSafeArea()

            if let item = selectedSeries {
                VStack(spacing: 0) {
                    HStack {
                        Button { selectedSeries = nil } label: {
                            Label(t("Close"), systemImage: "chevron.backward")
                                .font(.subheadline.bold())
                                .foregroundStyle(palette.text)
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .background(palette.surface, in: Capsule())
                                .overlay(Capsule().strokeBorder(palette.border).allowsHitTesting(false))
                        }.buttonStyle(.plain)
                        Spacer()
                        Text(item.displayTitle)
                            .font(.headline)
                            .foregroundStyle(palette.text)
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 10)

                    ProSeriesDetailView(
                        item: item,
                        palette: palette,
                        ar: ar,
                        onOpenDownloads: { showDownloads = true }
                    )
                }
            } else {
                TabView(selection: Binding(get: { section }, set: { select($0) })) {
                    ForEach(visibleTabs, id: \.self) { page in
                        tabPage(page)
                            .tabItem { Label(page.title, systemImage: page.icon) }
                            .tag(page)
                    }
                }
            }
        }
        .foregroundStyle(palette.text)
        .tint(palette.accent)
        .preferredColorScheme(resolvedScheme)
        .environment(\.locale, (AppLanguage(rawValue: language) ?? .system).locale)
        .environment(\.layoutDirection, (AppLanguage(rawValue: language) ?? .system).isArabic ? .rightToLeft : .leftToRight)
        .onChange(of: tabLive) { _ in ensureValidTab() }
        .onChange(of: tabCatalog) { _ in ensureValidTab() }
        .onChange(of: tabLibrary) { _ in ensureValidTab() }
        .onChange(of: tabSearch) { _ in ensureValidTab() }
        .sheet(isPresented: $showSettings) {
            NavigationStack {
                ScrollView { settingsContent.padding(16) }
                    .background(palette.background.ignoresSafeArea())
                    .foregroundStyle(palette.text)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(t("Close")) { showSettings = false }
                                .foregroundStyle(palette.accent)
                        }
                    }
            }
            .preferredColorScheme(resolvedScheme)
            .tint(palette.accent)
            .sheet(isPresented: $showSettingsAdd) {
                AddSourceView()
                    .environmentObject(store)
                    .preferredColorScheme(resolvedScheme)
            }
        }
        .sheet(isPresented: $showDownloads) {
            NavigationStack {
                ProDownloadsView()
                    .environmentObject(store)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(t("Close")) { showDownloads = false }
                                .foregroundStyle(palette.accent)
                        }
                    }
            }
            .preferredColorScheme(resolvedScheme)
            .tint(palette.accent)
        }
        .sheet(isPresented: $showAdd) {
            AddSourceView()
                .environmentObject(store)
                .preferredColorScheme(resolvedScheme)
        }
        .fullScreenCover(item: $store.nowPlaying) { TVProPlayerScreen(req: $0) }
        .task { await store.bootstrap() }
        .task(id: filterKey) {
            filterReady = false
            guard needsFilter else { displayed = []; return }
            let input = currentItems(for: section)
            let chosen = group
            let onlyFavorites = favoriteOnly
            let favorites = store.favorites
            let sort = alphabetical
            let term = activeSearchTerm
            if !term.isEmpty {
                try? await Task.sleep(nanoseconds: 160_000_000)
                guard !Task.isCancelled else { return }
            }
            let output = await Task.detached(priority: .userInitiated) {
                var result = input.filter {
                    (chosen == nil || $0.group == chosen) &&
                    (!onlyFavorites || favorites.contains($0.id)) &&
                    (term.isEmpty || $0.name.localizedStandardContains(term))
                }
                if sort { result.sort { $0.name.localizedStandardCompare($1.name) == .orderedAscending } }
                return result
            }.value
            guard !Task.isCancelled else { return }
            displayed = output
            filterReady = true
        }
        .task(id: "\(section.rawValue)|\(store.catalogRevision)|\(store.favoriteRevision)") {
            guard section == .library else { return }
            libraryReady = false
            let input = store.items
            let ids = store.favorites
            let saved = await Task.detached(priority: .userInitiated) {
                input.filter { ids.contains($0.id) }
            }.value
            guard !Task.isCancelled else { return }
            libraryFavorites = saved
            libraryReady = true
        }
        .task(id: "\(query)|\(store.catalogRevision)") {
            let q = query.trimmed
            guard q.count >= 2 else { results = []; return }
            try? await Task.sleep(nanoseconds: 200_000_000)
            guard !Task.isCancelled else { return }
            let index = await store.searchIndex()
            let found = await Task.detached(priority: .userInitiated) { index.search(q) }.value
            if !Task.isCancelled { results = found }
        }
        .onAppear {
            let s = store
            PlayerHub.shared.onRestore = { [weak s] in
                Task { @MainActor in s?.nowPlaying = s?.lastRequest }
            }
        }
    }

    private func ensureValidTab() {
        if !visibleTabs.contains(section) {
            section = .home
        }
    }

    private func select(_ page: ProSection) {
        guard page != section || selectedSeries != nil else { return }
        selectedSeries = nil
        section = page
        group = nil
        favoriteOnly = false
        visible = 120
        alphabetical = false
        filterReady = false
    }

    private func play(_ item: Item) {
        if item.seriesId != nil {
            selectedSeries = item
        } else {
            store.play(item)
        }
    }

    // MARK: - Top-Right Action Buttons (Night/Day · Language · Refresh · Settings)

    @ViewBuilder
    private func headerActions(onHero: Bool) -> some View {
        let fg: Color = onHero ? .white : palette.text
        HStack(spacing: 7) {
            Button {
                appearance = isDark ? AppAppearance.light.rawValue : AppAppearance.dark.rawValue
            } label: {
                Image(systemName: isDark ? "sun.max.fill" : "moon.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(isDark ? Color.yellow : fg)
                    .frame(width: 44, height: 44)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border).allowsHitTesting(false))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t(isDark ? "Day mode" : "Night mode"))

            Button {
                language = ar ? AppLanguage.english.rawValue : AppLanguage.arabic.rawValue
            } label: {
                Text(ar ? "EN" : "ع")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(fg)
                    .frame(width: 44, height: 44)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border).allowsHitTesting(false))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("Language"))

            Button { Task { await store.refresh() } } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(fg)
                    .frame(width: 44, height: 44)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border).allowsHitTesting(false))
            }
            .buttonStyle(.plain)
            .disabled(store.loading || store.sources.isEmpty)
            .accessibilityLabel(t("Refresh"))

            Button { showSettings = true } label: {
                Image(systemName: "gearshape.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(fg)
                    .frame(width: 44, height: 44)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border).allowsHitTesting(false))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("Settings"))
        }
    }

    // MARK: - Pages

    private func tabPage(_ page: ProSection) -> some View {
        let heroVisible = page == .home && homeHero && !heroes.isEmpty
        return ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if page == .home {
                    homeContent
                } else {
                    VStack(alignment: .leading, spacing: 18) {
                        pageHeader(page.title)
                        if store.loading { importStatus }
                        if downloads.pending != nil { activeDownloadBanner }
                        switch page {
                        case .live, .catalog:
                            catalogPageContent(page)
                        case .library:
                            personalLibrary
                        case .search:
                            searchContent
                        case .home:
                            EmptyView()
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                    .padding(.bottom, 32)
                    .frame(maxWidth: 1100)
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .background(palette.background)
        .ignoresSafeArea(edges: heroVisible ? .top : [])
    }

    private func pageHeader(_ heading: String) -> some View {
        HStack(spacing: 10) {
            Text(heading)
                .font(.system(size: 30, weight: .bold))
                .foregroundStyle(palette.text)
            Spacer(minLength: 8)
            headerActions(onHero: false)
        }
    }

    private var importStatus: some View {
        HStack(spacing: 9) {
            ProgressView().tint(palette.accent).scaleEffect(0.85)
            Text(ar ? "جارٍ تحديث الاشتراك…" : "Syncing subscription…")
                .font(.caption.weight(.semibold))
                .foregroundStyle(palette.text)
            Spacer()
            Text("\(store.live.count) · \(store.movies.count) · \(store.series.count)")
                .font(.caption.monospacedDigit())
                .foregroundStyle(palette.secondaryText)
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
    }

    private var activeDownloadBanner: some View {
        Button { showDownloads = true } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Label(downloads.pending ?? "", systemImage: "arrow.down.circle.fill")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(palette.text)
                        .lineLimit(1)
                    Spacer()
                    if let f = downloads.progressFraction {
                        Text("\(Int((f * 100).rounded()))%")
                            .font(.caption.monospacedDigit().bold())
                            .foregroundStyle(palette.accent)
                    }
                }
                if let f = downloads.progressFraction {
                    ProgressView(value: f).tint(palette.accent)
                } else {
                    ProgressView().tint(palette.accent)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
        }
        .buttonStyle(.plain)
    }

    // MARK: - Customizable Home Screen

    private var homeContent: some View {
        let showHeroNow = homeHero && !heroes.isEmpty
        return VStack(alignment: .leading, spacing: 24) {
            if showHeroNow {
                cinemaHero
            } else {
                VStack(alignment: .leading, spacing: 16) {
                    pageHeader(ar ? "الرئيسية" : "Home")
                    if store.loading { importStatus }
                    if store.items.isEmpty { emptyPanel }
                }
                .padding(.horizontal, 16)
                .padding(.top, 10)
            }

            VStack(alignment: .leading, spacing: 26) {
                if store.loading && showHeroNow { importStatus }
                if downloads.pending != nil { activeDownloadBanner }

                if homeRecents && !store.recents.isEmpty {
                    continueWatchingShelf
                }
                if homeLive && !store.live.isEmpty {
                    liveNowShelf
                }
                if homeMovies && !store.movies.isEmpty {
                    shelf(ar ? "أفلام" : "Movies", items: Array(store.movies.prefix(20))) {
                        catalogKind = .movies
                        if tabCatalog { select(.catalog) }
                    }
                }
                if homeSeries && !store.series.isEmpty {
                    shelf(t("Series"), items: Array(store.series.prefix(20))) {
                        catalogKind = .series
                        if tabCatalog { select(.catalog) }
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 36)
            .frame(maxWidth: 1100)
            .frame(maxWidth: .infinity)
        }
    }

    private var cinemaHero: some View {
        let count = heroes.count
        let safeIdx = min(heroIndex, max(0, count - 1))
        let current = heroes[safeIdx]
        let hasResume = current.kind != .live && ResumeStore.fraction(current.id) != nil

        return ZStack(alignment: .bottom) {
            TabView(selection: $heroIndex) {
                ForEach(Array(heroes.enumerated()), id: \.offset) { idx, item in
                    GeometryReader { geo in
                        ArtThumb(item: item, fit: item.kind == .live)
                            .frame(width: geo.size.width, height: geo.size.height)
                            .clipped()
                    }
                    .tag(idx)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .frame(height: 510)

            LinearGradient(
                stops: isDark ? [
                    .init(color: Color.black.opacity(0.68), location: 0),
                    .init(color: .clear, location: 0.20),
                    .init(color: .clear, location: 0.40),
                    .init(color: Color.black.opacity(0.58), location: 0.60),
                    .init(color: palette.background.opacity(0.92), location: 0.80),
                    .init(color: palette.background, location: 1)
                ] : [
                    .init(color: Color.black.opacity(0.72), location: 0),
                    .init(color: .clear, location: 0.22),
                    .init(color: .clear, location: 0.42),
                    .init(color: palette.background.opacity(0.92), location: 0.59),
                    .init(color: palette.background, location: 0.69),
                    .init(color: palette.background, location: 1)
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .allowsHitTesting(false)

            // Keep dark status-bar glyphs readable above bright-mode artwork.
            if !isDark {
                LinearGradient(stops: [
                    .init(color: palette.background, location: 0),
                    .init(color: palette.background.opacity(0.94), location: 0.62),
                    .init(color: .clear, location: 1)
                ], startPoint: .top, endPoint: .bottom)
                .frame(height: 62)
                .frame(maxHeight: .infinity, alignment: .top)
                .allowsHitTesting(false)
            }

            VStack {
                HStack(spacing: 10) {
                    Text(ar ? "الرئيسية" : "Home")
                        .font(.system(size: 32, weight: .bold))
                        .foregroundStyle(.white)
                        .shadow(color: .black.opacity(0.55), radius: 6, y: 2)
                    Spacer()
                    headerActions(onHero: true)
                }
                .padding(.horizontal, 16)
                .padding(.top, 56)
                Spacer()
            }

            VStack(spacing: 10) {
                Text(current.displayTitle)
                    .font(.system(size: 32, weight: .heavy))
                    .foregroundStyle(palette.text)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .shadow(color: isDark ? .black.opacity(0.75) : .clear, radius: 8, y: 2)

                HStack(spacing: 6) {
                    Text(current.kind == .live ? (ar ? "بث مباشر" : "Live TV") : current.kind == .movie ? (ar ? "فيلم" : "Movie") : (ar ? "مسلسل" : "Series"))
                    Text("·")
                    Text(current.group).lineLimit(1)
                    if let badge = current.badges.first {
                        Text("·")
                        Text(badge).fontWeight(.bold)
                    }
                }
                .font(.caption.weight(.medium))
                .foregroundStyle(palette.secondaryText)

                HStack(spacing: 12) {
                    Button { play(current) } label: {
                        Label(
                            hasResume ? (ar ? "استئناف" : "Resume") : t("Play"),
                            systemImage: "play.fill"
                        )
                        .font(.headline.weight(.bold))
                        .foregroundStyle(palette.pillActiveFG)
                        .padding(.horizontal, 38)
                        .padding(.vertical, 14)
                        .frame(minHeight: 44)
                        .contentShape(Capsule())
                        .background(palette.pillActiveBG, in: Capsule())
                        .shadow(color: .black.opacity(0.28), radius: 10, y: 4)
                    }
                    .buttonStyle(.plain)

                    Button { store.toggleFavorite(current) } label: {
                        Image(systemName: store.isFavorite(current) ? "checkmark" : "plus")
                            .font(.system(size: 18, weight: .bold))
                            .foregroundStyle(palette.text)
                            .frame(width: 50, height: 50)
                            .contentShape(Circle())
                            .background(palette.surface, in: Circle())
                            .overlay(Circle().strokeBorder(palette.border).allowsHitTesting(false))
                            .shadow(color: .black.opacity(0.12), radius: 5, y: 2)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(t("Favorites"))
                }
                .padding(.top, 6)

                if count > 1 {
                    HStack(spacing: 6) {
                        ForEach(0..<count, id: \.self) { idx in
                            Capsule()
                                .fill(idx == safeIdx ? palette.text : palette.secondaryText.opacity(0.55))
                                .frame(width: idx == safeIdx ? 18 : 6, height: 6)
                                .animation(.easeInOut(duration: 0.2), value: safeIdx)
                                .onTapGesture { withAnimation { heroIndex = idx } }
                        }
                    }
                    .padding(.top, 8)
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 14)
        }
        .frame(height: 510)
    }

    private var continueWatchingShelf: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 5) {
                Text(ar ? "متابعة المشاهدة" : "Continue Watching")
                    .font(.title3.weight(.bold))
                    .foregroundStyle(palette.text)
                Image(systemName: "chevron.forward")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(palette.secondaryText)
                Spacer()
            }
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(store.recents.prefix(15)) { item in
                        Button { play(item) } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                ZStack(alignment: .bottom) {
                                    if item.kind == .live {
                                        ProChannelLogoBadge(item: item, width: 210, height: 120)
                                    } else {
                                        ArtThumb(item: item, fit: false)
                                            .frame(width: 210, height: 120)
                                            .clipped()
                                    }
                                    LinearGradient(colors: [.clear, .black.opacity(0.80)], startPoint: .center, endPoint: .bottom)
                                    VStack(alignment: .leading, spacing: 5) {
                                        Text(item.displayTitle)
                                            .font(.caption.weight(.bold))
                                            .foregroundStyle(.white)
                                            .lineLimit(1)
                                        if item.kind != .live, let f = ResumeStore.fraction(item.id) {
                                            GeometryReader { g in
                                                ZStack(alignment: .leading) {
                                                    Capsule().fill(Color.white.opacity(0.32))
                                                    Capsule().fill(Color.white).frame(width: max(8, g.size.width * f))
                                                }
                                            }
                                            .frame(height: 3.5)
                                        }
                                    }
                                    .padding(.horizontal, 10)
                                    .padding(.bottom, 8)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                .frame(width: 210, height: 120)
                                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private var liveNowShelf: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(ar ? "مباشر الآن" : "Live Now")
                    .font(.title3.weight(.bold))
                    .foregroundStyle(palette.text)
                Spacer()
                if tabLive {
                    Button { select(.live) } label: {
                        Label(ar ? "عرض الكل" : "See all", systemImage: "chevron.forward")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.accent)
                    }.buttonStyle(.plain)
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(store.live.prefix(20)) { item in
                        liveChannelCard(item)
                            .frame(width: 170)
                    }
                }
            }
        }
    }

    private func shelf(_ heading: String, items: [Item], onSeeAll: @escaping () -> Void) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(heading)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(palette.text)
                Spacer()
                if tabCatalog {
                    Button(action: onSeeAll) {
                        Label(ar ? "عرض الكل" : "See all", systemImage: "chevron.forward")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.accent)
                    }.buttonStyle(.plain)
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(items) { item in
                        posterCard(item).frame(width: 120)
                    }
                }
            }
        }
    }

    // MARK: - Live Channel Card & Poster Card

    private func liveChannelCard(_ item: Item) -> some View {
        Button { play(item) } label: {
            VStack(alignment: .leading, spacing: 0) {
                ZStack {
                    Color.clear
                    ProChannelLogoBadge(item: item, width: 96, height: 64)
                }
                .frame(maxWidth: .infinity)
                .frame(height: 82)
                .overlay(alignment: .topTrailing) {
                    if let badge = item.badges.first {
                        Text(badge)
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(palette.badgeFG)
                            .padding(.horizontal, 6).padding(.vertical, 3)
                            .background(palette.badgeBG, in: RoundedRectangle(cornerRadius: 5))
                    }
                }
                .overlay(alignment: .topLeading) {
                    Button { store.toggleFavorite(item) } label: {
                        Image(systemName: store.isFavorite(item) ? "star.fill" : "star")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(store.isFavorite(item) ? palette.favoriteAccent : palette.secondaryText)
                            .frame(width: 30, height: 30)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text(item.displayTitle)
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(palette.text)
                        .lineLimit(1)
                    Text(ar ? "مباشر" : "Live")
                        .font(.caption)
                        .foregroundStyle(palette.secondaryText)
                    Capsule()
                        .fill(palette.border)
                        .frame(height: 2.5)
                        .padding(.top, 4)
                }
            }
            .padding(12)
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button { store.toggleFavorite(item) } label: {
                Label(t("Favorites"), systemImage: store.isFavorite(item) ? "star.slash" : "star.fill")
            }
        }
    }

    private func posterCard(_ item: Item) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ZStack(alignment: .topTrailing) {
                Button { play(item) } label: {
                    ArtThumb(item: item, fit: item.kind == .live)
                        .frame(maxWidth: .infinity)
                        .aspectRatio(item.kind == .live ? 1.42 : 0.67, contentMode: .fit)
                        .background(palette.surface)
                        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
                }.buttonStyle(.plain)

                Button { store.toggleFavorite(item) } label: {
                    Image(systemName: store.isFavorite(item) ? "heart.fill" : "heart")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(store.isFavorite(item) ? Color(red: 1, green: 0.42, blue: 0.52) : .white)
                        .frame(width: 32, height: 32)
                        .background(Color.black.opacity(0.62), in: Circle())
                }
                .buttonStyle(.plain)
                .padding(6)
                .accessibilityLabel(t("Favorites"))
            }

            Button { play(item) } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.displayTitle)
                        .font(.caption.weight(.semibold))
                        .lineLimit(2)
                        .foregroundStyle(palette.text)
                    Text(item.group)
                        .font(.caption2)
                        .foregroundStyle(palette.secondaryText)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }.buttonStyle(.plain)
        }
        .contextMenu {
            if item.seriesId != nil {
                Button { selectedSeries = item } label: {
                    Label(proL("الحلقات والتنزيل", "Episodes & Download"), systemImage: "arrow.down.circle")
                }
            } else if item.kind != .live, let req = store.makeRequest(item), ProDownloads.supports(req.url) {
                Button {
                    ProDownloads.shared.start(req)
                    showDownloads = true
                } label: {
                    Label(proL("تنزيل", "Download"), systemImage: "arrow.down.circle")
                }
            }
            Button { store.toggleFavorite(item) } label: {
                Label(t("Favorites"), systemImage: "bookmark")
            }
        }
    }

    // MARK: - Live TV & Catalog (Movies + Series with dedicated search bars!)

    private func catalogPageContent(_ page: ProSection) -> some View {
        let catalogue = currentItems(for: page)
        let applying = page == section && needsFilter
        let filtered = applying ? (filterReady ? displayed : []) : catalogue

        return VStack(alignment: .leading, spacing: 14) {
            if page == .catalog && catMovies && catSeries {
                Picker("", selection: $catalogKind) {
                    Text(t("Movies")).tag(ProCatalogKind.movies)
                    Text(t("Series")).tag(ProCatalogKind.series)
                }
                .pickerStyle(.segmented)
                .onChange(of: catalogKind) { _ in
                    group = nil
                    favoriteOnly = false
                    visible = 120
                    filterReady = false
                }
            }

            // Dedicated search bar for Live TV, Movies, AND Series!
            if page == .live {
                inlineSearchBar(
                    placeholder: ar ? "ابحث عن قناة" : "Search channels",
                    text: $channelQuery
                )
            } else if page == .catalog {
                if effectiveCatalogKind == .movies {
                    inlineSearchBar(
                        placeholder: ar ? "ابحث عن فيلم" : "Search movies",
                        text: $movieQuery
                    )
                } else {
                    inlineSearchBar(
                        placeholder: ar ? "ابحث عن مسلسل" : "Search series",
                        text: $seriesQuery
                    )
                }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 9) {
                    Menu {
                        Button(t("All")) { filterReady = false; group = nil; visible = 120 }
                        ForEach(currentGroups(for: page), id: \.self) { g in
                            Button(g) { filterReady = false; group = g; visible = 120 }
                        }
                    } label: {
                        filterPill(
                            title: group ?? (ar ? "التصنيفات" : "Categories"),
                            icon: "line.3.horizontal.decrease",
                            active: group != nil
                        )
                    }

                    Button {
                        filterReady = false
                        favoriteOnly.toggle()
                        visible = 120
                    } label: {
                        filterPill(
                            title: t("Favorites"),
                            icon: "star.fill",
                            iconColor: favoriteOnly ? palette.pillActiveFG : palette.favoriteAccent,
                            active: favoriteOnly
                        )
                    }.buttonStyle(.plain)

                    Button {
                        filterReady = false
                        group = nil
                        favoriteOnly = false
                        visible = 120
                    } label: {
                        filterPill(
                            title: t("All"),
                            icon: "globe",
                            active: group == nil && !favoriteOnly
                        )
                    }.buttonStyle(.plain)

                    Button {
                        filterReady = false
                        alphabetical.toggle()
                        visible = 120
                    } label: {
                        filterPill(
                            title: alphabetical ? (ar ? "أ–ي" : "A–Z") : (ar ? "الترتيب" : "Sort"),
                            icon: "arrow.up.arrow.down",
                            active: alphabetical
                        )
                    }.buttonStyle(.plain)

                    if page == .live {
                        Button {
                            channelLayout = channelLayout == "grid" ? "list" : "grid"
                        } label: {
                            filterPill(
                                title: channelLayout == "grid" ? (ar ? "شبكة" : "Grid") : (ar ? "قائمة" : "List"),
                                icon: channelLayout == "grid" ? "square.grid.2x2" : "list.bullet",
                                active: false
                            )
                        }.buttonStyle(.plain)
                    }
                }
            }

            if !filtered.isEmpty {
                let shownCount = min(filtered.count, page == section ? visible : 120)
                Text(
                    filtered.count > shownCount
                        ? (ar ? "عرض أول \(shownCount) من \(filtered.count) — استخدم البحث" : "Showing the first \(shownCount) of \(filtered.count) — use search")
                        : (ar ? "\(filtered.count) عنصر" : "\(filtered.count) items")
                )
                .font(.caption)
                .foregroundStyle(palette.secondaryText)
            }

            if applying && !filterReady {
                ProgressView().tint(palette.accent).frame(maxWidth: .infinity).padding(30)
            } else if filtered.isEmpty {
                if !catalogue.isEmpty {
                    Text(ar ? "لا توجد نتائج مطابقة" : "No matching results")
                        .foregroundStyle(palette.secondaryText)
                        .padding(24)
                        .frame(maxWidth: .infinity)
                } else {
                    emptyPanel
                }
            } else if page == .live {
                liveItemsView(filtered, limit: visible)
            } else {
                posterGrid(filtered, limit: page == section ? visible : 120)
            }
        }
    }

    private func inlineSearchBar(placeholder: String, text: Binding<String>) -> some View {
        HStack(spacing: 9) {
            Image(systemName: "magnifyingglass").foregroundStyle(palette.secondaryText)
            TextField(placeholder, text: text, prompt: Text(placeholder).foregroundColor(palette.secondaryText))
                .foregroundStyle(palette.text)
                .autocorrectionDisabled()
            if !text.wrappedValue.isEmpty {
                Button { text.wrappedValue = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(palette.secondaryText)
                }.buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 11)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
        .onChange(of: text.wrappedValue) { _ in visible = 120; filterReady = false }
    }

    @ViewBuilder
    private func liveItemsView(_ items: [Item], limit: Int) -> some View {
        if channelLayout == "list" {
            LazyVStack(spacing: 8) {
                ForEach(items.prefix(limit)) { item in
                    HStack(spacing: 12) {
                        Button { play(item) } label: {
                            HStack(spacing: 12) {
                                ProChannelLogoBadge(item: item, width: 64, height: 42)
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack(spacing: 6) {
                                        Text(item.displayTitle)
                                            .font(.subheadline.weight(.bold))
                                            .foregroundStyle(palette.text)
                                            .lineLimit(1)
                                        if let b = item.badges.first {
                                            Text(b)
                                                .font(.system(size: 9, weight: .bold))
                                                .foregroundStyle(palette.badgeFG)
                                                .padding(.horizontal, 5).padding(.vertical, 2)
                                                .background(palette.badgeBG, in: RoundedRectangle(cornerRadius: 4))
                                        }
                                    }
                                    Text(item.group)
                                        .font(.caption)
                                        .foregroundStyle(palette.secondaryText)
                                        .lineLimit(1)
                                }
                                Spacer(minLength: 0)
                            }
                        }.buttonStyle(.plain)

                        Button { store.toggleFavorite(item) } label: {
                            Image(systemName: store.isFavorite(item) ? "star.fill" : "star")
                                .foregroundStyle(store.isFavorite(item) ? palette.favoriteAccent : palette.secondaryText)
                                .frame(width: 40, height: 40)
                        }.buttonStyle(.plain)
                    }
                    .padding(10)
                    .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
                }
                if items.count > limit { loadMoreButton }
            }
        } else {
            VStack(spacing: 14) {
                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: 158, maximum: 240), spacing: 12, alignment: .top)],
                    spacing: 12
                ) {
                    ForEach(items.prefix(limit)) { item in liveChannelCard(item) }
                }
                if items.count > limit { loadMoreButton }
            }
        }
    }

    private func filterPill(title: String, icon: String, iconColor: Color? = nil, active: Bool) -> some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
                .font(.caption.weight(.bold))
                .foregroundStyle(iconColor ?? (active ? palette.pillActiveFG : palette.text))
            Text(title)
                .font(.subheadline.weight(.semibold))
                .lineLimit(1)
        }
        .foregroundStyle(active ? palette.pillActiveFG : palette.text)
        .padding(.horizontal, 14)
        .padding(.vertical, 9)
        .background(active ? palette.pillActiveBG : palette.surface, in: Capsule())
        .overlay(Capsule().strokeBorder(palette.border).allowsHitTesting(false))
    }

    private var loadMoreButton: some View {
        Button { visible += 120 } label: {
            Text(ar ? "عرض المزيد" : "Load more")
                .font(.subheadline.bold())
                .foregroundStyle(palette.text)
                .padding(13)
                .frame(maxWidth: .infinity)
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
        }.buttonStyle(.plain)
    }

    private func posterGrid(_ items: [Item], limit: Int? = nil) -> some View {
        VStack(spacing: 14) {
            LazyVGrid(
                columns: [GridItem(.adaptive(minimum: 108, maximum: 175), spacing: 12, alignment: .top)],
                alignment: .leading,
                spacing: 18
            ) {
                ForEach(items.prefix(limit ?? visible)) { item in posterCard(item) }
            }
            if items.count > (limit ?? visible) { loadMoreButton }
        }
    }

    private var emptyPanel: some View {
        VStack(spacing: 14) {
            Image(systemName: store.loading ? "arrow.trianglehead.clockwise" : "tv.fill")
                .font(.system(size: 36))
                .foregroundStyle(palette.accent)
            Text(store.loading ? (ar ? "يتم تجهيز المكتبة…" : "Preparing library…") : (ar ? "لا يوجد محتوى للعرض" : "Nothing to display"))
                .font(.headline)
                .foregroundStyle(palette.text)
            if store.loading {
                ProgressView().tint(palette.accent)
            } else {
                if let error = store.error {
                    Text(error).font(.caption).foregroundStyle(.red).multilineTextAlignment(.center)
                }
                Button { showAdd = true } label: {
                    Label(ar ? "إضافة اشتراك" : "Add Source", systemImage: "plus")
                        .font(.subheadline.bold())
                        .foregroundStyle(palette.pillActiveFG)
                        .padding(.horizontal, 22).padding(.vertical, 11)
                        .background(palette.pillActiveBG, in: Capsule())
                }.buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(32)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
    }

    // MARK: - Dedicated Search Tab

    private var searchContent: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass").foregroundStyle(palette.secondaryText)
                TextField(t("Search channels, movies, series"), text: $query,
                          prompt: Text(t("Search channels, movies, series")).foregroundColor(palette.secondaryText))
                    .foregroundStyle(palette.text)
                    .autocorrectionDisabled()
                if !query.isEmpty {
                    Button { query = "" } label: {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(palette.secondaryText)
                    }.buttonStyle(.plain)
                }
            }
            .padding(13)
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
            .onChange(of: query) { _ in visible = 120 }

            if !results.isEmpty {
                groupedMediaSections(results)
            } else if query.count >= 2 {
                Text(ar ? "لا توجد نتائج" : "No results")
                    .foregroundStyle(palette.secondaryText)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 30)
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "magnifyingglass")
                        .font(.largeTitle)
                        .foregroundStyle(palette.secondaryText)
                    Text(ar ? "ابحث في القنوات المباشرة والأفلام والمسلسلات" : "Search across Live TV, Movies, and Series")
                        .font(.subheadline)
                        .foregroundStyle(palette.secondaryText)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.top, 48)
            }
        }
    }

    // MARK: - Organized Personal Library (Separate Channels / Movies / Series!)

    private var personalLibrary: some View {
        VStack(alignment: .leading, spacing: 16) {
            Button { showDownloads = true } label: {
                HStack(spacing: 12) {
                    Image(systemName: "arrow.down.circle.fill")
                        .font(.title3)
                        .foregroundStyle(palette.accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(proL("التنزيلات على الجهاز", "Offline Downloads"))
                            .font(.headline)
                            .foregroundStyle(palette.text)
                        if let name = downloads.pending {
                            Text(name).font(.caption).foregroundStyle(palette.accent).lineLimit(1)
                        } else {
                            Text(ar ? "\(downloads.files.count) ملفات محفوظة" : "\(downloads.files.count) saved files")
                                .font(.caption).foregroundStyle(palette.secondaryText)
                        }
                    }
                    Spacer()
                    Image(systemName: "chevron.forward").foregroundStyle(palette.secondaryText)
                }
                .padding(14)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
            }.buttonStyle(.plain)

            Picker(ar ? "المكتبة" : "Library", selection: $viewingFavorites) {
                Text(t("Favorites")).tag(true)
                Text(ar ? "آخر المشاهدات" : "History").tag(false)
            }
            .pickerStyle(.segmented)
            .onChange(of: viewingFavorites) { _ in visible = 120; libraryFilter = .all }

            if viewingFavorites && !libraryReady {
                ProgressView().tint(palette.accent).frame(maxWidth: .infinity).padding(28)
            } else {
                let saved = viewingFavorites
                    ? libraryFavorites
                    : store.recents.filter { item in store.sources.contains { $0.id == item.sourceId } }

                if saved.isEmpty {
                    VStack(spacing: 12) {
                        Image(systemName: viewingFavorites ? "bookmark" : "clock")
                            .font(.largeTitle).foregroundStyle(palette.accent)
                        Text(viewingFavorites
                             ? (ar ? "أضف محتواك المفضل ليظهر هنا" : "Save your favorites to find them here")
                             : (ar ? "ستظهر مشاهداتك الأخيرة هنا" : "Your recent playback will appear here"))
                            .font(.subheadline).foregroundStyle(palette.secondaryText)
                            .multilineTextAlignment(.center)
                        Button { select(.home) } label: {
                            Text(ar ? "تصفح المحتوى" : "Explore")
                                .font(.headline).foregroundStyle(palette.accent)
                        }.buttonStyle(.plain)
                    }
                    .frame(maxWidth: .infinity).padding(30)
                    .background(palette.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                } else {
                    let liveCount = saved.filter { $0.kind == .live }.count
                    let movieCount = saved.filter { $0.kind == .movie }.count
                    let seriesCount = saved.filter { $0.kind == .series }.count

                    // Clean category pills (All · Channels · Movies · Series)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            Button { libraryFilter = .all } label: {
                                filterPill(
                                    title: "\(t("All")) (\(saved.count))",
                                    icon: "square.grid.2x2",
                                    active: libraryFilter == .all
                                )
                            }.buttonStyle(.plain)

                            if liveCount > 0 {
                                Button { libraryFilter = .live } label: {
                                    filterPill(
                                        title: "\(ar ? "القنوات" : "Channels") (\(liveCount))",
                                        icon: "tv.fill",
                                        active: libraryFilter == .live
                                    )
                                }.buttonStyle(.plain)
                            }

                            if movieCount > 0 {
                                Button { libraryFilter = .movies } label: {
                                    filterPill(
                                        title: "\(t("Movies")) (\(movieCount))",
                                        icon: "film",
                                        active: libraryFilter == .movies
                                    )
                                }.buttonStyle(.plain)
                            }

                            if seriesCount > 0 {
                                Button { libraryFilter = .series } label: {
                                    filterPill(
                                        title: "\(t("Series")) (\(seriesCount))",
                                        icon: "play.tv",
                                        active: libraryFilter == .series
                                    )
                                }.buttonStyle(.plain)
                            }
                        }
                    }

                    switch libraryFilter {
                    case .all:
                        groupedMediaSections(saved)
                    case .live:
                        liveItemsView(saved.filter { $0.kind == .live }, limit: visible)
                    case .movies:
                        posterGrid(saved.filter { $0.kind == .movie })
                    case .series:
                        posterGrid(saved.filter { $0.kind == .series })
                    }
                }
            }
        }
    }

    /// Cleanly separates Live Channels (2-col landscape cards) from Movies and Series (3-col tall posters).
    private func groupedMediaSections(_ items: [Item]) -> some View {
        let liveItems = items.filter { $0.kind == .live }
        let movieItems = items.filter { $0.kind == .movie }
        let seriesItems = items.filter { $0.kind == .series }

        return VStack(alignment: .leading, spacing: 22) {
            if !liveItems.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 6) {
                        Image(systemName: "tv.fill").foregroundStyle(palette.accent)
                        Text(ar ? "القنوات المباشرة (\(liveItems.count))" : "Live Channels (\(liveItems.count))")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(palette.text)
                    }
                    LazyVGrid(
                        columns: [GridItem(.adaptive(minimum: 158, maximum: 240), spacing: 12, alignment: .top)],
                        spacing: 12
                    ) {
                        ForEach(liveItems.prefix(60)) { item in liveChannelCard(item) }
                    }
                }
            }

            if !movieItems.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 6) {
                        Image(systemName: "film").foregroundStyle(palette.accent)
                        Text(ar ? "الأفلام (\(movieItems.count))" : "Movies (\(movieItems.count))")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(palette.text)
                    }
                    posterGrid(movieItems, limit: 60)
                }
            }

            if !seriesItems.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 6) {
                        Image(systemName: "play.tv").foregroundStyle(palette.accent)
                        Text(ar ? "المسلسلات (\(seriesItems.count))" : "Series (\(seriesItems.count))")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(palette.text)
                    }
                    posterGrid(seriesItems, limit: 60)
                }
            }
        }
    }

    // MARK: - Grouped Settings (Sources · Auto-PiP · Home & Nav · Video Player · Downloads · Appearance)

    private var settingsContent: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text(t("Settings"))
                .font(.largeTitle.bold())
                .foregroundStyle(palette.text)

            // Sources
            VStack(alignment: .leading, spacing: 10) {
                Text(ar ? "المصادر والاشتراكات" : "Sources")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(palette.secondaryText)
                    .textCase(.uppercase)

                VStack(spacing: 0) {
                    ForEach(Array(store.sources.enumerated()), id: \.element.id) { idx, source in
                        HStack(spacing: 12) {
                            Image(systemName: "list.bullet.rectangle.portrait.fill")
                                .font(.title3)
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(palette.accent, in: RoundedRectangle(cornerRadius: 8))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(source.name).font(.headline).foregroundStyle(palette.text)
                                Text(source.type == .m3u ? "M3U" : source.type.rawValue.uppercased())
                                    .font(.caption).foregroundStyle(palette.secondaryText)
                            }
                            Spacer()
                            Text(ar ? "نشط" : "Active")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.success)
                            Button(role: .destructive) {
                                if let i = store.sources.firstIndex(where: { $0.id == source.id }) {
                                    store.remove(at: IndexSet(integer: i))
                                }
                            } label: {
                                Image(systemName: "trash").frame(width: 44, height: 44).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .foregroundStyle(.red)
                        }
                        .padding(14)
                        if idx < store.sources.count - 1 {
                            Divider().padding(.leading, 56)
                        }
                    }

                    if !store.sources.isEmpty { Divider().padding(.leading, 56) }

                    Button { showSettingsAdd = true } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "plus")
                                .font(.headline)
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Color(red: 0.08, green: 0.46, blue: 0.20), in: RoundedRectangle(cornerRadius: 8))
                            Text(ar ? "إضافة مصدر جديد" : "Add Source")
                                .font(.headline)
                                .foregroundStyle(palette.text)
                            Spacer()
                            Image(systemName: "chevron.forward").foregroundStyle(palette.secondaryText)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }.buttonStyle(.plain)
                }
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))

                Button { Task { await store.refresh() } } label: {
                    Label(t("Refresh"), systemImage: "arrow.clockwise")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.text)
                        .frame(maxWidth: .infinity)
                        .padding(13)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                        .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))
                }
                .buttonStyle(.plain)
                .disabled(store.loading)

                if let error = store.error {
                    Text(error).font(.footnote).foregroundStyle(.red)
                }
            }

            // Player, Auto-PiP & Home/Nav Customization
            VStack(alignment: .leading, spacing: 10) {
                Text(proL("المشغّل والتخصيص", "Advanced"))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(palette.secondaryText)
                    .textCase(.uppercase)

                VStack(spacing: 0) {
                    // Direct 1-tap Auto-PiP toggle right in Settings!
                    HStack(spacing: 12) {
                        Image(systemName: "pip.enter")
                            .foregroundStyle(.white)
                            .frame(width: 34, height: 34)
                            .background(Color.purple, in: RoundedRectangle(cornerRadius: 8))
                        Toggle(isOn: $autoPiP) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(proL("تفعيل PiP تلقائياً عند الخروج", "Auto PiP on App Exit"))
                                    .font(.headline)
                                    .foregroundStyle(palette.text)
                                Text(proL("تظهر نافذة الفيديو ويستمر التشغيل فور الخروج", "Float video & keep playing when leaving app"))
                                    .font(.caption2)
                                    .foregroundStyle(palette.secondaryText)
                            }
                        }
                        .tint(palette.accent)
                    }
                    .padding(14)

                    Divider().padding(.leading, 56)

                    // Home & Navigation Customization
                    NavigationLink { ProHomeNavSettingsView() } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "rectangle.3.group.fill")
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Color.teal, in: RoundedRectangle(cornerRadius: 8))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(proL("تخصيص الرئيسية والتنقلات", "Home & Navigation"))
                                    .font(.headline)
                                    .foregroundStyle(palette.text)
                                Text(proL("اختر ما يظهر في الرئيسية والتبويبات", "Choose Home rows & bottom tabs"))
                                    .font(.caption2)
                                    .foregroundStyle(palette.secondaryText)
                            }
                            Spacer()
                            Image(systemName: "chevron.forward").foregroundStyle(palette.secondaryText)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }.buttonStyle(.plain)

                    Divider().padding(.leading, 56)

                    NavigationLink { ProPlaybackSettings() } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "play.rectangle.fill")
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Color.indigo, in: RoundedRectangle(cornerRadius: 8))
                            Text(proL("مشغل الفيديو", "Video Player"))
                                .font(.headline)
                                .foregroundStyle(palette.text)
                            Spacer()
                            Text(ProPlaybackPrefs.engine == "auto" ? proL("تلقائي", "Auto") : ProPlaybackPrefs.engine.uppercased())
                                .font(.caption).foregroundStyle(palette.secondaryText)
                            Image(systemName: "chevron.forward").foregroundStyle(palette.secondaryText)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }.buttonStyle(.plain)

                    Divider().padding(.leading, 56)

                    NavigationLink { ProDownloadsView().environmentObject(store) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "arrow.down.to.line")
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Color.blue, in: RoundedRectangle(cornerRadius: 8))
                            Text(proL("التنزيلات والتخزين", "Downloads & Storage"))
                                .font(.headline)
                                .foregroundStyle(palette.text)
                            Spacer()
                            Image(systemName: "chevron.forward").foregroundStyle(palette.secondaryText)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }.buttonStyle(.plain)
                }
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))

                Picker(proL("عرض القنوات", "Channel layout"), selection: $channelLayout) {
                    Text(proL("شبكة", "Grid")).tag("grid")
                    Text(proL("قائمة", "List")).tag("list")
                }
                .pickerStyle(.segmented)
            }

            // Appearance & Language
            VStack(alignment: .leading, spacing: 10) {
                Text(t("Appearance"))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(palette.secondaryText)
                    .textCase(.uppercase)

                Picker(t("Display mode"), selection: $appearance) {
                    Text(t("Night mode")).tag(AppAppearance.dark.rawValue)
                    Text(t("Day mode")).tag(AppAppearance.light.rawValue)
                    Text(t("Follow system")).tag(AppAppearance.system.rawValue)
                }.pickerStyle(.segmented)

                Picker(t("Language"), selection: $language) {
                    Text(t("System language")).tag(AppLanguage.system.rawValue)
                    Text("العربية").tag(AppLanguage.arabic.rawValue)
                    Text("English").tag(AppLanguage.english.rawValue)
                }.pickerStyle(.segmented)
            }

            // Artwork
            VStack(alignment: .leading, spacing: 10) {
                Text(t("Artwork"))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(palette.secondaryText)
                    .textCase(.uppercase)

                SecureField(t("TMDB API key (optional)"), text: $tmdbKey)
                    .foregroundStyle(palette.text)
                    .textInputAutocapitalization(.never)
                    .padding(13)
                    .background(palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(palette.border).allowsHitTesting(false))

                Button(t("Clear artwork cache")) { ArtworkService.shared.clear() }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(palette.accent)
            }

            Text(ar ? "TV Pro مشغّل مستقل لا يحتوي على اشتراكات أو قنوات مدمجة." : "TV Pro is an independent player with no bundled subscriptions or channels.")
                .font(.caption)
                .foregroundStyle(palette.secondaryText)
        }
    }
}
