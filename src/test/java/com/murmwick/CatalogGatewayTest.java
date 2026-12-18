package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CatalogGatewayTest {
    ObjectNode request(String provider, String model, String task) {
        ObjectNode r =
                ModelGateway.JSON
                        .createObjectNode()
                        .put("provider", provider)
                        .put("model", model)
                        .put("task", task)
                        .put("apiKey", "test-key")
                        .put("prompt", "测试内容");
        r.putArray("messages").addObject().put("role", "user").put("content", "你好");
        return r;
    }

    JsonNode first(String provider, String task) {
        for (JsonNode m : Catalog.DATA.path("models"))
            if (m.path("provider").asText().equals(provider)
                    && Catalog.contains(m.path("categories"), task)) return m;
        throw new AssertionError();
    }

    MediaGateway.Response response(String text) {
        return new MediaGateway.Response(
                200, "application/json", text.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void publicCatalogExposesOnlyOpenAiAndKeepsItsTaskCoverage() {
        JsonNode catalog = Catalog.publicData();
        assertEquals(1, catalog.path("providers").size());
        assertEquals("openai", catalog.path("providers").get(0).path("id").asText());
        assertEquals(1, Catalog.publicProviders().size());
        assertEquals("openai", Catalog.publicProviders().get(0).path("id").asText());
        assertEquals(1, catalog.path("sources").size());
        assertEquals("OpenAI", catalog.path("sources").get(0).path("name").asText());
        assertEquals(2, catalog.path("models").size());
        Set<String> available = new HashSet<>();
        for (JsonNode model : catalog.path("models")) {
            assertEquals("openai", model.path("provider").asText());
            available.add(model.path("id").asText());
        }
        assertEquals(Set.of(Catalog.LIVE, Catalog.CHAT), available);
        assertEquals(Catalog.DATA.path("models").size(), available.size());
    }

    @Test
    void modelEntryPointsRejectClosedProvidersBeforeSessionOrDispatch() throws Exception {
        ApiServlet api = new ApiServlet();
        Map<String, String> blockedRequests =
                Map.of(
                        "/chat",
                        "anthropic",
                        "/run",
                        "deepseek",
                        "/batch",
                        "qwen",
                        "/check",
                        "gemini",
                        "/memory-extract",
                        "moonshot");
        for (var entry : blockedRequests.entrySet()) {
            HttpServletRequest req = mock(HttpServletRequest.class);
            when(req.getPathInfo()).thenReturn(entry.getKey());
            when(req.getContentType()).thenReturn("application/json");
            when(req.getHeader("Origin"))
                    .thenReturn(DeploymentConfig.allowedOrigins().iterator().next());
            when(req.getHeader("X-Murmwick-Client")).thenReturn("web");
            ObjectNode payload =
                    ModelGateway.JSON
                            .createObjectNode()
                            .put("provider", entry.getValue())
                            .put("operationId", UUID.randomUUID().toString());
            ByteArrayInputStream bytes =
                    new ByteArrayInputStream(ModelGateway.JSON.writeValueAsBytes(payload));
            when(req.getInputStream())
                    .thenReturn(
                            new ServletInputStream() {
                                public int read() {
                                    return bytes.read();
                                }

                                public boolean isFinished() {
                                    return bytes.available() == 0;
                                }

                                public boolean isReady() {
                                    return true;
                                }

                                public void setReadListener(ReadListener listener) {}
                            });
            var result = new AtomicTransactionsTest.Capture();
            api.doPost(req, result.response);
            assertEquals(403, result.status.get(), entry.getKey());
            assertEquals(
                    "PROVIDER_DISABLED",
                    ModelGateway.JSON.readTree(result.bytes.toByteArray()).path("code").asText());
            verify(req, never()).getSession();
            verify(req, never()).getSession(anyBoolean());
        }
    }
}
