package com.travalate.dailytask;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import com.travalate.screens.Screens;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Arrays;

/**
 * The TravalBook in a full-screen WebView. The page is the app's own Index.html, bundled in the
 * APK and served from https://appassets.androidplatform.net/ ; it talks to the Apps Script web app with fetch to
 * …/exec (doPost in Code.gs). This class adds Back, an offline screen, in-app updates and, for the Whiteboard and
 * Chats: photos / files (with the camera), the microphone for voice notes, notifications and opening files.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/index.html";
    private static final String CHANNEL = "chat";
    static final String EXTRA_CONV = "conv";
    /** The open screen, for PushService (null while the app is closed). */
    static volatile MainActivity current;
    private boolean onScreen;
    private static final int REQ_FILE = 1;
    private static final int REQ_MIC = 2;
    private static final int REQ_NOTIFY = 3;

    private WebView web;
    private WebViewAssetLoader assets;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri; // where the camera writes a new photo (null = no camera offered)
    private PermissionRequest micRequest; // the page's microphone request, waiting for the phone's permission
    private String openConv; // chat to open once the page is ready (from a tapped notification)
    private long lastBackAt;
    private Updater updater;
    private Screens screens; // newer screens from the app's own server, without a new APK
    private int notifyId = 1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);
        updater = new Updater(this);
        // Newer APK on GitHub? Checked in onResume (every open / return to the screen, and every 10 min while open).

        screens = new Screens(this, web, BuildConfig.SCREENS_URL, BuildConfig.VERSION_CODE, () -> web.loadUrl(startUrl()));
        final WebViewAssetLoader.AssetsPathHandler builtIn = new WebViewAssetLoader.AssetsPathHandler(this);
        assets = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", path -> {
                    WebResourceResponse newer = "index.html".equals(path) ? screens.page() : null;
                    return newer != null ? newer : builtIn.handle(path);
                })
                .build();

        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true); // login and the saved web-app link live in localStorage
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setMediaPlaybackRequiresUserGesture(false); // a voice note plays right after it is downloaded
        ws.setUserAgentString(ws.getUserAgentString() + " DailyTask/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "DailyTaskApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // Anything else opens in the phone's browser.
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && url.startsWith(START)) screens.onPageFinished();
                openPendingConv();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                // Photos and files for a post or chat; the page checks sizes and shrinks photos.
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                Intent chooser = Intent.createChooser(pick, "Add photo or file");
                Intent camera = cameraIntent();
                if (camera != null) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                try {
                    startActivityForResult(chooser, REQ_FILE);
                } catch (Exception e) {
                    dropCameraPhoto();
                    fileCallback = null;
                    return false;
                }
                return true;
            }

            /** Voice notes: the page asks for the microphone; only the bundled page may have it. */
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean ours = HOST.equals(request.getOrigin().getHost());
                    boolean audio = Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                    if (!ours || !audio) { request.deny(); return; }
                    if (has(Manifest.permission.RECORD_AUDIO)) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                        return;
                    }
                    if (micRequest != null) micRequest.deny();
                    micRequest = request;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                });
            }
        });

        createChannel();
        current = this;
        // Android 13+: notifications for new chat messages need the user's OK (asked once).
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)
                && !getPreferences(MODE_PRIVATE).getBoolean("askedNotify", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotify", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
        }

        openConv = getIntent().getStringExtra(EXTRA_CONV);
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(startUrl());
    }

    /** The bundled page, with the Apps Script deployment ID when the build has one (else the page asks once). */
    private String startUrl() {
        String id = BuildConfig.DEPLOYMENT_ID;
        return id.isEmpty() ? START : START + "?id=" + Uri.encode(id);
    }

    private boolean has(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void showOffline() {
        String html = "<html><body style='font-family:sans-serif;background:#f4f6fa;display:flex;align-items:center;"
                + "justify-content:center;height:100vh;margin:0'><div style='text-align:center;padding:24px'>"
                + "<h2>No internet connection</h2><p style='color:#64748b'>Check your mobile data / Wi-Fi.</p>"
                + "<button style='background:#0f3460;color:#fff;border:0;border-radius:12px;padding:14px 28px;font-size:16px' "
                + "onclick='DailyTaskApp.retry()'>Try again</button></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    /* ---------------- Photos and files ---------------- */

    /**
     * "Take photo" in the picker (Android 10+, where no storage permission is needed): the camera writes straight
     * into Pictures/TravalBook. Returns null when there is no camera app.
     */
    private Intent cameraIntent() {
        cameraUri = null;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null;
        try {
            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            if (cam.resolveActivity(getPackageManager()) == null) return null;
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, "photo_" + System.currentTimeMillis() + ".jpg");
            v.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/TravalBook");
            cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (cameraUri == null) return null;
            return cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception e) {
            cameraUri = null;
            return null;
        }
    }

    /** Removes the empty photo entry when the camera was not used. */
    private void dropCameraPhoto() {
        if (cameraUri == null) return;
        try { getContentResolver().delete(cameraUri, null, null); } catch (Exception ignored) { }
        cameraUri = null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE && fileCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    result = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) result[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            if (resultCode == RESULT_OK && result == null && cameraUri != null) {
                result = new Uri[]{cameraUri}; // photo just taken with the camera
                cameraUri = null;
            } else {
                dropCameraPhoto();
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == REQ_MIC && micRequest != null) {
            if (granted) micRequest.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else micRequest.deny();
            micRequest = null;
        }
    }

    /** Opens a chat file in the phone's own viewer (gallery, PDF viewer…); no viewer: the share menu. */
    private void openFile(byte[] data, String name, String mime) {
        Uri u;
        try {
            String safe = ShareProvider.safeName(name);
            try (OutputStream out = new FileOutputStream(new File(ShareProvider.dir(this), safe))) { out.write(data); }
            u = ShareProvider.uri(this, safe);
        } catch (Exception e) {
            Toast.makeText(this, "Could not open the file: " + e.getMessage(), Toast.LENGTH_LONG).show();
            return;
        }
        String type = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (android.content.ActivityNotFoundException e) {
            Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, u)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(name, u));
            try { startActivity(Intent.createChooser(send, "Open with")); }
            catch (Exception ex) { Toast.makeText(this, "No app on this phone opens this file.", Toast.LENGTH_LONG).show(); }
        }
    }

    /* ---------------- Notifications ---------------- */

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Chats and tags", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("New chat messages, announcements and posts that tag you");
        getSystemService(NotificationManager.class).createNotificationChannel(ch);
    }

    /** Shown while the app is in the background and its page sees a new message. Tapping opens that chat. */
    private void notifyMessage(String title, String body, String conv) {
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)) return;
        Intent open = new Intent(this, MainActivity.class).putExtra(EXTRA_CONV, conv)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int id = notifyId++;
        PendingIntent pi = PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(pi);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        getSystemService(NotificationManager.class).notify(id, b.build());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String conv = intent.getStringExtra(EXTRA_CONV);
        if (conv != null) {
            openConv = conv;
            openPendingConv();
        }
    }

    /** Asks the page to open the chat of a tapped notification (it ignores this until someone is logged in). */
    private void openPendingConv() {
        if (openConv == null) return;
        String js = "(function(){try{if(typeof openChatFromNotification==='function'&&me){openChatFromNotification("
                + JSONObject.quote(openConv) + ");return 'ok';}}catch(e){}return '';})()";
        web.evaluateJavascript(js, value -> {
            if (value != null && value.contains("ok")) openConv = null;
            else web.postDelayed(this::openPendingConv, 1500);
        });
    }

    /** Back: the page closes an open pop-up or chat (appBack() in the page). Otherwise press Back twice within 2 s to leave. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(function(){try{return typeof appBack==='function'?appBack():'';}catch(e){return '';}})()", value -> {
            String result = "";
            try { result = new JSONArray("[" + value + "]").optString(0, ""); } catch (Exception ignored) { }
            if ("handled".equals(result)) return;
            long now = SystemClock.elapsedRealtime();
            if (now - lastBackAt < 2000) {
                finish();
            } else {
                lastBackAt = now;
                Toast.makeText(this, "Press back again to exit", Toast.LENGTH_SHORT).show();
            }
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    boolean isOnScreen() { return onScreen; }

    /** Hands this phone's push ID to the page, which signs the phone up for the logged-in person. */
    void sendPushToken(String tok) {
        runOnUiThread(() -> web.evaluateJavascript("(function(){try{if(window.onPushToken)onPushToken(" + JSONObject.quote(tok) + ");}catch(e){}})()", null));
    }

    /** A push that arrived while the app is on screen: the page refreshes instead of a phone notification. */
    void pushEvent(String json) {
        runOnUiThread(() -> web.evaluateJavascript("(function(){try{if(window.onPushEvent)onPushEvent(" + JSONObject.quote(json) + ");}catch(e){}})()", null));
    }

    @Override
    protected void onResume() {
        super.onResume();
        current = this;
        onScreen = true;
        web.onResume();
        updater.onResume();
        screens.onResume();
    }

    @Override
    protected void onPause() {
        onScreen = false;
        updater.onPause();
        screens.onPause();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        updater.destroy();
        super.onDestroy();
    }

    /** Called from the page as window.DailyTaskApp.*. */
    private class Bridge {
        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> web.loadUrl(startUrl()));
        }

        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public void checkUpdate() {
            runOnUiThread(() -> { updater.check(true); screens.check(true); });
        }

        /** When the screens in use were made, e.g. "24 Dec 19:30". */
        @JavascriptInterface
        public String screens() {
            return screens.version();
        }

        @JavascriptInterface
        public void notify(String title, String body, String conv) {
            final String t = title == null ? "" : title, bd = body == null ? "" : body, c = conv == null ? "" : conv;
            runOnUiThread(() -> notifyMessage(t, bd, c));
        }

        /** Firebase settings from TravalBook (after login); answers with onPushToken(id) in the page. */
        @JavascriptInterface
        public void pushSetup(String cfg) {
            Push.setup(getApplicationContext(), cfg, MainActivity.this::sendPushToken);
        }

        @JavascriptInterface
        public String pushToken() {
            return Push.token(getApplicationContext());
        }

        @JavascriptInterface
        public void openFile(String base64, String name, String mime) {
            final byte[] data;
            try { data = Base64.decode(base64, Base64.DEFAULT); } catch (Exception e) { return; }
            runOnUiThread(() -> MainActivity.this.openFile(data, name, mime));
        }
    }
}
