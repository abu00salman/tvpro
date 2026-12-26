package app.tvpro.player;

import static org.junit.Assert.*;
import app.tvpro.player.Catalog.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.Test;

public class CatalogTest {
    static List<Item> parse(String... rows) throws IOException {
        return Catalog.parse(new ByteArrayInputStream(("\uFEFF#EXTM3U\r\n" + String.join("\r\n", rows)).getBytes(StandardCharsets.UTF_8)), "http://p.test/get.php");
    }

    @Test public void readsAttributesAndKinds() throws IOException {
        List<Item> l = parse("#EXTINF:-1 tvg-logo=\"http://p.test/a.png\" group-title=\"News, World\",One, Two", "http://p.test/live/u/p/1.ts",
            "#EXTINF:-1 group-title=\"M\",Film", "http://p.test/movie/u/p/2.mkv", "#EXTINF:-1 group-title=\"S\",Show S02E05 Title", "http://p.test/series/u/p/3.mp4");
        assertEquals("One, Two", l.get(0).name());
        assertEquals("News, World", l.get(0).group());
        assertEquals("http://p.test/a.png", l.get(0).logo());
        assertEquals(Kind.LIVE, l.get(0).kind());
        assertEquals(Kind.MOVIE, l.get(1).kind());
        assertEquals("Show", l.get(2).show());
        assertEquals(2, l.get(2).season());
        assertEquals(5, l.get(2).episode());
    }

    @Test public void matchesQualityCopiesButNotRemakes() throws IOException {
        List<Item> l = parse("#EXTINF:-1,Film (1994) [HD]", "http://p.test/1.mp4", "#EXTINF:-1,Film (1994) [4K]", "http://p.test/2.mp4", "#EXTINF:-1,Film (2019)", "http://p.test/3.mp4");
        assertEquals(3, l.size());
        assertEquals(Catalog.titleKey(l.get(0).name()), Catalog.titleKey(l.get(1).name()));
        assertNotEquals(Catalog.titleKey(l.get(0).name()), Catalog.titleKey(l.get(2).name()));
    }

    @Test public void resolvesRelativeAndCleansUrls() throws IOException {
        List<Item> l = parse("#EXTINF:-1,A", "/x/a b.ts|User-Agent=Z", "#EXTINF:-1,Bad", "rtmp://p.test/x", "#EXTINF:-1,Local", "file:///etc/hosts");
        assertEquals(1, l.size());
        assertEquals("http://p.test/x/a%20b.ts", l.get(0).url());
    }

    @Test public void buildsXtreamAddress() throws IOException {
        assertEquals("http://p.test:8080/get.php?username=a%26b&password=c+d&type=m3u_plus&output=ts", Catalog.xtream("http://p.test:8080/", "a&b", "c d"));
    }

    @Test public void rejectsPagesAndSingleStreams() {
        assertThrows(BadPlaylist.class, () -> Catalog.parse(new ByteArrayInputStream("<html>".getBytes()), "http://p.test/"));
        assertThrows(BadPlaylist.class, () -> parse("#EXT-X-TARGETDURATION:10"));
        assertThrows(BadAddress.class, () -> Catalog.address("ftp://p.test"));
    }
}
