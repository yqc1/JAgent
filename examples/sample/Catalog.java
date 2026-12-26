import java.util.Map;

/** Small review fixture with intentionally ambiguous missing-item behavior. */
public final class Catalog {
    private final Map<String, String> entries;

    public Catalog(Map<String, String> entries) {
        this.entries = Map.copyOf(entries);
    }

    public String load(String id) {
        try {
            return entries.get(id);
        } catch (Exception e) {
            System.out.println(id);
            return null;
        }
    }
}
