package com.travalate.dailytask;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Keeps the APK up to date without sending a new file to everyone. Every few hours the app asks GitHub for the
 * release with the tag "dailytask-apk" (rebuilt by the "Build TravalBook APK" workflow; its title ends in the version
 * code, e.g. "TravalBook 1.12"). It never looks at the repository's "latest" release, which belongs to the
 * Attendance app. When the dailytask-apk release is newer, the user is asked once, the APK is downloaded, and
 * Android's install screen opens: the user taps Update. (Apps from outside the Play Store can't update silently.)
 */
final class Updater {

    // A new version is on GitHub about a minute after a merge, so phones look often: every time the app opens or
    // comes back to the screen (at most once per 3 minutes) and every 10 minutes while it stays open. That is far
    // below GitHub's limit (60 checks an hour per network), even with several phones on the same Wi-Fi.
    private static final long CHECK_EVERY_MS = 3L * 60 * 1000;
    private static final long CHECK_WHILE_OPEN_MS = 10L * 60 * 1000;
    private static final long LATER_MS = 30L * 60 * 1000; // "Later" → ask again after 30 minutes
    private final android.os.Handler timer = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() { check(false); timer.postDelayed(this, CHECK_WHILE_OPEN_MS); }
    };
    private static final String APK = "application/vnd.android.package-archive";
    static final String TAG = "dailytask-apk";

    private final Activity activity;
    private String pendingUrl; // waiting for "Install unknown apps" to be allowed
    private long downloadId = -1;
    private BroadcastReceiver receiver;

    Updater(Activity activity) {
        this.activity = activity;
    }

    /** force = check now even if checked recently. */
    void check(boolean force) {
        final String repo = BuildConfig.UPDATE_REPO;
        if (repo.isEmpty()) return;
        final SharedPreferences prefs = activity.getSharedPreferences("updates", Context.MODE_PRIVATE);
        if (!force && System.currentTimeMillis() - prefs.getLong("lastCheck", 0) < CHECK_EVERY_MS) return;
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL("https://api.github.com/repos/" + repo + "/releases/tags/" + TAG).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(15000);
                c.setRequestProperty("Accept", "application/vnd.github+json");
                if (c.getResponseCode() != 200) return;
                StringBuilder sb = new StringBuilder();
                try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line);
                }
                JSONObject rel = new JSONObject(sb.toString());
                prefs.edit().putLong("lastCheck", System.currentTimeMillis()).apply();
                if (versionFromTag(rel.optString("name")) <= BuildConfig.VERSION_CODE) {
                    if (force) activity.runOnUiThread(() -> Toast.makeText(activity, "The app is up to date.", Toast.LENGTH_SHORT).show());
                    return;
                }
                String url = null;
                JSONArray assets = rel.optJSONArray("assets");
                for (int i = 0; assets != null && i < assets.length(); i++) {
                    JSONObject a = assets.getJSONObject(i);
                    // TravalBook.apk since the rename; DailyTask.apk (the same file) only if the new name is missing.
                    if (a.optString("name").equals("TravalBook.apk")) { url = a.optString("browser_download_url"); break; }
                    if (a.optString("name").equals("DailyTask.apk") && url == null) url = a.optString("browser_download_url");
                }
                if (url == null) return;
                final String u = url, name = rel.optString("name", "A new version");
                final int ver = versionFromTag(name);
                if (!force && prefs.getInt("laterVersion", 0) == ver
                        && System.currentTimeMillis() - prefs.getLong("laterAt", 0) < LATER_MS) return;
                activity.runOnUiThread(() -> ask(u, name, ver));
            } catch (Exception ignored) {
                // No internet or GitHub not reachable: try again next time.
            }
        }).start();
    }

    static int versionFromTag(String tag) {
        Matcher m = Pattern.compile("(\\d+)$").matcher(tag == null ? "" : tag);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    private AlertDialog asking; // only one "Update available" at a time

    private void ask(String url, String name, int ver) {
        if (activity.isFinishing() || (asking != null && asking.isShowing())) return;
        final SharedPreferences prefs = activity.getSharedPreferences("updates", Context.MODE_PRIVATE);
        asking = new AlertDialog.Builder(activity)
                .setTitle("Update available")
                .setMessage(name + " is ready. Update now? It takes a few seconds; you stay logged in and your entries are safe.")
                .setPositiveButton("Update", (d, w) -> start(url))
                .setNegativeButton("Later", (d, w) -> prefs.edit().putInt("laterVersion", ver)
                        .putLong("laterAt", System.currentTimeMillis()).apply())
                .show();
    }

    private void start(String url) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.getPackageManager().canRequestPackageInstalls()) {
            // One time only: Android needs permission for this app to install its updates.
            pendingUrl = url;
            Toast.makeText(activity, "Allow \"Install unknown apps\" for this app, then come back.", Toast.LENGTH_LONG).show();
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName())));
            return;
        }
        download(url);
    }

    /** App on screen: check now (if not checked in the last 3 minutes) and every 10 minutes while it stays open. */
    void onResume() {
        timer.removeCallbacks(tick);
        timer.post(tick);
        if (pendingUrl == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.getPackageManager().canRequestPackageInstalls()) return;
        String u = pendingUrl;
        pendingUrl = null;
        download(u);
    }

    private void download(String url) {
        File old = UpdateProvider.file(activity);
        if (old.exists()) old.delete();
        final DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url))
                .setTitle(activity.getString(R.string.app_name) + " update")
                .setMimeType(APK)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, UpdateProvider.NAME);
        downloadId = dm.enqueue(req);
        Toast.makeText(activity, "Downloading the update…", Toast.LENGTH_SHORT).show();
        if (receiver != null) return;
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) == downloadId) install(dm, downloadId);
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        else activity.registerReceiver(receiver, filter);
    }

    private void install(DownloadManager dm, long id) {
        boolean ok = false;
        try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
            ok = c != null && c.moveToFirst()
                    && c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL;
        } catch (Exception ignored) { }
        if (!ok) {
            Toast.makeText(activity, "The update could not be downloaded. It will be offered again later.", Toast.LENGTH_LONG).show();
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(UpdateProvider.uri(activity), APK)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(i);
        } catch (Exception e) {
            Toast.makeText(activity, "Could not open the installer: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    /** App left the screen: stop the 10-minute checks. */
    void onPause() {
        timer.removeCallbacks(tick);
    }

    void destroy() {
        timer.removeCallbacks(tick);
        if (receiver != null) {
            try { activity.unregisterReceiver(receiver); } catch (Exception ignored) { }
            receiver = null;
        }
    }
}
