package org.apache.seatunnel.web.api.governance;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.common.enums.UserType;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.User;
import org.apache.seatunnel.web.spi.bean.dto.governance.GovernancePageDTO;

import java.util.List;
import java.util.Locale;
import java.util.function.Function;

import static org.apache.seatunnel.web.spi.enums.Status.REQUEST_PARAMS_NOT_VALID_ERROR;

final class GovernanceSupport {

    private GovernanceSupport() {
    }

    static void requireAdmin(CurrentUserProvider users) {
        User user = users.requireCurrentUser();
        if (user.getUserType() != UserType.ADMIN_USER) {
            throw new ServiceException(403, "需要管理员权限");
        }
    }

    static ServiceException invalid(String message) {
        return new ServiceException(REQUEST_PARAMS_NOT_VALID_ERROR.getCode(), message);
    }

    static ServiceException conflict(String message) {
        return new ServiceException(409, message);
    }

    static <T> T required(T value, String message) {
        if (value == null) {
            throw invalid(message);
        }
        return value;
    }

    static String upper(String text) {
        return text == null ? "" : text.trim().toUpperCase(Locale.ROOT);
    }

    static String trim(String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }

    static <T> Page<T> page(GovernancePageDTO query) {
        int pageNo = query.getPageNo() == null ? 1 : Math.max(1, query.getPageNo());
        int pageSize = query.getPageSize() == null ? 10 : Math.max(1, Math.min(100, query.getPageSize()));
        return new Page<>(pageNo, pageSize);
    }

    static <T, R> IPage<R> convert(IPage<T> page, Function<T, R> mapper) {
        List<R> records = page.getRecords().stream().map(mapper).toList();
        Page<R> result = new Page<>(page.getCurrent(), page.getSize(), page.getTotal());
        result.setRecords(records);
        return result;
    }
}
