package com.murmwick;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import org.junit.jupiter.api.Test;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

class SearchGatewayTest {
    @Test
    void hostedSearchDoesNotRunAnAdditionalLookup() throws Exception {
        SearchGateway g =
                new SearchGateway(
                        (uri, key, body) -> {
                            throw new AssertionError("unexpected network");
                        });
        ObjectNode r = new ModelGatewayTest().request("openai").put("webSearch", true);
        g.enrich(r);
        assertEquals(
                "web_search", ModelGateway.prepare(r, false).body.at("/tools/0/type").asText());
    }

    @Test
    void disabledOrInvalidSearchDoesNotSpend() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        SearchGateway g =
                new SearchGateway(
                        (a, b, c) -> {
                            calls.incrementAndGet();
                            return ModelGateway.JSON.createObjectNode();
                        });
        ObjectNode req = new ModelGatewayTest().request("deepseek").put("model", "deepseek-flash");
        assertNull(g.enrich(req));
        req.put("webSearch", true);
        req.withArray("messages").removeAll();
        assertThrows(ModelGateway.Problem.class, () -> g.enrich(req));
        assertEquals(0, calls.get());
    }

    @Test
    void kimiSearchRejectsAssistantLastBeforeAnyExternalCall() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        SearchGateway g =
                new SearchGateway(
                        (a1, b, c) -> {
                            calls.incrementAndGet();
                            return ModelGateway.JSON.createObjectNode();
                        });
        ObjectNode r =
                new ModelGatewayTest()
                        .request("moonshot")
                        .put("model", "kimi-k3.1-pro")
                        .put("webSearch", true);
        ObjectNode m =
                r.withArray("messages")
                        .addObject()
                        .put("role", "assistant")
                        .put("provider", "moonshot")
                        .put("model", "kimi-k3.1-pro")
                        .put("content", "answer");
        String token =
                KimiContext.seal(
                        new byte[32], "account:7:gen:tab", "kimi-k3.1-pro", "answer", "thought");
        m.putObject("providerContext")
                .put("provider", "moonshot")
                .put("model", "kimi-k3.1-pro")
                .put("token", token);
        KimiContext.hydrate(r, "account:7:gen:tab", new byte[32]);
        assertThrows(ModelGateway.Problem.class, () -> g.enrich(r));
        assertEquals(0, calls.get());
    }

    @Test
    void geminiGroundingPreservesWidgetAndLinks() {
        ObjectNode details = ModelGateway.JSON.createObjectNode();
        ObjectNode metadata = ModelGateway.JSON.createObjectNode();
        metadata.putArray("webSearchQueries").add("query");
        metadata.putObject("searchEntryPoint")
                .put("renderedContent", "<style>p{color:red}</style><p>Google</p>");
        metadata.putArray("groundingChunks")
                .addObject()
                .putObject("web")
                .put("uri", "https://example.org")
                .put("title", "Source");
        SearchMetadata.gemini(metadata, details);
        SearchMetadata.gemini(metadata, details);
        assertTrue(details.path("webSearchUsed").asBoolean());
        assertEquals(1, details.path("webCitations").size());
        assertTrue(details.path("googleWidget").asText().contains("Google"));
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
