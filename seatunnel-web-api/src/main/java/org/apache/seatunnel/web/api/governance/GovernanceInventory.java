package org.apache.seatunnel.web.api.governance;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;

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
        Map<String, Long> counts = new HashMap<>();
        countTasks("t_seatunnel_web_job_definition", "t_seatunnel_web_job_definition_content", counts);
        countTasks("t_seatunnel_web_streaming_job_definition", "t_seatunnel_web_streaming_job_definition_content", counts);
        Long edge = jdbc.queryForObject("SELECT COUNT(*) FROM t_seatunnel_web_cloud_edge_task WHERE deleted=0", Long.class);
        counts.put("EDGESOCKET", edge == null ? 0L : edge);
        return counts;
    }

    private void countTasks(String table, String content, Map<String, Long> counts) {
        jdbc.query("""
                SELECT job.mode, job.source_type, job.sink_type, body.definition_content
                FROM %s job
                LEFT JOIN %s body ON body.job_definition_id = job.id AND body.version = job.job_version
                """.formatted(table, content), row -> {
            var chain = taskProtocols.inspect(row.getString("mode"), row.getString("definition_content"),
                    row.getString("source_type"), row.getString("sink_type"));
            var types = new HashSet<>(chain.source());
            types.addAll(chain.target());
            types.forEach(type -> counts.merge(type, 1L, Long::sum));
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
