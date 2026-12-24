package com.travalate.screens;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import java.io.File;
import java.io.FileInputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Self-updating screens: the app opens its own copy of the page (fast, also without internet) and fetches newer screens from
 * its server in the background. They are used the next time the app is opened; never while somebody is typing. Screens that do
 * not open properly are thrown away and the ones before come back. The page itself says how it is doing: screensState() and
 * screensBusy(), put in by cloud/tools/build-page.mjs. Logins and unsent entries stay, because the page's address is the same.
 */
public final class Screens {
    private static final String LOG = "Screens";
    private static final long EVERY_MS = 3 * 60000, WHILE_OPEN_MS = 10 * 60000, AWAY_MS = 10 * 60000;

    private final Activity activity;
    private final WebView web;
    private final String server;
    private final Runnable reload;
    private final ScreenStore store;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile File showing; // null = built into the APK
    private boolean confirmed = true, asked, onScreen;
    private int looks;
    private long lastCheck = -EVERY_MS, leftAt;
    private volatile boolean checking;

    private final Runnable look = this::look;
    private final Runnable tick = new Runnable() {
        @Override public void run() { check(false); main.postDelayed(this, WHILE_OPEN_MS); }
    };

    /** server: https://<app>.travalate.workers.dev ; reload: loads the start page again. */
    public Screens(Activity activity, WebView web, String server, int appCode, Runnable reload) {
        this.activity = activity;
        this.web = web;
        this.server = server;
        this.reload = reload;
        String builtIn = "";
        try { builtIn = new String(ScreenStore.read(activity.getAssets().open("screens.json")), "UTF-8"); } catch (Exception e) { Log.w(LOG, "no built-in screens.json"); }
        store = new ScreenStore(new File(activity.getFilesDir(), "screens"), builtIn, appCode);
        choose();
    }

    private void choose() {
        main.removeCallbacks(look);
        showing = store.open();
        confirmed = false;
        looks = 0;
        Log.i(LOG, "open " + name());
    }

    private String name() { return showing == null ? "built-in" : showing.getName().substring(0, 8); }

    /** The page, or null when the built-in one is to be used. Called by the WebView on its own thread. */
    public WebResourceResponse page() {
        File f = showing;
        if (f == null) return null;
        try { return new WebResourceResponse("text/html", "UTF-8", new FileInputStream(f)); } catch (Exception e) { return null; }
    }

    /** The start page has finished loading: is it really there? Asked every 2 seconds, for half a minute at most. */
    public void onPageFinished() {
        if (confirmed) return;
        main.removeCallbacks(look);
        looks = 0;
        if (onScreen) main.postDelayed(look, 2500);
    }

    private void look() {
        final File page = showing;
        web.evaluateJavascript("(function(){try{return screensState()}catch(e){return 'wait'}})()", v -> {
            if (page != showing || confirmed || !onScreen) return;
            String state = v == null ? "" : v.replace("\"", "");
            if (state.equals("ok") || showing == null) {
                confirmed = true;
                store.confirm();
                Log.i(LOG, "works " + name() + (state.equals("ok") ? "" : " " + state));
            } else if (state.startsWith("error") || ++looks >= 15) {
                Log.w(LOG, "does not work " + name() + " " + state);
                store.reject();
                show();
            } else main.postDelayed(look, 2000);
        });
    }

    private void show() { choose(); reload.run(); }

    /** Newer screens? asked = the person pressed "Check for update". */
    public void check(boolean asked) {
        if (asked) this.asked = true;
        if (checking || (!asked && SystemClock.elapsedRealtime() - lastCheck < EVERY_MS)) return;
        checking = true;
        new Thread(() -> {
            int r = ScreenStore.NOTHING;
            try { r = store.check(this::get); lastCheck = SystemClock.elapsedRealtime(); } catch (Exception e) { Log.i(LOG, "not reachable: " + e.getClass().getSimpleName()); }
            final int result = r;
            checking = false;
            main.post(() -> {
                boolean now = result == ScreenStore.NOW || (result == ScreenStore.READY && this.asked);
                this.asked = false;
                Log.i(LOG, "checked " + result);
                if (now) useIfIdle();
            });
        }).start();
    }

    private byte[] get(String path) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(server + path).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        try {
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            return ScreenStore.read(c.getInputStream());
        } finally { c.disconnect(); }
    }

    /** Opens the waiting screens, unless something is being typed: then they wait for the next start. */
    private void useIfIdle() {
        if (!store.waiting() || !onScreen) return;
        web.evaluateJavascript("(function(){try{return screensBusy()?'busy':'free'}catch(e){return 'free'}})()", v -> {
            if (v != null && v.contains("free") && onScreen && !activity.isFinishing()) show();
        });
    }

    public void onResume() {
        onScreen = true;
        if (!confirmed) main.postDelayed(look, 2500);
        if (leftAt > 0 && SystemClock.elapsedRealtime() - leftAt >= AWAY_MS) useIfIdle(); // same as opening the app again
        main.removeCallbacks(tick);
        main.post(tick);
    }

    public void onPause() {
        onScreen = false;
        leftAt = SystemClock.elapsedRealtime();
        main.removeCallbacks(tick);
        main.removeCallbacks(look);
        if (!confirmed) store.left();
    }

    /** For "Version" in the page, e.g. "24 Dec 19:30". */
    public String version() {
        long v = store.version();
        return v == 0 ? "" : new SimpleDateFormat("d MMM HH:mm", Locale.ENGLISH).format(new Date(v * 1000));
    }
}
