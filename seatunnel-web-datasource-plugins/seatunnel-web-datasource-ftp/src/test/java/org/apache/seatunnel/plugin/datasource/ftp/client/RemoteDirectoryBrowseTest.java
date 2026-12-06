package org.apache.seatunnel.plugin.datasource.ftp.client;

import org.apache.seatunnel.plugin.datasource.ftp.catalog.RemoteFileCatalog;
import org.apache.seatunnel.plugin.datasource.ftp.param.FtpConnectionParam;
import org.apache.seatunnel.plugin.datasource.ftp.param.RemoteFileConnectionParam;
import org.apache.seatunnel.plugin.datasource.ftp.param.SftpConnectionParam;
import org.apache.seatunnel.web.spi.bean.vo.FileEntryVO;
import org.apache.seatunnel.web.spi.datasource.ConnectionParam;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.ArrayList;

import static org.junit.jupiter.api.Assertions.*;

class RemoteDirectoryBrowseTest {
    @Test
    void resolvesRootAndParentForBothProtocolsWithoutListingOutside() {
        for (RemoteFileConnectionParam param : List.of(new FtpConnectionParam(), new SftpConnectionParam())) {
            param.setBasePath("/partner/incoming/");
            var paths = new ArrayList<String>();
            var client = new RemoteFileClient() {
                @Override
                public boolean checkDataSourceConnectivity(ConnectionParam connection) {
                    return true;
                }

                @Override
                public List<FileEntryVO> listEntries(RemoteFileConnectionParam connection, String path) {
                    paths.add(path);
                    return List.of();
                }
            };
            var catalog = new RemoteFileCatalog(param, client);
            var root = catalog.browse("/");
            assertEquals("/partner/incoming", root.rootPath());
            assertEquals(root.rootPath(), root.currentPath());
            assertNull(root.parentPath());
            assertEquals(root.rootPath(), catalog.browse("/partner/incoming/weekly").parentPath());
            assertEquals("/partner/incoming/weekly",
                    catalog.browse("/partner/incoming/weekly/2026/").parentPath());
            assertThrows(IllegalArgumentException.class, () -> catalog.browse("/partner"));
            assertThrows(IllegalArgumentException.class, () -> catalog.browse("/partner/incoming2"));
            assertThrows(IllegalArgumentException.class, () -> catalog.browse("/partner/incoming/../archive"));
            assertEquals(List.of("/partner/incoming", "/partner/incoming/weekly", "/partner/incoming/weekly/2026"), paths);
        }
    }
}
