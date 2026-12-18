package com.murmwick;

import java.sql.*;
import java.util.UUID;
import java.nio.ByteBuffer;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ActiveCapacityTest {
    @Test
    void expiredSessionsReleaseSlotsAndBudgetWithoutDeletingState() throws Exception {
        try (var h = new GuestSessionServletTest.Harness()) {
            try (Connection c = h.f.connection();
                    var insert =
                            c.prepareStatement(
                                    "insert into murmwick_guest_sessions(guest_id,cookie_hash,expires_at_millis) values(?,?,1)")) {
                for (int i = 0; i < 1024; i++) {
                    insert.setString(1, UUID.randomUUID().toString());
                    insert.setBytes(2, ByteBuffer.allocate(32).putInt(i).array());
                    insert.addBatch();
                }
                insert.executeBatch();
            }
            assertEquals(
                    1024,
                    h.f.count(
                            "select count(*) from murmwick_guest_sessions where expires_at_millis < 10000000"));
            try (Connection c = h.f.connection();
                    var q = c.createStatement()) {
                q.executeUpdate(
                        "UPDATE murmwick_guest_sessions SET operation_count=64,used_units=62500");
                q.executeUpdate(
                        "UPDATE murmwick_guest_budget SET operation_count=65536,used_units=64000000");
            }
            var guest =
                    h.store
                            .handle(
                                    "new-local-test",
                                    null,
                                    AtomicGuestStorageTest.input("get", ""),
                                    10000000L)
                            .identity();
            h.store.handle(
                    "new-local-test",
                    guest,
                    AtomicGuestStorageTest.input("identity", "a".repeat(32)),
                    10000001L);
            assertEquals(1025, h.f.count("select count(*) from murmwick_guest_sessions"));
            assertEquals(65537, h.f.count("select operation_count from murmwick_guest_budget"));
            try (Connection c = h.f.connection();
                    var q = c.createStatement()) {
                q.executeUpdate(
                        "UPDATE murmwick_guest_sessions SET expires_at_millis=20000000 WHERE guest_id<>'"
                                + guest
                                + "'");
                q.executeUpdate(
                        "UPDATE murmwick_guest_sessions SET expires_at_millis=1 WHERE guest_id='"
                                + guest
                                + "'");
            }
            assertEquals(
                    "GUEST_CAPACITY",
                    assertThrows(
                                    StorageFailure.class,
                                    () ->
                                            h.store.handle(
                                                    "another",
                                                    null,
                                                    AtomicGuestStorageTest.input("get", ""),
                                                    10000003L))
                            .code);
            assertEquals(
                    "GUEST_CAPACITY",
                    assertThrows(
                                    StorageFailure.class,
                                    () ->
                                            h.store.handle(
                                                    "new-local-test",
                                                    guest,
                                                    AtomicGuestStorageTest.input(
                                                            "renew", "b".repeat(32)),
                                                    10000004L))
                            .code);
        }
    }

    @Test
    void terminalReceiptsNeverBlockNewClaimsButUnresolvedOnesDo() throws Exception {
        try (var h = new ProviderOperationsTest.Harness()) {
            try (Connection c = h.f.connection();
                    var insert =
                            c.prepareStatement(
                                    "insert into murmwick_provider_operations(operation_id,owner_hash,request_hash,kind,state,reserved_view,response_status,created_millis,updated_millis) values(?,?,?,'/check::chat','COMPLETED','synthetic',200,1,1)")) {
                for (int i = 0; i < 16384; i++) {
                    insert.setString(1, UUID.randomUUID().toString());
                    insert.setBytes(2, new byte[32]);
                    insert.setBytes(3, new byte[32]);
                    insert.addBatch();
                }
                insert.executeBatch();
            }
            assertEquals(
                    16384,
                    h.f.count(
                            "select count(*) from murmwick_provider_operations where state='COMPLETED'"));
            var id = UUID.randomUUID().toString();
            h.operations.claim(h.owner, id, "/run::chat", h.input(id));
            assertEquals(
                    16384,
                    h.f.count(
                            "select count(*) from murmwick_provider_operations where state='COMPLETED'"));
            try (Connection c = h.f.connection();
                    var q = c.createStatement()) {
                q.executeUpdate(
                        "UPDATE murmwick_provider_operations SET state='UNKNOWN' WHERE state='COMPLETED'");
            }
            String next = UUID.randomUUID().toString();
            var error =
                    assertThrows(
                            StorageFailure.class,
                            () -> h.operations.claim(h.owner, next, "/run::chat", h.input(next)));
            assertEquals("PROVIDER_OPERATION_LIMIT", error.code);
        }
    }
}
