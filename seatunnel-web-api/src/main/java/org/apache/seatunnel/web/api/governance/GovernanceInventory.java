package org.apache.seatunnel.web.api.governance;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

@Component
@RequiredArgsConstructor
class GovernanceInventory {

    private final JdbcTemplate jdbc;
    private final TaskProtocols taskProtocols;

    Map<String, Long> dataSourceCounts() {
        Map<String, Long> counts = new HashMap<>();
        jdbc.query("SELECT db_type, COUNT(*) AS total FROM t_seatunnel_web_datasource GROUP BY db_type", row -> {
            String type = GovernanceSupport.upper(row.getString("db_type"));
            counts.put(type, row.getLong("total"));
        });
        return counts;
    }

    Map<String, Long> taskCounts() {
        return taskInventory(Set.of()).byProtocol();
    }

    record TaskInventory(Map<String, Long> byProtocol, long batch, long streaming, long edge) {}

    TaskInventory taskInventory(Set<String> builtInCodes) {
        Map<String, Long> counts = new HashMap<>();
        long batch = countTasks("t_seatunnel_web_job_definition", "t_seatunnel_web_job_definition_content", counts, builtInCodes);
        long streaming = countTasks("t_seatunnel_web_streaming_job_definition", "t_seatunnel_web_streaming_job_definition_content", counts, builtInCodes);
        Long edge = jdbc.queryForObject("SELECT COUNT(*) FROM t_seatunnel_web_cloud_edge_task WHERE deleted=0", Long.class);
        long edgeCount = edge == null ? 0L : edge;
        counts.put("EDGESOCKET", edgeCount);
        return new TaskInventory(counts, batch, streaming, builtInCodes.contains("EDGESOCKET") ? edgeCount : 0L);
    }

    private long countTasks(String table, String content, Map<String, Long> counts, Set<String> builtInCodes) {
        return jdbc.query("""
                SELECT job.mode, job.source_type, job.sink_type, body.definition_content
                FROM %s job
                LEFT JOIN %s body ON body.job_definition_id = job.id AND body.version = job.job_version
                """.formatted(table, content), rows -> {
            long linked = 0;
            while (rows.next()) {
                var chain = taskProtocols.inspect(rows.getString("mode"), rows.getString("definition_content"),
                        rows.getString("source_type"), rows.getString("sink_type"));
                var types = new HashSet<>(chain.source());
                types.addAll(chain.target());
                types.forEach(type -> counts.merge(type, 1L, Long::sum));
                // 同一任务可以连接不同协议，但运行模式和总数只记一次。
                if (types.stream().anyMatch(builtInCodes::contains)) { linked++; }
            }
            return linked;
        });
    }

    long taskTotal() {
        Long count = jdbc.queryForObject("""
                SELECT (SELECT COUNT(*) FROM t_seatunnel_web_job_definition
                        WHERE task_type = 'BATCH'
                           OR (task_type IS NULL AND COALESCE(mode, '') <> 'FILE_SYNC'
                               AND COALESCE(source_type, '') NOT IN ('WEB_UPLOAD', 'FILE_RESOURCE', 'LOCAL_FILE')))
                     + (SELECT COUNT(*) FROM t_seatunnel_web_streaming_job_definition)
                """, Long.class);
        return count == null ? 0L : count;
    }
}
