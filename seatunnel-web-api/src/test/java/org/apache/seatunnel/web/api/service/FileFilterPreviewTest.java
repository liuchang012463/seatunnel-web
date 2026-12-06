package org.apache.seatunnel.web.api.service;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class FileFilterPreviewTest {
    @Test
    void usesJavaWholeStringMatchingForEachSample() {
        var checked = FileFilterPreview.check(Map.of("fileFilterMode", "REGEX",
                "fileFilterPattern", "a\\Q_01.txt\\E"), "/incoming",
                List.of("a_01.txt", "ba_01.txt", "a_01.csv", "/incoming/deep/a_01.txt"));
        assertFalse(checked.fullPath());
        assertEquals(List.of(true, false, false, true),
                checked.samples().stream().map(FileFilterPreview.Sample::matched).toList());
    }

    @Test
    void testsNamesRelativeToCanonicalDirectoryWhenPatternStartsWithPath() {
        var checked = FileFilterPreview.check(Map.of("fileFilterPattern", "/incoming/(?:a_.*|nested/a_.*)\\.txt"),
                "/incoming", List.of("a_01.txt", "nested/a_01.txt", "/incoming/nested/b_01.txt"));
        assertTrue(checked.fullPath());
        assertEquals(List.of(true, true, false), checked.samples().stream().map(FileFilterPreview.Sample::matched).toList());
    }

    @Test
    void enforcesInputBoundsAndCombinesLegacySuffix() {
        assertThrows(IllegalArgumentException.class,
                () -> FileFilterPreview.check(Map.of("fileFilterPattern", "["), "/incoming", List.of()));
        var sampleError = FileFilterPreview.check(Map.of("fileFilterPattern", "^a.*"),
                "/incoming", List.of("x".repeat(1025)));
        assertNull(sampleError.error());
        assertNull(sampleError.patternError());
        assertNotNull(sampleError.sampleError());
        assertEquals("^a.*", sampleError.pattern());
        var checked = FileFilterPreview.check(Map.of("fileFilterPattern", "a.*", "filenameExtension", ".txt"),
                "/", List.of("a.txt", "a.csv", "b.txt"));
        assertEquals(List.of(true, false, false), checked.samples().stream().map(FileFilterPreview.Sample::matched).toList());
    }
}
