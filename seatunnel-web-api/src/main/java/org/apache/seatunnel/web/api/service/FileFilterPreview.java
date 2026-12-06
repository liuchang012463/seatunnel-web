package org.apache.seatunnel.web.api.service;

import org.apache.seatunnel.web.common.utils.FileFilterOptions;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** Java-based trial matching, using the same match target and whole-string semantics as the engine. */
public final class FileFilterPreview {
    private static final int MAX_SAMPLES = 40;

    private FileFilterPreview() {}

    public static Preview check(Map<String, Object> config, String path, List<String> samples) {
        Map<String, Object> options = FileFilterOptions.sourceOptions(config, path);
        String regex = (String) options.getOrDefault("file_filter_pattern", "");
        String suffix = (String) options.getOrDefault("filename_extension", "");
        Pattern pattern = regex.isEmpty() ? null : FileFilterOptions.compile(regex);
        boolean fullPath = FileFilterOptions.usesFullPath(regex, path);
        try {
            return new Preview(regex, fullPath, matchSamples(samples, path, suffix, pattern, fullPath), null, null, null);
        } catch (IllegalArgumentException e) {
            return new Preview(regex, fullPath, List.of(), null, null, e.getMessage());
        }
    }

    private static List<Sample> matchSamples(
            List<String> samples, String path, String suffix, Pattern pattern, boolean fullPath) {
        List<Sample> matches = new ArrayList<>();
        if (samples != null) {
            if (samples.size() > MAX_SAMPLES) {
                throw new IllegalArgumentException("每次最多试测 40 个文件名");
            }
            long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(150);
            for (String sample : samples) {
                if (sample == null || sample.isEmpty() || sample.length() > 1_024) {
                    throw new IllegalArgumentException("试测文件名必须为 1–1024 个字符");
                }
                String input = fullPath
                        ? (sample.startsWith("/") ? sample : (path.endsWith("/") ? path : path + "/") + sample)
                        : sample.substring(sample.lastIndexOf('/') + 1);
                try {
                    boolean matched = input.endsWith(suffix)
                            && (pattern == null || pattern.matcher(new TimedText(input, deadline)).matches());
                    matches.add(new Sample(sample, matched));
                } catch (StackOverflowError e) {
                    throw new IllegalArgumentException("正则试测过于复杂，请缩短或简化表达式");
                }
            }
        }
        return matches;
    }

    public record Sample(String name, boolean matched) {}

    public record Preview(
            String pattern, boolean fullPath, List<Sample> samples, String error, String patternError, String sampleError) {}

    // Matcher may backtrack on user-supplied expressions. A deadline on character access stops
    // the actual computation instead of timing out the HTTP request but leaving it running.
    private record TimedText(String text, long deadline) implements CharSequence {
        @Override
        public int length() {
            return text.length();
        }

        @Override
        public char charAt(int index) {
            if (System.nanoTime() - deadline >= 0) {
                throw new IllegalArgumentException("正则试测耗时过长，请简化表达式");
            }
            return text.charAt(index);
        }

        @Override
        public CharSequence subSequence(int start, int end) {
            return new TimedText(text.substring(start, end), deadline);
        }

        @Override
        public String toString() {
            return text;
        }
    }
}
