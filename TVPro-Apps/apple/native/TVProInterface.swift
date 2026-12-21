import SwiftUI

private enum ProSection: String, CaseIterable {
    case home, live, movies, series, more
    var title: String {
        switch self {
        case .home: return t("Home")
        case .live: return AppLanguage.selected.isArabic ? "البث المباشر" : "Live TV"
        case .movies: return t("Movies")
        case .series: return t("Series")
        case .more: return AppLanguage.selected.isArabic ? "مكتبتي" : "My Library"
        }
    }
    var icon: String {
        switch self {
        case .home: return "house"
        case .live: return "tv"
        case .movies: return "rectangle.split.2x2"
        case .series: return "play.tv"
        case .more: return "bookmark"
        }
    }
}

private struct ProPalette {
    let dark: Bool
    var background: Color { dark ? Color(red: 0.045, green: 0.067, blue: 0.10) : Color(red: 0.92, green: 0.95, blue: 0.97) }
    var surface: Color { dark ? Color(red: 0.075, green: 0.105, blue: 0.155) : .white }
    var border: Color { dark ? Color.white.opacity(0.10) : Color.black.opacity(0.10) }
    var accent: Color { dark ? Color(red: 0.38, green: 0.88, blue: 0.85) : Color(red: 0.0, green: 0.42, blue: 0.44) }
}

