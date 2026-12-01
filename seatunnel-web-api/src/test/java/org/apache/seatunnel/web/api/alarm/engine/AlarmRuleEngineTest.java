package org.apache.seatunnel.web.api.alarm.engine;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.seatunnel.plugin.alarm.api.AlarmChannel;
import org.apache.seatunnel.plugin.alarm.api.AlarmResult;
import org.apache.seatunnel.web.api.alarm.event.JobStatusChangedEvent;
import org.apache.seatunnel.web.api.alarm.plugin.AlarmPluginManager;
import org.apache.seatunnel.web.api.alarm.repository.AlarmRuleTargetRepository;
import org.apache.seatunnel.web.api.alarm.repository.AlarmTarget;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceBasic;
import org.apache.seatunnel.web.api.alarm.repository.JobInstanceLookup;
import org.apache.seatunnel.web.common.enums.JobStatus;
import org.apache.seatunnel.web.common.enums.ReleaseState;
import org.apache.seatunnel.web.dao.entity.AlarmRecordEntity;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AlarmRuleEngineTest {

    @Test
    void dispatchesOfflineImportFailureAndPersistsOccurredTimeDistinctFromSentTime() {
        AlarmRuleTargetRepository ruleRepository = mock(AlarmRuleTargetRepository.class);
        JobInstanceLookup lookup = mock(JobInstanceLookup.class);
        AlarmPluginManager pluginManager = mock(AlarmPluginManager.class);
        AlarmChannel channel = mock(AlarmChannel.class);

        Date occurredAt = new Date(1_760_000_000_000L);
        JobStatusChangedEvent event = new JobStatusChangedEvent(
                this, 501L, 401L, JobStatus.FAILED, JobStatus.RUNNING,
                "dmp restore exited with code 1", null, occurredAt, "OFFLINE_IMPORT");

        JobInstanceBasic basic = JobInstanceBasic.builder()
                .jobInstanceId(501L)
                .jobDefinitionId(401L)
                .jobName("test_kingbase_dmp_20261111")
                .jobMode("OFFLINE_IMPORT")
                .releaseState(ReleaseState.ONLINE)
                .occurredTime(occurredAt)
                .build();

        when(lookup.lookup(event)).thenReturn(basic);
        when(ruleRepository.findMatchedTargets(401L, "FAILED")).thenReturn(List.of(
                AlarmTarget.builder()
                        .ruleId(1L)
                        .ruleName("默认失败告警")
                        .severity("CRITICAL")
                        .channels(List.of(AlarmTarget.AlarmTargetChannel.builder()
                                .channelId(1L)
                                .channelType("WEBHOOK")
                                .configJson("{\"url\":\"http://127.0.0.1:9527/api/v1/alarm/webhook/default\"}")
                                .build()))
                        .build()));
        when(pluginManager.getChannel("WEBHOOK")).thenReturn(channel);
        when(channel.process(any())).thenReturn(AlarmResult.success("delivered"));

        AlarmRuleEngine engine = new AlarmRuleEngine(
                ruleRepository, lookup, new ObjectMapper(), pluginManager);
        engine.dispatch(event);

        ArgumentCaptor<AlarmRecordEntity> recordCaptor = ArgumentCaptor.forClass(AlarmRecordEntity.class);
        verify(ruleRepository).saveRecord(recordCaptor.capture());

        AlarmRecordEntity saved = recordCaptor.getValue();
        assertEquals(501L, saved.getJobInstanceId());
        assertEquals(401L, saved.getJobDefinitionId());
        assertEquals("test_kingbase_dmp_20261111", saved.getJobName());
        assertEquals("FAILED", saved.getNewStatus());
        assertEquals(1, saved.getSuccess());
        assertEquals(occurredAt, saved.getOccurredTime());
        assertNotNull(saved.getSentTime());
        assertTrue(saved.getSentTime().after(occurredAt));
        assertTrue(saved.getContent().contains("异常发生时间:"));
        assertTrue(saved.getContent().contains("离线文件导入 (OFFLINE_IMPORT)"));
    }
}
