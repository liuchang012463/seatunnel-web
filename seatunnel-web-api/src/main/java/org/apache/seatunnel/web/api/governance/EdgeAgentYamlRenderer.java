package org.apache.seatunnel.web.api.governance;

import com.typesafe.config.ConfigFactory;
import org.apache.seatunnel.web.dao.entity.EdgeAgentConfigEntity;
import org.springframework.stereotype.Component;
import org.yaml.snakeyaml.DumperOptions;
import org.yaml.snakeyaml.Yaml;
import java.util.*;

/** 与安全加密页共用双端配置约定。使用 YAML 序列化器正确转义路径和令牌。 */
@Component
public class EdgeAgentYamlRenderer {
    public String render(EdgeAgentConfigEntity config, String token, String secret, List<String> paths) {
        Map<String,Object> root = new LinkedHashMap<>();
        root.put("agent",Map.of("id",config.getAgentId(),"delivery-guarantee",config.getDeliveryGuarantee()));
        Map<String,Object> input = new LinkedHashMap<>(Map.of("type","file","id",config.getInputId(),"paths",paths));
        if (Boolean.TRUE.equals(config.getReadFromBeginning())) { input.put("read-from-beginning",true); }
        root.put("input",input);
        Map<String,Object> output = new LinkedHashMap<>();
        output.put("type","transport"); output.put("endpoint",config.getEndpoint());
        output.put("auth-type","token"); output.put("token",token); output.put("packet-mode",config.getPacketMode());
        output.put("encryption",secret==null?"none":"aes_gcm");
        if(secret!=null) { output.put("aes-secret-key-base64",secret); }
        root.put("output",output);
        if("BEST_EFFORT".equals(config.getDeliveryGuarantee())) {
            root.put("queue",Map.of("sqlite-path",config.getWalSqlitePath()));
        }
        if(config.getRetryOptionsJson()!=null && !config.getRetryOptionsJson().isBlank()) {
            root.put("retry",ConfigFactory.parseString(config.getRetryOptionsJson()).root().unwrapped());
        }
        var options = new DumperOptions(); options.setDefaultFlowStyle(DumperOptions.FlowStyle.BLOCK);
        options.setIndent(2); options.setPrettyFlow(true);
        return new Yaml(options).dump(root);
    }
    static Map<String,String> fragments(Integer port, boolean encrypted) {
        int listen=port==null?9999:port;
        String hocon="source {\n  EdgeSocket {\n    port = "+listen+"\n    auth_type = \"TOKEN\"\n    token = \"<已签发 Auth Token>\"\n    packet_mode = \"PACKET\"\n"
                +(encrypted?"    secret_key = \"<关联 AES-256-GCM Base64 密钥>\"\n":"")+"  }\n}\n";
        var config=new EdgeAgentConfigEntity(); config.setAgentId("edge-agent-01"); config.setInputId("edge-source-01");
        config.setDeliveryGuarantee("BEST_EFFORT"); config.setPacketMode("PACKET"); config.setWalSqlitePath("data/wal.db");
        config.setEndpoint("<引擎主机地址>:"+listen);
        return Map.of("hocon",hocon,"agentYaml",new EdgeAgentYamlRenderer().render(config,"<已签发 Auth Token>",
                encrypted?"<关联 AES-256-GCM Base64 密钥>":null,List.of("/var/log/app/*.log")));
    }
}
