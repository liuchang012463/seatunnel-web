package org.apache.seatunnel.web.api.governance;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.typesafe.config.ConfigFactory;
import com.typesafe.config.ConfigIncludeContext;
import com.typesafe.config.ConfigIncluder;
import com.typesafe.config.ConfigIncluderClasspath;
import com.typesafe.config.ConfigIncluderFile;
import com.typesafe.config.ConfigIncluderURL;
import com.typesafe.config.ConfigObject;
import com.typesafe.config.ConfigParseOptions;
import lombok.RequiredArgsConstructor;
import org.apache.seatunnel.web.core.job.handler.script.ScriptJobDefinitionParser;
import org.springframework.stereotype.Component;

import java.io.File;
import java.net.URL;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

@Component
@RequiredArgsConstructor
public class TaskProtocols {

    private final ObjectMapper mapper;
    private final ScriptJobDefinitionParser scripts;

    public record Chain(Set<String> source, Set<String> target) {
    }

    Chain inspect(String mode, String content, String sourceType, String targetType) {
        var source = new LinkedHashSet<String>();
        var target = new LinkedHashSet<String>();
        try {
            if (content != null && !content.isBlank()) {
                JsonNode definition = mapper.readTree(content);
                switch (mode == null ? "" : mode) {
                    case "SCRIPT" -> {
                        String script = definition.path("hoconContent").asText();
                        readScript(script, sourceType, targetType, source, target);
                    }
                    case "GUIDE_MULTI" -> {
                        addEndpoint(source, definition.path("source"));
                        addEndpoint(target, definition.path("target"));
                    }
                    default -> {
                        for (JsonNode node : definition.path("nodes")) {
                            JsonNode data = node.path("data");
                            switch (data.path("nodeType").asText().toLowerCase(Locale.ROOT)) {
                                case "source" -> addEndpoint(source, data);
                                case "sink" -> addEndpoint(target, data);
                                default -> { }
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // 旧任务可能没有可解析的配置，改用已存的端点摘要，不读取或记录脚本内容。
        }
        addFallback(source, sourceType);
        addFallback(target, targetType);
        return new Chain(source, target);
    }

    public Chain inspectScript(String script) {
        var source = new LinkedHashSet<String>();
        var target = new LinkedHashSet<String>();
        try {
            if (script != null && !script.isBlank() && script.length() <= 262144) {
                readScript(script, null, null, source, target);
            }
        } catch (RuntimeException ignored) {
            // 未编辑完成的脚本暂不推荐规则。
        }
        return new Chain(source, target);
    }

    private void readScript(String script, String sourceType, String targetType, Set<String> source, Set<String> target) {
        if (script.isBlank()) {
            return;
        }
        var config = ConfigFactory.parseString(script,
                ConfigParseOptions.defaults().setIncluder(new NoIncludes()));
        for (var plugin : scripts.getPluginConfigs(config, "source")) {
            add(source, canonical(configValue(plugin.getConfig().root(), sourceType), plugin.getPluginName()));
        }
        for (var plugin : scripts.getPluginConfigs(config, "sink")) {
            add(target, canonical(configValue(plugin.getConfig().root(), targetType), plugin.getPluginName()));
        }
    }

    private String configValue(ConfigObject config, String fallback) {
        for (String key : new String[] {"dbType", "db_type", "datasourceType"}) {
            var value = config.get(key);
            if (value != null && value.unwrapped() instanceof String name) {
                return name;
            }
        }
        for (String key : new String[] {"url", "base-url"}) {
            var value = config.get(key);
            if (value != null && value.unwrapped() instanceof String url) {
                String lower = url.toLowerCase(Locale.ROOT);
                if (lower.startsWith("jdbc:mysql:")) return "MYSQL";
                if (lower.startsWith("jdbc:postgresql:")) return "POSTGRE_SQL";
                if (lower.startsWith("jdbc:vastbase:")) return "VASTBASE";
                if (lower.startsWith("jdbc:dm:")) return "DAMENG";
                if (lower.startsWith("jdbc:kingbase")) return "KINGBASE";
                if (lower.startsWith("jdbc:oracle:")) return "ORACLE";
            }
        }
        return fallback != null && !fallback.contains(",") ? fallback : null;
    }

    private static void addEndpoint(Set<String> target, JsonNode entry) {
        JsonNode config = entry.path("config");
        String dbType = first(entry.path("dbType").asText(), config.path("dbType").asText());
        String plugin = first(entry.path("pluginName").asText(), config.path("pluginName").asText(),
                entry.path("connectorType").asText(), config.path("connectorType").asText());
        add(target, canonical(dbType, plugin));
    }

    static String canonical(String dbType, String pluginName) {
        String plugin = GovernanceSupport.upper(pluginName);
        String direct = switch (plugin) {
            case "MYSQL-CDC" -> "MYSQL-CDC";
            case "POSTGRES-CDC", "POSTGRESQL-CDC" -> "POSTGRESQL-CDC";
            case "S3FILE" -> "S3";
            case "FTPFILE" -> "FTP";
            case "SFTPFILE" -> "SFTP";
            case "HTTP", "KAFKA", "DORIS", "ELASTICSEARCH", "EDGESOCKET" -> plugin;
            default -> null;
        };
        if (direct != null) {
            return direct;
        }
        String type = GovernanceSupport.upper(dbType);
        if (type.isEmpty()) {
            type = plugin.startsWith("JDBC-") ? plugin.substring(5) : plugin;
        }
        return switch (type) {
            case "MINIO", "S3FILE" -> "S3";
            case "FTPFILE" -> "FTP";
            case "SFTPFILE" -> "SFTP";
            case "POSTGRESQL", "POSTGRES" -> "POSTGRE_SQL";
            case "POSTGRES-CDC", "POSTGRESQL-CDC" -> "POSTGRESQL-CDC";
            default -> type;
        };
    }

    private static void addFallback(Set<String> codes, String fallback) {
        if (codes.isEmpty() && fallback != null) {
            Arrays.stream(fallback.split(",")).forEach(type -> add(codes, canonical(type, null)));
        }
    }

    private static String first(String... values) {
        return Arrays.stream(values).filter(value -> !value.isBlank()).findFirst().orElse(null);
    }

    private static void add(Set<String> codes, String code) {
        if (!code.isEmpty()) {
            codes.add(code);
        }
    }

    private static final class NoIncludes
            implements ConfigIncluder, ConfigIncluderFile, ConfigIncluderURL, ConfigIncluderClasspath {
        @Override
        public ConfigIncluder withFallback(ConfigIncluder fallback) {
            return this;
        }

        @Override
        public ConfigObject include(ConfigIncludeContext context, String what) {
            return ConfigFactory.empty().root();
        }

        @Override
        public ConfigObject includeFile(ConfigIncludeContext context, File what) {
            return ConfigFactory.empty().root();
        }

        @Override
        public ConfigObject includeURL(ConfigIncludeContext context, URL what) {
            return ConfigFactory.empty().root();
        }

        @Override
        public ConfigObject includeResources(ConfigIncludeContext context, String what) {
            return ConfigFactory.empty().root();
        }
    }
}
