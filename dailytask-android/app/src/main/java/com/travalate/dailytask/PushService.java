package com.travalate.dailytask;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.util.Map;

/**
 * Receives the Daily Task Sheet's pushes (new task, acknowledged, progress, completed, comment…). With the app on
 * screen the page just refreshes; otherwise a notification is shown, also on the lock screen. Tapping it opens the
 * app on that task.
 */
public class PushService extends FirebaseMessagingService {

    @Override
    public void onNewToken(@NonNull String token) {
        Push.saveToken(this, token);
        MainActivity a = MainActivity.current;
        if (a != null) a.sendPushToken(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        String title = d.containsKey("title") ? d.get("title") : "Daily Tasks";
        String body = d.containsKey("body") ? d.get("body") : "";
        String taskId = d.containsKey("taskId") ? d.get("taskId") : "";
        String kind = d.containsKey("kind") ? d.get("kind") : "";
        String conv = d.containsKey("conv") ? d.get("conv") : ""; // a chat message: open that chat

        MainActivity a = MainActivity.current;
        // A test from Admin → Push notifications is always shown, even with the app on screen.
        if (a != null && a.isOnScreen() && !"test".equals(kind)) {
            a.pushEvent(new JSONObject(d).toString());
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;

        Push.createChannel(this);
        int id = (taskId + kind + System.currentTimeMillis()).hashCode();
        Intent open = new Intent(this, MainActivity.class)
                .putExtra(MainActivity.EXTRA_CONV, !conv.isEmpty() ? conv : taskId.isEmpty() ? "feed" : "task:" + taskId + ":" + kind)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, Push.CHANNEL) : new Notification.Builder(this);
        b.setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setContentIntent(pi);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        getSystemService(NotificationManager.class).notify(id, b.build());
    }
}
