package com.travalate.dailytask;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;

/**
 * The Travalate Daily Task Sheet in a full-screen WebView. The page is the app's own Index.html, bundled in the
 * APK and served from https://appassets.androidplatform.net/ ; it talks to the Apps Script web app with fetch to
 * …/exec (doPost in Code.gs). This class only adds Back, an offline screen and in-app updates.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/index.html";

    private WebView web;
    private WebViewAssetLoader assets;
    private long lastBackAt;
    private Updater updater;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);
        updater = new Updater(this);
        // Newer APK on GitHub? Checked in onResume (every open / return to the screen, and every 10 min while open).

        assets = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true); // login and the saved web-app link live in localStorage
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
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
        });
        // Needed for the page's confirm / prompt pop-ups (e.g. pasting the web-app link once).
        web.setWebChromeClient(new WebChromeClient());

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(startUrl());
    }

    /** The bundled page, with the Apps Script deployment ID when the build has one (else the page asks once). */
    private String startUrl() {
        String id = BuildConfig.DEPLOYMENT_ID;
        return id.isEmpty() ? START : START + "?id=" + Uri.encode(id);
    }

    private void showOffline() {
        String html = "<html><body style='font-family:sans-serif;background:#f4f6fa;display:flex;align-items:center;"
                + "justify-content:center;height:100vh;margin:0'><div style='text-align:center;padding:24px'>"
                + "<h2>No internet connection</h2><p style='color:#64748b'>Check your mobile data / Wi-Fi.</p>"
                + "<button style='background:#0f3460;color:#fff;border:0;border-radius:12px;padding:14px 28px;font-size:16px' "
                + "onclick='DailyTaskApp.retry()'>Try again</button></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    /** Back: the page closes an open pop-up (appBack() in the page). Otherwise press Back twice within 2 s to leave. */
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
        updater.onResume();
    }

    @Override
    protected void onPause() {
        updater.onPause();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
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
            runOnUiThread(() -> updater.check(true));
        }
    }
}
