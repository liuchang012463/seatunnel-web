package org.apache.seatunnel.web.api.governance;

import org.apache.commons.compress.archivers.tar.*;
import org.apache.seatunnel.web.dao.entity.EdgeAgentPackageEntity;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.apache.seatunnel.web.dao.repository.EdgeAgentPackageDao;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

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
        new EdgeAgentPackageService(null, null).bundle(pkg,"output:\n  token: actual-test-token\n",output);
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
        assertThrows(RuntimeException.class,() -> new EdgeAgentPackageService(null, null).bundle(pkg,"secret",new ByteArrayOutputStream()));
    }
    @Test void convertsZipDistributionToSingleLayerTarGzip() throws Exception {
        var path=temp.resolve("agent.zip");
        try(var zip=new ZipOutputStream(Files.newOutputStream(path))) {
            for(String name:List.of("agent/bin/seatunnel-edge-agent.sh","agent/lib/fixture-agent.jar")) {
                zip.putNextEntry(new ZipEntry(name)); zip.write("fixture".getBytes(StandardCharsets.UTF_8)); zip.closeEntry();
            }
        }
        var pkg=new EdgeAgentPackageEntity(); pkg.setFileName("agent.zip"); pkg.setStoragePath(path.toString());
        var output=new ByteArrayOutputStream(); new EdgeAgentPackageService(null, null).bundle(pkg,"agent: {}",output);
        assertTrue(output.size()>0);
    }
    @Test void rejectsConfiguredBundleWithoutWritingToStorage() throws Exception {
        var store=mock(EdgeAgentReleaseStorage.class);
        var dao=mock(EdgeAgentPackageDao.class);
        var service=new EdgeAgentPackageService(dao,store);
        assertThrows(RuntimeException.class, () -> service.upload(distribution("output:\n  token: fixture-token\n"),"3.0.0",1));
        verifyNoInteractions(store,dao);
    }
    @Test void failedUploadDoesNotDeactivateOldRelease() throws Exception {
        var store=mock(EdgeAgentReleaseStorage.class);
        var dao=mock(EdgeAgentPackageDao.class);
        when(store.upload(anyString(),any())).thenThrow(new IOException("unavailable"));
        assertThrows(IOException.class, () -> new EdgeAgentPackageService(dao,store).upload(distribution("output: {}\n"),"3.0.0",1));
        verifyNoInteractions(dao);
    }
    @Test void successfulReleasePersistsOnlyObjectLocation() throws Exception {
        var store=mock(EdgeAgentReleaseStorage.class);
        var dao=mock(EdgeAgentPackageDao.class);
        String location="s3://seatunnel-edge-agent-releases/3.0.0/fixture/agent.tar.gz";
        when(store.upload(anyString(),any())).thenReturn(location);
        when(dao.selectList(any())).thenReturn(List.of());
        TransactionSynchronizationManager.initSynchronization();
        try {
            var saved=new EdgeAgentPackageService(dao,store).upload(distribution("output: {}\n"),"3.0.0",1);
            assertEquals(location,saved.getStoragePath());
            verify(dao).insert(saved);
            for(var sync:TransactionSynchronizationManager.getSynchronizations()) { sync.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK); }
            verify(store).delete(location);
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }
    private static MockMultipartFile distribution(String yaml) throws IOException {
        var bytes=new ByteArrayOutputStream();
        try (var tar=new TarArchiveOutputStream(new GZIPOutputStream(bytes))) {
            entry(tar,"agent/bin/seatunnel-edge-agent.sh","fixture",0755);
            entry(tar,"agent/starter/fixture-agent.jar","fixture",0644);
            entry(tar,"agent/config/agent.yaml",yaml,0644);
        }
        return new MockMultipartFile("file","agent.tar.gz","application/gzip", bytes.toByteArray());
    }
    private static void entry(TarArchiveOutputStream tar,String name,String content,int mode) throws IOException {
        byte[] bytes=content.getBytes(StandardCharsets.UTF_8); var entry=new TarArchiveEntry(name); entry.setMode(mode); entry.setSize(bytes.length); entry.addPaxHeader("mtime", "1712345678.123456");
        tar.putArchiveEntry(entry); tar.write(bytes); tar.closeArchiveEntry();
    }
}
