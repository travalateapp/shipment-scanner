package com.travalate.screens;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Properties;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Which screens (page) the app opens: the ones built into the APK, or newer ones downloaded from the app's own server.
 * Plain Java, so android-shared/test can check it without a phone.
 *   next  downloaded and checked, used at the next start      cur  in use (ok = it has opened properly at least once)
 *   prev  the last good one before cur                        bad  fingerprints of screens that did not open: never tried again
 */
public final class ScreenStore {
    /** Downloads a file from the app's server. */
    public interface Fetcher { byte[] get(String path) throws Exception; }
    public static final int NOTHING = 0, READY = 1, NOW = 2;
    private static final int MAX = 8 * 1024 * 1024;

    private final File dir, stateFile;
    private final long builtInV;
    private final String builtInSha;
    private final int appCode;
    private final Properties s = new Properties();

    public ScreenStore(File dir, String builtInManifest, int appCode) {
        this.dir = dir;
        this.stateFile = new File(dir, "state");
        this.builtInV = number(builtInManifest, "v");
        this.builtInSha = text(builtInManifest, "sha256");
        this.appCode = appCode;
        dir.mkdirs();
        try (InputStream in = new FileInputStream(stateFile)) { s.load(in); } catch (Exception e) { s.clear(); }
    }

    /** Called right before the page is loaded. The file to show, or null for the screens built into the APK. */
    public synchronized File open() {
        if (has("next")) {
            if (usable("next")) {
                if (has("cur") && "1".equals(s.getProperty("cur.ok"))) move("cur", "prev"); else drop("cur");
                move("next", "cur");
                s.setProperty("cur.ok", "0");
                s.setProperty("cur.tries", "0");
            } else drop("next");
        }
        if (has("cur") && !"1".equals(s.getProperty("cur.ok")) && tries() >= 2) markBad(); // it closed the app twice
        while (has("cur") && !usable("cur")) back();
        if (has("cur") && !"1".equals(s.getProperty("cur.ok"))) s.setProperty("cur.tries", String.valueOf(tries() + 1));
        save();
        return has("cur") ? file("cur") : null;
    }

    /** The page has opened properly. */
    public synchronized void confirm() {
        if (!has("cur") || "1".equals(s.getProperty("cur.ok"))) return;
        s.setProperty("cur.ok", "1");
        s.remove("cur.tries");
        save();
    }

    /** The person left before the page could be checked: that was not the page's fault. */
    public synchronized void left() {
        if (!has("cur") || "1".equals(s.getProperty("cur.ok")) || tries() == 0) return;
        s.setProperty("cur.tries", String.valueOf(tries() - 1));
        save();
    }

    /** The page did not open properly: never again, back to the one before. */
    public synchronized void reject() {
        if (!has("cur") || "1".equals(s.getProperty("cur.ok"))) return;
        markBad();
        save();
    }

