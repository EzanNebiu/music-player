package com.ezan.musicplayer;

import android.content.Context;
import android.content.pm.ServiceInfo;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ForegroundInfo;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Synced playlists while the app is closed: every few hours (with internet), look for new songs in each
 * synced playlist, download them and add them to the playlist in the app. Same rules as the app's own
 * check (src/lib/playlistSync.ts): songs already in the library are matched by title, songs you deleted
 * aren't downloaded again, unavailable songs are skipped after 3 tries.
 * When the app is open it does this itself, so the background check stays out of its way.
 */
public class SyncWorker extends Worker {
    static final String NAME = "playlist-sync";
    private static final int MAX_TRIES = 3;
    private static final int FG_ID = 31;

    public SyncWorker(@NonNull Context ctx, @NonNull WorkerParameters params) {
        super(ctx, params);
    }

    /** Check every `hours` hours while there are synced playlists; 0 = stop. */
    static void schedule(Context ctx, int hours) {
        WorkManager wm = WorkManager.getInstance(ctx);
        if (hours < 0) {
            // Testing aid: one check in -hours seconds (lets you close the app first).
            wm.enqueue(new androidx.work.OneTimeWorkRequest.Builder(SyncWorker.class).setInitialDelay(-hours, TimeUnit.SECONDS).build());
            return;
        }
        if (hours <= 0) {
            wm.cancelUniqueWork(NAME);
            return;
        }
        Constraints c = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(SyncWorker.class, hours, TimeUnit.HOURS).setConstraints(c).build();
        wm.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.UPDATE, req);
    }

    private File file(String name) {
        return new File(getApplicationContext().getFilesDir(), name);
    }

    private String read(String name) {
        try {
            File f = file(name);
            return f.exists() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : null;
        } catch (Exception e) {
            return null;
        }
    }

    private void write(String name, String text) {
        try {
            File f = file(name);
            File tmp = new File(f.getPath() + ".tmp");
            Files.write(tmp.toPath(), text.getBytes(StandardCharsets.UTF_8));
            //noinspection ResultOfMethodCallIgnored
            tmp.renameTo(f);
        } catch (Exception ignored) {}
    }

    static String norm(String s) {
        String n = Normalizer.normalize(s.toLowerCase(Locale.ROOT), Normalizer.Form.NFKD).replaceAll("\\p{M}+", "");
        return n.replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    private void progress(String head, String text, int pct, boolean indeterminate) {
        Context ctx = getApplicationContext();
        ForegroundInfo info = Build.VERSION.SDK_INT >= 29
            ? new ForegroundInfo(FG_ID, DownloadService.progressNote(ctx, head, text, pct, indeterminate), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            : new ForegroundInfo(FG_ID, DownloadService.progressNote(ctx, head, text, pct, indeterminate));
        try {
            setForegroundAsync(info).get(5, TimeUnit.SECONDS);
        } catch (Exception ignored) {}
    }

    @NonNull
    @Override
    public Result doWork() {
        if (MusicPlugin.alive()) return Result.success(); // the app is open and checks by itself
        Context ctx = getApplicationContext();
        try {
            String syncedText = read("synced.json");
            if (syncedText == null) return Result.success();
            JSONArray synced = new JSONArray(syncedText);
            if (synced.length() == 0) return Result.success();
            JSONArray playlists = new JSONArray(read("playlists.json") != null ? read("playlists.json") : "[]");
            JSONObject library = new JSONObject(read("library.json") != null ? read("library.json") : "{}");
            Map<String, String> byTitle = new HashMap<>();
            Map<String, String> byArtistTitle = new HashMap<>();
            JSONArray tracks = library.optJSONArray("tracks");
            if (tracks != null) for (int i = 0; i < tracks.length(); i++) {
                JSONObject t = tracks.optJSONObject(i);
                if (t == null) continue;
                byTitle.put(norm(t.optString("title")), t.optString("id"));
                byArtistTitle.put(norm(t.optString("artist")) + "|" + norm(t.optString("title")), t.optString("id"));
            }

            for (int s = 0; s < synced.length(); s++) {
                if (MusicPlugin.alive() || isStopped()) break;
                JSONObject sp = synced.getJSONObject(s);
                String name = sp.optString("name", "Playlist");
                JSONObject done = sp.optJSONObject("done") != null ? sp.getJSONObject("done") : new JSONObject();
                JSONObject fails = sp.optJSONObject("fails") != null ? sp.getJSONObject("fails") : new JSONObject();
                JSONObject list;
                try {
                    list = new JSONObject(Downloader.listPlaylist(ctx, sp.getString("url")));
                } catch (Exception e) {
                    android.util.Log.w("SyncWorker", "couldn't read " + sp.optString("url"), e);
                    sp.put("lastError", Downloader.errorText(e));
                    continue;
                }
                JSONArray entries = list.optJSONArray("entries");
                List<String[]> todo = new ArrayList<>(); // key, url, title
                List<String> have = new ArrayList<>();
                int total = 0;
                if (entries != null) for (int i = 0; i < entries.length(); i++) {
                    JSONObject e = entries.optJSONObject(i);
                    if (e == null || "playlist".equals(e.optString("_type"))) continue;
                    String title = e.optString("title", "");
                    if (title.matches("(?i)^\\[(private|deleted) video]$")) continue;
                    String link = e.optString("url", e.optString("webpage_url", ""));
                    String vid = e.optString("id", "");
                    if (!link.startsWith("http") && !link.startsWith("spotify-song:")) {
                        String ie = e.optString("ie_key", "");
                        if (!vid.isEmpty() && (ie.isEmpty() || ie.toLowerCase(Locale.ROOT).contains("youtube"))) link = "https://www.youtube.com/watch?v=" + vid;
                        else continue;
                    }
                    total++;
                    String key = vid.isEmpty() ? link : vid;
                    if (done.has(key)) {
                        if (!done.optString(key).isEmpty()) have.add(done.optString(key));
                        continue;
                    }
                    String match = title.isEmpty() ? null : byTitle.get(norm(title));
                    // Spotify songs: also match a song you have by its artist + title.
                    String track = e.optString("track", "");
                    if (match == null && !track.isEmpty()) {
                        String artists = e.optString("artist", "");
                        match = byArtistTitle.get(norm(artists) + "|" + norm(track));
                        if (match == null) match = byArtistTitle.get(norm(artists.split(",\\s*")[0]) + "|" + norm(track));
                    }
                    if (match != null) {
                        done.put(key, match);
                        have.add(match);
                    } else if (fails.optInt(key, 0) < MAX_TRIES) todo.add(new String[] { key, link, title });
                }
                sp.put("done", done);
                sp.put("total", total);
                sp.remove("lastError");
                JSONObject pl = findPlaylist(playlists, sp.optString("playlistId"));
                if (pl != null) addTo(pl, have);
                write("synced.json", synced.toString());
                write("playlists.json", playlists.toString());

                if (!todo.isEmpty()) {
                    DownloadService.note(ctx, "New songs in " + name, todo.size() == 1 ? "Downloading \"" + todo.get(0)[2] + "\"" : "Downloading " + todo.size() + " new songs");
                    int got = 0;
                    for (int i = 0; i < todo.size(); i++) {
                        if (MusicPlugin.alive() || isStopped()) break;
                        String[] t = todo.get(i);
                        final String head = todo.size() > 1 ? "Downloading " + (i + 1) + " of " + todo.size() : "Downloading";
                        final String label = t[2].isEmpty() ? name : t[2];
                        progress(head, label, 0, true);
                        try {
                            File f = Downloader.downloadMp3(ctx, "bg-" + System.currentTimeMillis(), t[1], true, (stage, pct, msg) -> {
                                if ("downloading".equals(stage) && pct > 0) progress(head, label, (int) pct, false);
                            });
                            String id = Library.trackId(f.getAbsolutePath());
                            done.put(t[0], id);
                            if (pl != null) addTo(pl, java.util.Collections.singletonList(id));
                            got++;
                        } catch (Throwable e) {
                            android.util.Log.w("SyncWorker", "download failed: " + t[1], e);
                            int n = fails.optInt(t[0], 0) + 1;
                            fails.put(t[0], n);
                            if (n >= MAX_TRIES) done.put(t[0], "");
                        }
                        sp.put("done", done);
                        sp.put("fails", fails);
                        write("synced.json", synced.toString());
                        write("playlists.json", playlists.toString());
                    }
                    if (got > 0) DownloadService.note(ctx, name, got == 1 ? "1 new song downloaded" : got + " new songs downloaded");
                }
                sp.put("lastChecked", System.currentTimeMillis());
                write("synced.json", synced.toString());
            }
            return Result.success();
        } catch (Exception e) {
            android.util.Log.w("SyncWorker", "playlist check failed", e);
            return Result.retry();
        }
    }

    private static JSONObject findPlaylist(JSONArray playlists, String id) {
        for (int i = 0; i < playlists.length(); i++) {
            JSONObject p = playlists.optJSONObject(i);
            if (p != null && id.equals(p.optString("id"))) return p;
        }
        return null;
    }

    private static void addTo(JSONObject playlist, List<String> ids) throws Exception {
        JSONArray list = playlist.optJSONArray("trackIds");
        if (list == null) {
            list = new JSONArray();
            playlist.put("trackIds", list);
        }
        java.util.Set<String> have = new java.util.HashSet<>();
        for (int i = 0; i < list.length(); i++) have.add(list.optString(i));
        boolean changed = false;
        for (String id : ids) if (!id.isEmpty() && have.add(id)) {
            list.put(id);
            changed = true;
        }
        if (changed) playlist.put("updatedAt", System.currentTimeMillis());
    }
}
