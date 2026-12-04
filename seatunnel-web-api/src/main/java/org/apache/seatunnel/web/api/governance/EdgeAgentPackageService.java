package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.compress.archivers.tar.*;
import org.apache.commons.compress.archivers.zip.*;
import org.apache.seatunnel.web.dao.entity.EdgeAgentPackageEntity;
import org.apache.seatunnel.web.dao.repository.EdgeAgentPackageDao;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;
import static org.apache.seatunnel.web.api.governance.GovernanceSupport.*;

/** 发行包始终按流读取；将配置直接写入单层归档，不创建含明文凭据的临时文件。 */
@Service
@Profile("mysql")
@RequiredArgsConstructor
@Slf4j
public class EdgeAgentPackageService {
    private static final long MAX_UPLOAD=500L*1024*1024, MAX_EXPANDED=2L*1024*1024*1024;
    private final EdgeAgentPackageDao packages;
    private final EdgeAgentReleaseStorage releaseStorage;
    @Value("${edge-agent.package-path:}") private String packagePath;

    public EdgeAgentPackageEntity current() {
        var active=packages.selectList(new QueryWrapper<EdgeAgentPackageEntity>().eq("active",true).orderByDesc("id").last("LIMIT 1"));
        if(!active.isEmpty()) { return active.getFirst(); }
        if(trim(packagePath)==null) { return null; }
        try {
            Path path=Path.of(packagePath).toAbsolutePath().normalize();
            if(!Files.isRegularFile(path)) { throw invalid("预置 Edge Agent 部署包不存在，请联系管理员"); }
            return metadata(path,path.getFileName().toString(),"3.0.0",1);
        } catch(IOException ex) { throw invalid("无法读取预置 Edge Agent 部署包"); }
    }
    @Transactional public synchronized EdgeAgentPackageEntity upload(MultipartFile upload,String version,Integer user) throws IOException {
        String name=upload.getOriginalFilename();
        if(name==null || !name.matches("[A-Za-z0-9_.-]+\\.(?:tar\\.gz|zip)") || name.contains("..")) { throw invalid("部署包文件名只允许字母数字及 ._-，格式为 tar.gz 或 zip"); }
        if(upload.isEmpty() || upload.getSize()>MAX_UPLOAD) { throw invalid("部署包大小必须在 0–500MB 之间"); }
        if(version==null || !version.matches("3\\.0\\.0(?:[-.][A-Za-z0-9_.-]+)?")) { throw invalid("请选择版本匹配的 SeaTunnel 3.0.0 Edge Agent 包"); }
        Path target=Files.createTempFile("edge-agent-release-", ".upload");
        try {
            try(var input=upload.getInputStream();var output=Files.newOutputStream(target)) { copyLimited(input,output,MAX_UPLOAD); }
            inspect(target,name,true);
            var metadata=metadata(target,name,version,user);
            String location=releaseStorage.upload(version + "/" + UUID.randomUUID() + "/" + name, target);
            metadata.setStoragePath(location);
            // Only publish a replacement when both storage and the database commit succeed.
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCompletion(int status) {
                    if (status == STATUS_COMMITTED) return;
                    try { releaseStorage.delete(location); }
                    catch (RuntimeException error) { log.warn("清理未发布的 Edge Agent 对象失败: {}", location); }
                }
            });
            for(var old:packages.selectList(new QueryWrapper<EdgeAgentPackageEntity>().eq("active",true))) { old.setActive(false); packages.updateById(old); }
            packages.insert(metadata);
            log.info("Edge Agent 部署包已托管: id={}, size={}, sha256={}, operator={}",metadata.getId(),metadata.getFileSize(),metadata.getSha256(),user);
            return metadata;
        } finally { Files.deleteIfExists(target); }
    }
    private EdgeAgentPackageEntity metadata(Path path,String name,String version,Integer user) throws IOException {
        var row=new EdgeAgentPackageEntity(); row.setName("SeaTunnel Edge Agent"); row.setVersion(version);
        row.setFileName(name); row.setStoragePath(path.toString()); row.setFileSize(Files.size(path));
        row.setCreateUserId(user); row.setActive(true);
        try {
            var digest=MessageDigest.getInstance("SHA-256");
            try(var in=new DigestInputStream(Files.newInputStream(path),digest)) { in.transferTo(OutputStream.nullOutputStream()); }
            row.setSha256(HexFormat.of().formatHex(digest.digest()));
        } catch(NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
        return row;
    }
    public void download(EdgeAgentPackageEntity hosted,OutputStream output) throws IOException {
        String location=hosted.getStoragePath();
        if (EdgeAgentReleaseStorage.handles(location)) { releaseStorage.download(location, output); }
        else { try(var input=Files.newInputStream(Path.of(location))) { input.transferTo(output); } }
    }
    void requireReadable(EdgeAgentPackageEntity hosted) {
        String location=hosted.getStoragePath();
        if (EdgeAgentReleaseStorage.handles(location)) {
            releaseStorage.requireReadable(location, hosted.getFileSize());
        } else if (!Files.isReadable(Path.of(location))) {
            throw invalid("本机旧发行包已不可用，请在发行包管理中重新上传");
        }
    }
    private record Entry(String name,long size,int mode,boolean directory) {}
    @FunctionalInterface private interface Visitor { void accept(Entry entry,InputStream input) throws IOException; }
    private static String safeName(String value) {
        String name=value;
        while(name.startsWith("./")) { name=name.substring(2); }
        if(name.isBlank()) { return ""; }
        if(name.startsWith("/") || name.contains("\\") || name.contains(":") || name.indexOf('\0')>=0
                || Arrays.asList(name.split("/")).contains("..")) { throw invalid("部署包包含不安全的归档路径"); }
        return name;
    }
    private void walk(Path path,String filename,Visitor visitor) throws IOException {
        long expanded=0; int count=0;
        if(filename.endsWith(".zip")) {
            try(var archive=new ZipArchiveInputStream(Files.newInputStream(path))) {
                ZipArchiveEntry entry;
                while((entry=archive.getNextZipEntry())!=null) {
                    if(++count>10000 || entry.isUnixSymlink() || !archive.canReadEntryData(entry)) { throw invalid("部署包包含不支持的归档项"); }
                    String name=safeName(entry.getName());
                    // Zip 的大小可能只在 data descriptor 中，先计数流，输出时再使用已知大小。
                    var limited=new CountingInput(archive,MAX_EXPANDED-expanded);
                    visitor.accept(new Entry(name,entry.getSize(),entry.getUnixMode(),entry.isDirectory()),limited);
                    limited.transferTo(OutputStream.nullOutputStream()); expanded+=limited.count;
                }
            }
        } else if(filename.endsWith(".tar.gz")) {
            try(var archive=new TarArchiveInputStream(new GZIPInputStream(Files.newInputStream(path)))) {
                TarArchiveEntry entry;
                while((entry=archive.getNextTarEntry())!=null) {
                    if(++count>10000 || !entry.isFile() && !entry.isDirectory() || entry.isSparse()) { throw invalid("部署包不允许链接、设备或稀疏文件"); }
                    expanded+=entry.getSize(); if(expanded>MAX_EXPANDED) { throw invalid("部署包展开后超过 2GB"); }
                    visitor.accept(new Entry(safeName(entry.getName()),entry.getSize(),entry.getMode(),entry.isDirectory()),archive);
                }
            }
        } else { throw invalid("仅支持 tar.gz 或 zip 发行包"); }
    }
    private String inspect(Path path,String filename,boolean uploading) throws IOException {
        String[] root={null}; boolean[] jar={false};
        walk(path,filename,(entry,input) -> {
            if (uploading && !entry.directory()) {
                if (entry.name().endsWith("README-deploy.txt")) {
                    throw invalid("请选择标准发行包，不能上传已生成的边缘部署包");
                }
                if (entry.name().endsWith("config/agent.yaml")) { requireTemplateYaml(input); }
            }
            if(entry.name().endsWith("bin/seatunnel-edge-agent.sh")) {
                String prefix=entry.name().substring(0,entry.name().length()-"bin/seatunnel-edge-agent.sh".length());
                if(root[0]!=null && !root[0].equals(prefix)) { throw invalid("部署包包含多个 Agent 根目录"); } root[0]=prefix;
            }
            if(entry.name().endsWith(".jar")) { jar[0]=true; }
        });
        if(root[0]==null || !jar[0]) { throw invalid("部署包缺少 bin/seatunnel-edge-agent.sh 或 Agent JAR"); }
        return root[0];
    }
    private static void requireTemplateYaml(InputStream input) throws IOException {
        // Reject credentials in the standard bundle's configuration before it enters object storage.
        var bytes=input.readNBytes(65_537);
        if (bytes.length > 65_536) { throw invalid("标准发行包的 agent.yaml 超过 64 KB"); }
        Object value;
        try { value=new Yaml(new SafeConstructor(new LoaderOptions())).load(new ByteArrayInputStream(bytes)); }
        catch (RuntimeException error) { throw invalid("标准发行包的 agent.yaml 格式不正确"); }
        if (value instanceof Map<?,?> config && config.get("output") instanceof Map<?,?> output) {
            for (String key:List.of("token","aes-secret-key-base64")) {
                Object material=output.get(key);
                if (material != null && !material.toString().isBlank()) {
                    throw invalid("标准发行包不能含有 Token 或加密密钥，请上传未配置的原始包");
                }
            }
        }
    }
    public void bundle(EdgeAgentPackageEntity hosted,String yaml,OutputStream output) throws IOException {
        if (!EdgeAgentReleaseStorage.handles(hosted.getStoragePath())) {
            bundle(Path.of(hosted.getStoragePath()), hosted.getFileName(), yaml, output);
            return;
        }
        // Stage only the standard release. The credential-bearing archive is never persisted.
        Path staged=Files.createTempFile("edge-agent-release-", ".download");
        try {
            try (var file=Files.newOutputStream(staged)) { download(hosted, file); }
            bundle(staged, hosted.getFileName(), yaml, output);
        } finally { Files.deleteIfExists(staged); }
    }
    private void bundle(Path path,String filename,String yaml,OutputStream output) throws IOException {
        String prefix=inspect(path,filename,false);
        try(var archive=new TarArchiveOutputStream(new GZIPOutputStream(output))) {
            archive.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX);
            Set<String> written=new HashSet<>();
            walk(path,filename,(entry,input) -> {
                if(!entry.name().startsWith(prefix)) { return; }
                String name=entry.name().substring(prefix.length());
                if(name.isBlank() || name.equals("config/agent.yaml") || name.equals("README-deploy.txt")) { return; }
                if(!written.add(name)) { throw invalid("部署包包含重复路径"); }
                // ZIP streaming entry 长度未必预先提供，使用不含凭据的临时文件测量该项。
                if(entry.size()<0 && !entry.directory()) {
                    Path staged=Files.createTempFile("edge-agent-entry-",".bin");
                    try { try(var file=Files.newOutputStream(staged)) { copyLimited(input,file,MAX_EXPANDED); }
                        try(var file=Files.newInputStream(staged)) { write(archive,name,Files.size(staged),mode(name,entry.mode()),false,file); }
                    } finally { Files.deleteIfExists(staged); }
                } else { write(archive,name,entry.size(),mode(name,entry.mode()),entry.directory(),input); }
            });
            writeText(archive,"config/agent.yaml",yaml,0600);
            writeText(archive,"README-deploy.txt","部署指引\n1. 解压本归档一次，进入 bin/ 所在目录。\n2. 执行 bash bin/seatunnel-edge-agent.sh start\n3. 检查 log/edge-agent.log 中 BOOTSTRAP_READY\n停止：bash bin/seatunnel-edge-agent.sh stop\n状态：bash bin/seatunnel-edge-agent.sh status\n升级时保留 input.id 与 data/wal.db，避免丢失读取位点。\n",0644);
            archive.finish();
        }
    }
    private static int mode(String name,int original) { return name.startsWith("bin/") && name.endsWith(".sh")?0755:original==0?0644:original&0777; }
    private static void writeText(TarArchiveOutputStream out,String name,String text,int mode) throws IOException {
        byte[] bytes=text.getBytes(StandardCharsets.UTF_8); write(out,name,bytes.length,mode,false,new ByteArrayInputStream(bytes));
    }
    private static void write(TarArchiveOutputStream out,String name,long size,int mode,boolean directory,InputStream input) throws IOException {
        var entry=new TarArchiveEntry(directory && !name.endsWith("/")?name+"/":name); entry.setMode(directory?0755:mode); entry.setSize(directory?0:size);
        out.putArchiveEntry(entry); if(!directory) { copyLimited(input,out,size); } out.closeArchiveEntry();
    }
    private static void copyLimited(InputStream in,OutputStream out,long maximum) throws IOException {
        byte[] buffer=new byte[65536]; long total=0; int n;
        while((n=in.read(buffer))!=-1) { total+=n; if(total>maximum) { throw invalid("归档数据超出允许大小"); } out.write(buffer,0,n); }
    }
    private static final class CountingInput extends FilterInputStream {
        private final long maximum; private long count;
        CountingInput(InputStream in,long maximum) { super(in); this.maximum=maximum; }
        @Override public int read() throws IOException { int value=in.read(); if(value>=0) { check(1); } return value; }
        @Override public int read(byte[] bytes,int offset,int length) throws IOException { int n=in.read(bytes,offset,length); if(n>0) { check(n); } return n; }
        private void check(int n) { count+=n; if(count>maximum) { throw invalid("部署包展开后超过 2GB"); } }
        @Override public void close() { /* 单个 entry 不能关闭底层归档流。 */ }
    }
}
