package org.apache.seatunnel.web.api.governance;

import org.apache.commons.compress.archivers.tar.*;
import org.apache.seatunnel.web.dao.entity.EdgeAgentPackageEntity;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import static org.junit.jupiter.api.Assertions.*;

class EdgeAgentPackageServiceTest {
    @TempDir Path temp;
    @Test void injectsYamlInSingleLayerAndPreservesExecutableScripts() throws Exception {
        var path=temp.resolve("agent.tar.gz");
        try(var tar=new TarArchiveOutputStream(new GZIPOutputStream(Files.newOutputStream(path)))) {
            entry(tar,"apache-agent/bin/seatunnel-edge-agent.sh","#!/bin/sh\n",0644);
            entry(tar,"apache-agent/lib/fixture-agent.jar","fixture",0644);
            entry(tar,"apache-agent/config/agent.yaml","old: config",0644);
        }
        var pkg=new EdgeAgentPackageEntity(); pkg.setFileName("agent.tar.gz"); pkg.setStoragePath(path.toString());
        var output=new ByteArrayOutputStream();
        new EdgeAgentPackageService(null).bundle(pkg,"output:\n  token: actual-test-token\n",output);
        var names=new HashSet<String>();
        try(var tar=new TarArchiveInputStream(new GZIPInputStream(new ByteArrayInputStream(output.toByteArray())))) {
            TarArchiveEntry entry;
            while((entry=tar.getNextTarEntry())!=null) {
                names.add(entry.getName());
                if(entry.getName().equals("bin/seatunnel-edge-agent.sh")) assertEquals(0755,entry.getMode());
                if(entry.getName().equals("config/agent.yaml")) {
                    assertEquals(0600,entry.getMode()); assertTrue(new String(tar.readAllBytes(),StandardCharsets.UTF_8).contains("actual-test-token"));
                }
            }
        }
        assertEquals(Set.of("bin/seatunnel-edge-agent.sh","lib/fixture-agent.jar","config/agent.yaml","README-deploy.txt"),names);
    }
    @Test void rejectsTraversalBeforeWritingBundle() throws Exception {
        var path=temp.resolve("bad.tar.gz");
        try(var tar=new TarArchiveOutputStream(new GZIPOutputStream(Files.newOutputStream(path)))) { entry(tar,"../outside","bad",0644); }
        var pkg=new EdgeAgentPackageEntity(); pkg.setFileName("bad.tar.gz"); pkg.setStoragePath(path.toString());
        assertThrows(RuntimeException.class,() -> new EdgeAgentPackageService(null).bundle(pkg,"secret",new ByteArrayOutputStream()));
    }
    @Test void convertsZipDistributionToSingleLayerTarGzip() throws Exception {
        var path=temp.resolve("agent.zip");
        try(var zip=new ZipOutputStream(Files.newOutputStream(path))) {
            for(String name:List.of("agent/bin/seatunnel-edge-agent.sh","agent/lib/fixture-agent.jar")) {
                zip.putNextEntry(new ZipEntry(name)); zip.write("fixture".getBytes(StandardCharsets.UTF_8)); zip.closeEntry();
            }
        }
        var pkg=new EdgeAgentPackageEntity(); pkg.setFileName("agent.zip"); pkg.setStoragePath(path.toString());
        var output=new ByteArrayOutputStream(); new EdgeAgentPackageService(null).bundle(pkg,"agent: {}",output);
        assertTrue(output.size()>0);
    }
    private static void entry(TarArchiveOutputStream tar,String name,String content,int mode) throws IOException {
        byte[] bytes=content.getBytes(StandardCharsets.UTF_8); var entry=new TarArchiveEntry(name); entry.setMode(mode); entry.setSize(bytes.length); entry.addPaxHeader("mtime", "1712345678.123456");
        tar.putArchiveEntry(entry); tar.write(bytes); tar.closeArchiveEntry();
    }
}
