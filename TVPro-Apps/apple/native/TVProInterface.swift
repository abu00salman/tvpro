import SwiftUI

private enum ProSection: String, CaseIterable {
    case home, live, movies, series, more

    var title: String {
        switch self {
        case .home: return t("Home")
        case .live: return AppLanguage.selected.isArabic ? "البث المباشر" : "Live TV"
        case .movies: return t("Movies")
        case .series: return t("Series")
        case .more: return AppLanguage.selected.isArabic ? "مكتبتي" : "Library"
        }
    }

    var icon: String {
        switch self {
        case .home: return "house.fill"
        case .live: return "tv.fill"
        case .movies: return "film.stack"
        case .series: return "play.tv"
        case .more: return "books.vertical.fill"
        }
    }
}

private struct ProPalette {
    let dark: Bool
    var background: Color { dark ? Color.black : Color(red: 0.94, green: 0.96, blue: 0.98) }
    var surface: Color { dark ? Color(white: 0.11) : .white }
    var elevated: Color { dark ? Color(white: 0.16) : Color(red: 0.90, green: 0.93, blue: 0.96) }
    var border: Color { dark ? Color.white.opacity(0.08) : Color.black.opacity(0.08) }
    var accent: Color { dark ? Color(red: 0.34, green: 0.86, blue: 0.84) : Color(red: 0.0, green: 0.44, blue: 0.46) }
    var pillActiveBG: Color { dark ? .white : Color(red: 0.06, green: 0.10, blue: 0.14) }
    var pillActiveFG: Color { dark ? .black : .white }
}

