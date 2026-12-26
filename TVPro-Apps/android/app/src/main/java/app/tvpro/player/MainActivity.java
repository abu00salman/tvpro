package app.tvpro.player;

import android.app.AlertDialog;
import android.content.*;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import androidx.activity.*;
import androidx.recyclerview.widget.*;
import app.tvpro.player.Catalog.*;
import com.bumptech.glide.Glide;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

public class MainActivity extends ComponentActivity {
    static final int BG = 0xff0b1320, CARD = 0xff182536, ACC = 0xff62dfdb, MUTED = 0xff9fb0c3;
    static final String SITE = "https://tv-pro.app/";

    /** One card: a channel, a movie, an episode, or a whole show (item == null). */
    record Tile(String title, String sub, String logo, Item item, String show, List<Item> copies) {}

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable search = this::render;
    private final Adapter adapter = new Adapter();
    private final Set<String> favorites = new HashSet<>();
    private final List<TextView> tabs = new ArrayList<>();
    private List<Item> items = List.of();
    private Vault vault;
    private int tab = 0, job = 0;
    private String group = "", show = null, query = "";
    private LinearLayout empty, content;
    private TextView status, groupButton, manage;
    private RecyclerView grid;
    private GridLayoutManager layout;
    private OnBackPressedCallback back;
    private static final int[] TABS = {R.string.live, R.string.movies, R.string.series, R.string.favorites};

    int dp(float x) { return Math.round(x * getResources().getDisplayMetrics().density); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
        vault = new Vault(this);
        favorites.addAll(prefs().getStringSet("favorites", Set.of()));
        build();
        back = new OnBackPressedCallback(false) { @Override public void handleOnBackPressed() { show = null; render(); } };
        getOnBackPressedDispatcher().addCallback(this, back);
        if (vault.has()) load(() -> { String src = vault.source(); return Catalog.parse(new ByteArrayInputStream(vault.playlist()), src); });
        else render();
    }

    private SharedPreferences prefs() { return getSharedPreferences("library", MODE_PRIVATE); }

    // ---------- Views ----------

