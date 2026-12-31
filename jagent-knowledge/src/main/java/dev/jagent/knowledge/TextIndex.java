package dev.jagent.knowledge;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;

/** Original UTF-8 evidence stays unchanged. Normalization is limited to the search index. */
final class TextIndex {
    static final int PARSER = 3;
    static final int MAX_FILE = 512 * 1024;
    private static final int MAX_LINE = 6000;
    private static final Set<String> SKIP = Set.of("node_modules", ".git", ".svn", ".hg", "dist", "build",
            ".idea", ".gradle", "coverage", "__pycache__", "target", ".local", ".ssh", ".aws", ".azure", ".gnupg",
            ".m2", ".npm", ".next", ".cache", "vendor", ".venv", "venv", ".terraform", "out", ".vscode");
    private static final Pattern SENSITIVE = Pattern.compile(
            "(?i)(^|[._-])(env|secrets?|credentials?|passwords?|passwd|keystore|tokens?|auth|private|id_rsa|id_ed25519|id_ecdsa|id_dsa|kubeconfig|netrc|npmrc|pypirc|cookies?|authorized_keys)([._-]|$)|\\.(pem|p12|key|jks|pfx|crt|der|kdbx)$");
    private static final Pattern CONTENT = Pattern.compile(
            "(?i)-----BEGIN [A-Z ]*PRIVATE KEY-----|\\b(sk-[a-z0-9_-]{24,}|gh[pousr]_[a-z0-9]{30,}|github_pat_[a-z0-9_]{30,}|AKIA[A-Z0-9]{16})\\b|"
            + "(?:password|passwd|authorization|access[_-]?token|api[_-]?key|client[_-]?secret)[\"']?\\s*[:=]\\s*[\"']?(?:bearer )?[a-z0-9/+_=-]{12,}|://[^\\s/@]+:[^\\s/@]+@");
    private static final Pattern TYPES = Pattern.compile(
            "(?i)(?:^|/)(?:README|LICENSE|NOTICE|Makefile|Dockerfile|Jenkinsfile|[^/]+\\.(?:mdx?|txt|rst|adoc|csv|tsv|jsonl?|toml|ya?ml|xml|properties|html?|css|s[ac]ss|gradle|kts?|java|groovy|scala|[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|cs|cpp|c|hpp|h|php|swift|sql|graphql|proto|sh|ps1|bat|cmd))$");
    private static final Pattern SYMBOL = Pattern.compile(
            "^\\s*(?:(?:public|private|protected|static|final|synchronized|abstract|default|export|async|override|sealed)\\s+)*(?:"
            + "(?:class|interface|enum|record|function|def|struct|fn|type|trait)\\s+([\\p{L}_$][\\p{L}\\p{N}_$]*)"
            + "|(?:[\\w.$<>\\[\\],?]+\\s+)(?!if\\b|for\\b|switch\\b|while\\b|catch\\b)([\\w$]+)\\s*\\([^;]*\\)\\s*(?:throws [\\w, .]+)?\\s*\\{"
            + "|#{1,6}\\s+(.{1,120})|\\*\\*([^*\\r\\n]{2,48})\\*\\*(?=[\\s\\p{Z}：。:]))");
    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");
    private static final Pattern QUESTION = Pattern.compile(
            "(?iu)[?？]\\s*$|什么|哪些|怎么|如何|为何|怎样|哪里|能否|多少|是否|请问|^(how|what|when|where|why|which|can)\\b");
    private static final Pattern CHORD = Pattern.compile(
            "(?iu)(?:\\b(?:ctrl|control|cmd|command|option|alt|shift|win|meta)|[⌘⌥⇧])\\h*\\+\\h*[\\p{L}\\p{N}]");
    private static final Pattern IDENTIFIER = Pattern.compile("(?<![a-zA-Z])(?:[a-zA-Z]+[a-z][A-Z][a-zA-Z]*)");
    private static final Pattern CAMEL = Pattern.compile("(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])");
    private TextIndex() {}

    static boolean sensitive(String text) { return CONTENT.matcher(text).find(); }