struct TVProRootView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.colorScheme) private var scheme
    @AppStorage("appAppearance") private var appearance = AppAppearance.dark.rawValue
    @AppStorage("appLanguage") private var language = AppLanguage.system.rawValue
    @AppStorage("pro.channelLayout") private var channelLayout = "grid"
    @AppStorage("tmdbKey") private var tmdbKey = ""

    @State private var section: ProSection = .home
    @State private var showSearch = false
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

    private var palette: ProPalette { ProPalette(dark: scheme == .dark) }
    private var ar: Bool { AppLanguage.selected.isArabic }

    private func catalogue(for page: ProSection) -> [Item] {
        switch page {
        case .live: return store.live
        case .movies: return store.movies
        case .series: return store.series
        default: return []
        }
    }

    private func groups(for page: ProSection) -> [String] {
        switch page {
        case .live: return store.liveGroups
        case .movies: return store.movieGroups
        case .series: return store.seriesGroups
        default: return []
        }
    }

    private var heroes: [Item] { store.featuredItems }

    private var filterKey: String {
        "\(section.rawValue)|\(group ?? "")|\(favoriteOnly)|\(alphabetical)|\(store.catalogRevision)|\(store.favoriteRevision)|\(channelQuery)"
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
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .tvProGlassCapsule()
                        }.buttonStyle(.plain)
                        Spacer()
                        Text(item.displayTitle).font(.headline).lineLimit(1)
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
        .tint(palette.accent)
        .environment(\.locale, (AppLanguage(rawValue: language) ?? .system).locale)
        .environment(\.layoutDirection, (AppLanguage(rawValue: language) ?? .system).isArabic ? .rightToLeft : .leftToRight)
        .sheet(isPresented: $showSearch) {
            NavigationStack {
                ScrollView { searchContent.padding(16) }
                    .background(palette.background)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(t("Close")) { showSearch = false }
                        }
                    }
            }
        }
        .sheet(isPresented: $showSettings) {
            NavigationStack {
                ScrollView { settingsContent.padding(16) }
                    .background(palette.background)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(t("Close")) { showSettings = false }
                        }
                    }
            }
            .sheet(isPresented: $showSettingsAdd) { AddSourceView().environmentObject(store) }
        }
        .sheet(isPresented: $showDownloads) {
            NavigationStack {
                ProDownloadsView().environmentObject(store)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button(t("Close")) { showDownloads = false }
                        }
                    }
            }
        }
        .sheet(isPresented: $showAdd) { AddSourceView().environmentObject(store) }
        .fullScreenCover(item: $store.nowPlaying) { TVProPlayerScreen(req: $0) }
        .task { await store.bootstrap() }
        .task(id: filterKey) {
            filterReady = false
            guard needsFilter else { displayed = []; return }
            let input = catalogue(for: section)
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
            guard section == .more else { return }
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
        guard page != section || showSearch || selectedSeries != nil else { return }
        selectedSeries = nil
        section = page
        showSearch = false
        query = ""
        channelQuery = ""
        group = nil
        favoriteOnly = false
        visible = 120
        alphabetical = false
        filterReady = false
    }

    private func play(_ item: Item) {
        if showSearch {
            showSearch = false
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 350_000_000)
                if item.seriesId != nil { selectedSeries = item } else { store.play(item) }
            }
        } else if item.seriesId != nil {
            selectedSeries = item
        } else {
            store.play(item)
        }
    }

    // MARK: - Floating Top Actions

    @ViewBuilder private var floatingActions: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 8) { actionButtons }
        } else {
            actionButtons
        }
    }

    private var actionButtons: some View {
        HStack(spacing: 7) {
            iconButton("magnifyingglass", label: t("Search")) {
                selectedSeries = nil
                showSearch.toggle()
                query = ""
            }
            Button { language = ar ? AppLanguage.english.rawValue : AppLanguage.arabic.rawValue } label: {
                Text(ar ? "EN" : "ع")
                    .font(.system(size: 13, weight: .bold))
                    .frame(width: 38, height: 38)
                    .tvProGlassCircle()
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("Language"))

            iconButton("arrow.clockwise", label: t("Refresh")) { Task { await store.refresh() } }
                .disabled(store.loading || store.sources.isEmpty)

            iconButton("gearshape.fill", label: t("Settings")) { showSettings = true }
        }
    }

    private func iconButton(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .frame(width: 38, height: 38)
                .tvProGlassCircle()
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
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
                        switch page {
                        case .live, .movies, .series:
                            libraryContent(page)
                        case .more:
                            personalLibrary
                        case .home:
                            EmptyView()
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                    .padding(.bottom, 28)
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
            Text(heading).font(.system(size: 31, weight: .bold))
            Spacer(minLength: 8)
            floatingActions
        }
    }

    private var importStatus: some View {
        HStack(spacing: 9) {
            ProgressView().scaleEffect(0.8)
            Text(ar ? "جارٍ تحديث الاشتراك…" : "Syncing subscription…").font(.caption.weight(.semibold))
            Spacer()
            Text("\(store.live.count) · \(store.movies.count) · \(store.series.count)")
                .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 14).padding(.vertical, 9)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    // MARK: - Native IPTV Full-Bleed Cinema Home (photo-4.jpg)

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

            VStack(alignment: .leading, spacing: 24) {
                if store.loading && !heroes.isEmpty { importStatus }

                if !store.recents.isEmpty {
                    continueWatchingShelf
                }
                if !store.live.isEmpty {
                    liveNowShelf
                }
                if !store.movies.isEmpty {
                    shelf(ar ? "أفلام" : "Movies", items: Array(store.movies.prefix(14)), page: .movies)
                }
                if !store.series.isEmpty {
                    shelf(t("Series"), items: Array(store.series.prefix(14)), page: .series)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 32)
            .frame(maxWidth: 1100)
            .frame(maxWidth: .infinity)
        }
    }

    private var cinemaHero: some View {
        let count = heroes.count
        let current = heroes[min(heroIndex, max(0, count - 1))]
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
            .frame(height: 460)

            // Cinema top & bottom gradients
            LinearGradient(
                colors: [Color.black.opacity(0.65), .clear, .clear, palette.background.opacity(0.85), palette.background],
                startPoint: .top,
                endPoint: .bottom
            )
            .allowsHitTesting(false)

            // Floating header over hero (like photo-4.jpg)
            VStack {
                HStack(spacing: 10) {
                    Text(ar ? "الرئيسية" : "Home")
                        .font(.system(size: 30, weight: .bold))
                        .foregroundStyle(.white)
                        .shadow(color: .black.opacity(0.5), radius: 6, y: 2)
                    Spacer()
                    floatingActions
                        .foregroundStyle(.white)
                }
                .padding(.horizontal, 16)
                .padding(.top, 56)
                Spacer()
            }

            // Centered Hero Info + White Resume/Play Pill + Plus Circle + Dots (photo-4.jpg)
            VStack(spacing: 10) {
                Text(current.displayTitle)
                    .font(.system(size: 32, weight: .heavy))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .shadow(color: .black.opacity(0.65), radius: 8, y: 2)

                HStack(spacing: 6) {
                    Text(current.kind == .live ? ProSection.live.title : current.kind == .movie ? t("Movies") : t("Series"))
                    Text("·")
                    Text(current.group).lineLimit(1)
                    if let badge = current.badges.first {
                        Text("·")
                        Text(badge).fontWeight(.bold)
                    }
                }
                .font(.caption.weight(.medium))
                .foregroundStyle(.white.opacity(0.82))

                HStack(spacing: 12) {
                    Button { play(current) } label: {
                        Label(
                            hasResume ? (ar ? "استئناف" : "Resume") : t("Play"),
                            systemImage: "play.fill"
                        )
                        .font(.headline.weight(.bold))
                        .foregroundStyle(.black)
                        .padding(.horizontal, 34)
                        .padding(.vertical, 13)
                        .background(Color.white, in: Capsule())
                    }
                    .buttonStyle(.plain)

                    Button { store.toggleFavorite(current) } label: {
                        Image(systemName: store.isFavorite(current) ? "checkmark" : "plus")
                            .font(.system(size: 18, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 48, height: 48)
                            .tvProGlassCircle()
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(t("Favorites"))
                }
                .padding(.top, 4)

                if count > 1 {
                    HStack(spacing: 7) {
                        ForEach(0..<count, id: \.self) { idx in
                            Circle()
                                .fill(idx == heroIndex ? Color.white : Color.white.opacity(0.32))
                                .frame(width: idx == heroIndex ? 7 : 6, height: idx == heroIndex ? 7 : 6)
                                .onTapGesture { withAnimation { heroIndex = idx } }
                        }
                    }
                    .padding(.top, 6)
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 12)
        }
        .frame(height: 460)
    }

    private var continueWatchingShelf: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(ar ? "متابعة المشاهدة" : "Continue Watching")
                    .font(.title3.weight(.bold))
                Image(systemName: "chevron.forward")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(.secondary)
                Spacer()
            }
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(store.recents.prefix(12)) { item in
                        Button { play(item) } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                ZStack(alignment: .bottom) {
                                    if item.kind == .live {
                                        ProChannelLogoBadge(item: item, width: 175, height: 102)
                                    } else {
                                        ArtThumb(item: item, fit: false)
                                            .frame(width: 175, height: 102)
                                            .clipped()
                                    }
                                    LinearGradient(colors: [.clear, .black.opacity(0.75)], startPoint: .center, endPoint: .bottom)
                                    if item.kind != .live, let f = ResumeStore.fraction(item.id) {
                                        GeometryReader { g in
                                            ZStack(alignment: .leading) {
                                                Capsule().fill(Color.white.opacity(0.3))
                                                Capsule().fill(Color.white).frame(width: max(8, g.size.width * f))
                                            }
                                        }
                                        .frame(height: 3.5)
                                        .padding(.horizontal, 10)
                                        .padding(.bottom, 8)
                                    }
                                }
                                .frame(width: 175, height: 102)
                                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))

                                Text(item.displayTitle)
                                    .font(.caption.weight(.semibold))
                                    .lineLimit(1)
                                    .frame(width: 175, alignment: .leading)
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
                Text(ar ? "مباشر الآن" : "Live Now").font(.title3.weight(.bold))
                Spacer()
                Button { select(.live) } label: {
                    Label(ar ? "عرض الكل" : "See all", systemImage: "chevron.forward")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.accent)
                }.buttonStyle(.plain)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(store.live.prefix(12)) { item in
                        liveChannelCard(item)
                            .frame(width: 168)
                    }
                }
            }
        }
    }

    private func shelf(_ heading: String, items: [Item], page: ProSection?) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(heading).font(.title3.weight(.bold))
                Spacer()
                if let page {
                    Button { select(page) } label: {
                        Label(ar ? "عرض الكل" : "See all", systemImage: "chevron.forward")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.accent)
                    }.buttonStyle(.plain)
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(items) { item in
                        posterCard(item).frame(width: 118)
                    }
                }
            }
        }
    }

    // MARK: - Native IPTV Live Channel Card (photo-10.png)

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
                            .foregroundStyle(.white.opacity(0.85))
                            .padding(.horizontal, 6).padding(.vertical, 3)
                            .background(Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 5))
                    }
                }
                .overlay(alignment: .topLeading) {
                    Button { store.toggleFavorite(item) } label: {
                        Image(systemName: store.isFavorite(item) ? "star.fill" : "star")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(store.isFavorite(item) ? .yellow : .secondary)
                            .frame(width: 28, height: 28)
                    }
                    .buttonStyle(.plain)
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text(item.displayTitle)
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text(ar ? "مباشر" : "Live")
                        .font(.caption)
                        .foregroundStyle(.secondary)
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
                        .frame(width: 30, height: 30)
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
                        .foregroundStyle(.primary)
                    Text(item.group)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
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

    // MARK: - Live TV / Movies / Series Catalog (photo-10.png)

    private func libraryContent(_ page: ProSection) -> some View {
        let catalogue = catalogue(for: page)
        let applying = page == section && needsFilter
        let filtered = applying ? (filterReady ? displayed : []) : catalogue

        return VStack(alignment: .leading, spacing: 14) {
            if page == .live {
                HStack(spacing: 9) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField(ar ? "ابحث عن قناة" : "Search channels", text: $channelQuery)
                        .autocorrectionDisabled()
                    if !channelQuery.isEmpty {
                        Button { channelQuery = "" } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                        }.buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 14).padding(.vertical, 11)
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
                .onChange(of: channelQuery) { _ in visible = 120; filterReady = false }
            }

            // Native IPTV Pill Filter Bar (Categories / Favourites / All / Layout)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 9) {
                    Menu {
                        Button(t("All")) { filterReady = false; group = nil; visible = 120 }
                        ForEach(groups(for: page), id: \.self) { g in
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

            // Counter caption like Native IPTV photo-10.png
            if !filtered.isEmpty {
                let shownCount = min(filtered.count, page == section ? visible : 120)
                Text(
                    filtered.count > shownCount
                        ? (ar ? "عرض أول \(shownCount) من \(filtered.count) — استخدم البحث" : "Showing the first \(shownCount) of \(filtered.count) — use search")
                        : (ar ? "\(filtered.count) عنصر" : "\(filtered.count) items")
                )
                .font(.caption)
                .foregroundStyle(.secondary)
            }

            if applying && !filterReady {
                ProgressView().frame(maxWidth: .infinity).padding(30)
            } else if filtered.isEmpty {
                if !catalogue.isEmpty {
                    Text(ar ? "لا توجد نتائج مطابقة" : "No matching results")
                        .foregroundStyle(.secondary)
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
                                                Text(item.displayTitle).font(.subheadline.weight(.bold)).lineLimit(1)
                                                if let b = item.badges.first {
                                                    Text(b).font(.system(size: 9, weight: .bold))
                                                        .padding(.horizontal, 5).padding(.vertical, 2)
                                                        .background(palette.elevated, in: RoundedRectangle(cornerRadius: 4))
                                                }
                                            }
                                            Text(item.group).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                        }
                                        Spacer(minLength: 0)
                                    }
                                }.buttonStyle(.plain)

                                Button { store.toggleFavorite(item) } label: {
                                    Image(systemName: store.isFavorite(item) ? "star.fill" : "star")
                                        .foregroundStyle(store.isFavorite(item) ? .yellow : .secondary)
                                        .frame(width: 40, height: 40)
                                }.buttonStyle(.plain)
                            }
                            .padding(10)
                            .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
                        }
                        if filtered.count > visible {
                            loadMoreButton
                        }
                    }
                } else {
                    VStack(spacing: 14) {
                        LazyVGrid(
                            columns: [GridItem(.adaptive(minimum: 158, maximum: 240), spacing: 12, alignment: .top)],
                            spacing: 12
                        ) {
                            ForEach(filtered.prefix(visible)) { item in
                                liveChannelCard(item)
                            }
                        }
                        if filtered.count > visible {
                            loadMoreButton
                        }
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
                .foregroundStyle(iconColor ?? (active ? palette.pillActiveFG : .primary))
            Text(title)
                .font(.subheadline.weight(.semibold))
                .lineLimit(1)
        }
        .foregroundStyle(active ? palette.pillActiveFG : .primary)
        .padding(.horizontal, 14)
        .padding(.vertical, 9)
        .background(active ? palette.pillActiveBG : palette.surface, in: Capsule())
        .overlay(Capsule().strokeBorder(palette.border))
    }

    private var loadMoreButton: some View {
        Button { visible += 120 } label: {
            Text(ar ? "عرض المزيد" : "Load more")
                .font(.subheadline.bold())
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
                ForEach(items.prefix(limit ?? visible)) { item in
                    posterCard(item)
                }
            }
            if items.count > (limit ?? visible) {
                loadMoreButton
            }
        }
    }

    private var emptyPanel: some View {
        VStack(spacing: 14) {
            Image(systemName: store.loading ? "arrow.trianglehead.clockwise" : "tv.fill")
                .font(.system(size: 36))
                .foregroundStyle(palette.accent)
            Text(store.loading ? (ar ? "يتم تجهيز المكتبة…" : "Preparing library…") : (ar ? "لا يوجد محتوى للعرض" : "Nothing to display"))
                .font(.headline)
            if store.loading {
                ProgressView()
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

    // MARK: - Search & Library

    private var searchContent: some View {
        VStack(alignment: .leading, spacing: 15) {
            Text(t("Search")).font(.largeTitle.bold())
            TextField(t("Search channels, movies, series"), text: $query)
                .padding(13)
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.border))
                .onChange(of: query) { _ in visible = 120 }
            if !results.isEmpty {
                posterGrid(results)
            } else if query.count >= 2 {
                Text(ar ? "لا توجد نتائج" : "No results").foregroundStyle(.secondary)
            }
        }
    }

    private var personalLibrary: some View {
        VStack(alignment: .leading, spacing: 16) {
            Button { showDownloads = true } label: {
                HStack(spacing: 12) {
                    Image(systemName: "arrow.down.circle.fill")
                        .font(.title3)
                        .foregroundStyle(palette.accent)
                    Text(proL("التنزيلات على الجهاز", "Offline Downloads"))
                        .font(.headline)
                    Spacer()
                    Image(systemName: "chevron.forward").foregroundStyle(.secondary)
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
                ProgressView().frame(maxWidth: .infinity).padding(28)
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
                            .font(.subheadline).foregroundStyle(.secondary)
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

    // MARK: - Grouped Native IPTV Settings (photo-9.png)

    private var settingsContent: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text(t("Settings")).font(.largeTitle.bold())

            // Sources group
            VStack(alignment: .leading, spacing: 10) {
                Text(ar ? "المصادر والاشتراكات" : "Sources")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.secondary)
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
                                Text(source.name).font(.headline)
                                Text(source.type == .m3u ? "M3U" : source.type.rawValue.uppercased())
                                    .font(.caption).foregroundStyle(.secondary)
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
                                .foregroundStyle(.primary)
                            Spacer()
                            Image(systemName: "chevron.forward").foregroundStyle(.secondary)
                        }
                        .padding(14)
                    }.buttonStyle(.plain)
                }
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(palette.border))

                Button { Task { await store.refresh() } } label: {
                    Label(t("Refresh"), systemImage: "arrow.clockwise")
                        .font(.subheadline.weight(.semibold))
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

            // Advanced group (Video Player, Downloads, Channel Layout)
            VStack(alignment: .leading, spacing: 10) {
                Text(proL("المشغّل والتخصيص", "Advanced"))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .textCase(.uppercase)

                VStack(spacing: 0) {
                    NavigationLink { ProPlaybackSettings() } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "play.rectangle.fill")
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Color.indigo, in: RoundedRectangle(cornerRadius: 8))
                            Text(proL("مشغل الفيديو", "Video Player")).font(.headline)
                            Spacer()
                            Text(ProPlaybackPrefs.engine == "auto" ? proL("تلقائي", "Auto") : ProPlaybackPrefs.engine.uppercased())
                                .font(.caption).foregroundStyle(.secondary)
                            Image(systemName: "chevron.forward").foregroundStyle(.secondary)
                        }.padding(14)
                    }.buttonStyle(.plain)

                    Divider().padding(.leading, 56)

                    NavigationLink { ProDownloadsView().environmentObject(store) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "arrow.down.to.line")
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Color.blue, in: RoundedRectangle(cornerRadius: 8))
                            Text(proL("التنزيلات والتخزين", "Downloads & Storage")).font(.headline)
                            Spacer()
                            Image(systemName: "chevron.forward").foregroundStyle(.secondary)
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

            // Appearance group
            VStack(alignment: .leading, spacing: 10) {
                Text(t("Appearance"))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .textCase(.uppercase)

                Picker(t("Display mode"), selection: $appearance) {
                    Text(t("Night mode")).tag(AppAppearance.dark.rawValue)
                    Text(t("Day mode")).tag(AppAppearance.light.rawValue)
                    Text(t("Follow system")).tag(AppAppearance.system.rawValue)
                }.pickerStyle(.segmented)
            }

            // Artwork group
            VStack(alignment: .leading, spacing: 10) {
                Text(t("Artwork"))
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .textCase(.uppercase)

                SecureField(t("TMDB API key (optional)"), text: $tmdbKey)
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
                .foregroundStyle(.secondary)
        }
    }
}
