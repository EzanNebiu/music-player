package com.ezan.musicplayer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;

import java.io.File;

/**
 * Keeps music going in the background: the playback notification / lock-screen controls, Bluetooth and
 * headset buttons (media session) and pausing when headphones disconnect. Audio focus (calls, other apps)
 * is handled by the page's own media engine.
 * The sound itself plays in the app's page; this service relays the controls to it.
 */
public class PlaybackService extends Service {
    static final String CHANNEL = "playback";
    static final int NOTIFICATION_ID = 7;

    static final class NowPlaying {
        String id = "";
        String title = "";
        String artist = "";
        String album = "";
        String artV = "";
        boolean hasArt;
        boolean favorite;
        boolean playing;
        double position;
        double duration;
    }

    static final String ACT_FAVORITE = "com.ezan.musicplayer.FAVORITE";
    static final String ACT_CLOSE = "com.ezan.musicplayer.CLOSE";

    static PlaybackService instance;
    static volatile NowPlaying last;
    /** The lyric line being sung ("" = none / Live lyrics off). */
    static volatile String lyric = "";

    private MediaSessionCompat session;
    private boolean foreground;
    private final Handler main = new Handler(Looper.getMainLooper());
    /*
     * Leaving the foreground is delayed: between two songs the page is "paused" for a moment, and Android
     * doesn't let a background app come back to the foreground on its own (the music would get muted).
     */
    private final Runnable demote = () -> {
        NowPlaying np = last;
        if (np != null && np.playing) return;
        if (foreground) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_DETACH);
            else stopForeground(false);
            foreground = false;
        }
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null && np != null) nm.notify(NOTIFICATION_ID, build(np));
    };
    private String artKey = "";
    private Bitmap artBitmap;

    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            // Headphones unplugged / Bluetooth disconnected: pause instead of playing out loud.
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction()) && last != null && last.playing) MusicPlugin.emitMedia("pause", "noisy");
        }
    };

    /** Called from the page whenever the song or play state changes. */
    static void update(Context ctx, NowPlaying np) {
        NowPlaying prev = last;
        if (prev != null && !prev.id.equals(np.id)) lyric = "";
        last = np;
        Widgets.update(ctx);
        PlaybackService s = instance;
        if (s != null) {
            s.apply(np);
            return;
        }
        if (!np.playing) return;
        try {
            ContextCompat.startForegroundService(ctx, new Intent(ctx, PlaybackService.class));
        } catch (Exception e) {
            // Not allowed to start from the background right now; the next update retries.
        }
    }

    /** Live lyrics: the line being sung goes to the lock-screen player, the notification and the widgets. */
    static void setLyric(Context ctx, String text) {
        if (text == null) text = "";
        if (text.equals(lyric)) return;
        lyric = text;
        Widgets.update(ctx);
        PlaybackService s = instance;
        NowPlaying np = last;
        if (s != null && np != null) s.main.post(() -> s.apply(np));
    }

    static void stop() {
        PlaybackService s = instance;
        if (s != null) s.stopSelf();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Playback", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        session = new MediaSessionCompat(this, "MusicPlayer");
        session.setCallback(new MediaSessionCompat.Callback() {
            @Override public void onPlay() { MusicPlugin.emitMedia("play", null); }
            @Override public void onPause() { MusicPlugin.emitMedia("pause", null); }
            @Override public void onStop() { MusicPlugin.emitMedia("pause", null); }
            @Override public void onSkipToNext() { MusicPlugin.emitMedia("next", null); }
            @Override public void onSkipToPrevious() { MusicPlugin.emitMedia("previous", null); }
            @Override public void onSeekTo(long pos) { MusicPlugin.emitSeek(pos / 1000.0); }
            @Override public void onFastForward() { MusicPlugin.emitMedia("forward", null); }
            @Override public void onRewind() { MusicPlugin.emitMedia("rewind", null); }
            @Override public void onCustomAction(String action, android.os.Bundle extras) {
                if (ACT_FAVORITE.equals(action)) MusicPlugin.emitMedia("favorite", null);
                else if (ACT_CLOSE.equals(action)) closeEverything();
            }
        });
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        session.setSessionActivity(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        session.setActive(true);
        ContextCompat.registerReceiver(this, noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
        // Only now is the service ready for updates from the page.
        instance = this;
    }

    /** ✕: stop the music, close the app and remove the notification (e.g. before taking AirPods off). */
    void closeEverything() {
        MusicPlugin.emitMedia("pause", "closed");
        main.postDelayed(() -> {
            MusicPlugin.closeApp();
            stopSelf();
        }, 250);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String act = intent != null ? intent.getAction() : null;
        if (ACT_FAVORITE.equals(act)) {
            MusicPlugin.emitMedia("favorite", null);
            return START_NOT_STICKY;
        }
        if (ACT_CLOSE.equals(act)) {
            closeEverything();
            return START_NOT_STICKY;
        }
        MediaButtonReceiver.handleIntent(session, intent);
        NowPlaying np = last != null ? last : new NowPlaying();
        // A foreground service must show its notification right away.
        goForeground(build(np));
        apply(np);
        return START_NOT_STICKY;
    }

    private void goForeground(Notification n) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NOTIFICATION_ID, n);
            foreground = true;
        } catch (Exception e) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(NOTIFICATION_ID, n);
        }
    }

    private boolean destroyed;

    synchronized void apply(NowPlaying np) {
        if (destroyed || session == null) return;
        Bitmap art = art(np);
        String line = lyric;
        // With Live lyrics on, the line being sung shows where the lock screen (and car screens) show the artist.
        MediaMetadataCompat.Builder md = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, np.title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, line.isEmpty() ? np.artist : line)
            .putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE, line.isEmpty() ? np.artist : line)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, np.album)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, (long) (np.duration * 1000));
        if (art != null) md.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, art);
        session.setMetadata(md.build());
        session.setPlaybackState(new PlaybackStateCompat.Builder()
            .setActions(PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS | PlaybackStateCompat.ACTION_SEEK_TO
                | PlaybackStateCompat.ACTION_STOP | PlaybackStateCompat.ACTION_FAST_FORWARD | PlaybackStateCompat.ACTION_REWIND)
            .setState(np.playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED, (long) (np.position * 1000), np.playing ? 1f : 0f, SystemClock.elapsedRealtime())
            // ♥ and ✕ in the media controls (Android 13+ builds its buttons from these).
            .addCustomAction(ACT_FAVORITE, np.favorite ? "Remove from Favorites" : "Add to Favorites", np.favorite ? R.drawable.ic_favorite : R.drawable.ic_favorite_border)
            .addCustomAction(ACT_CLOSE, "Close", R.drawable.ic_close)
            .build());
        Notification n = build(np);
        main.removeCallbacks(demote);
        if (np.playing) {
            if (foreground) {
                NotificationManager nm = getSystemService(NotificationManager.class);
                if (nm != null) nm.notify(NOTIFICATION_ID, n);
            } else {
                goForeground(n);
            }
        } else {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(NOTIFICATION_ID, n);
            // Paused: after a short while the notification can be swiped away.
            main.postDelayed(demote, 8000);
        }
    }

    private Bitmap art(NowPlaying np) {
        String key = np.hasArt ? np.id + "|" + np.artV : "";
        if (key.equals(artKey)) return artBitmap;
        artKey = key;
        artBitmap = null;
        if (np.hasArt) {
            File f = Library.coverThumb(np.id, 512, np.artV);
            if (f != null) artBitmap = BitmapFactory.decodeFile(f.getAbsolutePath());
        }
        return artBitmap;
    }

    private Notification build(NowPlaying np) {
        PendingIntent prev = MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS);
        PendingIntent toggle = MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_PLAY_PAUSE);
        PendingIntent next = MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_NEXT);
        PendingIntent stop = MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_STOP);
        PendingIntent fav = PendingIntent.getService(this, 60, new Intent(this, PlaybackService.class).setAction(ACT_FAVORITE), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent close = PendingIntent.getService(this, 61, new Intent(this, PlaybackService.class).setAction(ACT_CLOSE), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_music)
            .setContentTitle(np.title.isEmpty() ? "Music Player" : np.title)
            .setContentText(lyric.isEmpty() ? np.artist : lyric)
            .setSubText(lyric.isEmpty() ? np.album : np.artist)
            .setLargeIcon(art(np))
            .setContentIntent(PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
            .setDeleteIntent(stop)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(np.playing)
            .addAction(np.favorite ? R.drawable.ic_favorite : R.drawable.ic_favorite_border, np.favorite ? "Remove from Favorites" : "Add to Favorites", fav)
            .addAction(R.drawable.ic_skip_previous, "Previous", prev)
            .addAction(np.playing ? R.drawable.ic_pause : R.drawable.ic_play, np.playing ? "Pause" : "Play", toggle)
            .addAction(R.drawable.ic_skip_next, "Next", next)
            .addAction(R.drawable.ic_close, "Close", close)
            .setStyle(new MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(1, 2, 3));
        return b.build();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App swiped away from recents: stop the music with it.
        MusicPlugin.emitMedia("pause", "closed");
        stopSelf();
    }

    @Override
    public void onDestroy() {
        instance = null;
        synchronized (this) {
            destroyed = true;
        }
        Widgets.update(this);
        main.removeCallbacks(demote);
        try {
            unregisterReceiver(noisy);
        } catch (Exception ignored) {}
        session.setActive(false);
        session.release();
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(NOTIFICATION_ID);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
