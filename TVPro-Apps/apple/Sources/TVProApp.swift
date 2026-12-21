import SwiftUI
import AVKit
import Foundation
import CryptoKit

struct Stream: Codable, Identifiable, Hashable {
    var name: String
    var group: String
    var url: URL
    var kind: String
    var logo: URL? = nil
    var id: String { SHA256.hash(data: Data(url.absoluteString.utf8)).map { String(format: "%02x", $0) }.joined() }
}
enum ImportError: Error { case invalid, tooLarge, server(Int) }
enum Catalog {
    static func source(_ server: String, _ user: String, _ password: String) throws -> URL {
        guard var c = URLComponents(string: server.trimmingCharacters(in: .whitespacesAndNewlines)),
              ["http","https"].contains(c.scheme ?? ""), c.host != nil, c.user == nil, c.password == nil else { throw ImportError.invalid }
        if !user.isEmpty {
            c.path = "/get.php"; c.queryItems = [
                .init(name: "username", value: user), .init(name: "password", value: password),
                .init(name: "type", value: "m3u_plus"), .init(name: "output", value: "ts")]
        }
        guard let url = c.url else { throw ImportError.invalid }; return url
    }
    static func parse(_ raw: String, base: URL) throws -> [Stream] {
        guard raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "\u{FEFF}", with: "").hasPrefix("#EXTM3U"),
              !raw.contains("#EXT-X-TARGETDURATION") else { throw ImportError.invalid }
        var result: [Stream] = [], pending: (String,String,URL?)?
        for row in raw.components(separatedBy: .newlines) {
            let line = row.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.hasPrefix("#EXTINF:") {
                var quoted = false, separator: String.Index? = nil
                for index in line.indices { if line[index] == "\"" { quoted.toggle() }; if line[index] == "," && !quoted { separator = index; break } }
                let name = separator.map { String(line[line.index(after: $0)...]) } ?? "Untitled"
                var group = ""
                if let r = line.range(of: #"group-title="[^"]*""#, options: .regularExpression) {
                    group = String(line[r].dropFirst(13).dropLast())
                }
                var logo: URL?
                if let r = line.range(of: #"tvg-logo="[^"]*""#, options: .regularExpression),
                   let u = URL(string: String(line[r].dropFirst(10).dropLast()), relativeTo: base)?.absoluteURL,
                   u.scheme == "https", u.user == nil { logo = u }
                pending = (name,group,logo)
            } else if !line.hasPrefix("#"), !line.isEmpty, let pair = pending {
                pending = nil
                guard let u = URL(string: line, relativeTo: base)?.absoluteURL, ["http","https"].contains(u.scheme ?? ""), u.host != nil, u.user == nil else { continue }
                let p = u.path.lowercased()
                let kind = p.contains("/series/") || pair.0.range(of: #"(?i)S\d{1,2}E\d{1,3}"#, options: .regularExpression) != nil ? "series" :
                    p.contains("/movie/") || ["mp4","mkv","avi","mov","m4v"].contains(u.pathExtension.lowercased()) ? "movie" : "live"
                result.append(.init(name: pair.0, group: pair.1, url: u, kind: kind, logo: pair.2))
            }
        }
        guard !result.isEmpty else { throw ImportError.invalid }; return result
    }
}
actor Gateway {
    static let shared = Gateway()
    private let api = "https://api.tv-pro.app"
    private let session = URLSession(configuration: .ephemeral)
    private var token: String?, expires = Date.distantPast
    struct Session: Decodable {let token: String; let expiresIn: Double}
    struct Ticket: Decodable {let path: String}
    func post<T: Decodable>(_ path: String, body: [String:String], token: String? = nil) async throws -> T {
        var r = URLRequest(url: URL(string: api+path)!, timeoutInterval: 20)
        r.httpMethod = "POST"; r.setValue("https://tv-pro.app", forHTTPHeaderField: "Origin")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token {r.setValue("Bearer "+token, forHTTPHeaderField:"Authorization")}
        r.httpBody = try JSONEncoder().encode(body)
        let (data,response) = try await session.data(for:r)
        guard let status = (response as? HTTPURLResponse)?.statusCode, 200..<300 ~= status else {throw ImportError.server((response as? HTTPURLResponse)?.statusCode ?? 0)}
        return try JSONDecoder().decode(T.self, from:data)
    }
    func ticket(_ url: URL, kind: String) async throws -> URL {
        for attempt in 0...1 {
            if token == nil || expires < Date() {
                let s: Session = try await post("/session",body:[:]); token=s.token; expires=Date().addingTimeInterval(s.expiresIn-60)
            }
            do {
                let t: Ticket = try await post("/ticket",body:["url":url.absoluteString,"kind":kind],token:token)
                guard t.path.range(of:#"^/stream/[A-Za-z0-9_-]{32}$"#,options:.regularExpression) != nil, let u=URL(string:api+t.path) else {throw ImportError.invalid}
                return u
            } catch ImportError.server(401) where attempt == 0 {token=nil}
        }
        throw ImportError.invalid
    }
    func load(_ source: URL) async throws -> [Stream] {
        let u = try await ticket(source,kind:"catalog")
        let (bytes,response) = try await session.bytes(for:URLRequest(url:u,timeoutInterval:120))
        guard let status=(response as? HTTPURLResponse)?.statusCode, 200..<300 ~= status else {throw ImportError.invalid}
        var data=Data(); for try await byte in bytes { if data.count >= 64*1024*1024 {throw ImportError.tooLarge}; data.append(byte) }
        guard let raw=String(data:data,encoding:.utf8) else {throw ImportError.invalid}
        return try Catalog.parse(raw,base:source)
    }
}
@MainActor final class Library: ObservableObject {
    @Published var items:[Stream]=[]
    @Published var favorites:Set<String>=[]
    @Published var message=""
    @Published var busy=false
    private var file: URL {
        let directory=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0]
        return directory.appendingPathComponent("tvpro-library.json")
    }
    init() {
        favorites=Set(UserDefaults.standard.stringArray(forKey:"favorites") ?? [])
        if let data=try? Data(contentsOf:file),let library=try? JSONDecoder().decode([Stream].self,from:data){items=library}
    }
    func toggle(_ item:Stream){if favorites.contains(item.id){favorites.remove(item.id)}else{favorites.insert(item.id)};UserDefaults.standard.set(Array(favorites),forKey:"favorites")}
    func load(_ server:String,_ user:String,_ password:String) async {
        guard !busy else{return}; busy=true;message="جارٍ تحميل الاشتراك…";defer{busy=false}
        do {
            let url=try Catalog.source(server,user,password)
            let result=try await Gateway.shared.load(url)
            let data=try JSONEncoder().encode(result)
            try data.write(to:file,options:[.atomic])
            items=result;message="تم تحميل \(items.count) عنوان"
        }catch{message="تعذر استيراد الاشتراك. تحقق من الرابط والمزود."}
    }
}
@main struct TVProApp: App {
    #if os(tvOS)
    @StateObject var library=Library()
    #endif
    var body: some Scene { WindowGroup {
        #if os(iOS)
        SiteExperience().preferredColorScheme(.dark)
        #else
        Home(library:library).preferredColorScheme(.dark).tint(Color(red:0.38,green:0.87,blue:0.86))
        #endif
    } }
}
struct Home: View {
    @ObservedObject var library:Library
    @State var category="all"
    @State var query=""
    @State var selected:Stream?
    @State var adding=false
    @State var limit=80
    let categories=[("all","الكل"),("live","مباشر"),("movie","أفلام"),("series","مسلسلات"),("fav","المفضلة")]
    var filtered:[Stream] {library.items.filter { item in
        (category=="all" || category==item.kind || category=="fav" && library.favorites.contains(item.id)) &&
        (query.isEmpty || (item.name+" "+item.group).localizedCaseInsensitiveContains(query))}}
    var body:some View {
        VStack(alignment:.leading,spacing:16) {
            HStack {Label("TV Pro",systemImage:"play.rectangle.fill").font(.largeTitle.bold()); Spacer(); Button("إضافة اشتراك +"){adding=true}}
            ScrollView(.horizontal){HStack{ForEach(categories.indices,id:\.self){i in Button(categories[i].1){category=categories[i].0;limit=80}.buttonStyle(.bordered).tint(category==categories[i].0 ? .mint : .gray)}}}
            TextField("ابحث في مكتبتك",text:$query).padding(12).background(.gray.opacity(0.18),in:RoundedRectangle(cornerRadius:12))
            if library.items.isEmpty {Text("أضف رابط M3U أو بيانات Xtream للبدء").foregroundStyle(.secondary)}
            if !library.message.isEmpty {Text(library.message).font(.caption)}
            if library.busy {ProgressView()}
            let visible=filtered
            Text("\(visible.count) عنوان").font(.caption).foregroundStyle(.secondary)
            ScrollView {
                LazyVGrid(columns:[GridItem(.adaptive(minimum:240),spacing:24)],spacing:24) {
                    ForEach(Array(visible.prefix(limit).enumerated()),id:\.offset){_,item in
                        VStack(alignment:.leading,spacing:8){
                            Button{selected=item}label:{
                                VStack(alignment:.leading,spacing:10){
                                    ZStack {
                                        RoundedRectangle(cornerRadius:12).fill(Color(red:0.12,green:0.23,blue:0.30))
                                        Image(systemName:item.kind=="live" ? "tv" : "play.rectangle.fill").font(.largeTitle).foregroundStyle(.mint)
                                        if let url=item.logo { AsyncImage(url:url) { image in image.resizable().scaledToFit() } placeholder: { Color.clear } }
                                    }.frame(height:item.kind=="live" ? 128 : 200).clipped()
                                    Text(item.name).font(.headline).lineLimit(2)
                                    Text(item.group).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                }.frame(maxWidth:.infinity,alignment:.leading)
                            }
                            Button{library.toggle(item)}label:{Image(systemName:library.favorites.contains(item.id) ? "heart.fill":"heart").foregroundStyle(.pink)}
                        }.padding(8).background(Color.gray.opacity(0.13),in:RoundedRectangle(cornerRadius:12))
                    }
                    if visible.count>limit{Button("عرض المزيد"){limit+=80}}
                }
            }
        }.padding(22).background(Color(red:0.043,green:0.075,blue:0.125)).sheet(isPresented:$adding){ImportView(library:library)}
         .fullScreenCover(item:$selected){item in Playback(item:item)}
         .onChange(of:query){_ in limit=80}
    }
}
struct ImportView:View {
    @Environment(\.dismiss) var dismiss
    @ObservedObject var library:Library
    @State var url=""
    @State var user=""
    @State var pass=""
    var body:some View {
        VStack(alignment:.leading,spacing:18){
            Text("إضافة اشتراك").font(.title.bold())
            TextField("رابط M3U أو سيرفر Xtream",text:$url)
            TextField("اسم المستخدم (Xtream فقط)",text:$user)
            SecureField("كلمة المرور (Xtream فقط)",text:$pass)
            Button("استيراد"){let u=url,n=user,p=pass;dismiss();Task{await library.load(u,n,p)}}.disabled(url.isEmpty)
            Button("إلغاء"){dismiss()}
        }.padding(30)
    }
}
struct Playback:View {
    @Environment(\.dismiss) var dismiss
    let item:Stream
    @State var player=AVPlayer()
    @State var message="جارٍ التشغيل…"
    @State var assessment:NSKeyValueObservation?
    @State var triedGateway=false
    var body:some View {
        VStack {HStack{Text(item.name).lineLimit(1);Spacer();Button("إغلاق"){dismiss()}}.padding()
            VideoPlayer(player:player).frame(maxWidth:.infinity,maxHeight:.infinity)
            if !message.isEmpty {Text(message).padding()}
            if message.contains("تعذر"){Button("إعادة المحاولة"){Task{await open(gateway:true)}}}
        }.background(.black).task{await open(gateway:item.url.scheme != "https")}
        .onDisappear{assessment=nil;player.pause();player.replaceCurrentItem(with:nil)}
    }
    @MainActor func open(gateway:Bool) async {
        triedGateway=gateway
        message="جارٍ التشغيل…"
        do{
            let u:URL
            if gateway {u=try await Gateway.shared.ticket(item.url,kind:item.url.pathExtension.lowercased()=="m3u8" ? "hls":"auto")}else{u=item.url}
            guard !Task.isCancelled else{return}
            let next=AVPlayerItem(url:u)
            assessment=next.observe(\.status,options:[.new]){observed,_ in
                Task{@MainActor in
                    guard player.currentItem===observed else{return}
                    if observed.status == .readyToPlay {message=""}
                    if observed.status == .failed {
                        if !triedGateway {await open(gateway:true)}
                        else {message="تعذر تشغيل الترميز أو المصدر على هذا الجهاز."}
                    }
                }
            }
            player.replaceCurrentItem(with:next);player.play()
        }catch{message="تعذر الاتصال ببوابة التشغيل."}
    }
}
