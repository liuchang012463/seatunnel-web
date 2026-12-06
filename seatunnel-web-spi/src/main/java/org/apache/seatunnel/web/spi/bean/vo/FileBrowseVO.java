package org.apache.seatunnel.web.spi.bean.vo;

import java.util.List;

/** One level of a file datasource, with a parent only inside the configured root. */
public record FileBrowseVO(
        String rootPath, String currentPath, String parentPath, List<FileEntryVO> entries) {}
