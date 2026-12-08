package com.ezan.musicplayer;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps downloads going when you leave the app (a foreground service), and the download notifications:
 * a progress bar in the notification shade while songs download, then "new songs" / "downloaded" notes.
 */
public class DownloadService extends Service {
    static final String CH_PROGRESS = "downloads";
    static final String CH_NEWS = "new_songs";
    static final int PROGRESS_ID = 21;
    private static int nextNoteId = 100;

    private static DownloadService instance;
    private static int queued;
    private static int finished;
    private static String title = "";
    private static int percent;
    private static long lastPost;

    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel p = new NotificationChannel(CH_PROGRESS, "Download progress", NotificationManager.IMPORTANCE_LOW);
        p.setShowBadge(false);
        nm.createNotificationChannel(p);
        nm.createNotificationChannel(new NotificationChannel(CH_NEWS, "New songs", NotificationManager.IMPORTANCE_DEFAULT));
    }

    static boolean canNotify(Context ctx) {
        return Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    static PendingIntent openApp(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 50, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** A one-off note: "New songs in ...", "3 new songs downloaded", "Downloaded: ...". */
    static void note(Context ctx, String head, String body) {
        if (!canNotify(ctx)) return;
        channels(ctx);
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        Notification n = new NotificationCompat.Builder(ctx, CH_NEWS)
            .setSmallIcon(R.drawable.ic_stat_music)
            .setContentTitle(head)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(openApp(ctx))
            .setAutoCancel(true)
            .build();
        nm.notify(nextNoteId++, n);
    }

    /** The progress notification (also used by the background playlist check). */
    static Notification progressNote(Context ctx, String head, String text, int pct, boolean indeterminate) {
        channels(ctx);
        return new NotificationCompat.Builder(ctx, CH_PROGRESS)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(head)
            .setContentText(text)
            .setProgress(100, pct, indeterminate)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(openApp(ctx))
            .build();
    }

    /* ---------------- downloads started from the app ---------------- */

    /** A download was queued: keep the app running until the queue is done. */
    static synchronized void queued(Context ctx) {
        queued++;
        if (instance == null) {
            try {
                ContextCompat.startForegroundService(ctx, new Intent(ctx, DownloadService.class));
            } catch (Exception ignored) {
                // Not allowed right now (app in the background): the download still runs, without the service.
            }
        }
        post(ctx, true);
    }

    static synchronized void progress(Context ctx, String songTitle, int pct) {
        title = songTitle == null ? "" : songTitle;
        percent = pct;
        long now = SystemClock.elapsedRealtime();
        if (now - lastPost < 600) return;
        lastPost = now;
        post(ctx, false);
    }

    static synchronized void finished(Context ctx) {
        finished++;
        title = "";
        percent = 0;
        if (finished >= queued) {
            queued = 0;
            finished = 0;
            DownloadService s = instance;
            if (s != null) s.stopSelf();
            else {
                NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                if (nm != null) nm.cancel(PROGRESS_ID);
            }
        } else post(ctx, true);
    }

    private static Notification current(Context ctx) {
        int n = Math.min(queued, finished + 1);
        String head = queued > 1 ? "Downloading " + n + " of " + queued : "Downloading";
        String text = title.isEmpty() ? "Getting ready..." : title;
        return progressNote(ctx, head, text, percent, title.isEmpty());
    }

    private static void post(Context ctx, boolean force) {
        if (!canNotify(ctx) && instance == null) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null && (queued > 0)) nm.notify(PROGRESS_ID, current(ctx));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = current(this);
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(PROGRESS_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(PROGRESS_ID, n);
        } catch (Exception e) {
            stopSelf();
        }
        if (queued == 0) stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        instance = null;
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(PROGRESS_ID);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
