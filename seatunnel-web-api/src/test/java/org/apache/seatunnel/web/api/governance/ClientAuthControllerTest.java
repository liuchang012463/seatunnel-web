package org.apache.seatunnel.web.api.governance;

import org.apache.seatunnel.web.api.security.CurrentUserProvider;
import org.apache.seatunnel.web.common.enums.UserType;
import org.apache.seatunnel.web.core.exceptions.ServiceException;
import org.apache.seatunnel.web.dao.entity.User;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ClientAuthControllerTest {
    private final CurrentUserProvider users = mock(CurrentUserProvider.class);
    private final ClientAuthService clients = mock(ClientAuthService.class);
    private final ClientAuthController controller = new ClientAuthController(users, clients, mock(GovernanceReferences.class));

    @Test
    void administratorGetsUncachedTokenForOneRow() {
        currentUser(UserType.ADMIN_USER);
        when(users.getCurrentUserId()).thenReturn(9);
        var token = new ClientAuthService.RevealedToken("unit-test-only");
        when(clients.revealToken(17L, 9)).thenReturn(token);
        var response = controller.token(17L);
        assertEquals("no-store", response.getHeaders().getCacheControl());
        assertEquals(token, response.getBody().getData());
        assertFalse(token.toString().contains("unit-test-only"));
    }

    @Test
    void ordinaryUserDoesNotReachDecryption() {
        currentUser(UserType.GENERAL_USER);
        assertThrows(ServiceException.class, () -> controller.token(17L));
        verifyNoInteractions(clients);
    }

    private void currentUser(UserType type) {
        var user = new User();
        user.setUserType(type);
        when(users.requireCurrentUser()).thenReturn(user);
    }
}
