package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AccountLoginHttpTest {
    private static class Browser implements AutoCloseable {
        final HttpSession session = mock(HttpSession.class);
        final Map<String, Object> attrs = new HashMap<>();
        Cookie cookie;
        AccountLogin login() { return (AccountLogin) attrs.get(AccountLogin.BINDING); }
        Browser() {
            when(session.getAttribute(anyString())).thenAnswer(i -> attrs.get(i.getArgument(0)));
            doAnswer(i -> {
                String name = i.getArgument(0);
                Object value = i.getArgument(1), old = attrs.put(name, value);
                var event = new HttpSessionBindingEvent(session, name);
                if (value instanceof AccountLogin login) login.valueBound(event);
                if (old instanceof AccountLogin login) login.valueUnbound(event);
                return null;
            })
                    .when(session)
                    .setAttribute(anyString(), any());
            doAnswer(i -> {
                Object value = attrs.remove(i.getArgument(0));
                if (value instanceof AccountLogin login) login.valueUnbound(null);
                return null;
            })
                    .when(session)
                    .removeAttribute(anyString());
            doAnswer(i -> {
                close();
                return null;
            })
                    .when(session)
                    .invalidate();
        }

        public void close() {
            if (login() != null) login().valueUnbound(null);
            attrs.clear();
        }
    }

    private Browser browser(AtomicTransactionsTest.Fixture f) throws Exception {
        String nonce = UUID.randomUUID().toString();
        try (Connection c = f.connection()) {
            c.setAutoCommit(false);
            AccountIdleSessions.createOrRecover(c, nonce, 1, f.generation, true);
            c.commit();
        }

        AccountLogin login = new AccountLogin(nonce, 1, f.generation, "Mozilla Android Chrome/123");
        var b = new Browser();
        b.attrs.putAll(Map.of("murmwick.account.id", 1L, "murmwick.account.email", "user@example.test",
                "murmwick.account.generation", f.generation, "murmwick.account.hash", f.accountHash,
                AccountIdleSessions.ATTRIBUTE, nonce, AccountLogin.MANAGED, true));
        b.session.setAttribute(AccountLogin.BINDING, login);
        return b;
    }

    private JsonNode request(AtomicTransactionsTest.Fixture f, Browser browser, String action, String target,
            int expected) throws Exception {
        var req = mock(HttpServletRequest.class);
        boolean get = action.equals("sessions") || action.equals("sessionStatus");
        when(req.getMethod()).thenReturn(get ? "GET" : "POST");
        when(req.getServletPath()).thenReturn("/api/account");
        when(req.getSession(anyBoolean())).thenReturn(browser.session);
        if (browser.cookie != null && browser.cookie.getMaxAge() != 0)
            when(req.getCookies())
                    .thenReturn(new Cookie[] {new Cookie(browser.cookie.getName(), browser.cookie.getValue())});
        if (get)
            when(req.getParameter(action)).thenReturn("1");
        else {
            when(req.getHeader("Origin")).thenReturn("https://murmwick.zhongjiehuang.com");
            when(req.getHeader("X-Murmwick-Client")).thenReturn("web");
            when(req.getContentType()).thenReturn("application/json");
            var body = ModelGateway.JSON.createObjectNode()
                               .put("action", action)
                               .put("expectedEmail", "user@example.test")
                               .put("current", browser.login().id);
            if (action.equals("sessionTimeout"))
                body.put("unlimited", Boolean.parseBoolean(target));
            else
                body.put("id", target);
            var input = new ByteArrayInputStream(body.toString().getBytes(StandardCharsets.UTF_8));
            when(req.getInputStream()).thenReturn(new ServletInputStream() {
                public int read() {
                    return input.read();
                }
                public boolean isFinished() {
                    return input.available() == 0;
                }
                public boolean isReady() {
                    return true;
                }
                public void setReadListener(ReadListener listener) {
                }
            });
        }
        var out = new AtomicTransactionsTest.Capture();
        doAnswer(i -> {
            browser.cookie = i.getArgument(0);
            return null;
        })
                .when(out.response)
                .addCookie(any());
        var servlet = new AccountServlet();
        AtomicHttp.run(req, out.response, (a, b) -> {
            if (get)
                servlet.doGet((HttpServletRequest) a, (HttpServletResponse) b);
            else
                servlet.doPost((HttpServletRequest) a, (HttpServletResponse) b);
        }, f.db, f.p, () -> {}, (c, n) -> {});
        assertEquals(expected, out.status.get(), out.bytes::toString);
        return ModelGateway.JSON.readTree(out.bytes.toByteArray());
    }

    @Test
    void restorationRequiresLiveCredentialsAndCannotReplaceAnotherAccount() throws Exception {
        try (var f = new AtomicTransactionsTest.Fixture(); var c = f.connection(); var q = c.createStatement()) {
            f.p.setProperty("vault.key", Base64.getEncoder().encodeToString(new byte[32]));
            q.execute(
                    "CREATE TABLE murmwick_account_idle_gate(id TINYINT PRIMARY KEY,last_clock_millis BIGINT NOT NULL)");
            q.execute("INSERT INTO murmwick_account_idle_gate VALUES(1,0)");
            q.execute(
                    "CREATE TABLE murmwick_account_idle_sessions(session_nonce CHAR(36) PRIMARY KEY,user_id BIGINT NOT NULL,user_generation CHAR(36) NOT NULL,last_activity_millis BIGINT NOT NULL,revoked TINYINT NOT NULL)");
            c.setAutoCommit(false);
            try (var source = browser(f); var other = new Browser(); var first = new Browser();
                    var second = new Browser()) {
                var issued = TrustedLogin.issue(f.p, source.login(), f.accountHash);
                var ticket = TrustedLogin.decode(f.p, issued.cookie().getValue());
                assertNull(TrustedLogin.verify(c, ticket));
                AccountIdleSessions.rotate(c, source.login(), ticket.key());
                c.commit();
                var identity = TrustedLogin.verify(c, ticket);
                assertNotNull(identity);
                var req = mock(HttpServletRequest.class);
                other.attrs.put("murmwick.account.id", 2L);
                when(req.getSession(true)).thenReturn(other.session, first.session, second.session);
                TrustedLogin.bind(req, ticket, identity);
                assertEquals(2L, other.attrs.get("murmwick.account.id"));
                verify(req, never()).changeSessionId();
                // Parallel startup requests can both lack the old servlet cookie.
                TrustedLogin.bind(req, ticket, identity);
                TrustedLogin.bind(req, ticket, identity);
                assertTrue(AccountLogin.bound(first.session));
                assertTrue(AccountLogin.bound(second.session));
                q.execute("UPDATE users SET active=FALSE");
                assertNull(TrustedLogin.verify(c, ticket));
                q.execute("UPDATE users SET active=TRUE, password_hash=X'070809'");
                assertNull(TrustedLogin.verify(c, ticket));
                c.rollback();
                q.execute("UPDATE users SET generation=RANDOM_UUID()");
                assertNull(TrustedLogin.verify(c, ticket));
                c.rollback();
            }
        }
    }

    @Test
    void renewalRequiresTheExactTicketAndAnActiveBinding() throws Exception {
        try (var f = new AtomicTransactionsTest.Fixture(); var b = new Browser()) {
            f.p.setProperty("vault.key", Base64.getEncoder().encodeToString(new byte[32]));
            var source = new AccountLogin(UUID.randomUUID().toString(), 1L, f.generation, "Chrome");
            var issued = TrustedLogin.issue(f.p, source, f.accountHash);
            var another = TrustedLogin.issue(f.p, source, f.accountHash);
            var req = mock(HttpServletRequest.class);
            var res = mock(HttpServletResponse.class);
            when(req.getSession(true)).thenReturn(b.session);
            TrustedLogin.bind(req, TrustedLogin.decode(f.p, issued.cookie().getValue()),
                    new TrustedLogin.Identity("user@example.test", f.accountHash));
            when(req.getCookies())
                    .thenReturn(null, new Cookie[] {another.cookie()},
                            new Cookie[] {issued.cookie(), another.cookie()}, new Cookie[] {issued.cookie()});
            for (int i = 0; i < 3; i++)
                TrustedLogin.renew(f.p, req, res, b.session);
            verify(res, never()).addCookie(any());
            TrustedLogin.renew(f.p, req, res, b.session);
            assertTrue(b.login().renewCookieAfter > System.currentTimeMillis());
            TrustedLogin.renew(f.p, req, res, b.session);
            verify(res, times(1)).addCookie(any());
            b.login().renewCookieAfter = System.currentTimeMillis() - 1;
            TrustedLogin.renew(f.p, req, res, b.session);
            verify(res, times(2)).addCookie(any());
            b.login().renewCookieAfter = 0;
            b.login().valueUnbound(null);
            TrustedLogin.renew(f.p, req, res, b.session);
            verify(res, times(2)).addCookie(any());
        }
    }

    @Test
    void settingsArePerLoginAndRemoteLogoutIsConfirmedBeforeInvalidatingTheBrowser() throws Exception {
        Path file = Files.createTempFile("murmwick-session-test-", ".properties");
        String previous = System.getProperty("murmwick.account.config");
        try (var f = new AtomicTransactionsTest.Fixture()) {
            f.p.setProperty("account.idle.enabled", "true");
            f.p.setProperty("vault.key", Base64.getEncoder().encodeToString(new byte[32]));
            try (OutputStream out = Files.newOutputStream(file)) {
                f.p.store(out, "fixture");
            }
            System.setProperty("murmwick.account.config", file.toString());
            try (Connection c = f.connection(); Statement q = c.createStatement()) {
                q.execute(
                        "CREATE TABLE murmwick_account_idle_gate(id TINYINT PRIMARY KEY,last_clock_millis BIGINT NOT NULL)");
                q.execute("INSERT INTO murmwick_account_idle_gate VALUES(1,0)");
                q.execute(
                        "CREATE TABLE murmwick_account_idle_sessions(session_nonce CHAR(36) PRIMARY KEY,user_id BIGINT NOT NULL,user_generation CHAR(36) NOT NULL,last_activity_millis BIGINT NOT NULL,revoked TINYINT NOT NULL)");
            }
            try (var a = browser(f); var b = browser(f)) {
                var initial = request(f, a, "sessions", "", 200);
                assertEquals(2, initial.get("sessions").size());
                assertFalse(initial.get("unlimited").asBoolean());
                assertFalse(initial.has("keys"));
                assertFalse(initial.toString().contains(b.login().nonce));
                request(f, b, "sessionTimeout", "true", 200);
                verify(b.session).setMaxInactiveInterval(-1);
                assertTrue(b.cookie.isHttpOnly() && b.cookie.getSecure());
                assertEquals("Lax", b.cookie.getAttribute("SameSite"));
                assertEquals("/", b.cookie.getPath());
                assertNull(b.cookie.getDomain());
                assertEquals(400 * 24 * 60 * 60, b.cookie.getMaxAge());
                assertEquals(TrustedLogin.COOKIE, b.cookie.getName());
                var ticket = TrustedLogin.decode(f.p, b.cookie.getValue());
                assertNotNull(ticket);
                assertEquals(b.login().nonce, ticket.key());
                assertFalse(b.cookie.getValue().contains(ticket.key()));
                assertNull(TrustedLogin.decode(f.p, "BAD" + b.cookie.getValue()));
                try (Connection c = f.connection();
                        PreparedStatement q = c.prepareStatement(
                                "UPDATE murmwick_account_idle_sessions SET last_activity_millis=? WHERE session_nonce=?")) {
                    q.setLong(1, System.currentTimeMillis() - 86_400_000L);
                    q.setString(2, ticket.key());
                    q.executeUpdate();
                }
                String trustedId = b.login().id;
                b.close(); // simulate servlet reload, including loss of the local binding
                var dormant = request(f, a, "sessions", "", 200);
                assertEquals(2, dormant.path("sessions").size());
                assertTrue(dormant.toString().contains(trustedId));
                assertFalse(dormant.toString().contains(ticket.key()));
                var restore = mock(HttpServletRequest.class);
                when(restore.getSession(true)).thenReturn(b.session);
                try (Connection c = f.connection()) {
                    var identity = TrustedLogin.verify(c, ticket);
                    assertNotNull(identity);
                    TrustedLogin.bind(restore, ticket, identity);
                }
                verify(restore).changeSessionId();
                assertEquals(trustedId, b.login().id);
                // Previous versions sent this same ticket without Max-Age.
                String proof = b.cookie.getValue();
                b.cookie = new Cookie(TrustedLogin.COOKIE, proof);
                assertEquals(-1, b.cookie.getMaxAge());
                assertTrue(request(f, b, "sessionStatus", "", 200).get("unlimited").asBoolean());
                assertEquals(proof, b.cookie.getValue());
                assertEquals(400 * 24 * 60 * 60, b.cookie.getMaxAge());
                assertTrue(b.cookie.isHttpOnly() && b.cookie.getSecure());
                assertFalse(request(f, a, "sessionStatus", "", 200).get("unlimited").asBoolean());
                assertNull(a.cookie);
                request(f, b, "sessionTimeout", "false", 200);
                verify(b.session).setMaxInactiveInterval(600);
                assertEquals(0, b.cookie.getMaxAge());
                try (Connection c = f.connection()) {
                    assertNull(TrustedLogin.verify(c, ticket));
                }
                request(f, a, "revokeSession", a.login().id, 404);
                request(f, a, "revokeSession", b.login().id, 200);
                verify(b.session).invalidate();
                assertFalse(request(f, b, "sessionStatus", "", 200).path("signedIn").asBoolean());
                var end = request(f, a, "sessions", "", 200);
                assertEquals(1, end.get("sessions").size());
                assertTrue(end.get("recent").size() >= 1);
                try (var third = browser(f)) {
                    request(f, third, "sessionTimeout", "true", 200);
                    var saved = TrustedLogin.decode(f.p, third.cookie.getValue());
                    String id = third.login().id;
                    third.close();
                    request(f, a, "revokeSession", id, 200);
                    try (Connection c = f.connection()) {
                        assertNull(TrustedLogin.verify(c, saved));
                    }
                }
                request(f, a, "sessionTimeout", "true", 200);
                var current = TrustedLogin.decode(f.p, a.cookie.getValue());
                request(f, a, "logout", "", 200);
                assertEquals(0, a.cookie.getMaxAge());
                try (Connection c = f.connection()) {
                    assertNull(TrustedLogin.verify(c, current));
                }
            }
        } finally {
            if (previous == null)
                System.clearProperty("murmwick.account.config");
            else
                System.setProperty("murmwick.account.config", previous);
            Files.deleteIfExists(file);
        }
    }
}
