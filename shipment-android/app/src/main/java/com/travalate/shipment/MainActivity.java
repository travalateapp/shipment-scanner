package com.travalate.shipment;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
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

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * The Travalate Shipment Manager in a full-screen WebView. The page is the Shipment Manager's own Index.html,
 * bundled in the APK and served from https://appassets.androidplatform.net/ ; it talks to the Apps Script web app
 * with fetch to …/exec (doPost → pageApiCall_ in Code.gs). The page draws the app bar and the bottom navigation
 * itself (see "ANDROID APP" in Index.html). This class only adds what a browser normally provides: choosing PO PDFs
 * and POD photos (files, gallery or the camera), saving PDFs / JPGs / Excel files to Downloads, printing, and Back.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/index.html";
    private static final int REQ_FILE = 1;
    private static final int REQ_STORAGE = 2;

    private WebView web;
    private WebView printView; // kept until the print job has read it
    private WebViewAssetLoader assets;
    private Screens screens; // newer screens from GitHub Pages (shipment/), without a new APK
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri; // where the camera writes a new POD photo (null = no camera offered)
    private PendingFile pendingFile;
    private long lastBackAt;
    private Updater updater;

    private static class PendingFile {
        final byte[] data; final String name; final String mime;
        PendingFile(byte[] data, String name, String mime) { this.data = data; this.name = name; this.mime = mime; }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);
        // Dark icons on the white navigation bar (Android 8+).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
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
        ws.setDomStorageEnabled(true); // the login session and the saved web-app link live in web storage
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setUserAgentString(ws.getUserAgentString() + " TravalateShipment/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "ShipmentApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // Anything else (e.g. a sheet link) opens in the phone's browser.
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
            }
        });

        // Shows the page's alert / confirm / prompt boxes and opens the file picker for PO PDFs and POD photos.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                String[] mimes = mimeTypes(params.getAcceptTypes());
                boolean images = false;
                for (String m : mimes) if (m.startsWith("image/") || m.equals("*/*")) images = true;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).setType(mimes.length == 1 ? mimes[0] : "*/*")
                        .addCategory(Intent.CATEGORY_OPENABLE);
                if (mimes.length > 1) pick.putExtra(Intent.EXTRA_MIME_TYPES, mimes);
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                Intent chooser = Intent.createChooser(pick, images ? "Take or choose a photo" : "Choose a file");
                Intent camera = images ? cameraIntent() : null;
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
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(startUrl());
    }

    /** The page's accept="…" list as MIME types (".pdf" → application/pdf). Empty = any file. */
    private static String[] mimeTypes(String[] accept) {
        List<String> out = new ArrayList<>();
        if (accept != null) {
            for (String a : accept) {
                if (a == null) continue;
                for (String part : a.split(",")) {
                    String t = part.trim().toLowerCase();
                    if (t.isEmpty()) continue;
                    if (t.equals(".pdf")) t = "application/pdf";
                    else if (t.equals(".jpg") || t.equals(".jpeg")) t = "image/jpeg";
                    else if (t.equals(".png")) t = "image/png";
                    else if (t.startsWith(".")) continue;
                    if (!out.contains(t)) out.add(t);
                }
            }
        }
        if (out.isEmpty()) out.add("*/*");
        return out.toArray(new String[0]);
    }

    /**
     * "Take photo" in the picker (Android 10+, where no storage permission is needed): the camera writes straight
     * into Pictures/Shipment Manager. Returns null when there is no camera app.
     */
    private Intent cameraIntent() {
        cameraUri = null;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null;
        try {
            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            if (cam.resolveActivity(getPackageManager()) == null) return null;
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, "pod_" + System.currentTimeMillis() + ".jpg");
            v.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Shipment Manager");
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

    /** The bundled page, with the Apps Script deployment ID when the build has one (else the page asks once). */
    private String startUrl() {
        String id = BuildConfig.DEPLOYMENT_ID;
        return id.isEmpty() ? START : START + "?id=" + Uri.encode(id);
    }

    private void showOffline() {
        String html = "<html><body style='font-family:sans-serif;background:#f6f7f9;display:flex;align-items:center;"
                + "justify-content:center;height:100vh;margin:0'><div style='text-align:center;padding:24px'>"
                + "<h2>No internet connection</h2><p style='color:#64748b'>Check your mobile data / Wi-Fi.</p>"
                + "<button style='background:#0f766e;color:#fff;border:0;border-radius:12px;padding:14px 28px;font-size:16px' "
                + "onclick='ShipmentApp.retry()'>Try again</button></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == REQ_STORAGE && pendingFile != null) {
            PendingFile f = pendingFile;
            pendingFile = null;
            if (granted) writeDownload(f);
            else Toast.makeText(this, "Storage permission is needed to save the file.", Toast.LENGTH_LONG).show();
        }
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

    /**
     * Back: the page closes a pop-up / the More menu or goes back to the Dashboard (appBack() in the page). On the
     * Dashboard or the login screen, Back must be pressed twice within 2 seconds to leave the app.
     */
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

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        screens.onResume();
        updater.onResume();
    }

    @Override
    protected void onPause() {
        updater.onPause();
        screens.onPause();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        updater.destroy();
        super.onDestroy();
    }

    /* ---------------- Downloads (PDF / JPG / Excel) ---------------- */

    private void saveDownload(PendingFile f) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            pendingFile = f;
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
            return;
        }
        writeDownload(f);
    }

    private void writeDownload(PendingFile f) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, f.mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("no uri");
                try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(f.data); }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists()) dir.mkdirs();
                try (OutputStream out = new FileOutputStream(new File(dir, f.name))) { out.write(f.data); }
            }
            Toast.makeText(this, "Saved to Downloads: " + f.name, Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Toast.makeText(this, "Could not save the file: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    /* ---------------- Printing (Box Labels / Box Details print view) ---------------- */

    /** Lays the page's print HTML out in a hidden WebView and hands it to Android's print screen (printer or PDF). */
    private void printHtml(String html, String jobName) {
        final WebView pv = new WebView(this);
        printView = pv;
        pv.getSettings().setJavaScriptEnabled(false); // the print HTML's own window.print()/close() must not run
        pv.setWebViewClient(new WebViewClient() {
            private boolean sent;
            @Override
            public void onPageFinished(WebView view, String url) {
                if (sent) return;
                sent = true;
                try {
                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                    pm.print(jobName, view.createPrintDocumentAdapter(jobName), new PrintAttributes.Builder().build());
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Could not print: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
        });
        pv.loadDataWithBaseURL("https://" + HOST + "/", html, "text/html", "UTF-8", null);
    }

    /* ---------------- Share a POD photo to WhatsApp ---------------- */

    /** Opens WhatsApp with the photo and the message as its caption. A phone with both WhatsApp Business and normal
     *  WhatsApp asks which one, every time; a phone with neither gets the share sheet. The photo is kept only in the app's cache folder, replaced by the next share. */
    private void shareToWhatsApp(byte[] data, String name, String mime, String text) {
        try {
            File dir = ShareProvider.dir(this);
            if (!dir.exists()) dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            try (OutputStream out = new FileOutputStream(new File(dir, name))) { out.write(data); }
        } catch (Exception e) {
            Toast.makeText(this, "Could not prepare the photo: " + e.getMessage(), Toast.LENGTH_LONG).show();
            return;
        }
        Uri uri = ShareProvider.uri(this, name);
        Intent send = new Intent(Intent.ACTION_SEND)
                .setType(mime)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .putExtra(Intent.EXTRA_TEXT, text)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri(name, uri));
        boolean business = installed("com.whatsapp.w4b"), normal = installed("com.whatsapp");
        if (business && normal) {
            new AlertDialog.Builder(this)
                    .setTitle("Share POD with")
                    .setItems(new String[]{"WhatsApp Business", "WhatsApp"},
                            (d, i) -> openShare(send, i == 0 ? "com.whatsapp.w4b" : "com.whatsapp"))
                    .setNegativeButton("Cancel", null)
                    .show();
        } else {
            openShare(send, business ? "com.whatsapp.w4b" : normal ? "com.whatsapp" : null);
        }
    }

    /** Is this app on the phone? (Android 11+ answers only for the packages under "queries" in the manifest.) */
    private boolean installed(String pkg) {
        return getPackageManager().getLaunchIntentForPackage(pkg) != null;
    }

    /** Sends the share to that app; without one (or if it does not open), the phone's share sheet. */
    private void openShare(Intent send, String pkg) {
        if (pkg != null) {
            try {
                startActivity(new Intent(send).setPackage(pkg));
                return;
            } catch (ActivityNotFoundException ignored) { }
        }
        try {
            startActivity(Intent.createChooser(send, "Share POD"));
        } catch (Exception e) {
            Toast.makeText(this, "No app can share the photo.", Toast.LENGTH_LONG).show();
        }
    }

    /** Called from the page as window.ShipmentApp.*. */
    private class Bridge {
        @JavascriptInterface
        public void saveFile(String base64, String name, String mime) {
            final PendingFile f = new PendingFile(Base64.decode(base64, Base64.DEFAULT),
                    name.replaceAll("[\\\\/:*?\"<>|]", "_"), mime);
            runOnUiThread(() -> saveDownload(f));
        }

        @JavascriptInterface
        public void printHtml(String html, String jobName) {
            final String name = (jobName == null || jobName.isEmpty()) ? "Shipment Manager" : jobName;
            runOnUiThread(() -> MainActivity.this.printHtml(html, name));
        }

        @JavascriptInterface
        public void shareImage(String base64, String name, String mime, String text) {
            final byte[] data = Base64.decode(base64, Base64.DEFAULT);
            final String safe = name.replaceAll("[^\\w.-]", "_");
            final String type = (mime == null || !mime.startsWith("image/")) ? "image/jpeg" : mime;
            runOnUiThread(() -> shareToWhatsApp(data, safe, type, text == null ? "" : text));
        }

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
    }
}
