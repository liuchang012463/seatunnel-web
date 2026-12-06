package org.apache.seatunnel.web.common.utils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;
import java.util.stream.Collectors;

/** Validates FILE_SYNC rules and translates them to SeaTunnel 3.0.0 source options. */
public final class FileFilterOptions {
    private static final int MAX_PATTERN_LENGTH = 2_048;
    private static final DateTimeFormatter MODIFIED_TIME = DateTimeFormatter
            .ofPattern("uuuu-MM-dd HH:mm:ss").withResolverStyle(ResolverStyle.STRICT);
    private static final String ANY = "(?s:.*)";

    private FileFilterOptions() {}

    public static Map<String, Object> sourceOptions(Map<String, Object> node, String path) {
        Map<String, Object> options = new LinkedHashMap<>();
        String mode = text(node.get("fileFilterMode"));
        if ("ALL".equals(mode)) {
            return options;
        }
        String regex;
        if ("RULES".equals(mode)) {
            Map<?, ?> rules = node.get("fileFilterRules") instanceof Map<?, ?> map ? map : Map.of();
            regex = buildRules(rules, path);
        } else if ("REGEX".equals(mode) || mode.isEmpty()) {
            // Mode-less workflows retain the existing pattern and native single-suffix filter.
            regex = text(node.get("fileFilterPattern"));
            String extension = text(node.get("filenameExtension"));
            if (extension.indexOf(',') >= 0) {
                throw new IllegalArgumentException("旧版扩展名仅支持一个后缀，多后缀请使用规则筛选");
            }
            if (!extension.isBlank()) {
                options.put("filename_extension", extension);
            }
            if ("REGEX".equals(mode) && node.get("fileFilterRules") instanceof Map<?, ?> rules) {
                List<String> extensions = values(rules.get("extensions"));
                if (!extensions.isEmpty()) {
                    regex = combineRegexWithExtensions(regex, path, extensions);
                }
            }
        } else {
            throw new IllegalArgumentException("未知文件筛选模式");
        }
        if (!regex.isBlank()) {
            compile(regex);
            options.put("file_filter_pattern", regex);
        }
        String start = text(node.get("fileFilterModifiedStart")).trim();
        String end = text(node.get("fileFilterModifiedEnd")).trim();
        LocalDateTime from = modifiedTime(start);
        LocalDateTime to = modifiedTime(end);
        if (from != null && to != null && !from.isBefore(to)) {
            throw new IllegalArgumentException("修改时间起点必须早于终点");
        }
        if (from != null) {
            options.put("file_filter_modified_start", start);
        }
        if (to != null) {
            options.put("file_filter_modified_end", end);
        }
        if (node.get("recursiveFileScan") instanceof Boolean recursive) {
            options.put("recursive_file_scan", recursive);
        }
        return options;
    }

    public static boolean usesFullPath(String regex, String sourcePath) {
        return sourcePath != null && !sourcePath.isBlank() && regex.startsWith(sourcePath);
    }

    public static Pattern compile(String regex) {
        if (regex.length() > MAX_PATTERN_LENGTH) {
            throw new InvalidPatternException("文件名正则不能超过 " + MAX_PATTERN_LENGTH + " 个字符");
        }
        try {
            return Pattern.compile(regex);
        } catch (PatternSyntaxException e) {
            throw new InvalidPatternException("Java 正则语法无效（位置 " + (e.getIndex() + 1)
                    + "）：" + e.getDescription());
        } catch (StackOverflowError e) {
            throw new InvalidPatternException("Java 正则嵌套过深");
        }
    }

    public static final class InvalidPatternException extends IllegalArgumentException {
        private InvalidPatternException(String message) {
            super(message);
        }
    }

    private static String combineRegexWithExtensions(String regex, String path, List<String> extensions) {
        if (!regex.isBlank()) {
            compile(regex);
        }
        String predicate = "(?=" + ANY + extensionGroup(extensions) + "\\z)(?:";
        if (usesFullPath(regex, path)) {
            // The impossible first branch activates the engine's path matching without
            // changing any anchors, captures or alternatives of the original expression.
            requireRegexPath(path);
            predicate = path + "(?!)|" + predicate;
        }
        String original = regex.isBlank() ? ANY : regex;
        try {
            return compile(predicate + original + ")").pattern();
        } catch (InvalidPatternException e) {
            // A trailing Java COMMENTS-mode comment may consume the inserted closing ')'.
            try {
                return compile(predicate + original + "\n)").pattern();
            } catch (InvalidPatternException ignored) {
                // Java also permits a literal quotation to run implicitly to end of pattern.
                if (original.contains("\\Q")) {
                    return compile(predicate + original + "\\E)").pattern();
                }
                throw e;
            }
        }
    }

