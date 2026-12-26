package app.tvpro.player;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;

/** Playlist download and M3U parsing. No Android classes, so it runs in plain unit tests. */
final class Catalog {
    static final int LIMIT = 96 * 1024 * 1024;
    static final String AGENT = "TVPro/0.9 (Android)";

    enum Kind { LIVE, MOVIE, SERIES }

    /** show, season and episode are only set for series. */
    record Item(String name, String group, String url, String logo, Kind kind, String show, int season, int episode) {}

    /** The address answered, but not with something usable. */
    static final class BadPlaylist extends IOException { BadPlaylist(String m) { super(m); } }
    static final class Refused extends IOException { Refused(int code) { super("HTTP " + code); } }
    static final class BadAddress extends IOException { BadAddress() { super("Invalid address"); } }

    private static final Pattern ATTR = Pattern.compile("([\\w-]+)=\"([^\"]*)\"");
    private static final Pattern EPISODE = Pattern.compile("^(.*?)[\\s._-]*\\bS(\\d{1,2})[\\s._-]*E(\\d{1,4})\\b.*$", Pattern.CASE_INSENSITIVE);
    private static final Pattern VOD = Pattern.compile("\\.(mp4|mkv|avi|mov|m4v|webm|wmv|flv)$");
    private static final Pattern TAGS = Pattern.compile("[\\[(](?!\\s*(?:19|20)\\d{2}\\s*[\\])])[^\\])]*[\\])]");
    private static final Pattern QUALITY = Pattern.compile("[\\s._-]+(hd|fhd|uhd|sd|4k|2k|1080p|720p|480p)\\b", Pattern.CASE_INSENSITIVE);

    static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); } catch (UnsupportedEncodingException e) { throw new IllegalStateException(e); }
    }

    static URL address(String raw) throws BadAddress {
        try {
            URL u = new URL(raw.trim());
            if (!u.getProtocol().matches("https?") || u.getHost().isEmpty()) throw new BadAddress();
            return u;
        } catch (MalformedURLException e) { throw new BadAddress(); }
    }

    static String xtream(String server, String user, String password) throws BadAddress {
        URL u = address(server);
        return u.getProtocol() + "://" + u.getAuthority() + "/get.php?username=" + enc(user) + "&password=" + enc(password) + "&type=m3u_plus&output=ts";
    }

    /** Follows redirects by hand: HttpURLConnection refuses to cross between http and https. */
    static byte[] download(String url) throws IOException {
        URL next = address(url);
        for (int hop = 0; hop < 6; hop++) {
            HttpURLConnection c = (HttpURLConnection) next.openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(120000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", AGENT);
            try {
                int code = c.getResponseCode();
                if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                    next = address(new URL(next, c.getHeaderField("Location")).toString());
                    continue;
                }
                if (code / 100 != 2) throw new Refused(code);
                try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 16)) {
                    byte[] b = new byte[1 << 15];
                    for (int n; (n = in.read(b)) != -1; ) {
                        if (out.size() + n > LIMIT) throw new BadPlaylist("Playlist too large");
                        out.write(b, 0, n);
                    }
                    return out.toByteArray();
                }
            } finally { c.disconnect(); }
        }
        throw new IOException("Too many redirects");
    }

    static String titleKey(String name) {
        String s = TAGS.matcher(name).replaceAll(" ");
        return QUALITY.matcher(s).replaceAll(" ").replaceAll("\\s+", " ").trim().toLowerCase(Locale.ROOT);
    }

    /** Index of the comma that ends the attributes; commas inside quotes do not count. */
    private static int nameStart(String line) {
        boolean quoted = false;
        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (ch == '"') quoted = !quoted;
            else if (ch == ',' && !quoted) return i + 1;
        }
        return -1;
    }

    static List<Item> parse(InputStream in, String base) throws IOException {
        List<Item> out = new ArrayList<>();
        Set<String> seen = new HashSet<>(), titles = new HashSet<>();
        Map<String, String> pool = new HashMap<>(); // group names repeat thousands of times
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8), 1 << 16);
        String name = null, group = "", logo = "";
        boolean header = false;
        for (String raw; (raw = reader.readLine()) != null; ) {
            String line = raw.replace("\uFEFF", "").trim();
            if (line.isEmpty()) continue;
            if (!header) {
                if (!line.startsWith("#EXTM3U") && !line.startsWith("#EXTINF")) throw new BadPlaylist("Not an M3U playlist");
                header = true;
            }
            if (line.startsWith("#EXT-X-TARGETDURATION") || line.startsWith("#EXT-X-STREAM-INF")) throw new BadPlaylist("A single stream, not a playlist");
            if (line.startsWith("#EXTINF")) {
                String fallback = "";
                group = ""; logo = "";
                Matcher m = ATTR.matcher(line);
                while (m.find()) switch (m.group(1).toLowerCase(Locale.ROOT)) {
                    case "group-title" -> group = m.group(2).trim();
                    case "tvg-logo" -> logo = m.group(2).trim();
                    case "tvg-name" -> fallback = m.group(2).trim();
                    default -> { }
                }
                int at = nameStart(line);
                name = at < 0 ? "" : line.substring(at).trim();
                if (name.isEmpty()) name = fallback;
                continue;
            }
            if (line.startsWith("#EXTGRP:") && group.isEmpty()) { group = line.substring(8).trim(); continue; }
            if (line.startsWith("#") || name == null) continue;
            String title = name;
            name = null;
            int pipe = line.indexOf('|'); // "url|User-Agent=…" is a Kodi extension
            if (pipe > 0) line = line.substring(0, pipe);
            String url;
            try { url = address(new URL(new URL(base), line.replace(" ", "%20")).toString()).toString(); } catch (IOException e) { continue; }
            if (title.isEmpty()) title = url.substring(url.lastIndexOf('/') + 1);
            if (!seen.add(title + '|' + url)) continue;
            String g = pool.computeIfAbsent(group, k -> k), path = url.split("[?#]", 2)[0].toLowerCase(Locale.ROOT);
            boolean vod = path.contains("/movie/") || path.contains("/series/") || VOD.matcher(path).find();
            Matcher ep = EPISODE.matcher(title);
            if (ep.matches() && !ep.group(1).isBlank()) {
                String show = ep.group(1).trim();
                out.add(new Item(title, g, url, logo, Kind.SERIES, pool.computeIfAbsent(show, k -> k), Integer.parseInt(ep.group(2)), Integer.parseInt(ep.group(3))));
            } else if (path.contains("/series/")) {
                out.add(new Item(title, g, url, logo, Kind.SERIES, title, 1, 1));
            } else if (vod) {
                String key = titleKey(title);
                // Same title in the same category, listed once per quality: keep the first.
                if (!key.isEmpty() && !titles.add(key + '|' + g)) continue;
                out.add(new Item(title, g, url, logo, Kind.MOVIE, null, 0, 0));
            } else {
                out.add(new Item(title, g, url, logo, Kind.LIVE, null, 0, 0));
            }
        }
        if (out.isEmpty()) throw new BadPlaylist("No streams in playlist");
        return out;
    }
}
