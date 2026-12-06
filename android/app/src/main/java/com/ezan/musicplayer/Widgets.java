package com.ezan.musicplayer;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;

/**
 * The home-screen widgets: "Player" (cover, song, controls) and "Lyrics" (the same plus the line being sung).
 * They follow the app's theme colors and keep showing the last song after the app is closed.
 */
public final class Widgets {
    static final String PREFS = "widgets";
    static final String ACTION = "com.ezan.musicplayer.WIDGET";

    private Widgets() {}

    /** Player widget (4 x 1). */
    public static class Player extends AppWidgetProvider {
        @Override
        public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
            update(ctx);
        }
    }

    /** Lyrics widget (4 x 2). */
    public static class Lyrics extends AppWidgetProvider {
        @Override
        public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
            update(ctx);
        }
    }

    /** Widget buttons. Sent to the app when it's running; otherwise they open it and it does the rest. */
    public static class Actions extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent i) {
            String what = i.getStringExtra("what");
            if (what == null) return;
            if ("toggle".equals(what)) {
                PlaybackService.NowPlaying np = PlaybackService.last;
                what = np != null && np.playing ? "pause" : "play";
            }
            if (MusicPlugin.alive()) {
                MusicPlugin.emitMedia(what, null);
                return;
            }
            if ("pause".equals(what)) return;
            Intent open = new Intent(ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("mpAction", what);
            try {
                ctx.startActivity(open);
            } catch (Exception ignored) {}
        }
    }

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Theme colors from the app. */
    static void setColors(Context ctx, String bg, String ink, String accent) {
        prefs(ctx).edit().putString("bg", bg).putString("ink", ink).putString("accent", accent).apply();
        update(ctx);
    }

    private static int color(SharedPreferences p, String key, int fallback) {
        try {
            String v = p.getString(key, null);
            return v == null ? fallback : Color.parseColor(v);
        } catch (Exception e) {
            return fallback;
        }
    }

    private static PendingIntent action(Context ctx, String what, int code) {
        Intent i = new Intent(ctx, Actions.class).setAction(ACTION + "." + what).putExtra("what", what);
        return PendingIntent.getBroadcast(ctx, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent openApp(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 40, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static Bitmap rounded(Bitmap src, int size, float radius) {
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        Bitmap scaled = Bitmap.createScaledBitmap(src, size, size, true);
        p.setShader(new BitmapShader(scaled, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        c.drawRoundRect(new RectF(0, 0, size, size), radius, radius, p);
        return out;
    }

    private static String coverKey = null;
    private static Bitmap coverCache;

    /** The current song's cover, rounded. Saved so the widget still has it after the app is closed. */
    private static Bitmap cover(Context ctx, PlaybackService.NowPlaying np) {
        File saved = new File(ctx.getFilesDir(), "widget-cover.png");
        if (np == null) return saved.exists() ? BitmapFactory.decodeFile(saved.getAbsolutePath()) : null;
        String key = np.hasArt ? np.id + "|" + np.artV : "";
        if (key.equals(coverKey)) return coverCache;
        coverKey = key;
        coverCache = null;
        if (np.hasArt && Library.cacheDir != null) {
            File f = Library.coverThumb(np.id, 256, np.artV);
            Bitmap b = f != null ? BitmapFactory.decodeFile(f.getAbsolutePath()) : null;
            if (b != null) coverCache = rounded(b, 192, 28);
        }
        if (coverCache != null) {
            try (FileOutputStream o = new FileOutputStream(saved)) {
                coverCache.compress(Bitmap.CompressFormat.PNG, 100, o);
            } catch (Exception ignored) {}
        } else {
            //noinspection ResultOfMethodCallIgnored
            saved.delete();
        }
        return coverCache;
    }

    /** Redraw every widget from the current song (or the last one saved). */
    static synchronized void update(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] players = m.getAppWidgetIds(new ComponentName(ctx, Player.class));
        int[] lyrics = m.getAppWidgetIds(new ComponentName(ctx, Lyrics.class));
        if (players.length == 0 && lyrics.length == 0) return;

        SharedPreferences p = prefs(ctx);
        PlaybackService.NowPlaying np = PlaybackService.last;
        String title, artist;
        boolean playing;
        if (np != null) {
            title = np.title;
            artist = np.artist;
            playing = np.playing && PlaybackService.instance != null;
            p.edit().putString("title", title).putString("artist", artist).apply();
        } else {
            title = p.getString("title", "");
            artist = p.getString("artist", "");
            playing = false;
        }
        if (title.isEmpty()) {
            title = "Music Player";
            artist = "Tap to pick a song";
        }
        String lyric = PlaybackService.lyric;
        boolean live = p.getBoolean("liveLyrics", false);
        Bitmap art = cover(ctx, np);

        int bg = color(p, "bg", 0xFF14161B);
        int ink = color(p, "ink", 0xFFEEF0F4);
        int accent = color(p, "accent", 0xFFFF5D7A);
        int soft = (ink & 0x00FFFFFF) | 0xA6000000;

        for (int kind = 0; kind < 2; kind++) {
            int[] ids = kind == 0 ? players : lyrics;
            if (ids.length == 0) continue;
            RemoteViews v = new RemoteViews(ctx.getPackageName(), kind == 0 ? R.layout.widget_player : R.layout.widget_lyrics);
            v.setInt(R.id.w_bg, "setColorFilter", bg);
            v.setInt(R.id.w_bg, "setImageAlpha", 240);
            v.setTextViewText(R.id.w_title, title);
            v.setTextColor(R.id.w_title, ink);
            v.setTextColor(R.id.w_artist, soft);
            if (art != null) v.setImageViewBitmap(R.id.w_cover, art);
            else v.setImageViewResource(R.id.w_cover, R.drawable.widget_cover_empty);
            v.setInt(R.id.w_play_bg, "setColorFilter", accent);
            v.setImageViewResource(R.id.w_play, playing ? R.drawable.ic_pause : R.drawable.ic_play);
            v.setInt(R.id.w_prev, "setColorFilter", ink);
            v.setInt(R.id.w_next, "setColorFilter", ink);
            v.setOnClickPendingIntent(R.id.w_prev, action(ctx, "previous", 41));
            v.setOnClickPendingIntent(R.id.w_play_box, action(ctx, "toggle", 42));
            v.setOnClickPendingIntent(R.id.w_next, action(ctx, "next", 43));
            v.setOnClickPendingIntent(R.id.w_info, openApp(ctx));
            if (kind == 0) {
                // Player: the lyric line takes the artist's place while it's being sung.
                v.setTextViewText(R.id.w_artist, !lyric.isEmpty() ? lyric : artist);
            } else {
                v.setTextViewText(R.id.w_artist, artist);
                String line = !lyric.isEmpty() ? lyric : live ? "♪" : "Turn on Live lyrics in the app's Settings to see the words here";
                v.setTextViewText(R.id.w_lyric, line);
                v.setTextColor(R.id.w_lyric, lyric.isEmpty() ? soft : ink);
                v.setTextViewTextSize(R.id.w_lyric, android.util.TypedValue.COMPLEX_UNIT_SP, lyric.isEmpty() && !live ? 13f : 19f);
                v.setOnClickPendingIntent(R.id.w_lyric, openApp(ctx));
            }
            v.setViewVisibility(R.id.w_artist, (kind == 0 ? (lyric.isEmpty() ? artist : lyric) : artist).isEmpty() ? View.GONE : View.VISIBLE);
            m.updateAppWidget(ids, v);
        }
    }
}
