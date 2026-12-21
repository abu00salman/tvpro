# TV Pro native iOS / iPadOS 0.5
Independent SwiftUI interface following TV Pro website branding, separate live,
movies and series tabs, featured carousel, artwork and favorites. Uses the
owner's pinned RaM TV AVKit/MobileVLCKit playback implementation, not a webview.
GitHub Actions builds an unsigned IPA. No TV Pro website or gateway needed.

M3U get.php links with Xtream credentials try the provider's structured API
first. Each section is fetched concurrently and appears as it completes.
Ordinary M3U remains supported by downloading and parsing the playlist.
Existing cached sections survive partial failures. No change to the original
RaM TV repository. Native Liquid Glass on iOS 26+, material fallback otherwise.
Device and provider performance still require real-world verification.

0.5: cached catalog views and artwork, native tab bar and reduced player overlay duplication.
