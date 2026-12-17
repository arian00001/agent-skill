import java.text.Normalizer;
import java.util.Arrays;

/** Small dependency-free worker used by the polyglot starter's line-free CLI protocol. */
public final class Main {
    private Main() {}

    public static void main(String[] args) {
        String raw = String.join(" ", Arrays.asList(args));
        String normalized = collapseWhitespace(Normalizer.normalize(raw, Normalizer.Form.NFC));
        System.out.println("{\"ok\":true,\"worker\":\"java\",\"text\":" + quote(normalized) + "}");
    }

    private static String collapseWhitespace(String value) {
        StringBuilder out = new StringBuilder(value.length());
        boolean pendingSpace = false;
        for (int offset = 0; offset < value.length();) {
            int codePoint = value.codePointAt(offset);
            offset += Character.charCount(codePoint);
            if (Character.isWhitespace(codePoint) || Character.isSpaceChar(codePoint)) {
                pendingSpace = out.length() > 0;
            } else {
                if (pendingSpace) out.append(' ');
                out.appendCodePoint(codePoint);
                pendingSpace = false;
            }
        }
        return out.toString();
    }

    private static String quote(String value) {
        StringBuilder out = new StringBuilder(value.length() + 2).append('"');
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            switch (ch) {
                case '"': out.append("\\\""); break;
                case '\\': out.append("\\\\"); break;
                case '\b': out.append("\\b"); break;
                case '\f': out.append("\\f"); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                case '\t': out.append("\\t"); break;
                default:
                    if (ch < 0x20) out.append(String.format("\\u%04x", (int) ch));
                    else out.append(ch);
            }
        }
        return out.append('"').toString();
    }
}
