# TV Pro 1.4 — Altare playback
- Deploy main using the existing Node start command: node server.mjs.
- Set TVPRO_ACCESS_CODE to a randomly generated secret of at least 24 characters in Altare → Deployments → Settings → Variables. Never commit it. Saving variables redeploys the service.
- Confirm GET https://api.tv-pro.app/health returns version 1.4 and gatewayConfigured true.
- Open https://tv-pro.app/settings.html, activate the gateway using that code, and test a playlist you are authorized to use. This keeps the code in sessionStorage for the current tab.
- HTTPS direct playback remains preferred; activated clients use Altare when direct playback is unavailable. Older/unactivated clients retain one Cloudflare fallback during migration. No Deno.
- HTTP(S) provider hostnames are dynamic. Public IPv4 destinations on common media ports only; each redirect and DNS resolution is checked and pinned. Additional public source ports may be explicitly configured using TVPRO_SOURCE_PORTS (comma-separated). IPv6-only sources are unsupported.
- HLS manifest URIs are rewritten to opaque expiring tickets. Ordinary M3U catalogue URLs remain intact for the browser's private parser. Tickets are in-memory: use one app instance; redeployment invalidates them.
- Optional experimental conversion: set TVPRO_ENABLE_TRANSCODE=1 only if FFmpeg with libx264 is installed and the plan permits it. One conversion at a time; output MPEG-TS, capped near 1080p, no random byte-range seeking. Mac gateway remains independent; conversion on the Mac is not integrated.
- Run node --test tests/altare-gateway.test.mjs locally. Live streaming with real subscriptions and simultaneous-user bandwidth must be tested separately.
