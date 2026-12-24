import com.travalate.screens.ScreenStore;
import java.io.File;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.Map;

/** java -cp … StoreTest : the rules of ScreenStore, without a phone. */
public class StoreTest {
    static int n = 0;
    static void is(Object a, Object b, String what) { n++; if (a == null ? b != null : !a.equals(b)) throw new AssertionError(what + ": " + a + ", expected " + b); }
    static Map<String, byte[]> web = new HashMap<>();
    static byte[] page(String t) { StringBuilder b = new StringBuilder("<html>" + t); while (b.length() < 1200) b.append(' '); return b.toString().getBytes(); }
    static String offer(long v, String t, String more) throws Exception { byte[] p = page(t); String sha = ScreenStore.sha256(p); web.put("/screens.json", ("{\"v\": " + v + ", \"sha256\": \"" + sha + "\"" + more + "}").getBytes()); web.put("/screens.txt?" + sha.substring(0, 16), p); return sha; }
    static ScreenStore.Fetcher net = p -> { byte[] b = web.get(p); if (b == null) throw new Exception("offline"); return b; };
    static String text(File f) throws Exception { return f == null ? "built-in" : new String(Files.readAllBytes(f.toPath())).trim().substring(6); }
    static String builtIn(long v, String t) throws Exception { return "{\"v\":" + v + ",\"sha256\":\"" + ScreenStore.sha256(page(t)) + "\"}"; }

    public static void main(String[] a) throws Exception {
        File d = Files.createTempDirectory("scr").toFile(); String B = builtIn(100, "A");
        ScreenStore s = new ScreenStore(d, B, 20);
        is(text(s.open()), "built-in", "first start"); is(s.version(), 100L, "version");
        offer(100, "A", ""); is(s.check(net), ScreenStore.NOTHING, "same as built in"); offer(300, "A", ""); is(s.check(net), ScreenStore.NOTHING, "same content, newer number");
        offer(90, "Z", ""); is(s.check(net), ScreenStore.NOTHING, "older than built in");
        offer(200, "B", ""); is(s.check(net), ScreenStore.NOW, "new installation: at once"); is(text(s.open()), "B", "B opens"); s.confirm();
        offer(210, "C", ""); is(s.check(net), ScreenStore.READY, "C waits"); is(s.check(net), ScreenStore.READY, "not fetched twice"); is(s.waiting(), true, "waiting");
        s = new ScreenStore(d, B, 20); is(text(s.open()), "C", "C after a restart"); s.reject(); is(text(s.open()), "B", "C is bad: back to B"); is(s.check(net), ScreenStore.NOTHING, "C is never tried again");
        offer(220, "D", ", \"urgent\": true"); is(s.check(net), ScreenStore.NOW, "urgent");
        s = new ScreenStore(d, B, 20); is(text(s.open()), "D", "D 1"); s = new ScreenStore(d, B, 20); is(text(s.open()), "D", "D 2"); s = new ScreenStore(d, B, 20); is(text(s.open()), "B", "D closed the app twice: back to B");
        offer(230, "E", ""); s.check(net); for (int i = 0; i < 5; i++) { s = new ScreenStore(d, B, 20); is(text(s.open()), "E", "leaving early is not an error"); s.left(); } s.open(); s.confirm(); s.reject(); is(text(s.open()), "E", "good screens stay");
        offer(240, "F", ", \"needsApp\": 21"); is(s.check(net), ScreenStore.NOTHING, "needs a newer app"); is(new ScreenStore(d, B, 21).check(net), ScreenStore.READY, "newer app gets it");
        s = new ScreenStore(d, B, 20); String sha = offer(250, "G", ""); web.put("/screens.txt?" + sha.substring(0, 16), page("half")); is(s.check(net), ScreenStore.NOTHING, "damaged download"); is(text(s.open()), "F", "F was waiting"); s.confirm();
        web.clear(); boolean off = false; try { s.check(net); } catch (Exception e) { off = true; } is(off, true, "offline"); is(text(s.open()), "F", "offline: F");
        for (File f : d.listFiles()) if (f.getName().endsWith(".html")) Files.write(f.toPath(), page("broken file")); s = new ScreenStore(d, B, 20); is(text(s.open()), "built-in", "damaged files: built-in");
        offer(260, "H", ""); s.check(net); s.open(); s.confirm(); s = new ScreenStore(d, builtIn(270, "I"), 30); is(text(s.open()), "built-in", "after an app update the app's own screens are newest"); is(s.version(), 270L, "version");
        Files.write(new File(d, "state").toPath(), "\\u00zz".getBytes()); is(text(new ScreenStore(d, B, 20).open()), "built-in", "damaged notes"); is(d.listFiles().length <= 2, true, "old files are removed");
        System.out.println("ok  " + n + " checks of the self-updating screens");
    }
}
