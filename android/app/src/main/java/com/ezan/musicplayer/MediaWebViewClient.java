package com.ezan.musicplayer;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Serves songs and pictures to the page at https://localhost/mp/... (the Android twin of the
 * Windows app's mp:// protocol): /mp/track/<id> with seeking (Range), /mp/art/<id>?s=<px>, /mp/bg/<name>?s=<px>.
 */
public class MediaWebViewClient extends BridgeWebViewClient {
    public MediaWebViewClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        String p = u.getPath();
        if ("localhost".equals(u.getHost()) && p != null && p.startsWith("/mp/")) {
            try {
                return handle(u, p, request.getRequestHeaders());
            } catch (Exception e) {
                return status(500, "Error");
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    private static WebResourceResponse handle(Uri u, String p, Map<String, String> headers) throws IOException {
        String[] parts = p.split("/");
        if (parts.length < 4) return status(404, "Not Found");
        String kind = parts[2];
        String name = Uri.decode(parts[3]);
        int size = 256;
        try {
            String s = u.getQueryParameter("s");
            if (s != null) size = Integer.parseInt(s);
        } catch (NumberFormatException ignored) {}

        if ("track".equals(kind)) {
            String path = Library.paths.get(name);
            if (path == null) return status(404, "Not Found");
            return file(new File(path), headers);
        }
        if ("art".equals(kind)) {
            File f = Library.coverThumb(name, size, u.getQueryParameter("v"));
            if (f == null) return status(404, "Not Found");
            return picture(f);
        }
        if ("bg".equals(kind)) {
            File src = new File(Library.filesDir, "backgrounds/" + Library.safe(name));
            if (!src.exists()) return status(404, "Not Found");
            File f = Library.imageThumb(src, size);
            return picture(f != null ? f : src);
        }
        return status(404, "Not Found");
    }

    private static Map<String, String> baseHeaders() {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        return h;
    }

    private static WebResourceResponse picture(File f) throws IOException {
        Map<String, String> h = baseHeaders();
        h.put("Cache-Control", "max-age=31536000");
        h.put("Content-Length", String.valueOf(f.length()));
        return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new FileInputStream(f));
    }

    static String mime(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".m4a") || n.endsWith(".aac") || n.endsWith(".mp4")) return "audio/mp4";
        if (n.endsWith(".flac")) return "audio/flac";
        if (n.endsWith(".wav")) return "audio/wav";
        if (n.endsWith(".ogg") || n.endsWith(".oga")) return "audio/ogg";
        if (n.endsWith(".opus")) return "audio/ogg";
        if (n.endsWith(".webm")) return "audio/webm";
        return "application/octet-stream";
    }

    private static WebResourceResponse file(File f, Map<String, String> req) throws IOException {
        if (!f.exists()) return status(404, "Not Found");
        long total = f.length();
        Map<String, String> h = baseHeaders();
        h.put("Accept-Ranges", "bytes");
        h.put("Cache-Control", "no-cache");
        String range = req.get("Range");
        if (range == null) range = req.get("range");
        long start = 0;
        long end = total - 1;
        boolean partial = false;
        if (range != null && range.startsWith("bytes=")) {
            String[] r = range.substring(6).split(",")[0].trim().split("-", -1);
            try {
                if (r[0].isEmpty()) {
                    start = Math.max(0, total - Long.parseLong(r[1]));
                } else {
                    start = Long.parseLong(r[0]);
                    if (r.length > 1 && !r[1].isEmpty()) end = Math.min(total - 1, Long.parseLong(r[1]));
                }
                partial = true;
            } catch (NumberFormatException ignored) {}
        }
        if (start >= total && total > 0) {
            h.put("Content-Range", "bytes */" + total);
            return new WebResourceResponse(mime(f.getName()), null, 416, "Range Not Satisfiable", h, new ByteArrayInputStream(new byte[0]));
        }
        long len = Math.max(0, end - start + 1);
        FileInputStream in = new FileInputStream(f);
        long skipped = 0;
        while (skipped < start) {
            long n = in.skip(start - skipped);
            if (n <= 0) break;
            skipped += n;
        }
        h.put("Content-Length", String.valueOf(len));
        if (partial) h.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
        return new WebResourceResponse(mime(f.getName()), null, partial ? 206 : 200, partial ? "Partial Content" : "OK", h, new Limited(in, len));
    }

    private static WebResourceResponse status(int code, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", code, reason, baseHeaders(), new ByteArrayInputStream(new byte[0]));
    }

    /** Stops after `left` bytes (the requested range). */
    private static final class Limited extends FilterInputStream {
        private long left;

        Limited(InputStream in, long left) {
            super(in);
            this.left = left;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(b, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(Integer.MAX_VALUE, Math.min(left, super.available()));
        }
    }
}
