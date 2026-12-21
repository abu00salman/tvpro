# TV Pro Apps — 0.1.0 (developer preview)

A separate experimental application suite for tv-pro.app. The public website, DNS, Altare server and existing subscriptions are not changed. No media content or subscription is bundled. Use only sources you are authorized to access.

## Builds
GitHub Actions: **TV Pro Apps - Preview builds** on branch `apps/multiplatform`. Each successful job provides an independent downloadable Artifact (ZIP containing the named package).

| Platform | Artifact | Installation |
| --- | --- | --- |
| Android phone/tablet, Android TV, Google TV | TVPro-Android-preview.apk | Debug APK, signed automatically by the runner. Enable installation for your chosen installer. Debug signing is not persistent between runners; upgrade may require uninstall. |
| iPhone/iPad | TVPro-iOS-iPadOS-Unsigned.ipa | Sign separately with a valid signing/provisioning method before installing. |
| Apple TV | TVPro-AppleTV-Unsigned.ipa | Sign and install with a compatible tvOS provisioning method. |
| LG webOS | TVPro-LG.ipk | Developer Mode app, free LG account, local network webOS CLI (`ares-install --device TV TVPro-LG.ipk`). Renew developer mode before it expires. |
| Samsung Tizen | TVPro-Samsung-unsigned.wgt | Unsigned source package only. A valid compatible author and distributor signature is required for stock TV installation. Use the existing working RaM TV certificate/profile if available; never publish private keys. |

Builds do not require an always-on personal Mac. GitHub runners cannot automatically reach a TV on a private home LAN. Real devices still need local installation and playback testing.

## Features in this preview
- Native Android Media3 and Apple AVPlayer. Samsung AVPlay where available, LG HTML5 video.
- Import M3U and Xtream credentials via M3U Plus endpoint, search, favorites, basic classification, bounded list rendering and playback.
- Android and Apple request public session and expiring media tickets from existing TV Pro Altare API. No manual gateway access code. No embedded credentials.
- TV apps use direct provider requests for this preview. The current Altare API only permits the public web origin, and packaged TV web runtimes can have a distinct origin; do not relax this policy without a proper native-app integration. Direct catalog imports depend on provider/device CORS capabilities.
- Native players preserve available quality instead of imposing a downscale. Unsupported codecs, missing sources, and provider/network errors still need device validation and a tested transcoding strategy.
- Favorites and catalogs are local device data. No cross-device synchronization or QR activation in this preview. Large playlists may exceed TV local-storage capacity. Apple caches can be purged; Android preview currently supports a single locally saved playlist. Xtream episode grouping is rudimentary; EPG/poster metadata and secure encrypted subscription vault require follow-up. Do not share logs containing subscription URLs.

## Local validation
`node --test TVPro-Apps/tests/catalog.test.js` and `python3 TVPro-Apps/scripts/package-tv.py`.

Official docs: [Samsung signing](https://developer.samsung.com/smarttv/develop/tools/additional-tools/vscode/creating-certificates.html), [LG developer mode](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app), [Android TV](https://developer.android.com/training/tv/get-started/create), [Apple accounts](https://developer.apple.com/help/account/basics/about-your-developer-account).

### Reuse the former RaM TV Samsung workflow
The previous project documents its unsigned build and optional signed packaging at [RaM TV Tizen](https://github.com/abu00salman/ramtv/blob/development/tizen-tv/tizen/README_AR.md). The equivalent signing command, on a CI runner or computer already provisioned with Tizen Studio and the existing certificate profile, is `TIZEN_PROFILE=ramtv bash TVPro-Apps/scripts/sign-samsung.sh`. No new developer subscription is needed if the existing certificate is valid and covers the target device. The hosted preview job deliberately does not invent credentials or claim the unsigned archive can be installed.

A separate **TV Pro Samsung - Development signing** workflow follows the existing TV Pro CI signing approach. It can reuse repository secrets TIZEN_AUTHOR_P12_BASE64 / TIZEN_AUTHOR_P12_PASSWORD and optionally TIZEN_DISTRIBUTOR_P12_BASE64 / TIZEN_DISTRIBUTOR_P12_PASSWORD. If absent, it attempts an ephemeral author and the SDK development distributor. The resulting dev-signed WGT is not guaranteed to install on a retail Samsung TV without its valid device-specific distributor certificate. Never upload the certificates or passwords as build artifacts.

## iOS/iPadOS 0.2.0
The default mobile UI now uses the actual TV Pro website in a persistent, same-origin WKWebView rather than importing the entire expanded catalogue into SwiftUI. This reuses site artwork/categories, favorites, search and the site's native HLS/mpegts.js/HLS.js/Altare fallback. Navigation is restricted to the TV Pro HTTPS origin; external HTTPS links open separately. Existing iOS preview files are left untouched. A best-effort one-time prompt can recover Xtream login fields from recognizable old stream URLs (no automatic submit); previous native favorites are not migrated. New web data is stored in the app's WebKit container, separate from Safari. Recognizable M3U Xtream URLs use the structured API first, with ordinary M3U fallback. Device playback is not guaranteed; older iOS WebKit versions may not support MPEG-TS through MediaSource. tvOS remains the prior native preview, and Android/TV packages were not redesigned in this update.

## iOS/iPadOS 0.3.0 (native)
The iOS artifact is now built from the native RaM TV implementation, pinned and
adapted in `apple/native/prepare.py`. The older 0.2 website wrapper is no longer
the iOS build target in CI. See `apple/native/README.md` for details.

## 0.5 multiplatform preview
Native iOS tab bar, catalogue snapshots and artwork cache; separated playback controls and startup fallback. Android uses a responsive remote-focus grid, debounced search and separate playback executor. Apple TV includes visual cards and provider artwork. Samsung/LG use visual library tiles, category filters, debounced search, remote playback controls and platform playback engines. Successful artifacts are automatically published as prereleases; packages remain developer previews and still require real-device tests. The Android APK serves both phones and Android TV.
