package org.apache.seatunnel.web.common.utils;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

class FileFilterOptionsTest {
    @Test
    void combinesPrefixGlobExtensionsKeywordAndExclusions() {
        var rules = Map.of("prefix", "order_", "contains", "daily", "wildcard", "order_*.?",
                "extensions", List.of("a", ".b", "t+m"), "excludeExtensions", List.of("b"),
                "excludeContains", "[tmp]");
        var options = FileFilterOptions.sourceOptions(Map.of("fileFilterMode", "RULES", "fileFilterRules", rules), "/incoming");
        Pattern pattern = Pattern.compile((String) options.get("file_filter_pattern"));
        assertTrue(pattern.matcher("order_daily.a").matches());
        for (String rejected : List.of("other_daily.a", "order_weekly.a", "order_daily.b",
                "order_daily[ tmp ].c", "order_daily[tmp].a", "order_daily.t+m", "order_daily.a\n")) {
            assertFalse(pattern.matcher(rejected).matches(), rejected);
        }
        assertFalse(options.containsKey("filename_extension"));
    }

    @Test
    void matchesMultipleSuffixesLiterallyAndOnlyAtEnd() {
        var options = FileFilterOptions.sourceOptions(Map.of("fileFilterMode", "RULES",
                "fileFilterRules", Map.of("extensions", List.of("csv", ".xlsx", "a+b"))), "/incoming");
        Pattern pattern = Pattern.compile((String) options.get("file_filter_pattern"));
        assertTrue(pattern.matcher("order.csv").matches());
        assertTrue(pattern.matcher("order.xlsx").matches());
        assertTrue(pattern.matcher("order.a+b").matches());
        assertFalse(pattern.matcher("order.aaab").matches());
        assertFalse(pattern.matcher("order.csv.bak").matches());
    }

    @Test
    void intersectsMigratedSuffixesWithBothBranchesOfAPathPattern() {
        String root = "/incoming";
        var options = FileFilterOptions.sourceOptions(Map.of(
                "fileFilterMode", "REGEX", "fileFilterPattern", "/incoming/a.*|/incoming/b.*",
                "fileFilterRules", Map.of("extensions", List.of("csv", "xlsx"))), root);
        String regex = (String) options.get("file_filter_pattern");
        assertTrue(FileFilterOptions.usesFullPath(regex, root));
        assertTrue(("/incoming/a.csv").matches(regex));
        assertTrue(("/incoming/b.xlsx").matches(regex));
        assertFalse(("/incoming/a.tmp").matches(regex));
        assertFalse(("/incoming/c.csv").matches(regex));
        var comments = FileFilterOptions.sourceOptions(Map.of("fileFilterMode", "REGEX",
                "fileFilterPattern", "(?x)^a.*$ # name comment",
                "fileFilterRules", Map.of("extensions", List.of("csv", "xlsx"))), root);
        assertTrue("a.csv".matches((String) comments.get("file_filter_pattern")));
        assertFalse("b.csv".matches((String) comments.get("file_filter_pattern")));
        var implicitQuote = FileFilterOptions.sourceOptions(Map.of("fileFilterMode", "REGEX",
                "fileFilterPattern", "\\Qa.csv",
                "fileFilterRules", Map.of("extensions", List.of("csv", "xlsx"))), root);
        assertTrue("a.csv".matches((String) implicitQuote.get("file_filter_pattern")));
        assertFalse("axcsv".matches((String) implicitQuote.get("file_filter_pattern")));
    }

    @Test
    void excludedDirectoryMatchesSegmentsAtAnyDepthAndUsesEnginePathSwitch() {
        String root = "/incoming/acme.org";
        var options = FileFilterOptions.sourceOptions(Map.of(
                "fileFilterMode", "RULES", "fileFilterRules", Map.of(
                        "excludeDirectories", List.of("archive", "backup+"), "extensions", List.of("csv"))), root);
        String regex = (String) options.get("file_filter_pattern");
        assertTrue(FileFilterOptions.usesFullPath(regex, root));
        Pattern pattern = Pattern.compile(regex);
        assertTrue(pattern.matcher(root + "/archive.csv").matches());
        assertTrue(pattern.matcher(root + "/archives/sub/order.csv").matches());
        assertFalse(pattern.matcher(root + "/archive/order.csv").matches());
        assertFalse(pattern.matcher(root + "/sub/backup+/order.csv").matches());
        assertThrows(IllegalArgumentException.class, () -> FileFilterOptions.sourceOptions(Map.of(
                "fileFilterMode", "RULES", "fileFilterRules", Map.of("excludeDirectories", List.of("archive"))), "/data/[test]"));
    }

    @Test
    void validatesModificationDateRangeAndRetainsFalseRecursion() {
        Map<String, Object> config = Map.of("fileFilterMode", "RULES", "recursiveFileScan", false,
                "fileFilterModifiedStart", "2024-02-29 00:00:00", "fileFilterModifiedEnd", "2024-03-01 00:00:00");
        assertEquals(Map.of("recursive_file_scan", false,
                "file_filter_modified_start", "2024-02-29 00:00:00", "file_filter_modified_end", "2024-03-01 00:00:00"),
                FileFilterOptions.sourceOptions(config, "/"));
        assertThrows(IllegalArgumentException.class, () -> FileFilterOptions.sourceOptions(
                Map.of("fileFilterModifiedStart", "2023-02-29 00:00:00"), "/"));
        assertThrows(IllegalArgumentException.class, () -> FileFilterOptions.sourceOptions(
                Map.of("fileFilterModifiedStart", "2024-03-01 00:00:00",
                        "fileFilterModifiedEnd", "2024-03-01 00:00:00"), "/"));
    }

    @Test
    void distinguishesAllModeFromLegacyAndRejectsMalformedInputs() {
        var legacy = Map.<String, Object>of("fileFilterPattern", "^a.*", "filenameExtension", "txt");
        assertEquals(Map.of("file_filter_pattern", "^a.*", "filename_extension", "txt"), FileFilterOptions.sourceOptions(legacy, "/"));
        assertEquals(Map.of(), FileFilterOptions.sourceOptions(Map.of(
                "fileFilterMode", "ALL", "fileFilterPattern", "[", "filenameExtension", "csv,xlsx"), "/"));
        assertThrows(IllegalArgumentException.class, () -> FileFilterOptions.sourceOptions(Map.of("fileFilterPattern", "["), "/"));
        assertThrows(IllegalArgumentException.class, () -> FileFilterOptions.sourceOptions(Map.of("filenameExtension", "csv,xlsx"), "/"));
    }
}
