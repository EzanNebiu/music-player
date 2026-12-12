package com.ezan.musicplayer;

import android.content.Context;
import android.media.MediaScannerConnection;
import android.os.Environment;

import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.file.Files;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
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
        if (SPOTIFY.matcher(url.trim()).find()) return spotifyList(url.trim());
        ensure(ctx, (m) -> {});
        return flatList(url);
    }

    private static String flatList(String url) throws Exception {
        YoutubeDLRequest req = new YoutubeDLRequest(url);
        req.addOption("--flat-playlist");
        req.addOption("-J");
        return YoutubeDL.getInstance().execute(req, null, null).getOut();
    }

    /*
     * Spotify (same as electron/main.cjs): its songs can't be downloaded, so a Spotify playlist, album or
     * song is read from its public embed page and each song is looked up on YouTube when it's downloaded.
     * Each song becomes a "spotify-song:" link that downloadMp3 turns into a YouTube video.
     */
    static final Pattern SPOTIFY = Pattern.compile("^(?:https?://(?:open|play)\\.spotify\\.com/(?:intl-[\\w-]+/)?(?:embed/)?|spotify:)(playlist|album|track)[/:]([A-Za-z0-9]+)", Pattern.CASE_INSENSITIVE);
    private static final String SONG = "spotify-song:";

    private static String spotifyList(String url) throws Exception {
        Matcher m = SPOTIFY.matcher(url);
        if (!m.find()) throw new Exception("That isn't a Spotify playlist, album or song link");
        String kind = m.group(1).toLowerCase(Locale.ROOT);
        HttpURLConnection c = (HttpURLConnection) new URL("https://open.spotify.com/embed/" + kind + "/" + m.group(2)).openConnection();
        c.setRequestProperty("User-Agent", "Mozilla/5.0");
        c.setRequestProperty("Accept-Language", "en");
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        int code = c.getResponseCode();
        if (code == 404) throw new Exception("Spotify couldn't find that link (is the playlist public?)");
        if (code != 200) throw new Exception("Spotify answered " + code);
        String html;
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[1 << 15];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            html = out.toString("UTF-8");
        }
        Matcher d = Pattern.compile("<script id=\"__NEXT_DATA__\"[^>]*>([\\s\\S]*?)</script>").matcher(html);
        if (!d.find()) throw new Exception("Couldn't read the Spotify page");
        JSONObject e = new JSONObject(d.group(1)).getJSONObject("props").getJSONObject("pageProps").getJSONObject("state").getJSONObject("data").getJSONObject("entity");
        JSONArray entries = new JSONArray();
        if ("track".equals(kind)) {
            JSONArray artists = e.optJSONArray("artists");
            StringBuilder names = new StringBuilder();
            if (artists != null) for (int i = 0; i < artists.length(); i++) {
                if (names.length() > 0) names.append(", ");
                names.append(artists.getJSONObject(i).optString("name"));
            }
            entries.put(spotifySong(e.optString("uri"), e.optString("name", e.optString("title")), names.toString(), e.optLong("duration")));
        } else {
            JSONArray list = e.optJSONArray("trackList");
            if (list != null) for (int i = 0; i < list.length(); i++) {
                JSONObject t = list.optJSONObject(i);
                if (t == null || t.optString("title").isEmpty() || !t.optBoolean("isPlayable", true)) continue;
                entries.put(spotifySong(t.optString("uri"), t.optString("title"), t.optString("subtitle"), t.optLong("duration")));
            }
        }
        return new JSONObject()
            .put("id", e.optString("uri", m.group(2)))
            .put("title", e.optString("name", e.optString("title", "Spotify")))
            .put("extractor", "spotify")
            .put("entries", entries)
            .toString();
    }

    private static JSONObject spotifySong(String uri, String title, String artists, long durationMs) throws Exception {
        String first = artists.split(",\\s*")[0].trim();
        String q = (first.isEmpty() ? "" : first + " - ") + title;
        JSONObject info = new JSONObject().put("q", q).put("d", Math.round(durationMs / 1000.0)).put("title", title).put("artist", artists);
        return new JSONObject()
            .put("id", uri.isEmpty() ? q : uri)
            .put("url", SONG + URLEncoder.encode(info.toString(), "UTF-8").replace("+", "%20"))
            .put("title", q)
            .put("artist", artists)
            .put("track", title)
            .put("duration", info.getLong("d"))
            .put("ie_key", "Spotify");
    }

    /** The YouTube video for a Spotify song: the first top result whose length matches, else the closest. */
    private static String findOnYouTube(JSONObject info) throws Exception {
        JSONArray vids = new JSONObject(flatList("ytsearch6:" + info.getString("q") + " audio")).optJSONArray("entries");
        if (vids == null || vids.length() == 0) throw new Exception("Couldn't find \"" + info.getString("q") + "\" on YouTube");
        long want = info.optLong("d");
        JSONObject pick = null, closest = null;
        long best = Long.MAX_VALUE;
        for (int i = 0; i < vids.length(); i++) {
            JSONObject v = vids.optJSONObject(i);
            if (v == null || v.optString("id").isEmpty()) continue;
            if (want <= 0) { pick = v; break; }
            long off = v.has("duration") && !v.isNull("duration") ? Math.abs(Math.round(v.optDouble("duration")) - want) : 9999;
            if (off <= Math.max(7, want * 0.05)) { pick = v; break; }
            if (off < best) { best = off; closest = v; }
        }
        if (pick == null) pick = closest;
        if (pick == null) throw new Exception("Couldn't find \"" + info.getString("q") + "\" on YouTube");
        return "https://www.youtube.com/watch?v=" + pick.getString("id");
    }

    /** ffmpeg options (yt-dlp splits them like a shell) that tag the MP3 with Spotify's title and artists. */
    private static String spotifyTags(JSONObject song) {
        String tags = "-metadata title=" + shq(song.optString("title"));
        if (!song.optString("artist").isEmpty()) tags += " -metadata artist=" + shq(song.optString("artist"));
        return tags;
    }

    private static String shq(String s) {
        return "'" + s.replace("'", "'\\''") + "'";
    }

    /** Download one song as MP3 into Music/Music Player and add it to Android's music library. */
    static File downloadMp3(Context ctx, String id, String url, boolean embed, Progress p) throws Exception {
        File tmp = new File(ctx.getCacheDir(), "dl/" + Library.safe(id));
        try {
            ensure(ctx, (m) -> p.on("preparing", 0, m));
            deleteTree(tmp);
            //noinspection ResultOfMethodCallIgnored
            tmp.mkdirs();
            // A Spotify song: download it from YouTube, named and tagged with Spotify's title and artists.
            JSONObject song = null;
            if (url.startsWith(SONG)) {
                song = new JSONObject(URLDecoder.decode(url.substring(SONG.length()), "UTF-8"));
                p.on("downloading", 0, "Finding the song on YouTube...");
                url = findOnYouTube(song);
            }
            String name = "%(title)s";
            if (song != null) {
                String artist = song.optString("artist").split(",\\s*")[0].trim();
                name = ((artist.isEmpty() ? "" : artist + " - ") + song.optString("title"))
                    .replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]", "_").replaceAll("[. ]+$", "").replace("%", "%%");
                if (name.length() > 150) name = name.substring(0, 150);
            }
            // Android only lets apps put audio files in the Music folder, so yt-dlp works in a private
            // folder and the finished MP3 is moved over afterwards.
            YoutubeDLRequest req = new YoutubeDLRequest(url);
            req.addOption("-x");
            req.addOption("--audio-format", "mp3");
            req.addOption("--audio-quality", "0");
            req.addOption("--no-playlist");
            req.addOption("--no-mtime");
            req.addOption("-o", new File(tmp, name + ".%(ext)s").getAbsolutePath());
            if (embed) req.addOption("--embed-thumbnail");
            if (embed || song != null) req.addOption("--add-metadata");
            if (song != null) req.addOption("--postprocessor-args", "Metadata+ffmpeg_o:" + spotifyTags(song));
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
