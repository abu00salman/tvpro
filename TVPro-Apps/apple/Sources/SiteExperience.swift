#if os(iOS)
import SwiftUI
import WebKit
import UIKit
import AVFoundation

/// Same origin, storage and playback engine as the production TV Pro site.
/// WebKit owns the page, so navigation and imports are not rebuilt by SwiftUI.
struct SiteExperience: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> TVProWebController { TVProWebController() }
    func updateUIViewController(_ controller: TVProWebController, context: Context) {}
}

final class TVProWebController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let home = URL(string:"https://tv-pro.app/")!
    private var web: WKWebView!
    private let progress = UIProgressView(progressViewStyle:.bar)
    private let overlay = UIStackView()
    private let status = UILabel()
    private var progressObservation: NSKeyValueObservation?
    private var loadingObservation: NSKeyValueObservation?
    private var recovering = false
    private var pendingRestore: [String:String]?
    private var restoredPrompt = false
    private let accent = UIColor(red:0.36,green:0.85,blue:0.84,alpha:1)
    private let background = UIColor(red:0.045,green:0.065,blue:0.10,alpha:1)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor=background
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.allowsAirPlayForMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        config.applicationNameForUserAgent = "TVProApp/0.2"
        if let url=Bundle.main.url(forResource:"NativeEnhancements",withExtension:"js"),
           let js=try? String(contentsOf:url,encoding:.utf8) {
            config.userContentController.addUserScript(WKUserScript(source:js,injectionTime:.atDocumentEnd,forMainFrameOnly:true))
        }
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self;web.uiDelegate=self
        web.isOpaque=false;web.backgroundColor=background;web.scrollView.backgroundColor=background
        web.allowsBackForwardNavigationGestures=true
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints=false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo:view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:view.trailingAnchor),
            web.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo:view.safeAreaLayoutGuide.bottomAnchor)
        ])
        progress.translatesAutoresizingMaskIntoConstraints=false;progress.progressTintColor=accent
        progress.trackTintColor = .clear
        view.addSubview(progress)
        NSLayoutConstraint.activate([progress.topAnchor.constraint(equalTo:web.topAnchor),progress.leadingAnchor.constraint(equalTo:web.leadingAnchor),progress.trailingAnchor.constraint(equalTo:web.trailingAnchor)])
        overlay.axis = .vertical;overlay.alignment = .center;overlay.spacing=18
        overlay.translatesAutoresizingMaskIntoConstraints=false;overlay.isHidden=true
        status.numberOfLines=0;status.textColor = .white;status.textAlignment = .center
        let image=UIImageView(image:UIImage(systemName:"play.rectangle.fill"))
        image.tintColor=accent;image.contentMode = .scaleAspectFit
        image.widthAnchor.constraint(equalToConstant:72).isActive=true
        image.heightAnchor.constraint(equalToConstant:72).isActive=true
        let retry=UIButton(type:.system);retry.setTitle("إعادة المحاولة",for:.normal);retry.tintColor=accent
        retry.titleLabel?.font = .preferredFont(forTextStyle:.headline)
        retry.addTarget(self,action:#selector(reload),for:.touchUpInside)
        [image,status,retry].forEach{overlay.addArrangedSubview($0)}
        view.addSubview(overlay)
        NSLayoutConstraint.activate([overlay.centerXAnchor.constraint(equalTo:view.centerXAnchor),overlay.centerYAnchor.constraint(equalTo:view.centerYAnchor),overlay.leadingAnchor.constraint(greaterThanOrEqualTo:view.leadingAnchor,constant:24),overlay.trailingAnchor.constraint(lessThanOrEqualTo:view.trailingAnchor,constant:-24)])
        progressObservation=web.observe(\.estimatedProgress,options:[.new]){[weak self] w,_ in
            DispatchQueue.main.async { self?.progress.setProgress(Float(w.estimatedProgress),animated:true) }
        }
        loadingObservation=web.observe(\.isLoading,options:[.new]){[weak self] w,_ in
            DispatchQueue.main.async { self?.progress.isHidden = !w.isLoading }
        }
        // Respect the existing site origin and avoid passing any subscription secret in URLs.
        web.load(URLRequest(url:home,cachePolicy:.useProtocolCachePolicy,timeoutInterval:25))
    }
    @objc private func reload(){
        overlay.isHidden=true;web.isHidden=false;recovering=false
        web.load(URLRequest(url:web.url.flatMap{ isTrusted($0) ? $0:nil } ?? home,cachePolicy:.reloadRevalidatingCacheData,timeoutInterval:25))
    }
    private func isTrusted(_ url:URL) -> Bool {
        url.scheme == "https" && url.host?.lowercased() == "tv-pro.app" && (url.port == nil || url.port == 443) && url.user == nil && url.password == nil
    }
    private func failure(){
        web.isHidden=true;overlay.isHidden=false;progress.isHidden=true
        status.text="تعذر الاتصال بـ TV Pro. تحقق من الإنترنت ثم أعد المحاولة."
    }
    func webView(_ webView:WKWebView, decidePolicyFor navigationAction:WKNavigationAction, decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        guard navigationAction.targetFrame?.isMainFrame != false else {decisionHandler(.allow);return}
        guard let url=navigationAction.request.url else{decisionHandler(.cancel);return}
        if isTrusted(url){decisionHandler(.allow);return}
        decisionHandler(.cancel)
        if navigationAction.navigationType == .linkActivated, url.scheme == "https" {
            UIApplication.shared.open(url)
        }
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
        overlay.isHidden=true;web.isHidden=false;progress.isHidden=true;recovering=false
        if let values=pendingRestore, let url=web.url, isTrusted(url), url.path.hasSuffix("/settings.html") {
            pendingRestore=nil
            web.callAsyncJavaScript("""
                const type=document.getElementById('plType');
                if (!type) return false;
                type.value='xtream'; type.dispatchEvent(new Event('change'));
                document.getElementById('xtServer').value=server;
                document.getElementById('xtUser').value=username;
                document.getElementById('xtPass').value=password;
                document.getElementById('plName').value='TV Pro';
                document.getElementById('addPlaylistForm').scrollIntoView({block:'start'});
                return true;
                """,arguments:values, in:nil,in:.page,completionHandler:{_ in})
        } else { offerRecovery() }
    }
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){
        if (error as NSError).code != NSURLErrorCancelled {failure()}
    }
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error){
        if (error as NSError).code != NSURLErrorCancelled {failure()}
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){
        if recovering {failure();return};recovering=true;web.reload()
    }
    // Retain old preview data. Recover Xtream fields only from known URL structures,
    // and only populate the settings form after the user explicitly chooses to restore.
    private func offerRecovery(){
        guard !restoredPrompt && !UserDefaults.standard.bool(forKey:"tvproV2RecoveryOffered") else{return}
        restoredPrompt=true
        DispatchQueue.global(qos:.userInitiated).async { [weak self] in
            let fields=Self.legacyFields()
            DispatchQueue.main.async {
                guard let self=self,let fields=fields else{return}
                let a=UIAlertController(title:"استعادة الاشتراك السابق",message:"وجدنا بيانات اشتراك من النسخة الأولى. هل تريد تعبئة بياناته في صفحة الاشتراكات؟ لن تُحذف قائمتك القديمة.",preferredStyle:.alert)
                a.addAction(UIAlertAction(title:"لاحقًا",style:.cancel){_ in UserDefaults.standard.set(true,forKey:"tvproV2RecoveryOffered")})
                a.addAction(UIAlertAction(title:"استعادة",style:.default){[weak self] _ in
                    UserDefaults.standard.set(true,forKey:"tvproV2RecoveryOffered")
                    self?.pendingRestore=fields
                    self?.web.load(URLRequest(url:URL(string:"https://tv-pro.app/settings.html")!))
                })
                self.present(a,animated:true)
            }
        }
    }
    nonisolated private static func legacyFields()->[String:String]?{
        guard let base=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask).first,
              let f=try? FileHandle(forReadingFrom:base.appendingPathComponent("tvpro-library.json")) else{return nil}
        defer{try? f.close()}
        guard let data=try? f.read(upToCount:1024*1024),
              let regex=try? NSRegularExpression(pattern:#""url"\s*:\s*("(?:[^"\\]|\\.)*")"#) else{return nil}
        let text=String(decoding:data,as:UTF8.self)
        for match in regex.matches(in:text,range:NSRange(text.startIndex...,in:text)).prefix(40){
            guard let range=Range(match.range(at:1),in:text),
                  let url=try? JSONDecoder().decode(URL.self,from:Data(text[range].utf8)),
                  var c=URLComponents(url:url,resolvingAgainstBaseURL:false),
                  ["http","https"].contains(c.scheme ?? ""),c.host != nil,c.user == nil,c.password == nil else{continue}
            let path=url.pathComponents.filter{$0 != "/"}
            guard path.count==4,["live","movie","series"].contains(path[0].lowercased()),!path[1].isEmpty,!path[2].isEmpty else{continue}
            c.path="";c.query=nil;c.fragment=nil
            if let server=c.url?.absoluteString {return ["server":server,"username":path[1],"password":path[2]]}
        }
        return nil
    }
    func webView(_ webView:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping()->Void){
        let a=UIAlertController(title:"TV Pro",message:message,preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"حسنًا",style:.default){_ in completionHandler()});present(a,animated:true)
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){
        let a=UIAlertController(title:"TV Pro",message:message,preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"إلغاء",style:.cancel){_ in completionHandler(false)})
        a.addAction(UIAlertAction(title:"تأكيد",style:.default){_ in completionHandler(true)});present(a,animated:true)
    }
}
#endif
