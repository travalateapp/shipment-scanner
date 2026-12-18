package com.travalate.dailytask;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

/**
 * Push notifications through Firebase, set up at run time: the Daily Task Sheet hands the app its Firebase settings
 * (Admin → Push notifications → google-services.json), so no Firebase file is built into the APK.
 */
final class Push {
    static final String CHANNEL = "tasks";
    private static final String PREFS = "push";

    interface TokenCallback { void onToken(String token); }

    private Push() { }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** At app start (App.onCreate): starts Firebase with the saved settings, so pushes arrive with the app closed. */
    static void init(Context c) {
        createChannel(c);
        String cfg = prefs(c).getString("cfg", "");
        if (!cfg.isEmpty()) start(c, cfg);
    }

    /** From the page after login: save the settings (if new), start Firebase and hand back this phone's push ID. */
    static void setup(Context c, String cfg, TokenCallback cb) {
        if (cfg == null || cfg.isEmpty()) return;
        prefs(c).edit().putString("cfg", cfg).apply();
        if (!start(c, cfg)) return;
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                if (!t.isSuccessful() || t.getResult() == null) return;
                saveToken(c, t.getResult());
                cb.onToken(t.getResult());
            });
        } catch (Exception ignored) { }
    }

    private static boolean start(Context c, String cfg) {
        try {
            if (!FirebaseApp.getApps(c).isEmpty()) return true; // already running (new settings apply at the next start)
            JSONObject o = new JSONObject(cfg);
            FirebaseOptions opts = new FirebaseOptions.Builder()
                    .setApiKey(o.getString("apiKey"))
                    .setApplicationId(o.getString("appId"))
                    .setProjectId(o.getString("projectId"))
                    .setGcmSenderId(o.getString("senderId"))
                    .build();
            FirebaseApp.initializeApp(c, opts);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    static void saveToken(Context c, String token) {
        prefs(c).edit().putString("token", token).apply();
    }

    static String token(Context c) {
        return prefs(c).getString("token", "");
    }

    static void createChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Tasks", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("New tasks, acknowledgements, progress, completed tasks and comments");
        ch.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
    }
}