struct TVProRootView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.colorScheme) private var scheme
    @AppStorage("appAppearance") private var appearance = AppAppearance.dark.rawValue
    @AppStorage("appLanguage") private var language = AppLanguage.system.rawValue
    @State private var section: ProSection = .home
    @State private var showSearch = false
    @State private var showAdd = false
    @State private var showSettings = false
    @State private var showSettingsAdd = false
    @State private var libraryFavorites: [Item] = []
    @State private var libraryReady = false
    @State private var viewingFavorites = true
    @State private var channelQuery = ""
    @State private var selectedSeries: Item?
    @State private var query = ""
    @State private var results: [Item] = []
    @State private var group: String? = nil
    @State private var favoriteOnly = false
    @State private var visible = 90
    @State private var alphabetical = false
    @State private var heroIndex = 0
    @AppStorage("tmdbKey") private var tmdbKey = ""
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
    @State private var displayed: [Item] = []
    @State private var filterReady = false
    private var filterKey: String {
        "\(section.rawValue)|\(group ?? "")|\(favoriteOnly)|\(alphabetical)|\(store.catalogRevision)|\(store.favoriteRevision)|\(channelQuery)"
    }
    private var needsFilter: Bool { group != nil || favoriteOnly || alphabetical || (section == .live && !channelQuery.trimmed.isEmpty) }
    var body: some View {
        VStack(spacing: 0) {
            header
            if store.loading { importStatus }
            if let item = selectedSeries {
                HStack {
                    Button { selectedSeries = nil } label: { Label(t("Close"), systemImage: "chevron.backward").font(.subheadline.bold()) }.buttonStyle(.plain)
                    Spacer()
                    Text(item.displayTitle).font(.headline).lineLimit(1)
                }.padding(16)
                SeriesDetailView(item: item)
                    .scrollContentBackground(.hidden)
                    .background(palette.background)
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
        .background(palette.background.ignoresSafeArea())
        .tint(palette.accent)
        .environment(\.locale, (AppLanguage(rawValue: language) ?? .system).locale)
        .environment(\.layoutDirection, (AppLanguage(rawValue: language) ?? .system).isArabic ? .rightToLeft : .leftToRight)
        .sheet(isPresented: $showSearch) {
            NavigationStack {
                ScrollView { searchContent.padding(16) }
                    .background(palette.background)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button(t("Close")) { showSearch = false } } }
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
        .sheet(isPresented: $showAdd) { AddSourceView().environmentObject(store) }
        .fullScreenCover(item: $store.nowPlaying) { PlayerScreen(req: $0) }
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
                try? await Task.sleep(nanoseconds: 180_000_000)
                guard !Task.isCancelled else { return }
            }
            let output = await Task.detached(priority: .userInitiated) {
                var result = input.filter { (chosen == nil || $0.group == chosen) && (!onlyFavorites || favorites.contains($0.id)) && (term.isEmpty || $0.name.localizedStandardContains(term)) }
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
            try? await Task.sleep(nanoseconds: 220_000_000)
            guard !Task.isCancelled else { return }
            let index = await store.searchIndex()
            let found = await Task.detached(priority: .userInitiated) { index.search(q) }.value
            if !Task.isCancelled { results = found }
        }
        .onAppear {
            let s = store
            PlayerHub.shared.onRestore = { [weak s] in Task { @MainActor in s?.nowPlaying = s?.lastRequest } }
        }
    }
    private func select(_ page: ProSection) {
        guard page != section || showSearch || selectedSeries != nil else { return }
        selectedSeries = nil; section = page; showSearch = false; query = ""; channelQuery = ""; group = nil; favoriteOnly = false; visible = 90; alphabetical = false; filterReady = false
    }
    private func play(_ item: Item) {
        if showSearch {
            showSearch = false
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 350_000_000)
                if item.seriesId != nil { selectedSeries = item } else { store.play(item) }
            }
        } else if item.seriesId != nil { selectedSeries = item }
        else { store.play(item) }
    }
    private var brand: some View {
        HStack(spacing: 8) {
            ZStack {
                RoundedRectangle(cornerRadius: 10).fill(LinearGradient(colors: [Color(red: 0.64, green: 0.96, blue: 0.92), Color(red: 0.24, green: 0.65, blue: 0.70)], startPoint: .topLeading, endPoint: .bottomTrailing))
                Image(systemName: "play.fill").foregroundStyle(Color(red: 0.04, green: 0.19, blue: 0.24)).font(.system(size: 20, weight: .heavy))
            }.frame(width: 36, height: 36)
            Text("TV Pro").font(.system(size: 25, weight: .heavy))
        }.environment(\.layoutDirection, .leftToRight)
    }
    private var header: some View {
        HStack(spacing: 10) {
            brand
            Spacer(minLength: 6)
            headerActions
        }
        .padding(.horizontal, 16).padding(.vertical, 12)
        .background(palette.surface.opacity(0.72))
        .overlay(alignment: .bottom) { Rectangle().fill(palette.border).frame(height: 1) }
    }
    @ViewBuilder private var headerActions: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 9) { actionButtons }
        } else { actionButtons }
    }
    private var actionButtons: some View {
        HStack(spacing: 7) {
            iconButton("magnifyingglass", label: t("Search")) { selectedSeries = nil; showSearch.toggle(); query = "" }
            Button { language = ar ? AppLanguage.english.rawValue : AppLanguage.arabic.rawValue } label: {
                Text(ar ? "EN" : "ع").font(.system(size: 14, weight: .semibold)).frame(width: 40, height: 40).tvProGlassCircle()
            }.buttonStyle(.plain).accessibilityLabel(t("Language"))
            iconButton("arrow.clockwise", label: t("Refresh")) { Task { await store.refresh() } }
                .disabled(store.loading || store.sources.isEmpty)
            iconButton("gearshape", label: t("Settings")) { showSettings = true }
        }
    }
    private func iconButton(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 17, weight: .semibold)).frame(width: 40, height: 40).tvProGlassCircle()
        }.buttonStyle(.plain).accessibilityLabel(label)
    }
    private func tabPage(_ page: ProSection) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                switch page {
                case .home: homeContent
                case .live, .movies, .series: libraryContent(page)
                case .more: personalLibrary
                }
            }
            .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 24)
            .frame(maxWidth: 1100).frame(maxWidth: .infinity)
        }
        .background(palette.background)
    }
    private var importStatus: some View {
        HStack(spacing: 9) {
            ProgressView().scaleEffect(0.8)
            Text(ar ? "جارٍ استيراد الاشتراك" : "Importing subscription").font(.caption.weight(.semibold))
            Spacer()
            Text("\(store.live.count) · \(store.movies.count) · \(store.series.count)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
        }.padding(.horizontal, 16).padding(.vertical, 9).background(palette.surface)
    }
    private func title(_ text: String) -> some View { Text(text).font(.system(size: 27, weight: .bold)) }
    private var homeContent: some View {
        VStack(alignment: .leading, spacing: 22) {
            if !heroes.isEmpty { hero(heroes[min(heroIndex, heroes.count - 1)]) }
            else { emptyPanel }
            HStack(spacing: 8) {
                ForEach([ProSection.live, .movies, .series], id: \.self) { page in
                    Button { select(page) } label: {
                        Label(page.title, systemImage: page.icon).font(.caption.weight(.semibold))
                            .lineLimit(1).frame(maxWidth: .infinity).padding(.vertical, 12)
                            .background(palette.surface, in: RoundedRectangle(cornerRadius: 13))
                            .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(palette.border))
                    }.buttonStyle(.plain)
                }
            }
            if !store.recents.isEmpty { shelf(ar ? "آخر المشاهدات" : "Recently watched", items: store.recents, page: nil) }
            if !store.live.isEmpty { shelf(ar ? "مباشر الآن" : "Live now", items: Array(store.live.prefix(12)), page: .live) }
            if !store.movies.isEmpty { shelf(ar ? "أفلام" : "Movies", items: Array(store.movies.prefix(12)), page: .movies) }
            if !store.series.isEmpty { shelf(t("Series"), items: Array(store.series.prefix(12)), page: .series) }
        }
    }
    private func hero(_ item: Item) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                GeometryReader { geo in
                    ArtThumb(item: item, fit: item.kind == .live)
                        .frame(width: geo.size.width, height: geo.size.height)
                        .clipped()
                }
                LinearGradient(colors: [.clear, .black.opacity(0.18), .black.opacity(0.96)],
                               startPoint: .top, endPoint: .bottom)
                VStack(alignment: .leading, spacing: 8) {
                    Label(item.kind == .live ? ProSection.live.title : ProSection.movies.title,
                          systemImage: item.kind == .live ? "dot.radiowaves.left.and.right" : "film")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.accent)
                    Text(item.displayTitle)
                        .font(.system(size: 30, weight: .bold))
                        .foregroundStyle(.white)
                        .lineLimit(2)
                    Text(item.group)
                        .font(.subheadline)
                        .foregroundStyle(.white.opacity(0.8))
                        .lineLimit(1)
                }
                .padding(20)
            }
            .frame(height: item.kind == .live ? 230 : 310)
            HStack(spacing: 12) {
                Button { play(item) } label: {
                    Label(t("Play"), systemImage: "play.fill")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .foregroundStyle(scheme == .dark ? Color.black : Color.white)
                        .background(palette.accent, in: RoundedRectangle(cornerRadius: 14))
                }.buttonStyle(.plain)
                Button { store.toggleFavorite(item) } label: {
                    Image(systemName: store.isFavorite(item) ? "bookmark.fill" : "bookmark")
                        .font(.headline)
                        .foregroundStyle(palette.accent)
                        .frame(width: 48, height: 48)
                        .tvProGlassCircle()
                }.buttonStyle(.plain).accessibilityLabel(t("Favorites"))
                if heroes.count > 1 {
                    Button { heroIndex = (heroIndex + 1) % heroes.count } label: {
                        Image(systemName: "chevron.forward")
                            .font(.headline)
                            .frame(width: 44, height: 48)
                    }.buttonStyle(.plain)
                        .accessibilityLabel(ar ? "العرض التالي" : "Next featured title")
                }
            }.padding(14)
            if heroes.count > 1 {
                ProgressView(value: Double(min(heroIndex + 1, heroes.count)), total: Double(heroes.count))
                    .tint(palette.accent)
                    .padding(.horizontal, 16).padding(.bottom, 12)
                    .accessibilityLabel(ar ? "العروض المميزة" : "Featured titles")
            }
        }
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 24))
        .clipShape(RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).strokeBorder(palette.border))
    }
    private func shelf(_ heading: String, items: [Item], page: ProSection?) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(heading).font(.title3.bold())
                Spacer()
                if let page { Button { select(page) } label: { Label(ar ? "عرض الكل" : "See all", systemImage: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(palette.accent) }.buttonStyle(.plain) }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(items) { item in card(item).frame(width: item.kind == .live ? 135 : 115) }
                }
            }
        }
    }
    private func card(_ item: Item) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ZStack(alignment: .topTrailing) {
                Button { play(item) } label: {
                    ArtThumb(item: item, fit: item.kind == .live)
                        .frame(maxWidth: .infinity).aspectRatio(item.kind == .live ? 1.42 : 0.67, contentMode: .fit)
                        .background(palette.surface).clipShape(RoundedRectangle(cornerRadius: 13))
                        .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(palette.border))
                }.buttonStyle(.plain)
                Button { store.toggleFavorite(item) } label: {
                    Image(systemName: store.isFavorite(item) ? "heart.fill" : "heart")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(store.isFavorite(item) ? Color(red: 1, green: 0.44, blue: 0.55) : Color.white)
                        .frame(width: 34, height: 34).background(Color.black.opacity(0.65), in: Circle())
                }.buttonStyle(.plain).padding(6).accessibilityLabel(t("Favorites"))
            }
            Button { play(item) } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.displayTitle).font(.subheadline.weight(.semibold)).lineLimit(2).foregroundStyle(.primary)
                    Text(item.group).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.buttonStyle(.plain)
        }
    }
    private func libraryContent(_ page: ProSection) -> some View {
        let catalogue = catalogue(for: page)
        let applying = page == section && needsFilter
        let filtered = applying ? (filterReady ? displayed : []) : catalogue
        return VStack(alignment: .leading, spacing: 15) {
            title(page.title)
            if page == .live {
                HStack(spacing: 9) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField(ar ? "ابحث عن قناة" : "Find a channel", text: $channelQuery)
                        .autocorrectionDisabled()
                    if !channelQuery.isEmpty {
                        Button { channelQuery = "" } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                        }.buttonStyle(.plain).accessibilityLabel(ar ? "مسح البحث" : "Clear search")
                    }
                }
                .padding(13)
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 14))
                .onChange(of: channelQuery) { _ in visible = 90; filterReady = false }
            }
            HStack(spacing: 10) {
                Menu {
                    Button(t("All")) { filterReady = false; group = nil; visible = 90 }
                    ForEach(groups(for: page), id: \.self) { g in Button(g) { filterReady = false; group = g; visible = 90 } }
                } label: { filterLabel(group ?? (ar ? "التصنيف: الكل" : "All categories"), icon: "chevron.up.chevron.down") }
                Button { filterReady = false; favoriteOnly.toggle(); visible = 90 } label: {
                    filterLabel(t("Favorites"), icon: favoriteOnly ? "heart.fill" : "heart").foregroundStyle(favoriteOnly ? palette.accent : Color.primary)
                }.buttonStyle(.plain)
            }
            HStack {
                Text(ar ? "\(filtered.count) عنوان" : "\(filtered.count) titles").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button { filterReady = false; alphabetical.toggle(); visible = 90 } label: { Label(alphabetical ? (ar ? "أبجدي" : "A–Z") : (ar ? "ترتيب المصدر" : "Source order"), systemImage: "arrow.up.arrow.down").font(.caption).foregroundStyle(palette.accent) }.buttonStyle(.plain)
            }
            if applying && !filterReady { ProgressView().frame(maxWidth: .infinity).padding(30) }
            else if filtered.isEmpty {
                if !catalogue.isEmpty { Text(ar ? "لا توجد نتائج لهذا التصنيف" : "No matching titles").foregroundStyle(.secondary).padding(24).frame(maxWidth: .infinity) }
                else { emptyPanel }
            }
            else { grid(filtered, limit: page == section ? visible : 90, wide: page == .live) }
        }
    }
    private func filterLabel(_ label: String, icon: String) -> some View {
        Label(label, systemImage: icon).font(.subheadline.weight(.medium)).lineLimit(1)
            .frame(maxWidth: .infinity).padding(.vertical, 13)
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(palette.border))
    }
    private func grid(_ items: [Item], limit: Int? = nil, wide: Bool = false) -> some View {
        VStack {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: wide ? 145 : 104, maximum: wide ? 250 : 180), spacing: 12, alignment: .top)], alignment: .leading, spacing: 18) {
                ForEach(items.prefix(limit ?? visible)) { item in card(item) }
            }
            if items.count > (limit ?? visible) {
                Button { visible += 90 } label: { Text(ar ? "عرض المزيد" : "Load more").font(.subheadline.bold()).padding(14).frame(maxWidth: .infinity) }
                    .buttonStyle(.plain).background(palette.surface, in: RoundedRectangle(cornerRadius: 13))

            }
        }
    }
    private var emptyPanel: some View {
        VStack(spacing: 13) {
            Image(systemName: store.loading ? "arrow.trianglehead.clockwise" : "tv").font(.system(size: 34)).foregroundStyle(palette.accent)
            Text(store.loading ? (ar ? "يتم تجهيز المكتبة…" : "Preparing library…") : (ar ? "لا يوجد محتوى للعرض" : "Nothing to display")).font(.headline)
            if store.loading { ProgressView() }
            else {
                if let error = store.error { Text(error).font(.caption).foregroundStyle(.red) }
                Button { showAdd = true } label: { Label(ar ? "إضافة اشتراك" : "Add subscription", systemImage: "plus").font(.subheadline.bold()).padding(12).foregroundStyle(palette.accent) }.buttonStyle(.plain)
            }
        }.frame(maxWidth: .infinity).padding(30).background(palette.surface, in: RoundedRectangle(cornerRadius: 18))
    }
    private var searchContent: some View {
        VStack(alignment: .leading, spacing: 15) {
            title(t("Search"))
            TextField(t("Search channels, movies, series"), text: $query).padding(13).background(palette.surface, in: RoundedRectangle(cornerRadius: 12))
                .onChange(of: query) { _ in visible = 90 }
            if !results.isEmpty { grid(results) }
            else if query.count >= 2 { Text(ar ? "لا توجد نتائج" : "No results").foregroundStyle(.secondary) }
        }
    }
    private var personalLibrary: some View {
        VStack(alignment: .leading, spacing: 18) {
            title(ar ? "مكتبتي" : "My Library")
            Picker(ar ? "المكتبة" : "Library", selection: $viewingFavorites) {
                Text(t("Favorites")).tag(true)
                Text(ar ? "آخر المشاهدات" : "History").tag(false)
            }.pickerStyle(.segmented)
                .onChange(of: viewingFavorites) { _ in visible = 90 }
            if viewingFavorites && !libraryReady {
                ProgressView().frame(maxWidth: .infinity).padding(28)
            } else {
                let saved = viewingFavorites ? libraryFavorites : store.recents.filter { item in store.sources.contains { $0.id == item.sourceId } }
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
                            Text(ar ? "تصفح المحتوى" : "Explore").font(.headline).foregroundStyle(palette.accent)
                        }.buttonStyle(.plain)
                    }.frame(maxWidth: .infinity).padding(30)
                        .background(palette.surface, in: RoundedRectangle(cornerRadius: 18))
                } else { grid(saved) }
            }
        }
    }
    private var settingsContent: some View {
        VStack(alignment: .leading, spacing: 18) {
            title(t("Settings"))
            Text(ar ? "اشتراكاتك" : "Your subscriptions").font(.title3.bold())
            ForEach(store.sources) { source in
                HStack {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(source.name).font(.headline)
                        Text(source.type == .m3u ? "M3U" : source.type.rawValue.uppercased()).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button(role: .destructive) {
                        if let i = store.sources.firstIndex(where: { $0.id == source.id }) { store.remove(at: IndexSet(integer: i)) }
                    } label: { Image(systemName: "trash").frame(width: 40, height: 40) }.buttonStyle(.plain).foregroundStyle(.red)
                }.padding(15).background(palette.surface, in: RoundedRectangle(cornerRadius: 16))
            }
            Button { showSettingsAdd = true } label: {
                Label(ar ? "إضافة اشتراك" : "Add subscription", systemImage: "plus.circle.fill")
                    .font(.headline).frame(maxWidth: .infinity).padding(15)
                    .foregroundStyle(scheme == .dark ? Color.black : Color.white).background(palette.accent, in: RoundedRectangle(cornerRadius: 13))
            }.buttonStyle(.plain)
            Button { Task { await store.refresh() } } label: { Label(t("Refresh"), systemImage: "arrow.clockwise").frame(maxWidth: .infinity).padding(12).background(palette.surface, in: RoundedRectangle(cornerRadius: 13)) }.buttonStyle(.plain).disabled(store.loading)
            if let error = store.error { Text(error).font(.footnote).foregroundStyle(.red) }
            Text(t("Appearance")).font(.title3.bold())
            Picker(t("Display mode"), selection: $appearance) {
                Text(t("Night mode")).tag(AppAppearance.dark.rawValue)
                Text(t("Day mode")).tag(AppAppearance.light.rawValue)
                Text(t("Follow system")).tag(AppAppearance.system.rawValue)
            }.pickerStyle(.segmented)
            Text(t("Artwork")).font(.title3.bold())
            SecureField(t("TMDB API key (optional)"), text: $tmdbKey).textInputAutocapitalization(.never).padding(13).background(palette.surface, in: RoundedRectangle(cornerRadius: 12))
            Button(t("Clear artwork cache")) { ArtworkService.shared.clear() }.foregroundStyle(palette.accent)
            Text(ar ? "TV Pro مشغّل مستقل لا يحتوي على اشتراكات أو قنوات مدمجة." : "TV Pro is an independent player with no bundled subscriptions or channels.").font(.caption).foregroundStyle(.secondary)
        }
    }
}
