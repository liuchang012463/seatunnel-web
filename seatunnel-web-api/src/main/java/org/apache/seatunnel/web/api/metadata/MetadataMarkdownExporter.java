package org.apache.seatunnel.web.api.metadata;

import org.apache.seatunnel.web.api.metadata.client.OpenMetadataClient;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataColumn;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataPage;
import org.apache.seatunnel.web.api.metadata.client.OpenMetadataTable;
import org.springframework.stereotype.Component;

import java.io.BufferedWriter;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.function.Function;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

@Component
class MetadataMarkdownExporter {

    static final int WORKERS = 4;
    private static final int PAGE_SIZE = 100;
    private final OpenMetadataClient client;

    MetadataMarkdownExporter(OpenMetadataClient client) {
        this.client = client;
    }

    interface Progress {
        void discovered(int schemas);
        void tableWritten();
        void schemaWritten();
        void packaging();
    }

    void write(String service, Path workDir, Path archive, ExecutorService workers, Progress progress)
            throws Exception {
        Map<String, Set<String>> databases = new TreeMap<>();
        pages(after -> client.listDatabasesPage(service, PAGE_SIZE, after), database -> {
            String fqn = database.fullyQualifiedName();
            if (service.equals(database.serviceFullyQualifiedName()) && isChild(service, fqn)) {
                databases.putIfAbsent(fqn, new TreeSet<>());
            }
        });
        for (var database : databases.entrySet()) {
            pages(after -> client.listSchemasPage(database.getKey(), PAGE_SIZE, after), schema -> {
                String fqn = schema.getFullyQualifiedName();
                if (database.getKey().equals(schema.getDatabaseFullyQualifiedName())
                        && isChild(database.getKey(), fqn)) {
                    database.getValue().add(fqn);
                }
            });
        }
        progress.discovered(databases.values().stream().mapToInt(Set::size).sum());

        // A task reads one schema at a time, while the coordinator limits in-flight work
        // and joins fragments in catalog order, independent of worker completion order.
        Map<String, List<Path>> documents = new TreeMap<>();
        List<Callable<Void>> batch = new ArrayList<>(WORKERS);
        for (var database : databases.entrySet()) {
            List<Path> fragments = new ArrayList<>();
            documents.put(database.getKey(), fragments);
            for (String schema : database.getValue()) {
                Path fragment = Files.createTempFile(workDir, "schema-", ".md");
                fragments.add(fragment);
                batch.add(() -> {
                    writeSchema(schema, fragment, progress);
                    progress.schemaWritten();
                    return null;
                });
                if (batch.size() == WORKERS) {
                    finishBatch(workers, batch);
                }
            }
        }
        finishBatch(workers, batch);

        progress.packaging();
        String folder = fileSegment(name(service)) + "/";
        Set<String> filenames = new HashSet<>();
        try (var zip = new ZipOutputStream(Files.newOutputStream(archive))) {
            if (documents.isEmpty()) {
                zip.putNextEntry(new ZipEntry(folder + "README.md"));
                zip.write(("# " + markdown(name(service)) + "\n\n未发现已采集的数据库。\n")
                        .getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
            for (var document : documents.entrySet()) {
                String database = name(document.getKey());
                zip.putNextEntry(new ZipEntry(folder + uniqueMarkdownName(database, filenames)));
                zip.write(("# " + markdown(database) + "\n\n数据源：" + markdown(name(service)) + "\n\n")
                        .getBytes(StandardCharsets.UTF_8));
                for (Path fragment : document.getValue()) {
                    Files.copy(fragment, zip);
                    Files.delete(fragment);
                }
                zip.closeEntry();
            }
        }
    }

    private static void finishBatch(ExecutorService workers, List<Callable<Void>> batch) throws Exception {
        if (batch.isEmpty()) {
            return;
        }
        // invokeAll drains this batch before errors are propagated and temp files are removed.
        for (Future<Void> result : workers.invokeAll(batch)) {
            result.get();
        }
        batch.clear();
    }

    private void writeSchema(String schema, Path fragment, Progress progress) throws IOException {
        try (var writer = Files.newBufferedWriter(fragment)) {
            writer.write("## Schema：" + markdown(name(schema)) + "\n\n");
            pages(after -> client.listTablesPage(schema, true, PAGE_SIZE, after), table -> {
                if (isChild(schema, table.getFullyQualifiedName())) {
                    writeTable(writer, table);
                    progress.tableWritten();
                }
            });
        }
    }

    private static void writeTable(BufferedWriter writer, OpenMetadataTable table) throws IOException {
        writer.write("### 表：" + markdown(table.getName()) + "\n\n"
                + "- 全限定名：" + markdown(table.getFullyQualifiedName()) + "\n"
                + "- 表备注：" + description(table.getDescription()) + "\n"
                + "- 字段数：" + table.getColumns().size() + "\n\n"
                + "| 字段名 | 类型 | 备注 |\n| --- | --- | --- |\n");
        for (OpenMetadataColumn column : table.getColumns()) {
            String type = column.getDataTypeDisplay();
            if (type == null || type.isBlank()) {
                type = column.getDataType();
                if (type != null && column.getDataLength() != null && column.getDataLength() > 0) {
                    type += "(" + column.getDataLength() + ")";
                }
            }
            writer.write("| " + markdown(column.getName()) + " | " + markdown(type) + " | "
                    + description(column.getDescription()) + " |\n");
        }
        writer.newLine();
    }

    private static boolean isChild(String parent, String child) {
        if (child == null || !child.startsWith(parent + ".")) {
            return false;
        }
        return OpenMetadataFqn.parts(child.substring(parent.length() + 1)).size() == 1;
    }

    private static String name(String fqn) {
        return OpenMetadataFqn.unquote(OpenMetadataFqn.parts(fqn).getLast());
    }

    static String fileSegment(String value) {
        String safe = value.replaceAll("[\\p{Cntrl}<>:\"/\\\\|?*]", "_")
                .replaceAll("^[ .]+|[ .]+$", "");
        if (safe.isEmpty() || safe.matches("(?i)(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\\..*)?")) {
            safe = "_" + safe;
        }
        return safe;
    }

    private static String uniqueMarkdownName(String name, Set<String> used) {
        String base = fileSegment(name);
        String candidate = base + ".md";
        for (int suffix = 2; !used.add(candidate.toLowerCase(Locale.ROOT)); suffix++) {
            candidate = base + "-" + suffix + ".md";
        }
        return candidate;
    }

    private static String description(String value) {
        return value == null || value.isBlank() ? "（无描述）" : markdown(value);
    }

    private static String markdown(String value) {
        // Treat names and descriptions as text, including Markdown links, HTML and table separators.
        return value == null ? "" : value.replaceAll("[\\r\\n\\t]+", " ")
                .replaceAll("([\\\\`*_{}\\[\\]()#+!<>|&~])", "\\\\$1");
    }

    @FunctionalInterface
    private interface RowWriter<T> {
        void accept(T value) throws IOException;
    }

    private static <T> void pages(Function<String, OpenMetadataPage<T>> fetch, RowWriter<T> write)
            throws IOException {
        Set<String> cursors = new HashSet<>();
        String after = null;
        do {
            if (Thread.currentThread().isInterrupted()) {
                throw new IOException("Markdown export interrupted");
            }
            OpenMetadataPage<T> page = fetch.apply(after);
            for (T row : page.data()) {
                write.accept(row);
            }
            after = page.after();
            if (after != null && !cursors.add(after)) {
                throw new IOException("OpenMetadata export cursor repeated");
            }
        } while (after != null);
    }
}