    /** Asks the server for newer screens and downloads them. Network: never on the main thread. */
    public int check(Fetcher net) throws Exception {
        String m = new String(net.get("/screens.json"), "UTF-8");
        long v = number(m, "v");
        String sha = text(m, "sha256");
        if (v <= 0 || !sha.matches("[0-9a-f]{64}") || number(m, "needsApp") > appCode) return NOTHING;
        boolean now = m.matches("(?s).*\"urgent\"\\s*:\\s*true.*"), first;
        synchronized (this) {
            if (has("next") && sha.equals(s.getProperty("next.sha"))) return now ? NOW : READY;
            String showing = has("cur") ? s.getProperty("cur.sha") : builtInSha;
            if (sha.equals(showing)) { if (has("next")) { drop("next"); save(); } return NOTHING; }
            if (v <= (has("cur") ? Long.parseLong(s.getProperty("cur.v")) : builtInV) || bad().contains(sha)) return NOTHING;
            first = !has("cur") && bad().isEmpty();
        }
        byte[] page = net.get("/screens.txt?" + sha.substring(0, 16));
        if (page.length < 1000 || page.length > MAX || !sha.equals(sha256(page))) return NOTHING; // half a download, or the server was just being updated
        synchronized (this) {
            File tmp = new File(dir, "download"), to = new File(dir, sha + ".html");
            try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(page); out.getFD().sync(); }
            if (!tmp.renameTo(to)) return NOTHING;
            s.setProperty("next.v", String.valueOf(v));
            s.setProperty("next.sha", sha);
            save();
        }
        return now || first ? NOW : READY; // a new installation goes straight to the newest screens
    }

    public synchronized boolean waiting() { return has("next"); }

    /** When the screens in use were made (seconds since 1970). */
    public synchronized long version() { return has("cur") ? Long.parseLong(s.getProperty("cur.v")) : builtInV; }

    // ---- helpers
    private boolean has(String n) { return s.getProperty(n + ".sha") != null; }
    private int tries() { try { return Integer.parseInt(s.getProperty("cur.tries", "0")); } catch (Exception e) { return 0; } }
    private File file(String n) { return new File(dir, s.getProperty(n + ".sha") + ".html"); }

    /** Newer than the APK (after an app update the built-in screens are the newest), complete, and not known as bad. */
    private boolean usable(String n) {
        try {
            String sha = s.getProperty(n + ".sha");
            return Long.parseLong(s.getProperty(n + ".v")) > builtInV && !bad().contains(sha) && sha.equals(sha256(read(new FileInputStream(file(n)))));
        } catch (Exception e) { return false; }
    }

    private void markBad() {
        List<String> b = new ArrayList<>(bad());
        b.add(s.getProperty("cur.sha"));
        while (b.size() > 20) b.remove(0);
        s.setProperty("bad", String.join(",", b));
        back();
    }

    private List<String> bad() { String b = s.getProperty("bad", ""); return b.isEmpty() ? new ArrayList<>() : Arrays.asList(b.split(",")); }

    private void back() {
        drop("cur");
        if (has("prev")) { move("prev", "cur"); s.setProperty("cur.ok", "1"); }
    }

    private void move(String from, String to) {
        drop(to);
        s.setProperty(to + ".v", s.getProperty(from + ".v"));
        s.setProperty(to + ".sha", s.getProperty(from + ".sha"));
        drop(from);
    }

    private void drop(String n) { for (String k : new String[]{".v", ".sha", ".ok", ".tries"}) s.remove(n + k); }

    private void save() {
        File tmp = new File(dir, "state.new");
        try (FileOutputStream out = new FileOutputStream(tmp)) { s.store(out, null); out.getFD().sync(); } catch (Exception e) { return; }
        tmp.renameTo(stateFile);
        File[] all = dir.listFiles();
        for (int i = 0; all != null && i < all.length; i++) {
            String n = all[i].getName();
            if (n.endsWith(".html") && !n.equals(s.getProperty("cur.sha") + ".html") && !n.equals(s.getProperty("prev.sha") + ".html") && !n.equals(s.getProperty("next.sha") + ".html")) all[i].delete();
        }
    }

    public static byte[] read(InputStream in) throws Exception {
        try (InputStream i = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = i.read(b)) > 0; ) { out.write(b, 0, n); if (out.size() > MAX) throw new Exception("too large"); }
            return out.toByteArray();
        }
    }

    public static String sha256(byte[] b) throws Exception {
        StringBuilder x = new StringBuilder();
        for (byte y : MessageDigest.getInstance("SHA-256").digest(b)) x.append(String.format("%02x", y));
        return x.toString();
    }

    private static long number(String json, String k) {
        Matcher m = Pattern.compile("\"" + k + "\"\\s*:\\s*(\\d{1,15})").matcher(json == null ? "" : json);
        return m.find() ? Long.parseLong(m.group(1)) : 0;
    }

    private static String text(String json, String k) {
        Matcher m = Pattern.compile("\"" + k + "\"\\s*:\\s*\"([^\"]*)\"").matcher(json == null ? "" : json);
        return m.find() ? m.group(1) : "";
    }
}
