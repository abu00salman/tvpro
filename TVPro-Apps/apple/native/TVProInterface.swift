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
}

struct TVProRootView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.colorScheme) private var systemScheme
    @AppStorage("appAppearance") private var appearance = AppAppearance.dark.rawValue
    @AppStorage("appLanguage") private var language = AppLanguage.system.rawValue
    @AppStorage("pro.channelLayout") private var channelLayout = "grid"
    @AppStorage("tmdbKey") private var tmdbKey = ""

    @ObservedObject private var downloads = ProDownloads.shared

    @State private var section: ProSection = .home
    @State private var catalogKind: ProCatalogKind = .movies
    @State private var showAdd = false
    @State private var showSettings = false
    @State private var showSettingsAdd = false
    @State private var showDownloads = false
    @State private var libraryFavorites: [Item] = []
    @State private var libraryReady = false
    @State private var viewingFavorites = true
    @State private var channelQuery = ""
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

    private func currentItems(for page: ProSection) -> [Item] {
        switch page {
        case .live: return store.live
        case .catalog: return catalogKind == .movies ? store.movies : store.series
        default: return []
        }
    }

    private func currentGroups(for page: ProSection) -> [String] {
        switch page {
        case .live: return store.liveGroups
        case .catalog: return catalogKind == .movies ? store.movieGroups : store.seriesGroups
        default: return []
        }
    }

    private var heroes: [Item] { store.featuredItems }

    private var filterKey: String {
        "\(section.rawValue)|\(catalogKind.rawValue)|\(group ?? "")|\(favoriteOnly)|\(alphabetical)|\(store.catalogRevision)|\(store.favoriteRevision)|\(channelQuery)"
    }

    private var needsFilter: Bool {
        group != nil || favoriteOnly || alphabetical || (section == .live && !channelQuery.trimmed.isEmpty)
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
                                .overlay(Capsule().strokeBorder(palette.border))
                        }.buttonStyle(.plain)
                        Spacer()
                        Text(item.displayTitle)
                            .font(.headline)
                            .foregroundStyle(palette.text)
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    SeriesDetailView(item: item)
                        .scrollContentBackground(.hidden)
                        .background(palette.background)
                }
            } else {
                TabView(selection: Binding(get: { section }, set: { select($0) })) {
                    ForEach(ProSection.allCases, id: \.self) { page in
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
            let term = section == .live ? channelQuery.trimmed : ""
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

    private func select(_ page: ProSection) {
        guard page != section || selectedSeries != nil else { return }
        selectedSeries = nil
        section = page
        channelQuery = ""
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
            // Night / Day quick toggle
            Button {
                appearance = isDark ? AppAppearance.light.rawValue : AppAppearance.dark.rawValue
            } label: {
                Image(systemName: isDark ? "sun.max.fill" : "moon.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(isDark ? Color.yellow : fg)
                    .frame(width: 38, height: 38)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t(isDark ? "Day mode" : "Night mode"))

            // Language quick toggle
            Button {
                language = ar ? AppLanguage.english.rawValue : AppLanguage.arabic.rawValue
            } label: {
                Text(ar ? "EN" : "ع")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(fg)
                    .frame(width: 38, height: 38)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("Language"))

            // Refresh
            Button { Task { await store.refresh() } } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(fg)
                    .frame(width: 38, height: 38)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border))
            }
            .buttonStyle(.plain)
            .disabled(store.loading || store.sources.isEmpty)
            .accessibilityLabel(t("Refresh"))

            // Settings
            Button { showSettings = true } label: {
                Image(systemName: "gearshape.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(fg)
                    .frame(width: 38, height: 38)
                    .contentShape(Circle())
                    .background(onHero ? Color.black.opacity(0.38) : palette.surface, in: Circle())
                    .overlay(Circle().strokeBorder(onHero ? Color.white.opacity(0.22) : palette.border))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("Settings"))
        }
    }

    // MARK: - Pages

    private func tabPage(_ page: ProSection) -> some View {
        ScrollView {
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
        .ignoresSafeArea(edges: page == .home ? .top : [])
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
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(palette.border))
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
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
        }
        .buttonStyle(.plain)
    }

    // MARK: - Native IPTV Full-Bleed Cinema Home (photo-8.jpg & photo-9.jpg)

    private var homeContent: some View {
        VStack(alignment: .leading, spacing: 24) {
            if !heroes.isEmpty {
                cinemaHero
            } else {
                VStack(alignment: .leading, spacing: 18) {
                    pageHeader("TV Pro")
                    if store.loading { importStatus }
                    emptyPanel
                }
                .padding(.horizontal, 16)
                .padding(.top, 64)
            }

            VStack(alignment: .leading, spacing: 26) {
                if store.loading && !heroes.isEmpty { importStatus }
                if downloads.pending != nil { activeDownloadBanner }

                if !store.recents.isEmpty {
                    continueWatchingShelf
                }
                if !store.live.isEmpty {
                    liveNowShelf
                }
                if !store.movies.isEmpty {
                    shelf(ar ? "أفلام" : "Movies", items: Array(store.movies.prefix(20))) {
                        catalogKind = .movies
                        select(.catalog)
                    }
                }
                if !store.series.isEmpty {
                    shelf(t("Series"), items: Array(store.series.prefix(20))) {
                        catalogKind = .series
                        select(.catalog)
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
            // Swipeable Full-Bleed Hero Poster Carousel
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

            // Cinema top & bottom vignette gradients
            LinearGradient(
                colors: [
                    Color.black.opacity(0.68),
                    .clear,
                    .clear,
                    Color.black.opacity(0.58),
                    palette.background.opacity(0.92),
                    palette.background
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .allowsHitTesting(false)

            // Floating top header over hero (Home title + Night/Day · Lang · Refresh · Settings)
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

            // Centered Hero Title + Metadata + White Play/Resume Pill + Glass Plus + Stretched Active Dot
            VStack(spacing: 10) {
                Text(current.displayTitle)
                    .font(.system(size: 32, weight: .heavy))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .shadow(color: .black.opacity(0.75), radius: 8, y: 2)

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
                .foregroundStyle(.white.opacity(0.84))

                HStack(spacing: 12) {
                    Button { play(current) } label: {
                        Label(
                            hasResume ? (ar ? "استئناف" : "Resume") : t("Play"),
                            systemImage: "play.fill"
                        )
                        .font(.headline.weight(.bold))
                        .foregroundStyle(.black)
                        .padding(.horizontal, 38)
                        .padding(.vertical, 14)
                        .background(Color.white, in: Capsule())
                        .shadow(color: .black.opacity(0.28), radius: 10, y: 4)
                    }
                    .buttonStyle(.plain)

                    Button { store.toggleFavorite(current) } label: {
                        Image(systemName: store.isFavorite(current) ? "checkmark" : "plus")
                            .font(.system(size: 18, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 50, height: 50)
                            .contentShape(Circle())
                            .tvProGlassCircle()
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(t("Favorites"))
                }
                .padding(.top, 6)

                if count > 1 {
                    HStack(spacing: 6) {
                        ForEach(0..<count, id: \.self) { idx in
                            Capsule()
                                .fill(idx == safeIdx ? Color.white : Color.white.opacity(0.34))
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
                                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border))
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
                Button { select(.live) } label: {
                    Label(ar ? "عرض الكل" : "See all", systemImage: "chevron.forward")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.accent)
                }.buttonStyle(.plain)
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
                Button(action: onSeeAll) {
                    Label(ar ? "عرض الكل" : "See all", systemImage: "chevron.forward")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.accent)
                }.buttonStyle(.plain)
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

    // MARK: - Live TV Channel Card (Dark & Light Mode Safe!)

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
                            .foregroundStyle(store.isFavorite(item) ? .yellow : palette.secondaryText)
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
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(palette.border))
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
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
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
            if item.kind == .movie, let req = store.makeRequest(item), ProDownloads.supports(req.url) {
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

    // MARK: - Live TV & Catalog (Movies + Series)

    private func catalogPageContent(_ page: ProSection) -> some View {
        let catalogue = currentItems(for: page)
        let applying = page == section && needsFilter
        let filtered = applying ? (filterReady ? displayed : []) : catalogue

        return VStack(alignment: .leading, spacing: 14) {
            // Movies / Series segmented switcher on Catalog tab
            if page == .catalog {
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

            if page == .live {
                HStack(spacing: 9) {
                    Image(systemName: "magnifyingglass").foregroundStyle(palette.secondaryText)
                    TextField(ar ? "ابحث عن قناة" : "Search channels", text: $channelQuery)
                        .foregroundStyle(palette.text)
                        .autocorrectionDisabled()
                    if !channelQuery.isEmpty {
                        Button { channelQuery = "" } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(palette.secondaryText)
                        }.buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 14).padding(.vertical, 11)
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
                .onChange(of: channelQuery) { _ in visible = 120; filterReady = false }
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
                            iconColor: favoriteOnly ? palette.pillActiveFG : .yellow,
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
                if channelLayout == "list" {
                    LazyVStack(spacing: 8) {
                        ForEach(filtered.prefix(visible)) { item in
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
                                        .foregroundStyle(store.isFavorite(item) ? .yellow : palette.secondaryText)
                                        .frame(width: 40, height: 40)
                                }.buttonStyle(.plain)
                            }
                            .padding(10)
                            .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
                        }
                        if filtered.count > visible { loadMoreButton }
                    }
                } else {
                    VStack(spacing: 14) {
                        LazyVGrid(
                            columns: [GridItem(.adaptive(minimum: 158, maximum: 240), spacing: 12, alignment: .top)],
                            spacing: 12
                        ) {
                            ForEach(filtered.prefix(visible)) { item in liveChannelCard(item) }
                        }
                        if filtered.count > visible { loadMoreButton }
                    }
                }
            } else {
                posterGrid(filtered, limit: page == section ? visible : 120)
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
        .overlay(Capsule().strokeBorder(palette.border))
    }

    private var loadMoreButton: some View {
        Button { visible += 120 } label: {
            Text(ar ? "عرض المزيد" : "Load more")
                .font(.subheadline.bold())
                .foregroundStyle(palette.text)
                .padding(13)
                .frame(maxWidth: .infinity)
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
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
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(palette.border))
    }

    // MARK: - Dedicated Search Tab

    private var searchContent: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass").foregroundStyle(palette.secondaryText)
                TextField(t("Search channels, movies, series"), text: $query)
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
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
            .onChange(of: query) { _ in visible = 120 }

            if !results.isEmpty {
                posterGrid(results)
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

    // MARK: - Personal Library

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
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border))
            }.buttonStyle(.plain)

            Picker(ar ? "المكتبة" : "Library", selection: $viewingFavorites) {
                Text(t("Favorites")).tag(true)
                Text(ar ? "آخر المشاهدات" : "History").tag(false)
            }
            .pickerStyle(.segmented)
            .onChange(of: viewingFavorites) { _ in visible = 120 }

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
                    posterGrid(saved)
                }
            }
        }
    }

    // MARK: - Grouped Settings (Dark & Light Safe!)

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
                                .foregroundStyle(.green)
                            Button(role: .destructive) {
                                if let i = store.sources.firstIndex(where: { $0.id == source.id }) {
                                    store.remove(at: IndexSet(integer: i))
                                }
                            } label: {
                                Image(systemName: "trash").frame(width: 36, height: 36)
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
                                .background(Color.green, in: RoundedRectangle(cornerRadius: 8))
                            Text(ar ? "إضافة مصدر جديد" : "Add Source")
                                .font(.headline)
                                .foregroundStyle(palette.text)
                            Spacer()
                            Image(systemName: "chevron.forward").foregroundStyle(palette.secondaryText)
                        }
                        .padding(14)
                    }.buttonStyle(.plain)
                }
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border))

                Button { Task { await store.refresh() } } label: {
                    Label(t("Refresh"), systemImage: "arrow.clockwise")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.text)
                        .frame(maxWidth: .infinity)
                        .padding(13)
                        .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
                }
                .buttonStyle(.plain)
                .disabled(store.loading)

                if let error = store.error {
                    Text(error).font(.footnote).foregroundStyle(.red)
                }
            }

            // Advanced
            VStack(alignment: .leading, spacing: 10) {
                Text(proL("المشغّل والتخصيص", "Advanced"))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(palette.secondaryText)
                    .textCase(.uppercase)

                VStack(spacing: 0) {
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
                        }.padding(14)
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
                        }.padding(14)
                    }.buttonStyle(.plain)
                }
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border))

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
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(palette.border))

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
