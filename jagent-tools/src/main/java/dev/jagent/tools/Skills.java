package dev.jagent.tools;

import dev.jagent.core.*;
import java.io.IOException;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;

/** Opt-in discovery of direct children containing a UTF-8 SKILL.md. Scripts are never run. */
public final class Skills {
    private record Skill(String name, String description, String body, String version) {}

    /** Only the selected records contribute catalog hints, parameter choices and callable bodies. */
    private static final class Index implements Tool.Indexed {
        private final Map<String, Skill> entries;
        private final Map<String, Tool.Resource> metadata;
        private final Tool.Spec spec;
        private final String guidance;

        Index(Map<String, Skill> skills) {
            entries = Map.copyOf(skills);
            var catalog = new StringBuilder("Load relevant instructions with open_skill before starting a matching task.");
            var resources = new LinkedHashMap<String, Tool.Resource>();
            var schema = Json.object().put("type", "object").put("additionalProperties", false);
            schema.putArray("required").add("name");
            var choices = schema.putObject("properties").putObject("name").put("type", "string").putArray("enum");
            for (var skill : new TreeMap<>(skills).values()) {
                catalog.append("\n- ").append(skill.name()).append(": ").append(skill.description());
                resources.put(skill.name(), new Tool.Resource(skill.description(), skill.version()));
                choices.add(skill.name());
            }
            metadata = Map.copyOf(resources);
            guidance = catalog.toString();
            spec = new Tool.Spec("open_skill", "Load a skill by name", schema, Tool.Risk.READ);
        }

        public Tool.Spec spec() { return spec; }
        public String guidance() { return guidance; }
        public Map<String, Tool.Resource> resources() { return metadata; }

        public String invoke(com.fasterxml.jackson.databind.JsonNode args, RunContext context) {
            var entry = entries.get(args.path("name").asText());
            if (entry == null) throw new IllegalArgumentException("Skill unavailable");
            return entry.body();
        }

        Index select(Set<String> allowed) {
            if (allowed.isEmpty() || !entries.keySet().containsAll(allowed)) {
                throw new IllegalArgumentException("Select valid skills");
            }
            if (allowed.equals(entries.keySet())) return this;
            var result = new TreeMap<String, Skill>();
            for (String id : allowed) result.put(id, entries.get(id));
            return new Index(result);
        }
    }

    private Skills() {}

    public static AgentPlugin from(Path directory) throws IOException {
        Path root = directory.toRealPath();
        var skills = new TreeMap<String, Skill>();
        try (var paths = Files.list(root)) {
            for (var path : paths.sorted().toList()) {
                Path doc = path.resolve("SKILL.md");
                if (!Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS)
                        || !Files.isRegularFile(doc, LinkOption.NOFOLLOW_LINKS) || !doc.toRealPath().startsWith(root)) continue;
                if (Files.size(doc) > 128 * 1024) throw new IOException("Skill document too large");
                var skill = load(doc);
                if (skills.putIfAbsent(skill.name(), skill) != null) throw new IOException("Duplicate skill " + skill.name());
            }
        }
        if (skills.isEmpty()) throw new IOException("No SKILL.md files in child directories");
        var index = new Index(skills);
        return builder -> builder.tools(index);
    }

    /** Advertise only the assigned skill names. Validate again before calling the backing provider. */
    public static Tool restrict(Tool tool, Collection<String> skills) {
        var spec = tool.spec();
        if (!spec.name().equals("open_skill")) return tool;
        if (tool instanceof Index index) return index.select(Set.copyOf(skills));
        var schema = spec.schema();
        if (!(schema.at("/properties/name/enum") instanceof com.fasterxml.jackson.databind.node.ArrayNode names)) {
            throw new IllegalArgumentException("Unsupported skill provider");
        }
        var available = new HashSet<String>();
        names.forEach(value -> available.add(value.asText()));
        var selected = Set.copyOf(skills);
        if (!available.containsAll(selected) || selected.isEmpty()) throw new IllegalArgumentException("Select valid skills");
        names.removeAll();
        selected.stream().sorted().forEach(names::add);
        return Tool.of(new Tool.Spec(spec.name(), spec.description(), schema, spec.risk()), (args, context) -> {
            if (!selected.contains(args.path("name").asText())) throw new IllegalArgumentException("Skill unavailable");
            return tool.invoke(args, context);
        });
    }

    private static Skill load(Path file) throws IOException {
        String source = Files.readString(file).replace("\r\n", "\n").strip();
        String name = file.getParent().getFileName().toString();
        String description = name;
        if (source.startsWith("---\n")) {
            int end = source.indexOf("\n---", 4);
            if (end < 0) throw new IOException("Unclosed skill header");
            for (String line : source.substring(4, end).split("\n")) {
                int colon = line.indexOf(':');
                if (colon < 0) continue;
                String value = line.substring(colon + 1).strip().replaceAll("^['\"]|['\"]$", "");
                switch (line.substring(0, colon).strip()) {
                    case "name" -> name = value;
                    case "description" -> description = value;
                    default -> { }
                }
            }
            source = source.substring(end + 4).strip();
        }
        if (source.isBlank()) throw new IOException("Empty skill");
        try {
            var value = Json.write(List.of(name, description, source)).getBytes(StandardCharsets.UTF_8);
            var version = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));
            return new Skill(Names.check(name), description, source, version);
        } catch (NoSuchAlgorithmException impossible) {
            throw new AssertionError(impossible);
        }
    }
}
