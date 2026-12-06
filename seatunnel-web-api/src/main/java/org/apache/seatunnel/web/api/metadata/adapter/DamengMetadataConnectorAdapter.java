package org.apache.seatunnel.web.api.metadata.adapter;

import org.apache.seatunnel.web.spi.enums.DbType;
import org.springframework.stereotype.Component;

/** Uses the verified CustomDatabase DamengSource shipped in the 2.0.4.x image. */
@Component
public class DamengMetadataConnectorAdapter extends CustomDatabaseMetadataConnectorAdapter {

    @Override
    public DbType dataSourceType() {
        return DbType.DAMENG;
    }

    @Override
    protected String sourcePythonClass() {
        return "dameng_connector.dameng_source.DamengSource";
    }

    @Override
    protected boolean includeDatabase() {
        // Dameng's 2.0.4 custom connector treats the database option as a
        // JDBC schema and rejects the conventional DAMENG URL segment.
        return false;
    }
    @Override
    protected boolean useDatasourceSchemaFilter() {
        // Discover all schemas visible to this account; the saved SeaTunnel schema is unchanged.
        return false;
    }
}
