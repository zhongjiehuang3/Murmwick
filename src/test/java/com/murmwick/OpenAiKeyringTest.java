package com.murmwick;

import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OpenAiKeyringTest {
    @Test
    void rejectsDisabledProvidersBeforeAccessingTheDatabase() {
        for (String provider : List.of("anthropic", "deepseek", "custom", "OpenAI", "")) {
            assertThrows(StorageFailure.class,
                    () -> Keyring.add(null, 1, provider, "label", "fixture", new byte[32]));
            assertThrows(StorageFailure.class, () -> Keyring.select(null, 1, provider, "id"));
        }
    }

    @Test
    void migrationReadsOnlyOpenAiAndKeepsTheSameSelectionOnRetry() throws Exception {
        try (Connection c = DriverManager.getConnection("jdbc:h2:mem:keyring;MODE=MySQL");
                Statement q = c.createStatement()) {
            q.execute("CREATE TABLE users(id BIGINT PRIMARY KEY)");
            q.execute("INSERT INTO users VALUES(1),(2)");
            q.execute("CREATE TABLE provider_keys(user_id BIGINT,provider VARCHAR(40),"
                    + "nonce VARBINARY(12),ciphertext VARBINARY(100),PRIMARY KEY(user_id,provider))");
            q.execute("CREATE TABLE api_keys(id VARCHAR(36) PRIMARY KEY,user_id BIGINT,"
                    + "provider VARCHAR(40),label VARCHAR(100),key_digest BINARY(32),nonce VARBINARY(12),"
                    + "ciphertext VARBINARY(100),selected BOOLEAN,UNIQUE(user_id,key_digest))");
            // Invalid ciphertext must not even be opened for disabled providers or another account.
            q.execute("INSERT INTO provider_keys VALUES(1,'anthropic',NULL,NULL),"
                    + "(1,'deepseek',NULL,NULL),(2,'openai',NULL,NULL)");
            byte[] vault = new byte[32], nonce = new byte[12];
            String value = "synthetic-test-value";
            try (var add = c.prepareStatement("INSERT INTO provider_keys VALUES(1,'openai',?,?)")) {
                add.setBytes(1, nonce);
                add.setBytes(2, AccountServlet.crypt(true, value.getBytes(StandardCharsets.UTF_8),
                        vault, nonce, "1:openai"));
                add.executeUpdate();
            }
            c.setAutoCommit(false);
            Keyring.migrate(c, vault, 1);
            c.commit();
            Keyring.migrate(c, vault, 1);
            c.commit();
            try (var result = q.executeQuery(
                    "SELECT id,user_id,provider,selected,nonce,ciphertext,key_digest FROM api_keys")) {
                assertTrue(result.next());
                assertEquals(1L, result.getLong("user_id"));
                assertEquals("openai", result.getString("provider"));
                assertTrue(result.getBoolean("selected"));
                assertEquals(value, Keyring.decrypt(1, "openai", result.getString("id"),
                        result.getBytes("nonce"), result.getBytes("ciphertext"), vault));
                assertArrayEquals(Keyring.digest(vault, value), result.getBytes("key_digest"));
                assertFalse(result.next());
            }
            try (var result = q.executeQuery("SELECT COUNT(*) FROM provider_keys WHERE ciphertext IS NULL")) {
                assertTrue(result.next());
                assertEquals(3, result.getInt(1));
            }
        }
    }

    @Test
    void keyFingerprintIsStableAndDoesNotExposeKey() throws Exception {
        byte[] secret = new byte[32];
        byte[] a = Keyring.digest(secret, "test-key"), b = Keyring.digest(secret, "other-key");
        assertArrayEquals(a, Keyring.digest(secret, "test-key"));
        assertFalse(java.util.Arrays.equals(a, b));
        assertEquals(32, a.length);
    }
}
