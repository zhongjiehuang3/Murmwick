package com.murmwick;

import org.junit.jupiter.api.Test;
import jakarta.servlet.http.*;
import static org.mockito.Mockito.*;
import java.sql.*;
import java.util.UUID;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

class AccountIdleSessionsTest {
    private static final String GENERATION = "12345678-1234-1234-1234-123456789abc";

    private static Connection db(String name) throws Exception {
        Connection c =
                DriverManager.getConnection(
                        "jdbc:h2:mem:" + name + ";DB_CLOSE_DELAY=-1;MODE=MySQL");
        try (Statement q = c.createStatement()) {
            q.execute(
                    "CREATE TABLE IF NOT EXISTS murmwick_account_idle_gate(id TINYINT PRIMARY KEY,last_clock_millis BIGINT NOT NULL)");
            q.execute(
                    "INSERT INTO murmwick_account_idle_gate(id,last_clock_millis) SELECT 1,0 WHERE NOT EXISTS (SELECT 1 FROM murmwick_account_idle_gate WHERE id=1)");
            q.execute(
                    "CREATE TABLE IF NOT EXISTS murmwick_account_idle_sessions(session_nonce CHAR(36) PRIMARY KEY,user_id BIGINT NOT NULL,user_generation CHAR(36) NOT NULL,last_activity_millis BIGINT NOT NULL,revoked TINYINT NOT NULL)");
        }
        c.setAutoCommit(false);
        return c;
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static void age(Connection c, String id, long millis) throws Exception {
        try (PreparedStatement q =
                c.prepareStatement(
                        "UPDATE murmwick_account_idle_sessions SET last_activity_millis=? WHERE session_nonce=?")) {
            q.setLong(1, AccountIdleSessions.databaseNow(c) - millis);
            q.setString(2, id);
            q.executeUpdate();
        }
        c.commit();
    }

    @Test
    void onlyServerIssuedKeysCanOptOutOfIdleExpiryAndNeverUndoRevocation() throws Exception {
        try(Connection c=db(id())){
            String first=id(),second=id(),other=id();
            AccountLogin one=new AccountLogin(first,1,GENERATION,"Mozilla Windows Chrome/100");
            AccountLogin two=new AccountLogin(second,1,GENERATION,"User iPhone Safari/100");
            AccountLogin foreign=new AccountLogin(other,2,GENERATION,"");
            for(AccountLogin login:java.util.List.of(one,two,foreign)){
                AccountIdleSessions.createOrRecover(c,login.nonce,login.user,GENERATION,true);
            }
            String key="u1"+"e".repeat(34);
            assertThrows(StorageFailure.class,()->AccountIdleSessions.createOrRecover(c,key,1,GENERATION,true));
            AccountIdleSessions.rotate(c,one,key);
            assertEquals(0,AccountIdleSessions.createOrRecover(c,first,1,GENERATION,false));
            c.commit();
            age(c,key,86_400_000);
            age(c,second,601_000);
            assertEquals(0,AccountIdleSessions.remaining(c,second,1,GENERATION));
            assertEquals(0,AccountIdleSessions.remaining(c,key,2,GENERATION));
            assertEquals(0,AccountIdleSessions.remaining(c,key,1,id()));
            AccountIdleSessions.createOrRecover(c,id(),3,GENERATION,true);
            c.commit();
            assertEquals(Long.MAX_VALUE,AccountIdleSessions.remaining(c,key,1,GENERATION));
            var trusted=new AccountLogin(key,1,GENERATION,"Chrome/");
            var view=trusted.list(c);
            assertEquals(1,view.path("sessions").size());
            assertEquals(trusted.id,view.path("current").asText());
            assertFalse(view.toString().contains(key));
            assertFalse(view.toString().contains(GENERATION));
            assertNull(foreign.otherNonce(c,trusted.id));
            assertNull(trusted.otherNonce(c,trusted.id));
            assertEquals(key,two.otherNonce(c,trusted.id));
            assertEquals(Long.MAX_VALUE,AccountIdleSessions.touch(c,key,1,GENERATION,0));
            c.commit();
            String timed=id();
            AccountIdleSessions.rotate(c,trusted,timed);
            assertEquals(0,AccountIdleSessions.remaining(c,key,1,GENERATION));
            assertTrue(AccountIdleSessions.remaining(c,timed,1,GENERATION)>590000);
            String next="u1"+"d".repeat(34);
            AccountIdleSessions.rotate(c,new AccountLogin(timed,1,GENERATION,""),next);
            AccountIdleSessions.revoke(c,next,1,GENERATION);
            c.commit();
            assertEquals(0,AccountIdleSessions.touch(c,next,1,GENERATION,0));
            assertEquals(0,AccountIdleSessions.remaining(c,next,1,GENERATION));
        }
    }

    @Test
    void theDatabaseEnforcesTheTrustedDeviceLimitEvenAfterRestart()throws Exception{
        try(Connection c=db(id())){
            for(int i=0;i<16;i++){
                var login=new AccountLogin(id(),1,GENERATION,"");
                AccountIdleSessions.createOrRecover(c,login.nonce,1,GENERATION,true);
                AccountIdleSessions.rotate(c,login,"u1"+String.format("%034x",i));
            }
            c.commit();
            var extra=new AccountLogin(id(),1,GENERATION,"");
            AccountIdleSessions.createOrRecover(c,extra.nonce,1,GENERATION,true);
            assertEquals("SESSION_LIMIT",assertThrows(StorageFailure.class,
                ()->AccountIdleSessions.rotate(c,extra,"u1"+"a".repeat(34))).code);
            AccountIdleSessions.revoke(c,"u1"+"0".repeat(34),1,GENERATION);
            AccountIdleSessions.rotate(c,extra,"u1"+"a".repeat(34));
            AccountIdleSessions.revokeOthers(c,new AccountLogin("u1"+"a".repeat(34),1,GENERATION,""));
            assertEquals(0,AccountIdleSessions.remaining(c,"u1"+String.format("%034x",1),1,GENERATION));
            assertEquals(Long.MAX_VALUE,AccountIdleSessions.remaining(c,"u1"+"a".repeat(34),1,GENERATION));
        }
    }

    @Test
    void distributedSessionDescriptorCannotRegisterItselfAfterDeserialization()throws Exception{
        var original=new AccountLogin(id(),1,GENERATION,"Safari/100");
        var bytes=new java.io.ByteArrayOutputStream();
        try(var out=new java.io.ObjectOutputStream(bytes)){out.writeObject(original);}
        try(var in=new java.io.ObjectInputStream(new java.io.ByteArrayInputStream(bytes.toByteArray()))){
            AccountLogin restored=(AccountLogin)in.readObject();
            HttpSession session=mock(HttpSession.class);
            when(session.getAttribute(AccountLogin.MANAGED)).thenReturn(true);
            when(session.getAttribute(AccountLogin.BINDING)).thenReturn(restored);
            when(session.getAttribute(AccountIdleSessions.ATTRIBUTE)).thenReturn(restored.nonce);
            when(session.getAttribute("murmwick.account.id")).thenReturn(1L);
            when(session.getAttribute("murmwick.account.generation")).thenReturn(GENERATION);
            restored.valueBound(new HttpSessionBindingEvent(session,AccountLogin.BINDING));
            restored.sessionDidActivate(new HttpSessionEvent(session));
            verify(session).setMaxInactiveInterval(600);
            assertFalse(AccountLogin.bound(session));
        }
    }

    @Test
    void restoredSessionWithoutItsLiveBindingIsNotAuthenticated(){
        HttpSession restored=mock(HttpSession.class);
        when(restored.getAttribute(AccountLogin.MANAGED)).thenReturn(true);
        assertFalse(AccountLogin.bound(restored));
    }

    @Test
    void expiredOrRevokedSessionsCannotBeRevivedOrReplayed() throws Exception {
        try (Connection c = db(id())) {
            String nonce = id();
            assertEquals(
                    AccountIdleSessions.IDLE_MILLIS,
                    AccountIdleSessions.createOrRecover(c, nonce, 1, GENERATION, true));
            c.commit();
            assertTrue(AccountIdleSessions.touch(c, nonce, 1, GENERATION, 1000) > 590_000);
            c.commit();
            age(c, nonce, AccountIdleSessions.IDLE_MILLIS + 1);
            assertEquals(0, AccountIdleSessions.remaining(c, nonce, 1, GENERATION));
            c.commit();
            assertEquals(0, AccountIdleSessions.touch(c, nonce, 1, GENERATION, 0));
            assertEquals(0, AccountIdleSessions.createOrRecover(c, nonce, 1, GENERATION, false));
            c.commit();
            String next = id();
            AccountIdleSessions.createOrRecover(c, next, 1, GENERATION, true);
            c.commit();
            assertEquals(0, AccountIdleSessions.createOrRecover(c, nonce, 1, GENERATION, false));
            c.commit();
            AccountIdleSessions.revoke(c, next, 1, GENERATION);
            c.commit();
            assertEquals(0, AccountIdleSessions.remaining(c, next, 1, GENERATION));
            assertEquals(0, AccountIdleSessions.createOrRecover(c, next, 1, GENERATION, false));
            c.commit();
        }
    }

    @Test
    void loginRecoveryDoesNotRenewTheOriginalActivityAndCannotChangeOwner() throws Exception {
        try (Connection c = db(id())) {
            String nonce = id();
            AccountIdleSessions.createOrRecover(c, nonce, 1, GENERATION, true);
            c.commit();
            age(c, nonce, 120_000);
            long before = AccountIdleSessions.remaining(c, nonce, 1, GENERATION),
                    recovered = AccountIdleSessions.createOrRecover(c, nonce, 1, GENERATION, false);
            c.commit();
            assertTrue(recovered <= before && recovered > 470_000);
            assertEquals(0, AccountIdleSessions.remaining(c, nonce, 2, GENERATION));
            assertEquals(0, AccountIdleSessions.touch(c, nonce, 2, GENERATION, 0));
            c.rollback();
            assertEquals(
                    409,
                    assertThrows(
                                    StorageFailure.class,
                                    () ->
                                            AccountIdleSessions.createOrRecover(
                                                    c, nonce, 1, GENERATION, true))
                            .status);
            c.rollback();
        }
    }

    @Test
    void activityAgeIsBoundedAndStoredMonotonically() throws Exception {
        try (Connection c = db(id())) {
            String nonce = id();
            AccountIdleSessions.createOrRecover(c, nonce, 1, GENERATION, true);
            c.commit();
            assertThrows(
                    IllegalArgumentException.class,
                    () -> AccountIdleSessions.touch(c, nonce, 1, GENERATION, 5001));
            assertThrows(
                    IllegalArgumentException.class,
                    () -> AccountIdleSessions.touch(c, nonce, 1, GENERATION, -1));
            age(c, nonce, 3000);
            long first = AccountIdleSessions.touch(c, nonce, 1, GENERATION, 0);
            c.commit();
            long second = AccountIdleSessions.touch(c, nonce, 1, GENERATION, 5000);
            c.commit();
            assertTrue(second >= first - 1000);
        }
    }

    @Test
    void observedExpiryIsRevokedAndClockRollbackFailsClosed() throws Exception {
        try (Connection c = db(id())) {
            String nonce = id();
            AccountIdleSessions.createOrRecover(c, nonce, 1, GENERATION, true);
            c.commit();
            age(c, nonce, AccountIdleSessions.IDLE_MILLIS + 1);
            assertEquals(0, AccountIdleSessions.remaining(c, nonce, 1, GENERATION));
            c.commit();
            age(c, nonce, 0);
            assertEquals(0, AccountIdleSessions.touch(c, nonce, 1, GENERATION, 0));
            c.commit();
            try (PreparedStatement q =
                    c.prepareStatement(
                            "UPDATE murmwick_account_idle_gate SET last_clock_millis=? WHERE id=1")) {
                q.setLong(1, AccountIdleSessions.databaseNow(c) + 60_000);
                q.executeUpdate();
            }
            c.commit();
            var failure =
                    assertThrows(
                            StorageFailure.class,
                            () -> AccountIdleSessions.remaining(c, nonce, 1, GENERATION));
            assertEquals(503, failure.status);
            assertEquals("SESSION_CLOCK_UNAVAILABLE", failure.code);
            c.rollback();
        }
    }

    @Test
    void twoConnectionsSerializeAndExpiredTransactionsCannotBeRevived() throws Exception {
        String name = id();
        try (Connection first = db(name);
                Connection second = db(name)) {
            String nonce = id();
            AccountIdleSessions.createOrRecover(first, nonce, 1, GENERATION, true);
            first.commit();
            age(first, nonce, AccountIdleSessions.IDLE_MILLIS + 1);
            ExecutorService pool = Executors.newFixedThreadPool(2);
            try {
                Callable<Boolean> work =
                        () -> {
                            try (Connection c =
                                    DriverManager.getConnection(
                                            "jdbc:h2:mem:"
                                                    + name
                                                    + ";DB_CLOSE_DELAY=-1;MODE=MySQL")) {
                                c.setAutoCommit(false);
                                boolean live =
                                        AccountIdleSessions.touch(c, nonce, 1, GENERATION, 0) > 0;
                                c.commit();
                                return live;
                            }
                        };
                var a = pool.submit(work);
                var b = pool.submit(work);
                assertFalse(a.get(5, TimeUnit.SECONDS));
                assertFalse(b.get(5, TimeUnit.SECONDS));
            } finally {
                pool.shutdownNow();
            }
        }
    }
}
