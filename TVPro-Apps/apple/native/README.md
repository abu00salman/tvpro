# TV Pro native iOS / iPadOS
0.3 replaces the website wrapper with a pinned native SwiftUI/AVKit/MobileVLCKit
implementation derived from the owner's RaM TV source. GitHub Actions checks out
the pinned public commit, applies the deterministic preparation script, compiles
and packages an unsigned IPA. No TV Pro website, Altare, tunnel, or Mac mini is
needed at runtime. Users bring authorized M3U or Xtream sources. iOS 26 uses
native Liquid Glass; iOS 16–25 uses system material. Previous WKWebView
subscriptions are not automatically migrated. Hardware/format/provider limits
still apply; device playback tests are required.