    private static String buildRules(Map<?, ?> rules, String path) {
        String prefix = name(rules.get("prefix"));
        String contains = name(rules.get("contains"));
        String wildcard = name(rules.get("wildcard"));
        List<String> extensions = values(rules.get("extensions"));
        List<String> excludedExtensions = values(rules.get("excludeExtensions"));
        String excludeContains = name(rules.get("excludeContains"));
        List<String> excludedDirectories = values(rules.get("excludeDirectories"));
        StringBuilder pattern = new StringBuilder();
        if (!excludedDirectories.isEmpty()) {
            // Engine 3.0.0 switches to path matching only if the regex starts with
            // the literal source path. A metacharacter that breaks this contract cannot be escaped.
            requireRegexPath(path);
            pattern.append(path);
            if (!path.endsWith("/")) {
                pattern.append('/');
            }
            pattern.append("(?!(?:[^/]+/)*(?:")
                    .append(quotedAlternatives(excludedDirectories))
                    .append(")/)(?:[^/]+/)*");
        }
        int conditionsStart = pattern.length();
        if (!prefix.isEmpty()) {
            pattern.append("(?=").append(Pattern.quote(prefix)).append(')');
        }
        if (!contains.isEmpty()) {
            pattern.append("(?=").append(ANY).append(Pattern.quote(contains)).append(')');
        }
        if (!excludeContains.isEmpty()) {
            pattern.append("(?!").append(ANY).append(Pattern.quote(excludeContains)).append(')');
        }
        if (!extensions.isEmpty()) {
            pattern.append("(?=").append(ANY).append(extensionGroup(extensions)).append("\\z)");
        }
        if (!excludedExtensions.isEmpty()) {
            pattern.append("(?!").append(ANY).append(extensionGroup(excludedExtensions)).append("\\z)");
        }
        if (!wildcard.isEmpty()) {
            for (int i = 0; i < wildcard.length(); i++) {
                char ch = wildcard.charAt(i);
                pattern.append(ch == '*' ? "[^/]*" : ch == '?' ? "[^/]" : Pattern.quote(String.valueOf(ch)));
            }
        } else if (pattern.length() > conditionsStart || !excludedDirectories.isEmpty()) {
            pattern.append("[^/]*");
        }
        return pattern.toString();
    }

    private static String extensionGroup(List<String> extensions) {
        List<String> suffixes = extensions.stream()
                .map(extension -> extension.startsWith(".") ? extension.substring(1) : extension)
                .toList();
        if (suffixes.stream().anyMatch(String::isEmpty)) {
            throw new IllegalArgumentException("扩展名不能为空");
        }
        return "\\.(?:" + quotedAlternatives(suffixes) + ")";
    }

    private static void requireRegexPath(String path) {
        if (path == null || !path.matches("/[\\p{L}\\p{N}/_. @%:=~-]*")) {
            throw new IllegalArgumentException("完整路径规则需要不含正则特殊字符的绝对同步目录");
        }
    }

    private static String quotedAlternatives(List<String> names) {
        return names.stream().map(Pattern::quote).collect(Collectors.joining("|"));
    }

    private static List<String> values(Object value) {
        if (!(value instanceof List<?> list)) {
            return List.of();
        }
        if (list.size() > 20) {
            throw new IllegalArgumentException("单项文件规则最多填写 20 个值");
        }
        List<String> names = new ArrayList<>();
        for (Object item : list) {
            String name = name(item);
            if (!name.isEmpty()) {
                names.add(name);
            }
        }
        return names;
    }

    private static String name(Object value) {
        String name = text(value).trim();
        if (name.length() > 120 || name.indexOf('/') >= 0) {
            throw new IllegalArgumentException("文件规则须为不带目录路径的名称，最多 120 个字符");
        }
        return name;
    }

    private static LocalDateTime modifiedTime(String text) {
        try {
            return text.isEmpty() ? null : LocalDateTime.parse(text, MODIFIED_TIME);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("修改时间格式应为 yyyy-MM-dd HH:mm:ss，且日期需有效");
        }
    }

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }
}
