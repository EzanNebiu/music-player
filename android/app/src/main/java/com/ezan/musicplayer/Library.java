package com.ezan.musicplayer;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.concurrent.ConcurrentHashMap;

/** Song id -> file path, plus cover pictures (embedded or picked by you) at the size they're shown. */
public final class Library {
    private Library() {}

    static final ConcurrentHashMap<String, String> paths = new ConcurrentHashMap<>();
    static File filesDir;
    static File cacheDir;
    private static final int[] SIZES = { 64, 128, 256, 640, 1280 };

    /** Same id scheme as the Windows app (md5 of the path). */
    static String trackId(String path) {
        try {
            byte[] d = MessageDigest.getInstance("MD5").digest(path.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(path.hashCode());
        }
    }

    static String safe(String s) {
        return s.replaceAll("[^A-Za-z0-9._-]", "");
    }

    static File customArt(String id) {
        return new File(filesDir, "art/" + safe(id) + ".img");
    }

    static byte[] embeddedArt(String path) {
        if (path == null) return null;
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(path);
            return r.getEmbeddedPicture();
        } catch (Exception e) {
            return null;
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {}
        }
    }

    static boolean hasEmbeddedArt(String path) {
        byte[] b = embeddedArt(path);
        return b != null && b.length > 0;
    }

    static byte[] coverBytes(String id) {
        try {
            File c = customArt(id);
            if (c.exists()) return Files.readAllBytes(c.toPath());
        } catch (Exception ignored) {}
        return embeddedArt(paths.get(id));
    }

    /** Forget resized copies of a song's cover (after it changed). */
    static void dropThumbs(String id) {
        File[] all = new File(cacheDir, "thumbs").listFiles();
        if (all == null) return;
        String prefix = safe(id) + "_";
        for (File f : all) if (f.getName().startsWith(prefix)) f.delete();
    }

    static int snap(int wanted) {
        for (int s : SIZES) if (s >= wanted) return s;
        return SIZES[SIZES.length - 1];
    }

    /** A JPEG of the song's cover about `wanted` px wide (cached), or null if it has none. */
    static synchronized File coverThumb(String id, int wanted, String v) {
        int size = snap(wanted);
        File dir = new File(cacheDir, "thumbs");
        File out = new File(dir, safe(id) + "_" + size + "_" + safe(v == null ? "" : v) + ".jpg");
        if (out.exists() && out.length() > 0) return out;
        byte[] src = coverBytes(id);
        if (src == null || src.length == 0) return null;
        return resize(src, size, dir, out);
    }

    /** A resized copy of a picture file (backgrounds). */
    static synchronized File imageThumb(File file, int wanted) {
        int size = snap(wanted);
        File dir = new File(cacheDir, "thumbs");
        File out = new File(dir, "bg_" + safe(file.getName()) + "_" + size + ".jpg");
        if (out.exists() && out.length() > 0 && out.lastModified() >= file.lastModified()) return out;
        try {
            return resize(Files.readAllBytes(file.toPath()), size, dir, out);
        } catch (Exception e) {
            return null;
        }
    }

    private static File resize(byte[] src, int size, File dir, File out) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(src, 0, src.length, o);
            if (o.outWidth <= 0 || o.outHeight <= 0) return null;
            int sample = 1;
            while (Math.min(o.outWidth, o.outHeight) / (sample * 2) >= size) sample *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options();
            o2.inSampleSize = sample;
            Bitmap b = BitmapFactory.decodeByteArray(src, 0, src.length, o2);
            if (b == null) return null;
            float scale = Math.min(1f, (float) size / Math.min(b.getWidth(), b.getHeight()));
            if (scale < 1f) {
                Bitmap s = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * scale)), Math.max(1, Math.round(b.getHeight() * scale)), true);
                if (s != b) b.recycle();
                b = s;
            }
            dir.mkdirs();
            File tmp = new File(dir, out.getName() + ".tmp");
            try (FileOutputStream fo = new FileOutputStream(tmp)) {
                b.compress(Bitmap.CompressFormat.JPEG, 85, fo);
            }
            b.recycle();
            tmp.renameTo(out);
            return out;
        } catch (Exception e) {
            return null;
        }
    }
}
