package com.shuwo.nest;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Foreground service that polls local Nest notifications and posts system notifications. */
public class NestNotifyService extends Service {
    static final String CH_MESSAGES = "nest_messages";
    static final String CH_SERVICE = "nest_service";
    static final String PREFS = "nest_notify_prefs";
    static final int SERVICE_NOTIF_ID = 101;

    private static volatile boolean running = false;
    private SharedPreferences prefs;
    private Thread worker;
    private volatile boolean stopped = false;
    private long lastId = -1;

    static boolean isRunning() {
        return running;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        prefs = getSharedPreferences(PREFS, 0);
        createChannels();
    }

    private void createChannels() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }
        NotificationChannel service = new NotificationChannel(
                CH_SERVICE, "鼠窝后台在线", NotificationManager.IMPORTANCE_LOW);
        service.setDescription("保持鼠窝同步在线，用于接收群聊和周五夜动态");
        service.setShowBadge(false);
        nm.createNotificationChannel(service);

        NotificationChannel messages = new NotificationChannel(
                CH_MESSAGES, "群聊和周五夜通知", NotificationManager.IMPORTANCE_HIGH);
        messages.setDescription("鼠窝的群消息、周五夜预约和精彩回顾提醒");
        messages.enableVibration(true);
        messages.setShowBadge(true);
        nm.createNotificationChannel(messages);
    }

    private Notification buildServiceNotification() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(
                this, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = new Notification.Builder(this, CH_SERVICE);
        builder.setSmallIcon(R.drawable.ic_notify)
                .setContentTitle("鼠窝 Nest 在线")
                .setContentText("群聊和周五夜动态会在这里提醒")
                .setContentIntent(pending)
                .setOngoing(true)
                .setShowWhen(false);
        return builder.build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = buildServiceNotification();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(SERVICE_NOTIF_ID, notification, 1);
            } else {
                startForeground(SERVICE_NOTIF_ID, notification);
            }
        } catch (Exception ignored) {
            try {
                startForeground(SERVICE_NOTIF_ID, notification);
            } catch (Exception ignoredAgain) {
            }
        }
        Thread current = worker;
        if (current == null || !current.isAlive()) {
            stopped = false;
            worker = new Thread(this::pollLoop, "nest-notify-poll");
            worker.start();
        }
        return START_STICKY;
    }

    private void pollLoop() {
        while (!stopped) {
            try {
                if (lastId < 0) {
                    lastId = prefs.getLong("last_id", -1L);
                }
            } catch (Exception ignored) {
            }

            if (!NestCore.portOpen()) {
                try {
                    NestCore.ensureServer(getApplicationContext());
                } catch (Exception ignored) {
                }
                sleepQuiet(800L);
                continue;
            }

            JSONObject json = fetchJson(lastId < 0
                    ? "/api/native/notifications?init=1"
                    : "/api/native/notifications?after=" + lastId + "&limit=20");
            if (json == null) {
                sleepQuiet(1800L);
                continue;
            }

            if (lastId < 0) {
                lastId = json.optLong("lastId", 0L);
                prefs.edit().putLong("last_id", lastId).apply();
            } else {
                long maxId = lastId;
                JSONArray items = json.optJSONArray("items");
                if (items != null) {
                    for (int i = 0; i < items.length(); i++) {
                        JSONObject item = items.optJSONObject(i);
                        if (item == null) {
                            continue;
                        }
                        long id = item.optLong("id", 0L);
                        if (id > maxId) {
                            maxId = id;
                        }
                        if (!prefs.getBoolean("ui_active", false)) {
                            try {
                                // 小米推送已注册且别名生效时，群消息交给 MiPush 通知栏，避免和本机轮询重复提醒。
                                boolean mipushReady = NestPush.isReady(getApplicationContext());
                                if (!("message".equals(item.optString("kind", "message")) && mipushReady)) {
                                    notifyItem(item);
                                }
                            } catch (Exception ignored) {
                            }
                        }
                    }
                }
                long reported = json.optLong("lastId", maxId);
                if (reported > maxId) {
                    maxId = reported;
                }
                if (maxId > lastId) {
                    lastId = maxId;
                    prefs.edit().putLong("last_id", lastId).apply();
                }
            }
            sleepQuiet(2200L);
        }
    }

    private void sleepQuiet(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
            stopped = true;
        }
    }

    private JSONObject fetchJson(String path) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL("http://127.0.0.1:38678" + path).openConnection();
            conn.setConnectTimeout(1800);
            conn.setReadTimeout(3000);
            conn.setRequestMethod("GET");
            if (conn.getResponseCode() != 200) {
                return null;
            }
            StringBuilder sb = new StringBuilder();
            try (InputStream in = conn.getInputStream();
                 BufferedReader reader = new BufferedReader(
                         new InputStreamReader(in, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }
            return new JSONObject(sb.toString());
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void notifyItem(JSONObject item) throws Exception {
        String kind = item.optString("kind", "message");
        String title = item.optString("title", "鼠窝 Nest");
        String body = item.optString("body", "");
        long id = item.optLong("id", System.currentTimeMillis());

        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        String open = "message";
        if ("friday".equals(kind)) {
            open = "friday";
        } else if ("update".equals(kind)) {
            open = "update";
        }
        intent.putExtra("nest_open", open);

        int requestCode = (int) (id % 100000L);
        PendingIntent pending = PendingIntent.getActivity(
                this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder builder = new Notification.Builder(this, CH_MESSAGES);
        builder.setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(pending)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true);

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }
        int notifyId = (int) (Math.abs(id) % 100000L) + 2000;
        nm.notify(notifyId, builder.build());
    }

    @Override
    public void onDestroy() {
        running = false;
        stopped = true;
        Thread current = worker;
        if (current != null) {
            try {
                current.interrupt();
            } catch (Exception ignored) {
            }
            worker = null;
        }
        if (!MainActivity.isAlive) {
            NestCore.stopNode();
        }
        super.onDestroy();
    }
}