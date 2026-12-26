package app.tvpro.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/**
 * TV Pro — Native Android TV / Google TV Leanback Shell.
 *
 * Hosts the dedicated 10-foot Smart TV Cinema experience (https://tv-pro.app/tv/?platform=androidtv)
 * with hardware-accelerated video playback, native D-pad & media remote key bridging,
 * wake-lock management, and an instant offline recovery screen.
 */
public class MainActivity extends Activity {

    private static final String TV_APP_URL = "file:///android_asset/www/index.html?platform=androidtv";

    private FrameLayout rootLayout;
    private WebView webView;
    private View splashView;
    private View errorView;
    private Button retryButton;
    private View customVideoView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private boolean pageReady = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        applyImmersiveMode();

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#070B14"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#070B14"));
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setUserAgentString(settings.getUserAgentString() + " TVProAndroidTV/3.2");

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView.addJavascriptInterface(new TvProNativeBridge(), "TvProNative");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customVideoView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customVideoView = view;
                customViewCallback = callback;
                rootLayout.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
                applyImmersiveMode();
            }

            @Override
            public void onHideCustomView() {
                if (customVideoView == null) return;
                rootLayout.removeView(customVideoView);
                customVideoView = null;
                if (customViewCallback != null) {
                    customViewCallback.onCustomViewHidden();
                    customViewCallback = null;
                }
                applyImmersiveMode();
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (errorView.getVisibility() != View.VISIBLE) {
                    pageReady = true;
                    splashView.setVisibility(View.GONE);
                    webView.requestFocus();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showErrorOverlay();
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl != null && failingUrl.contains("tv-pro.app")) {
                    showErrorOverlay();
                }
            }
        });

        splashView = buildSplashView();
        errorView = buildErrorView();
        errorView.setVisibility(View.GONE);

        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        rootLayout.addView(splashView);
        rootLayout.addView(errorView);

        // Phones in portrait keep their system bars, and the page sits between them and above the keyboard.
        rootLayout.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });

        setContentView(rootLayout);
        loadTvApp();
    }

    private void loadTvApp() {
        pageReady = false;
        errorView.setVisibility(View.GONE);
        splashView.setVisibility(View.VISIBLE);
        webView.loadUrl(TV_APP_URL);
    }

    private void showErrorOverlay() {
        pageReady = false;
        splashView.setVisibility(View.GONE);
        errorView.setVisibility(View.VISIBLE);
        if (retryButton != null) {
            retryButton.requestFocus();
        }
    }

    private View buildSplashView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#070B14"));

        TextView title = new TextView(this);
        title.setText("TV Pro");
        title.setTextColor(Color.parseColor("#7EECE3"));
        title.setTextSize(42f);
        title.setGravity(Gravity.CENTER);

        TextView sub = new TextView(this);
        sub.setText("Android TV Cinema · جارٍ التشغيل…");
        sub.setTextColor(Color.parseColor("#9EB0C9"));
        sub.setTextSize(17f);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, 14, 0, 34);

        ProgressBar spinner = new ProgressBar(this);
        spinner.setIndeterminate(true);

        box.addView(title);
        box.addView(sub);
        box.addView(spinner);
        return box;
    }

    private View buildErrorView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#070B14"));
        box.setPadding(64, 48, 64, 48);

        TextView title = new TextView(this);
        title.setText("تعذّر الاتصال بـ TV Pro");
        title.setTextColor(Color.WHITE);
        title.setTextSize(28f);
        title.setGravity(Gravity.CENTER);

        TextView sub = new TextView(this);
        sub.setText("تحقق من اتصال الإنترنت على التلفاز ثم اضغط إعادة المحاولة\nCheck your TV internet connection and press Retry");
        sub.setTextColor(Color.parseColor("#9EB0C9"));
        sub.setTextSize(16f);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, 16, 0, 36);

        retryButton = new Button(this);
        retryButton.setText("إعادة المحاولة · Retry");
        retryButton.setTextColor(Color.parseColor("#072329"));
        retryButton.setBackgroundColor(Color.parseColor("#7EECE3"));
        retryButton.setTextSize(17f);
        retryButton.setPadding(48, 22, 48, 22);
        retryButton.setFocusable(true);
        retryButton.setOnClickListener(v -> loadTvApp());

        box.addView(title);
        box.addView(sub);
        box.addView(retryButton);
        return box;
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersiveMode();
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveMode() {
        View decor = getWindow().getDecorView();
        boolean tv = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        boolean portrait = getResources().getConfiguration().orientation == Configuration.ORIENTATION_PORTRAIT;
        if (!tv && portrait && customVideoView == null) {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyImmersiveMode();
    }

    private String mapAndroidKey(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP: return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "down";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "right";
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER: return "ok";
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_ESCAPE: return "back";
            case KeyEvent.KEYCODE_CHANNEL_UP:
            case KeyEvent.KEYCODE_PAGE_UP: return "ch_up";
            case KeyEvent.KEYCODE_CHANNEL_DOWN:
            case KeyEvent.KEYCODE_PAGE_DOWN: return "ch_down";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return "playpause";
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "play";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "pause";
            case KeyEvent.KEYCODE_MEDIA_STOP: return "stop";
            case KeyEvent.KEYCODE_MEDIA_REWIND: return "rewind";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "fastforward";
            case KeyEvent.KEYCODE_PROG_RED: return "red";
            case KeyEvent.KEYCODE_PROG_GREEN: return "green";
            case KeyEvent.KEYCODE_PROG_YELLOW: return "yellow";
            case KeyEvent.KEYCODE_PROG_BLUE: return "blue";
            case KeyEvent.KEYCODE_INFO:
            case KeyEvent.KEYCODE_MENU: return "info";
            case KeyEvent.KEYCODE_GUIDE: return "guide";
            case KeyEvent.KEYCODE_SEARCH: return "search";
            case KeyEvent.KEYCODE_0:
            case KeyEvent.KEYCODE_NUMPAD_0: return "digit:0";
            case KeyEvent.KEYCODE_1:
            case KeyEvent.KEYCODE_NUMPAD_1: return "digit:1";
            case KeyEvent.KEYCODE_2:
            case KeyEvent.KEYCODE_NUMPAD_2: return "digit:2";
            case KeyEvent.KEYCODE_3:
            case KeyEvent.KEYCODE_NUMPAD_3: return "digit:3";
            case KeyEvent.KEYCODE_4:
            case KeyEvent.KEYCODE_NUMPAD_4: return "digit:4";
            case KeyEvent.KEYCODE_5:
            case KeyEvent.KEYCODE_NUMPAD_5: return "digit:5";
            case KeyEvent.KEYCODE_6:
            case KeyEvent.KEYCODE_NUMPAD_6: return "digit:6";
            case KeyEvent.KEYCODE_7:
            case KeyEvent.KEYCODE_NUMPAD_7: return "digit:7";
            case KeyEvent.KEYCODE_8:
            case KeyEvent.KEYCODE_NUMPAD_8: return "digit:8";
            case KeyEvent.KEYCODE_9:
            case KeyEvent.KEYCODE_NUMPAD_9: return "digit:9";
            default: return null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (errorView.getVisibility() == View.VISIBLE) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
                finishAffinity();
                return true;
            }
            return super.dispatchKeyEvent(event);
        }

        if (!pageReady) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
                finishAffinity();
                return true;
            }
            return super.dispatchKeyEvent(event);
        }

        String action = mapAndroidKey(event.getKeyCode());
        if (action != null) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                webView.evaluateJavascript(
                        "window.TvProTV && window.TvProTV.handleRemoteKey('" + action + "');",
                        null);
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        applyImmersiveMode();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private class TvProNativeBridge {
        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finishAffinity());
        }

        @JavascriptInterface
        public void keepScreenOn(boolean enable) {
            runOnUiThread(() -> {
                if (enable) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public String getPlatformInfo() {
            return "{\"platform\":\"androidtv\",\"manufacturer\":\"" + Build.MANUFACTURER + "\",\"model\":\"" + Build.MODEL + "\",\"sdk\":" + Build.VERSION.SDK_INT + "}";
        }
    }
}
