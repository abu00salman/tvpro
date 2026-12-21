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
