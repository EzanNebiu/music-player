package com.ezan.musicplayer;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** The Android side of the app: the phone's music library, files, covers, downloads and the playback notification. */
@CapacitorPlugin(
    name = "Music",
    permissions = {
        @Permission(alias = "audio", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }),
    }
)
public class MusicPlugin extends Plugin {
    private static MusicPlugin instance;
    private final ExecutorService work = Executors.newFixedThreadPool(2);
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<IntentSenderRequest> trashLauncher;
    private PluginCall trashCall;
    private List<String> trashPaths;
    private boolean ytReady;
    private boolean ytUpdated;

    @Override
    public void load() {
        instance = this;
        Library.filesDir = getContext().getFilesDir();
        Library.cacheDir = getContext().getCacheDir();
        trashLauncher = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), this::onTrashResult);
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        super.handleOnDestroy();
    }

    /** Whether the app's page is running (widget buttons can go straight to it). */
    static boolean alive() {
        return instance != null;
    }

    /** A widget button pressed while the app was closed: done by the page once it has started. */
    static volatile String pendingAction;

    @PluginMethod
    public void takeAction(PluginCall call) {
        String a = pendingAction;
        pendingAction = null;
        call.resolve(new JSObject().put("action", a));
    }

    /* ---------------- events to the page ---------------- */

    static void emitMedia(String action, String reason) {
        MusicPlugin p = instance;
        if (p == null) return;
        JSObject o = new JSObject();
        o.put("action", action);
        if (reason != null) o.put("reason", reason);
        p.notifyListeners("media", o);
    }

    static void emitSeek(double seconds) {
        MusicPlugin p = instance;
        if (p == null) return;
        JSObject o = new JSObject();
        o.put("action", "seek");
        o.put("position", seconds);
        p.notifyListeners("media", o);
    }

    /* ---------------- permission ---------------- */

    private String audioAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "audio" : "storage";
    }

    @PluginMethod
    public void ensurePermission(PluginCall call) {
        if (getPermissionState(audioAlias()) == PermissionState.GRANTED) {
            call.resolve(new JSObject().put("granted", true));
            return;
        }
        requestPermissionForAlias(audioAlias(), call, "permissionDone");
    }

    @PermissionCallback
    private void permissionDone(PluginCall call) {
        call.resolve(new JSObject().put("granted", getPermissionState(audioAlias()) == PermissionState.GRANTED));
    }

    /* ---------------- library ---------------- */

    private static final String[] COLUMNS = {
        MediaStore.Audio.Media._ID,
        MediaStore.Audio.Media.DATA,
        MediaStore.Audio.Media.TITLE,
        MediaStore.Audio.Media.ARTIST,
        MediaStore.Audio.Media.ALBUM,
        MediaStore.Audio.Media.DURATION,
        MediaStore.Audio.Media.DATE_ADDED,
        MediaStore.Audio.Media.DATE_MODIFIED,
        MediaStore.Audio.Media.SIZE,
    };

    private static String clean(String s, String fallback) {
        if (s == null) return fallback;
        s = s.trim();
        if (s.isEmpty() || "<unknown>".equalsIgnoreCase(s)) return fallback;
        return s;
    }

    /** One song as the app stores it (the same fields as on Windows). */
    private JSObject row(Cursor c, JSONObject known) {
        String path = c.getString(1);
        if (path == null) return null;
        File f = new File(path);
        String id = Library.trackId(path);
        String name = f.getName().replaceFirst("\\.[^.]+$", "");
        long mtime = c.getLong(7) * 1000L;
        JSObject t = new JSObject();
        t.put("id", id);
        t.put("path", path);
        t.put("title", clean(c.getString(2), name));
        t.put("artist", clean(c.getString(3), "Unknown Artist"));
        String album = clean(c.getString(4), "Unknown Album");
        // Android names untagged albums after the folder ("Download", "Music Player"...).
        String folder = f.getParentFile() != null ? f.getParentFile().getName() : "";
        if (album.equals(folder)) album = "Unknown Album";
        t.put("album", album);
        t.put("duration", c.getLong(5) / 1000.0);
        t.put("addedAt", c.getLong(6) * 1000L);
        t.put("mtime", mtime);
        t.put("size", c.getLong(8));
        t.put("mediaId", c.getLong(0));
        // Reading the cover is the slow part: reuse what we know unless the file changed.
        JSONObject k = known != null ? known.optJSONObject(path) : null;
        boolean hasArt;
        if (k != null && k.optLong("mtime", -1) == mtime) hasArt = k.optBoolean("hasArt", false);
        else hasArt = Library.hasEmbeddedArt(path);
        if (Library.customArt(id).exists()) hasArt = true;
        t.put("hasArt", hasArt);
        Library.paths.put(id, path);
        return t;
    }

    private Cursor query(String selection, String[] args) {
        return getContext().getContentResolver().query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, COLUMNS, selection, args, null);
    }

    @PluginMethod
    public void scan(PluginCall call) {
        JSObject known = call.getObject("known", new JSObject());
        work.execute(() -> {
            JSArray out = new JSArray();
            try (Cursor c = query(MediaStore.Audio.Media.IS_MUSIC + " != 0 OR " + MediaStore.Audio.Media.DATA + " LIKE ?", new String[] { "%/Music Player/%" })) {
                if (c != null) {
                    int total = c.getCount();
                    int done = 0;
                    while (c.moveToNext()) {
                        JSObject t = row(c, known);
                        if (t != null && new File(t.getString("path")).exists()) out.put(t);
                        if (++done % 25 == 0) notifyListeners("scan", new JSObject().put("done", done).put("total", total));
                    }
                }
                JSObject r = new JSObject();
                r.put("tracks", out);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Couldn't read your music: " + e.getMessage());
            }
        });
    }

    /** Tell the file server which id belongs to which file (from the saved library, before a scan). */
    @PluginMethod
    public void register(PluginCall call) {
        JSArray list = call.getArray("tracks", new JSArray());
        for (int i = 0; i < list.length(); i++) {
            JSONObject t = list.optJSONObject(i);
            if (t != null) Library.paths.put(t.optString("id"), t.optString("path"));
        }
        call.resolve();
    }

    private File appFile(String name) {
        // Only plain relative names inside the app's own folder.
        String clean = name.replace('\\', '/').replaceAll("\\.\\.+", "").replaceAll("^/+", "");
        return new File(getContext().getFilesDir(), clean);
    }

    /** File names in one of the app's own folders (e.g. which songs have saved lyrics). */
    @PluginMethod
    public void listDir(PluginCall call) {
        File dir = appFile(call.getString("name", ""));
        work.execute(() -> {
            com.getcapacitor.JSArray out = new com.getcapacitor.JSArray();
            String[] names = dir.list();
            if (names != null) for (String n : names) out.put(n);
            call.resolve(new JSObject().put("names", out));
        });
    }

    @PluginMethod
    public void readText(PluginCall call) {
        File f = appFile(call.getString("name", ""));
        work.execute(() -> {
            try {
                if (!f.exists()) {
                    call.resolve(new JSObject().put("text", (String) null));
                    return;
                }
                call.resolve(new JSObject().put("text", new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)));
            } catch (Exception e) {
                call.resolve(new JSObject().put("text", (String) null));
            }
        });
    }

    @PluginMethod
    public void writeText(PluginCall call) {
        File f = appFile(call.getString("name", ""));
        String text = call.getString("text", "");
        work.execute(() -> {
            try {
                File dir = f.getParentFile();
                if (dir != null) dir.mkdirs();
                File tmp = new File(f.getPath() + ".tmp");
                Files.write(tmp.toPath(), text.getBytes(StandardCharsets.UTF_8));
                if (!tmp.renameTo(f)) {
                    f.delete();
                    tmp.renameTo(f);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    @PluginMethod
    public void removeFile(PluginCall call) {
        appFile(call.getString("name", "")).delete();
        call.resolve();
    }

    private static File musicFolder() {
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), "Music Player");
        dir.mkdirs();
        return dir;
    }

    @PluginMethod
    public void musicFolder(PluginCall call) {
        call.resolve(new JSObject().put("path", musicFolder().getAbsolutePath()));
    }

    /* ---------------- deleting songs (to the phone's trash where available) ---------------- */

    @PluginMethod
    public void trash(PluginCall call) {
        JSArray arr = call.getArray("paths", new JSArray());
        List<String> paths = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) paths.add(arr.optString(i));
        work.execute(() -> {
            ContentResolver cr = getContext().getContentResolver();
            List<Uri> uris = new ArrayList<>();
            List<String> found = new ArrayList<>();
            for (String p : paths) {
                try (Cursor c = cr.query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, new String[] { MediaStore.Audio.Media._ID }, MediaStore.Audio.Media.DATA + " = ?", new String[] { p }, null)) {
                    if (c != null && c.moveToFirst()) {
                        uris.add(ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, c.getLong(0)));
                        found.add(p);
                    }
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !uris.isEmpty()) {
                // Android asks you to confirm, then keeps the songs in its trash for 30 days.
                PendingIntent pi = MediaStore.createTrashRequest(cr, uris, true);
                trashCall = call;
                trashPaths = found;
                getActivity().runOnUiThread(() -> trashLauncher.launch(new IntentSenderRequest.Builder(pi.getIntentSender()).build()));
                return;
            }
            JSArray deleted = new JSArray();
            for (int i = 0; i < uris.size(); i++) {
                try {
                    cr.delete(uris.get(i), null, null);
                    new File(found.get(i)).delete();
                    deleted.put(found.get(i));
                } catch (Exception ignored) {}
            }
            for (String p : paths) if (!found.contains(p) && new File(p).delete()) deleted.put(p);
            call.resolve(new JSObject().put("deleted", deleted));
        });
    }

    private void onTrashResult(ActivityResult result) {
        PluginCall call = trashCall;
        List<String> paths = trashPaths;
        trashCall = null;
        trashPaths = null;
        if (call == null) return;
        JSArray deleted = new JSArray();
        if (result.getResultCode() == Activity.RESULT_OK && paths != null) for (String p : paths) deleted.put(p);
        call.resolve(new JSObject().put("deleted", deleted).put("cancelled", result.getResultCode() != Activity.RESULT_OK));
    }

    /* ---------------- pictures: song covers and backgrounds ---------------- */

    @PluginMethod
    public void pickImage(PluginCall call) {
        Intent intent = new ActivityResultContracts.PickVisualMedia().createIntent(
            getContext(),
            new PickVisualMediaRequest.Builder().setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE).build()
        );
        startActivityForResult(call, intent, "imagePicked");
    }

    @ActivityCallback
    private void imagePicked(PluginCall call, ActivityResult result) {
        Uri uri = result.getData() != null ? result.getData().getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject().put("name", (String) null));
            return;
        }
        String dest = call.getString("dest", "bg");
        JSArray ids = call.getArray("ids", new JSArray());
        work.execute(() -> {
            try {
                byte[] data;
                try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
                    data = readAll(in);
                }
                if ("art".equals(dest)) {
                    for (int i = 0; i < ids.length(); i++) {
                        String id = ids.optString(i);
                        File f = Library.customArt(id);
                        f.getParentFile().mkdirs();
                        Files.write(f.toPath(), data);
                        Library.dropThumbs(id);
                    }
                    call.resolve(new JSObject().put("name", "art"));
                    return;
                }
                String type = getContext().getContentResolver().getType(uri);
                String ext = type != null && type.contains("png") ? ".png" : type != null && type.contains("webp") ? ".webp" : ".jpg";
                String name = md5(data).substring(0, 16) + ext;
                File dir = new File(getContext().getFilesDir(), "backgrounds");
                dir.mkdirs();
                Files.write(new File(dir, name).toPath(), data);
                // Keep only the newest few backgrounds.
                File[] all = dir.listFiles();
                if (all != null && all.length > 6) {
                    Arrays.sort(all, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
                    for (int i = 6; i < all.length; i++) if (!all[i].getName().equals(name)) all[i].delete();
                }
                call.resolve(new JSObject().put("name", name));
            } catch (Exception e) {
                call.reject("Couldn't use that picture: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void listBackgrounds(PluginCall call) {
        File[] all = new File(getContext().getFilesDir(), "backgrounds").listFiles();
        JSArray out = new JSArray();
        if (all != null) {
            Arrays.sort(all, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
            for (File f : all) out.put(f.getName());
        }
        call.resolve(new JSObject().put("names", out));
    }

    @PluginMethod
    public void resetCover(PluginCall call) {
        JSArray ids = call.getArray("ids", new JSArray());
        work.execute(() -> {
            JSObject has = new JSObject();
            for (int i = 0; i < ids.length(); i++) {
                String id = ids.optString(i);
                Library.customArt(id).delete();
                Library.dropThumbs(id);
                has.put(id, Library.hasEmbeddedArt(Library.paths.get(id)));
            }
            call.resolve(new JSObject().put("hasArt", has));
        });
    }

    /** Color behind the status bar and the gesture bar (follows the app's theme). */
    @PluginMethod
    public void setWindowColor(PluginCall call) {
        String c = call.getString("color", "#0e0f13");
        String accent = call.getString("accent");
        String ink = call.getString("ink");
        if (accent != null && ink != null) Widgets.setColors(getContext(), call.getString("panel", c), ink, accent);
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().getWindow().getDecorView().setBackgroundColor(android.graphics.Color.parseColor(c));
            } catch (Exception ignored) {}
        });
        call.resolve();
    }

    /* ---------------- playback notification ---------------- */

    @PluginMethod
    public void nowPlaying(PluginCall call) {
        PlaybackService.NowPlaying np = new PlaybackService.NowPlaying();
        np.id = call.getString("id", "");
        np.title = call.getString("title", "");
        np.artist = call.getString("artist", "");
        np.album = call.getString("album", "");
        np.artV = call.getString("artV", "");
        np.hasArt = Boolean.TRUE.equals(call.getBoolean("hasArt", false));
        np.playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        np.position = call.getDouble("position", 0.0);
        np.duration = call.getDouble("duration", 0.0);
        PlaybackService.update(getContext(), np);
        call.resolve();
    }

    /* ---------------- updates ---------------- */

    @PluginMethod
    public void appVersion(PluginCall call) {
        try {
            String v = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName;
            call.resolve(new JSObject().put("version", v));
        } catch (Exception e) {
            call.resolve(new JSObject().put("version", "0.0.0"));
        }
    }

    /** Download the new APK from the app's GitHub releases, then show Android's install screen for it. */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", "");
        long size = call.getLong("size", 0L);
        if (!url.startsWith("https://github.com/EzanNebiu/music-player-releases/releases/download/") || !url.endsWith(".apk") || url.contains("?") || url.contains("..")) {
            call.resolve(new JSObject().put("ok", false).put("error", "Unexpected download address"));
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            // One-time permission: "Allow from this source".
            Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, android.net.Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve(new JSObject().put("ok", false).put("error", "Allow \"Install unknown apps\" for Music Player, then tap Update again"));
            return;
        }
        downloads.execute(() -> {
            File dir = new File(getContext().getCacheDir(), "update");
            File apk = new File(dir, "update.apk");
            try {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(20000);
                c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new Exception("Download failed (" + c.getResponseCode() + ")");
                long total = c.getContentLengthLong() > 0 ? c.getContentLengthLong() : size;
                long got = 0, lastSent = 0;
                try (java.io.InputStream in = c.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(apk)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        got += n;
                        long now = System.currentTimeMillis();
                        if (total > 0 && now - lastSent > 200) {
                            lastSent = now;
                            notifyListeners("update", new JSObject().put("percent", Math.min(100.0, got * 100.0 / total)));
                        }
                    }
                }
                if (size > 0 && got != size) throw new Exception("The download was incomplete");
                notifyListeners("update", new JSObject().put("percent", 100));
                android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent install = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(install);
                call.resolve(new JSObject().put("ok", true));
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                apk.delete();
                call.resolve(new JSObject().put("ok", false).put("error", String.valueOf(e.getMessage())));
            }
        });
    }

    @PluginMethod
    public void lyricLine(PluginCall call) {
        boolean live = Boolean.TRUE.equals(call.getBoolean("live", false));
        Widgets.prefs(getContext()).edit().putBoolean("liveLyrics", live).apply();
        PlaybackService.setLyric(getContext(), live ? call.getString("text", "") : "");
        call.resolve();
    }

    /** Let the app show over the lock screen (only while Now Playing / lyrics are open, if the setting is on). */
    @PluginMethod
    public void showOnLock(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 27) getActivity().setShowWhenLocked(on);
            else if (on) getActivity().getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
            else getActivity().getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        });
        call.resolve();
    }

    @PluginMethod
    public void stopPlayback(PluginCall call) {
        PlaybackService.stop();
        call.resolve();
    }

    /* ---------------- downloads (yt-dlp + ffmpeg, bundled) ---------------- */

    private void progress(String id, String stage, double percent, String message) {
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("stage", stage);
        o.put("percent", percent);
        o.put("message", message);
        notifyListeners("download", o);
    }

    interface Status {
        void say(String message);
    }

    /** yt-dlp + ffmpeg unpacked and (once per run) updated. */
    private synchronized void ensureYt(Status status) throws Exception {
        if (!ytReady) {
            status.say("Getting the downloader ready...");
            YoutubeDL.getInstance().init(getContext());
            FFmpeg.getInstance().init(getContext());
            ytReady = true;
        }
        if (!ytUpdated) {
            // Sites change often; the newest yt-dlp keeps downloads working.
            status.say("Checking for downloader updates...");
            try {
                YoutubeDL.getInstance().updateYoutubeDL(getContext(), YoutubeDL.UpdateChannel._STABLE.INSTANCE);
            } catch (Exception ignored) {}
            ytUpdated = true;
        }
    }

    /** The songs in an online playlist (title + links only, nothing is downloaded). */
    @PluginMethod
    public void listPlaylist(PluginCall call) {
        String url = call.getString("url", "");
        work.execute(() -> {
            try {
                ensureYt((m) -> {});
                YoutubeDLRequest req = new YoutubeDLRequest(url);
                req.addOption("--flat-playlist");
                req.addOption("-J");
                YoutubeDLResponse res = YoutubeDL.getInstance().execute(req, null, null);
                call.resolve(new JSObject().put("ok", true).put("json", res.getOut()));
            } catch (Throwable e) {
                String msg = e.getMessage() != null ? e.getMessage() : e.toString();
                StringBuilder errs = new StringBuilder();
                for (String l : msg.split("\n")) if (l.contains("ERROR")) errs.append(l.trim()).append('\n');
                call.resolve(new JSObject().put("ok", false).put("error", errs.length() > 0 ? errs.toString().trim() : msg.trim()));
            }
        });
    }

    @PluginMethod
    public void download(PluginCall call) {
        String id = call.getString("id", "");
        String url = call.getString("url", "");
        boolean embed = Boolean.TRUE.equals(call.getBoolean("embed", true));
        call.setKeepAlive(false);
        progress(id, "preparing", 0, "Waiting...");
        downloads.execute(() -> {
            File tmp = new File(getContext().getCacheDir(), "dl/" + Library.safe(id));
            try {
                ensureYt((m) -> progress(id, "preparing", 0, m));
                deleteTree(tmp);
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
                progress(id, "downloading", 0, "Starting download...");
                YoutubeDLResponse res = YoutubeDL.getInstance().execute(req, id, (pct, eta, line) -> {
                    if (line != null && (line.contains("[ExtractAudio]") || line.contains("[Metadata]") || line.contains("[EmbedThumbnail]"))) progress(id, "converting", 100, "Converting to MP3...");
                    else if (pct != null && pct >= 0) progress(id, "downloading", pct, "Downloading audio...");
                    return kotlin.Unit.INSTANCE;
                });
                File mp3 = null;
                File[] made = tmp.listFiles();
                if (made != null) for (File f : made) if (f.getName().toLowerCase(Locale.ROOT).endsWith(".mp3")) mp3 = f;
                if (mp3 == null) throw new Exception(res.getErr() != null && !res.getErr().isEmpty() ? res.getErr() : "Download finished but the file couldn't be found");
                File dest = uniqueName(musicFolder(), mp3.getName());
                copy(mp3, dest);
                deleteTree(tmp);
                progress(id, "converting", 100, "Adding to your library...");
                JSObject track = indexFile(dest.getAbsolutePath());
                if (track == null) throw new Exception("Saved to " + dest.getAbsolutePath() + " but Android didn't add it to the music library");
                progress(id, "done", 100, "Done");
                call.resolve(new JSObject().put("ok", true).put("track", track));
            } catch (Throwable e) {
                deleteTree(tmp);
                String msg = e.getMessage() != null ? e.getMessage() : e.toString();
                StringBuilder errs = new StringBuilder();
                for (String l : msg.split("\n")) if (l.contains("ERROR")) errs.append(l.trim()).append('\n');
                progress(id, "error", 0, "Failed");
                call.resolve(new JSObject().put("ok", false).put("error", errs.length() > 0 ? errs.toString().trim() : msg.trim()));
            }
        });
    }

    /** Ask Android to add a new file to its music library, then return it as a song. */
    private JSObject indexFile(String path) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        MediaScannerConnection.scanFile(getContext(), new String[] { path }, new String[] { "audio/mpeg" }, (p, uri) -> done.countDown());
        done.await(20, TimeUnit.SECONDS);
        try (Cursor c = query(MediaStore.Audio.Media.DATA + " = ?", new String[] { path })) {
            if (c != null && c.moveToFirst()) return row(c, null);
        }
        return null;
    }

    private static File uniqueName(File dir, String name) {
        File f = new File(dir, name);
        String base = name.replaceFirst("\\.[^.]+$", "");
        String ext = name.substring(base.length());
        for (int i = 2; f.exists(); i++) f = new File(dir, base + " (" + i + ")" + ext);
        return f;
    }

    private static void copy(File from, File to) throws Exception {
        try (InputStream in = Files.newInputStream(from.toPath()); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }

    private static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }

    private static byte[] readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    private static String md5(byte[] data) throws Exception {
        byte[] d = MessageDigest.getInstance("MD5").digest(data);
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    @SuppressWarnings("unused")
    private static Set<String> setOf(JSONArray a) {
        Set<String> s = new HashSet<>();
        for (int i = 0; i < a.length(); i++) s.add(a.optString(i));
        return s;
    }
}