    static String exclusion(String path, long size) {
        if (path.isBlank() || path.length() > 500 || path.startsWith("/") || path.contains("\\")
                || path.chars().anyMatch(Character::isISOControl)) return "非常规路径";
        for (String part : path.split("/", -1)) {
            if (part.isBlank() || part.equals(".") || part.equals("..")) return "非常规路径";
            if (SKIP.contains(part.toLowerCase(Locale.ROOT))) return "依赖或构建目录";
            if (SENSITIVE.matcher(part).find()) return "可能包含凭据";
        }
        if (size < 1 || size > MAX_FILE) return size == 0 ? "空文件" : "超过 512 KiB";
        return TYPES.matcher(path).find() ? "" : "非支持的文本格式";
    }

    static String decode(byte[] bytes) {
        try {
            return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException e) {
            return null;
        }
    }

    static String rejection(String text) {
        if (text == null || text.indexOf(0) >= 0 || text.startsWith("version https://git-lfs.github.com/spec/"))
            return "非 UTF-8 文本或 LFS 指针";
        if (text.isBlank()) return "空文件";
        if (sensitive(text)) return "疑似密钥或密码";
        if (text.lines().anyMatch(line -> line.length() > MAX_LINE)) return "单行过长";
        return "";
    }

    record Piece(int start, int end, String symbol, String body) {}

    static List<Piece> split(String text) {
        var lines = text.split("(?<=\\n)|(?<=\\r)(?!\\n)");
        var result = new ArrayList<Piece>();
        var body = new StringBuilder();
        int first = 0;
        String symbol = "";
        for (int i = 0; i < lines.length; i++) {
            var m = SYMBOL.matcher(lines[i]);
            boolean header = m.find();
            if (i > first && (header || i - first >= 32 || body.length() + lines[i].length() > 1900)) {
                if (!body.toString().isBlank()) result.add(new Piece(first + 1, i, symbol, body.toString()));
                first = i;
                body.setLength(0);
            }
            if (header) {
                for (int group = 1; group <= m.groupCount(); group++) {
                    if (m.group(group) != null) { symbol = m.group(group).strip(); break; }
                }
            }
            body.append(lines[i]);
        }
        if (!body.toString().isBlank()) result.add(new Piece(first + 1, lines.length, symbol, body.toString()));
        return result;
    }

    private static boolean cjk(int c) {
        return switch (Character.UnicodeScript.of(c)) {
            case HAN, KATAKANA, HIRAGANA, HANGUL -> true;
            default -> false;
        };
    }

    private static List<String> terms(String text, boolean search) {
        var result = new ArrayList<String>();
        var m = WORD.matcher(Normalizer.normalize(text, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT));
        while (m.find()) {
            var word = m.group();
            int last = -1;
            int count = 0;
            int from = 0;
            for (int i = 0; i < word.length();) {
                int cp = word.codePointAt(i);
                int next = i + Character.charCount(cp);
                if (cjk(cp)) {
                    if (from < i) result.add(word.substring(from, i));
                    if (!search) result.add(word.substring(i, next));
                    if (last >= 0) result.add(word.substring(last, next));
                    last = i;
                    count++;
                    from = next;
                } else {
                    if (search && count == 1) result.add(word.substring(last, i));
                    last = -1;
                    count = 0;
                }
                i = next;
            }
            if (from < word.length()) result.add(word.substring(from));
            if (search && count == 1) result.add(word.substring(last));
        }
        return result;
    }

    /** Extra index terms never change a citation, digest, record or model input. */
    static String tokens(String text) {
        var result = terms(text, false);
        if (CHORD.matcher(text).find())
            result.addAll(terms("快捷键 热键 组合键 keyboard shortcut hotkey",false));
        var names = IDENTIFIER.matcher(text);
        while (names.find()) {
            for (String word : CAMEL.split(names.group())) {
                if (word.length() > 1) result.add(word.toLowerCase(Locale.ROOT));
            }
        }
        return String.join(" ", result);
    }

    static boolean question(String text) {
        return QUESTION.matcher(text).find() && terms(text,true).size() >= 3;
    }

    static String query(String text) {
        var words = terms(text, true).stream().distinct().toList();
        // In longer questions common interrogatives can have high IDF in a reference manual.
        // Short lookups, including literal searches for those words, still work.
        if (words.size() > 4) {
            var question = Set.of("什么", "哪些", "怎么", "如何", "为何", "怎样", "哪里", "能否", "多少", "是否", "请问", "可以");
            var specific = words.stream().filter(t -> !question.contains(t)).toList();
            if (!specific.isEmpty()) words = specific;
        }
        return String.join(" OR ", words.stream().limit(32).map(t -> "\"" + t + "\"").toList());
    }
}