    private GradientDrawable shape(int color, boolean ring) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(14));
        if (ring) d.setStroke(dp(3), ACC);
        return d;
    }

    private TextView text(CharSequence s, float size, int color) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(size); t.setTextColor(color);
        t.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        return t;
    }

    private TextView button(int label, boolean primary, Runnable action) {
        TextView t = text(getString(label), 15, primary ? BG : Color.WHITE);
        t.setGravity(Gravity.CENTER);
        t.setTextAlignment(View.TEXT_ALIGNMENT_GRAVITY);
        t.setPadding(dp(16), dp(12), dp(16), dp(12));
        t.setMinHeight(dp(48));
        t.setFocusable(true);
        t.setClickable(true);
        t.setBackground(shape(primary ? ACC : CARD, false));
        t.setOnFocusChangeListener((v, f) -> { GradientDrawable d = shape(primary || v.isSelected() ? ACC : CARD, false); if (f) d.setStroke(dp(3), Color.WHITE); v.setBackground(d); });
        t.setOnClickListener(v -> action.run());
        return t;
    }

    private static LinearLayout.LayoutParams lp(int w, int h, float weight) { return new LinearLayout.LayoutParams(w, h, weight); }

    private void build() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BG);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            int l = in.getSystemWindowInsetLeft(), t = in.getSystemWindowInsetTop(), r = in.getSystemWindowInsetRight(), d = in.getSystemWindowInsetBottom();
            boolean tv = getPackageManager().hasSystemFeature("android.software.leanback");
            v.setPadding(l + dp(tv ? 40 : 16), t + dp(tv ? 24 : 8), r + dp(tv ? 40 : 16), d);
            return in;
        });

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        TextView logo = text("TV Pro", 24, ACC);
        logo.setTypeface(null, 1);
        header.addView(logo, lp(0, -2, 1));
        manage = button(R.string.manage, false, this::manage);
        header.addView(manage);
        root.addView(header, lp(-1, -2, 0));

        content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        HorizontalScrollView scroll = new HorizontalScrollView(this);
        scroll.setHorizontalScrollBarEnabled(false);
        LinearLayout nav = new LinearLayout(this);
        for (int i = 0; i < TABS.length; i++) {
            final int n = i;
            TextView t = button(TABS[i], false, () -> { tab = n; group = ""; show = null; render(); });
            LinearLayout.LayoutParams p = lp(-2, -2, 0);
            p.setMarginEnd(dp(8));
            nav.addView(t, p);
            tabs.add(t);
        }
        scroll.addView(nav);
        LinearLayout.LayoutParams sp = lp(-1, -2, 0);
        sp.topMargin = dp(10);
        content.addView(scroll, sp);

        LinearLayout tools = new LinearLayout(this);
        tools.setGravity(Gravity.CENTER_VERTICAL);
        EditText box = new EditText(this);
        box.setSingleLine(true);
        box.setHint(R.string.search);
        box.setTextColor(Color.WHITE);
        box.setHintTextColor(MUTED);
        box.setTextSize(16);
        box.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        box.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        box.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int c, int f) { }
            public void onTextChanged(CharSequence s, int a, int c, int f) { query = s.toString().trim().toLowerCase(Locale.ROOT); ui.removeCallbacks(search); ui.postDelayed(search, 220); }
            public void afterTextChanged(Editable e) { }
        });
        tools.addView(box, lp(0, -2, 1));
        groupButton = button(R.string.all_groups, false, this::pickGroup);
        groupButton.setMaxWidth(dp(190));
        groupButton.setSingleLine(true);
        groupButton.setEllipsize(TextUtils.TruncateAt.END);
        tools.addView(groupButton);
        LinearLayout.LayoutParams tp = lp(-1, -2, 0);
        tp.topMargin = tp.bottomMargin = dp(8);
        content.addView(tools, tp);

        layout = new GridLayoutManager(this, 3);
        grid = new RecyclerView(this);
        grid.setLayoutManager(layout);
        grid.setAdapter(adapter);
        grid.setItemAnimator(null);
        grid.setClipToPadding(false);
        grid.setPadding(0, 0, 0, dp(24));
        content.addView(grid, lp(-1, 0, 1));

        empty = new LinearLayout(this);
        empty.setOrientation(LinearLayout.VERTICAL);
        empty.setGravity(Gravity.CENTER);
        TextView title = text(getString(R.string.empty_title), 26, Color.WHITE);
        title.setTypeface(null, 1);
        title.setGravity(Gravity.CENTER);
        title.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        TextView body = text(getString(R.string.empty_body), 16, MUTED);
        body.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        body.setMaxWidth(dp(440));
        body.setPadding(0, dp(10), 0, dp(20));
        empty.addView(title);
        empty.addView(body);
        LinearLayout.LayoutParams wide = lp(dp(280), -2, 0);
        wide.bottomMargin = dp(10);
        empty.addView(button(R.string.add, true, this::add), wide);
        empty.addView(button(R.string.demo, false, this::demo), new LinearLayout.LayoutParams(wide));
        LinearLayout legal = new LinearLayout(this);
        legal.addView(link(R.string.privacy, "privacy.html"));
        legal.addView(link(R.string.terms, "terms.html"));
        legal.setGravity(Gravity.CENTER);
        empty.addView(legal);

        status = text("", 15, MUTED);
        status.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        status.setPadding(0, dp(8), 0, dp(8));
        root.addView(status, lp(-1, -2, 0));
        root.addView(content, lp(-1, 0, 1));
        root.addView(empty, lp(-1, 0, 1));
        setContentView(root);
    }

    private TextView link(int label, String page) {
        TextView t = text(getString(label), 14, ACC);
        t.setPadding(dp(12), dp(14), dp(12), dp(14));
        t.setFocusable(true);
        t.setOnClickListener(v -> open(page));
        t.setOnFocusChangeListener((v, f) -> t.setTextColor(f ? Color.WHITE : ACC));
        return t;
    }

    private void open(String page) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + page))); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, SITE + page, Toast.LENGTH_LONG).show(); } // most TVs have no browser
    }

    // ---------- Library ----------

    private interface Source { List<Item> get() throws Exception; }

    private void load(Source source) {
        final int mine = ++job;
        status.setText(R.string.loading);
        status.setVisibility(View.VISIBLE);
        worker.execute(() -> {
            List<Item> result = null;
            int error = 0;
            try { result = source.get(); }
            catch (Refused e) { error = R.string.err_login; }
            catch (BadPlaylist e) { error = R.string.err_format; }
            catch (BadAddress e) { error = R.string.err_address; }
            catch (Exception | OutOfMemoryError e) { error = R.string.err_network; }
            final List<Item> list = result;
            final int message = error;
            ui.post(() -> {
                if (mine != job || isDestroyed()) return;
                if (list != null) { items = list; tab = firstTab(); group = ""; show = null; }
                render();
                if (message != 0) { status.setText(message); status.setVisibility(View.VISIBLE); }
            });
        });
    }

    private int firstTab() {
        for (Item i : items) if (i.kind() == Kind.LIVE) return 0;
        for (Item i : items) if (i.kind() == Kind.MOVIE) return 1;
        return 2;
    }

    private void importFrom(String source) {
        load(() -> {
            byte[] raw = Catalog.download(source);
            List<Item> list = Catalog.parse(new ByteArrayInputStream(raw), source);
            vault.save(source, raw);
            return list;
        });
    }

    private void demo() {
        load(() -> { try (InputStream in = getAssets().open("demo.m3u")) {
            List<Item> list = new ArrayList<>();
            for (Item i : Catalog.parse(in, SITE)) list.add(new Item(i.name(), i.group(), i.url(), "", Kind.MOVIE, null, 0, 0));
            return list;
        } });
    }

    private EditText field(int hint, int type) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        e.setTextDirection(View.TEXT_DIRECTION_LTR);
        e.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        return e;
    }

    private void add() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(22), dp(8), dp(22), 0);
        EditText url = field(R.string.hint_url, InputType.TYPE_TEXT_VARIATION_URI), user = field(R.string.hint_user, InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD), pass = field(R.string.hint_pass, InputType.TYPE_TEXT_VARIATION_PASSWORD);
        box.addView(url); box.addView(user); box.addView(pass);
        TextView note = text(getString(R.string.rights), 13, MUTED);
        note.setPadding(dp(4), dp(10), dp(4), 0);
        box.addView(note);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        AlertDialog d = new AlertDialog.Builder(this).setTitle(R.string.add).setView(scroll).setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.import_, null).create();
        d.show();
        // Stay open on a bad address so nothing typed is lost.
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String address = url.getText().toString().trim(), name = user.getText().toString().trim();
            if (!address.isEmpty() && !address.contains("://")) address = "http://" + address;
            try {
                String source = name.isEmpty() ? Catalog.address(address).toString() : Catalog.xtream(address, name, pass.getText().toString().trim());
                d.dismiss();
                importFrom(source);
            } catch (BadAddress e) { url.setError(getString(R.string.err_address)); url.requestFocus(); }
        });
    }

    private void manage() {
        boolean own = vault.has();
        int[] ids = own ? new int[]{R.string.refresh, R.string.replace, R.string.delete, R.string.privacy, R.string.terms} : new int[]{R.string.add, R.string.demo, R.string.privacy, R.string.terms};
        String[] names = new String[ids.length];
        for (int i = 0; i < ids.length; i++) names[i] = getString(ids[i]);
        new AlertDialog.Builder(this).setTitle(R.string.manage).setItems(names, (d, i) -> {
            int id = ids[i];
            if (id == R.string.refresh) load(() -> { String s = vault.source(); byte[] raw = Catalog.download(s); List<Item> l = Catalog.parse(new ByteArrayInputStream(raw), s); vault.save(s, raw); return l; });
            else if (id == R.string.replace || id == R.string.add) add();
            else if (id == R.string.demo) demo();
            else if (id == R.string.privacy) open("privacy.html");
            else if (id == R.string.terms) open("terms.html");
            else new AlertDialog.Builder(this).setMessage(R.string.delete_ask).setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.delete, (x, y) -> {
                job++;
                worker.execute(vault::clear);
                favorites.clear();
                prefs().edit().clear().apply();
                worker.execute(() -> Glide.get(getApplicationContext()).clearDiskCache());
                items = List.of();
                render();
            }).show();
        }).show();
    }

    private Kind kind() { return tab == 0 ? Kind.LIVE : tab == 1 ? Kind.MOVIE : tab == 2 ? Kind.SERIES : null; }

    private void pickGroup() {
        TreeSet<String> set = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        for (Item i : items) if (i.kind() == kind() && !i.group().isEmpty()) set.add(i.group());
        List<String> names = new ArrayList<>(set);
        names.add(0, getString(R.string.all_groups));
        new AlertDialog.Builder(this).setItems(names.toArray(new String[0]), (d, i) -> { group = i == 0 ? "" : names.get(i); show = null; render(); }).show();
    }

    static String id(String key) { return UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString(); }
    private static String key(Tile t) { return id(t.item() != null ? t.item().url() : "show:" + t.show()); }

    private void render() {
        boolean has = !items.isEmpty();
        empty.setVisibility(has ? View.GONE : View.VISIBLE);
        content.setVisibility(has ? View.VISIBLE : View.GONE);
        manage.setVisibility(has ? View.VISIBLE : View.GONE);
        status.setVisibility(View.GONE);
        back.setEnabled(show != null);
        if (!has) return;
        for (int i = 0; i < tabs.size(); i++) {
            TextView t = tabs.get(i);
            t.setSelected(i == tab);
            t.setTextColor(i == tab ? BG : Color.WHITE);
            t.getOnFocusChangeListener().onFocusChange(t, t.isFocused());
        }
        groupButton.setVisibility(tab == 3 || show != null ? View.GONE : View.VISIBLE);
        groupButton.setText(group.isEmpty() ? getString(R.string.all_groups) : group);

        List<Tile> out = new ArrayList<>();
        Set<String> shows = new HashSet<>();
        Map<String, List<Item>> films = new HashMap<>();
        for (Item i : items) {
            if (show != null) {
                if (show.equals(i.show())) out.add(new Tile(i.name(), getString(R.string.episode, i.season(), i.episode()), i.logo(), i, null, null));
                continue;
            }
            if (kind() != null && i.kind() != kind() || !group.isEmpty() && !group.equals(i.group())) continue;
            boolean series = i.kind() == Kind.SERIES;
            String title = series ? i.show() : i.name();
            if (!query.isEmpty() && !title.toLowerCase(Locale.ROOT).contains(query)) continue;
            if (series && !shows.add(i.show())) continue;
            List<Item> copies = null;
            if (i.kind() == Kind.MOVIE) {
                // One card per film; its other qualities are offered when it is opened.
                String k = Catalog.titleKey(title) + '|' + i.group();
                copies = films.get(k);
                if (copies != null) { copies.add(i); continue; }
                films.put(k, copies = new ArrayList<>(List.of(i)));
            }
            Tile t = new Tile(title, i.group(), i.logo(), series ? null : i, series ? i.show() : null, copies);
            if (tab != 3 || favorites.contains(key(t))) out.add(t);
        }
        if (show != null) out.sort(Comparator.comparingInt((Tile t) -> t.item().season()).thenComparingInt(t -> t.item().episode()));
        if (out.isEmpty()) { status.setText(R.string.none); status.setVisibility(View.VISIBLE); }
        columns();
        adapter.set(out, tab == 1 || tab == 2);
        grid.scrollToPosition(0);
    }

    private void columns() { layout.setSpanCount(Math.max(2, getResources().getConfiguration().screenWidthDp / (tab == 1 || tab == 2 ? 130 : 160))); }

    @Override public void onConfigurationChanged(android.content.res.Configuration c) { super.onConfigurationChanged(c); columns(); }

    private void select(Tile t) {
        if (t.item() == null) { show = t.show(); render(); return; }
        if (t.copies() != null) {
            List<Item> all = t.copies();
            if (all.size() == 1) { play(all, 0); return; }
            String[] names = new String[all.size()];
            for (int i = 0; i < names.length; i++) names[i] = all.get(i).name();
            new AlertDialog.Builder(this).setTitle(R.string.choose).setItems(names, (d, i) -> play(List.of(all.get(i)), 0)).show();
            return;
        }
        List<Item> queue = new ArrayList<>();
        int at = 0;
        for (Tile x : adapter.tiles) if (x.item() != null) { if (x == t) at = queue.size(); queue.add(x.item()); }
        play(queue, at);
    }

    private void play(List<Item> queue, int at) {
        PlayerActivity.queue = queue;
        startActivity(new Intent(this, PlayerActivity.class).putExtra("index", at));
    }

    private void toggle(Tile t, int position) {
        String k = key(t);
        boolean added = favorites.add(k);
        if (!added) favorites.remove(k);
        prefs().edit().putStringSet("favorites", new HashSet<>(favorites)).apply();
        Toast.makeText(this, added ? R.string.fav_add : R.string.fav_remove, Toast.LENGTH_SHORT).show();
        if (tab == 3) render(); else adapter.notifyItemChanged(position);
    }

    private final class Holder extends RecyclerView.ViewHolder {
        final ImageView image; final TextView letter, title, sub, heart; final FrameLayout art;
        Holder(LinearLayout v) {
            super(v);
            v.setOrientation(LinearLayout.VERTICAL);
            v.setPadding(dp(6), dp(6), dp(6), dp(10));
            v.setFocusable(true);
            v.setClickable(true);
            art = new FrameLayout(MainActivity.this);
            letter = text("", 26, ACC);
            letter.setGravity(Gravity.CENTER);
            letter.setTextAlignment(View.TEXT_ALIGNMENT_GRAVITY);
            letter.setTypeface(null, 1);
            image = new ImageView(MainActivity.this);
            heart = text("♥", 18, ACC);
            heart.setPadding(dp(8), dp(4), dp(8), 0);
            art.addView(letter, new FrameLayout.LayoutParams(-1, -1));
            art.addView(image, new FrameLayout.LayoutParams(-1, -1));
            art.addView(heart, new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END));
            art.setClipToOutline(true);
            art.setBackground(shape(CARD, false));
            title = text("", 14, Color.WHITE);
            title.setMaxLines(2);
            title.setEllipsize(TextUtils.TruncateAt.END);
            title.setPadding(dp(2), dp(6), dp(2), 0);
            title.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG);
            sub = text("", 12, MUTED);
            sub.setSingleLine(true);
            sub.setEllipsize(TextUtils.TruncateAt.END);
            sub.setPadding(dp(2), 0, dp(2), 0);
            v.addView(art);
            v.addView(title);
            v.addView(sub);
            v.setOnFocusChangeListener((x, f) -> { art.setForeground(f ? shape(Color.TRANSPARENT, true) : null); x.animate().scaleX(f ? 1.05f : 1).scaleY(f ? 1.05f : 1).setDuration(120).start(); });
            v.setOnClickListener(x -> { int p = getBindingAdapterPosition(); if (p >= 0) select(adapter.tiles.get(p)); });
            v.setOnLongClickListener(x -> { int p = getBindingAdapterPosition(); if (p >= 0 && show == null) toggle(adapter.tiles.get(p), p); return true; });
        }
    }

    private final class Adapter extends RecyclerView.Adapter<Holder> {
        List<Tile> tiles = List.of();
        boolean poster;
        void set(List<Tile> list, boolean tall) { tiles = list; poster = tall; notifyDataSetChanged(); }
        @Override public int getItemCount() { return tiles.size(); }
        @Override public Holder onCreateViewHolder(ViewGroup parent, int type) {
            LinearLayout v = new LinearLayout(MainActivity.this);
            v.setLayoutParams(new RecyclerView.LayoutParams(-1, -2));
            return new Holder(v);
        }
        @Override public void onBindViewHolder(Holder h, int position) {
            Tile t = tiles.get(position);
            int width = (grid.getWidth() > 0 ? grid.getWidth() : getResources().getDisplayMetrics().widthPixels) / layout.getSpanCount() - dp(12);
            boolean tall = poster && show == null;
            h.art.setLayoutParams(new LinearLayout.LayoutParams(-1, tall ? width * 3 / 2 : width * 9 / 16));
            h.letter.setText(t.title().isEmpty() ? "" : t.title().substring(0, t.title().offsetByCodePoints(0, 1)));
            h.title.setText(t.title());
            h.sub.setText(t.sub());
            h.sub.setVisibility(t.sub().isEmpty() ? View.GONE : View.VISIBLE);
            h.heart.setVisibility(favorites.contains(key(t)) ? View.VISIBLE : View.GONE);
            h.itemView.setContentDescription(t.title());
            h.letter.setVisibility(View.VISIBLE);
            h.image.setScaleType(tall ? ImageView.ScaleType.CENTER_CROP : ImageView.ScaleType.FIT_CENTER);
            int pad = tall || t.logo().isEmpty() ? 0 : dp(10);
            h.image.setPadding(pad, pad, pad, pad);
            Glide.with(h.image).clear(h.image);
            if (t.logo().startsWith("http")) Glide.with(h.image).load(t.logo()).listener(new com.bumptech.glide.request.RequestListener<>() {
                @Override public boolean onLoadFailed(com.bumptech.glide.load.engine.GlideException e, Object m, com.bumptech.glide.request.target.Target<android.graphics.drawable.Drawable> x, boolean first) { return false; }
                @Override public boolean onResourceReady(android.graphics.drawable.Drawable r, Object m, com.bumptech.glide.request.target.Target<android.graphics.drawable.Drawable> x, com.bumptech.glide.load.DataSource s, boolean first) { h.letter.setVisibility(View.INVISIBLE); return false; }
            }).into(h.image);
        }
    }

    @Override protected void onDestroy() { ui.removeCallbacksAndMessages(null); worker.shutdown(); super.onDestroy(); }
}
