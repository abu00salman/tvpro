package app.tvpro.player;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.*;
import android.view.*;
import android.widget.*;
import androidx.activity.ComponentActivity;
import androidx.annotation.OptIn;
import androidx.media3.common.*;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.*;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.ui.PlayerView;
import app.tvpro.player.Catalog.*;
import java.util.*;

/** Full-screen playback straight from the user's provider, one connection at a time. */
@OptIn(markerClass = UnstableApi.class)
public class PlayerActivity extends ComponentActivity {
    static List<Item> queue; // set by MainActivity; too large for an Intent
    private static final int MAX_RETRIES = 3;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private PlayerView view;
    private TextView title, error;
    private LinearLayout errorBox;
    private Item item;
    private int index, retries;
    private boolean triedHls;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (queue == null || queue.isEmpty()) { finish(); return; } // the process was restarted
        index = Math.min(b != null ? b.getInt("index") : getIntent().getIntExtra("index", 0), queue.size() - 1);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        float d = getResources().getDisplayMetrics().density;

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        view = new PlayerView(this);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        view.setShowSubtitleButton(true);
        root.addView(view, new FrameLayout.LayoutParams(-1, -1));

        title = new TextView(this);
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setShadowLayer(8, 0, 1, Color.BLACK);
        title.setPadding((int) (28 * d), (int) (20 * d), (int) (28 * d), 0);
        root.addView(title, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        errorBox = new LinearLayout(this);
        errorBox.setOrientation(LinearLayout.VERTICAL);
        errorBox.setGravity(Gravity.CENTER);
        errorBox.setBackgroundColor(0xdd000000);
        errorBox.setVisibility(View.GONE);
        error = new TextView(this);
        error.setTextColor(Color.WHITE);
        error.setTextSize(18);
        error.setGravity(Gravity.CENTER);
        error.setPadding((int) (32 * d), 0, (int) (32 * d), (int) (16 * d));
        Button again = new Button(this), leave = new Button(this);
        again.setText(R.string.retry);
        leave.setText(R.string.back);
        again.setOnClickListener(v -> play(index));
        leave.setOnClickListener(v -> finish());
        LinearLayout row = new LinearLayout(this);
        row.addView(again);
        row.addView(leave);
        errorBox.addView(error);
        errorBox.addView(row, new LinearLayout.LayoutParams(-2, -2));
        root.addView(errorBox, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) v -> title.setVisibility(v));
        immersive();
    }

    private void immersive() {
        view.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        if (Build.VERSION.SDK_INT >= 28) getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
    }

    @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f && view != null) immersive(); }

    @Override protected void onStart() {
        super.onStart();
        if (view == null) return;
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory().setUserAgent(Catalog.AGENT)
            .setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15000).setReadTimeoutMs(20000);
        DefaultLoadErrorHandlingPolicy policy = new DefaultLoadErrorHandlingPolicy() {
            @Override public long getRetryDelayMsFor(LoadErrorInfo info) {
                for (Throwable t = info.exception; t != null; t = t.getCause())
                    if (t instanceof HttpDataSource.InvalidResponseCodeException r && r.responseCode >= 400 && r.responseCode < 500) return C.TIME_UNSET; // refused: do not ask again
                return super.getRetryDelayMsFor(info);
            }
        };
        player = new ExoPlayer.Builder(this).setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this, http)).setLoadErrorHandlingPolicy(policy))
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(true).build();
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int s) {
                if (s == Player.STATE_READY) retries = 0;
                if (s == Player.STATE_ENDED && item.kind() != Kind.LIVE) { positions().edit().remove(MainActivity.id(item.url())).apply(); if (item.kind() == Kind.SERIES && index + 1 < queue.size()) play(index + 1); else finish(); }
            }
            @Override public void onPlayerError(PlaybackException e) { failed(e); }
        });
        view.setPlayer(player);
        play(index);
    }

    private SharedPreferences positions() { return getSharedPreferences("library", MODE_PRIVATE); }

    private void play(int at) {
        remember();
        ui.removeCallbacksAndMessages(null);
        index = at;
        item = queue.get(at);
        retries = 0;
        triedHls = false;
        title.setText(item.name());
        errorBox.setVisibility(View.GONE);
        open(false, item.kind() == Kind.LIVE ? 0 : positions().getLong(MainActivity.id(item.url()), 0));
        view.requestFocus();
    }

    private void open(boolean hls, long position) {
        MediaItem.Builder m = new MediaItem.Builder().setUri(item.url());
        if (hls || item.url().toLowerCase(Locale.ROOT).contains(".m3u8")) m.setMimeType(MimeTypes.APPLICATION_M3U8);
        player.setMediaItem(m.build(), position > 0 ? position : C.TIME_UNSET);
        player.prepare();
        player.play();
    }

    private void failed(PlaybackException e) {
        int code = e.errorCode, http = 0;
        for (Throwable t = e; t != null; t = t.getCause()) if (t instanceof HttpDataSource.InvalidResponseCodeException r) http = r.responseCode;
        if (code == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) { player.seekToDefaultPosition(); player.prepare(); return; }
        // Some providers serve HLS from an address without .m3u8.
        if ((code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED || code == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED) && !triedHls) { triedHls = true; open(true, 0); return; }
        boolean refused = http >= 400 && http < 500;
        boolean decode = code >= 4000 && code < 5000 || code >= 3000 && code < 4000;
        // A refusal means the provider said no; repeating it only uses up the subscription's connections.
        if (!refused && !decode && retries < MAX_RETRIES) {
            long at = player.getCurrentPosition();
            ui.postDelayed(() -> { if (player != null) { if (item.kind() == Kind.LIVE) player.seekToDefaultPosition(); else player.seekTo(at); player.prepare(); } }, 1000L << retries++);
            return;
        }
        error.setText(http == 404 ? R.string.play_missing : refused ? R.string.play_refused : decode ? R.string.play_codec : R.string.play_network);
        errorBox.setVisibility(View.VISIBLE);
        ((LinearLayout) errorBox.getChildAt(1)).getChildAt(0).requestFocus();
    }

    /** Keeps the place in a movie or episode, but not in its first or last moments. */
    private void remember() {
        if (player == null || item == null || item.kind() == Kind.LIVE) return;
        long at = player.getCurrentPosition(), length = player.getDuration();
        if (length == C.TIME_UNSET || length <= 0) return;
        SharedPreferences.Editor e = positions().edit();
        if (at > 15000 && at < length - 30000) e.putLong(MainActivity.id(item.url()), at); else e.remove(MainActivity.id(item.url()));
        e.apply();
    }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getAction() == KeyEvent.ACTION_DOWN && item != null && item.kind() == Kind.LIVE && errorBox.getVisibility() != View.VISIBLE) {
            int k = e.getKeyCode(), step = 0;
            boolean bare = !view.isControllerFullyVisible();
            if (k == KeyEvent.KEYCODE_CHANNEL_UP || bare && k == KeyEvent.KEYCODE_DPAD_UP) step = 1;
            if (k == KeyEvent.KEYCODE_CHANNEL_DOWN || bare && k == KeyEvent.KEYCODE_DPAD_DOWN) step = -1;
            if (step != 0) { play(Math.floorMod(index + step, queue.size())); view.showController(); return true; }
        }
        return super.dispatchKeyEvent(e);
    }

    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putInt("index", index); }

    @Override protected void onStop() {
        super.onStop();
        ui.removeCallbacksAndMessages(null);
        if (player == null) return;
        remember();
        view.setPlayer(null);
        player.release(); // frees the subscription's connection as soon as the user leaves
        player = null;
    }
}
