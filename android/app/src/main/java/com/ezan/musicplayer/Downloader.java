package com.ezan.musicplayer;

import android.content.Context;
import android.media.MediaScannerConnection;
import android.os.Environment;

import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * yt-dlp downloads, shared by the app (Downloads page, synced playlists while it's open) and the
 * background playlist check (SyncWorker) that runs while the app is closed.
 */
final class Downloader {
    private Downloader() {}

    interface Status {
        void say(String message);
    }

    interface Progress {
        void on(String stage, double percent, String message);
    }

    private static boolean ready;
    private static boolean updated;

    /** yt-dlp + ffmpeg unpacked and (once per run) updated. */
    static synchronized void ensure(Context ctx, Status status) throws Exception {
        if (!ready) {
            status.say("Getting the downloader ready...");
            YoutubeDL.getInstance().init(ctx);
            FFmpeg.getInstance().init(ctx);
            ready = true;
        }
        if (!updated) {
            // Sites change often; the newest yt-dlp keeps downloads working.
            status.say("Checking for downloader updates...");
            try {
                YoutubeDL.getInstance().updateYoutubeDL(ctx, YoutubeDL.UpdateChannel._STABLE.INSTANCE);
            } catch (Exception ignored) {}
            updated = true;
        }
    }

    static File musicFolder() {
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), "Music Player");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    /** The songs in an online playlist: yt-dlp's --flat-playlist JSON (titles and links only). */
    static String listPlaylist(Context ctx, String url) throws Exception {
        ensure(ctx, (m) -> {});
        YoutubeDLRequest req = new YoutubeDLRequest(url);
        req.addOption("--flat-playlist");
        req.addOption("-J");
        return YoutubeDL.getInstance().execute(req, null, null).getOut();
    }

    /** Download one song as MP3 into Music/Music Player and add it to Android's music library. */
    static File downloadMp3(Context ctx, String id, String url, boolean embed, Progress p) throws Exception {
        File tmp = new File(ctx.getCacheDir(), "dl/" + Library.safe(id));
        try {
            ensure(ctx, (m) -> p.on("preparing", 0, m));
            deleteTree(tmp);
            //noinspection ResultOfMethodCallIgnored
            tmp.mkdirs();
            // Android only lets apps put audio files in the Music folder, so yt-dlp works in a private
            // folder and the finished MP3 is moved over afterwards.
            YoutubeDLRequest req = new YoutubeDLRequest(url);
            req.addOption("-x");
            req.addOption("--audio-format", "mp3");
            req.addOption("--audio-quality", "0");
            req.addOption("--no-playlist");
            req.addOption("--no-mtime");
            req.addOption("-o", new File(tmp, "%(title)s.%(ext)s").getAbsolutePath());
            if (embed) {
                req.addOption("--embed-thumbnail");
                req.addOption("--add-metadata");
            }
            p.on("downloading", 0, "Starting download...");
            YoutubeDLResponse res = YoutubeDL.getInstance().execute(req, id, (pct, eta, line) -> {
                if (line != null && (line.contains("[ExtractAudio]") || line.contains("[Metadata]") || line.contains("[EmbedThumbnail]"))) p.on("converting", 100, "Converting to MP3...");
                else if (pct != null && pct >= 0) p.on("downloading", pct, "Downloading audio...");
                return kotlin.Unit.INSTANCE;
            });
            File mp3 = null;
            File[] made = tmp.listFiles();
            if (made != null) for (File f : made) if (f.getName().toLowerCase(Locale.ROOT).endsWith(".mp3")) mp3 = f;
            if (mp3 == null) throw new Exception(res.getErr() != null && !res.getErr().isEmpty() ? res.getErr() : "Download finished but the file couldn't be found");
            File dest = uniqueName(musicFolder(), mp3.getName());
            copy(mp3, dest);
            p.on("converting", 100, "Adding to your library...");
            scan(ctx, dest.getAbsolutePath());
            return dest;
        } finally {
            deleteTree(tmp);
        }
    }

    /** Ask Android to add a new file to its music library (waits up to 20 s). */
    static void scan(Context ctx, String path) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        MediaScannerConnection.scanFile(ctx, new String[] { path }, new String[] { "audio/mpeg" }, (pp, uri) -> done.countDown());
        done.await(20, TimeUnit.SECONDS);
    }

    /** yt-dlp's error lines, or the whole message. */
    static String errorText(Throwable e) {
        String msg = e.getMessage() != null ? e.getMessage() : e.toString();
        StringBuilder errs = new StringBuilder();
        for (String l : msg.split("\n")) if (l.contains("ERROR")) errs.append(l.trim()).append('\n');
        return errs.length() > 0 ? errs.toString().trim() : msg.trim();
    }

    static File uniqueName(File dir, String name) {
        File f = new File(dir, name);
        String base = name.replaceFirst("\\.[^.]+$", "");
        String ext = name.substring(base.length());
        for (int i = 2; f.exists(); i++) f = new File(dir, base + " (" + i + ")" + ext);
        return f;
    }

    static void copy(File from, File to) throws Exception {
        try (InputStream in = Files.newInputStream(from.toPath()); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }

    static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
