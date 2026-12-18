package com.murmwick;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import static org.junit.jupiter.api.Assertions.*;

class ModelGatewayTest {
    ObjectNode request(String provider) {
        ObjectNode r =
                ModelGateway.JSON
                        .createObjectNode()
                        .put("provider", provider)
                        .put(
                                "model",
                                ModelGateway.PROVIDERS.containsKey(provider)
                                        ? ModelGateway.PROVIDERS.get(provider).example
                                        : "test-model")
                        .put("apiKey", "test-key")
                        .put("system", "中文回答");
        r.putArray("messages").addObject().put("role", "user").put("content", "你好");
        return r;
    }

    ModelGateway.Reply reply(int status, String text) {
        return new ModelGateway.Reply(status, text.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void retiredServicesAndModelsDoNotReachProvider() {
        var g =
                new ModelGateway(
                        (uri, headers, body) -> {
                            throw new AssertionError("unexpected provider call");
                        });
        for (String provider :
                java.util.List.of("deepseek", "moonshot", "anthropic", "gemini", "qwen"))
            assertThrows(ModelGateway.Problem.class, () -> g.chat(request(provider)));
        for (String id :
                java.util.List.of("gpt-image-2.6-flare", "gpt-6-luna", "chat-latest", Catalog.LIVE))
            assertThrows(
                    ModelGateway.Problem.class, () -> g.chat(request("openai").put("model", id)));
    }

    @Test
    void malformedInputsAreRejectedBeforeAnyNetworkRequest() {
        AtomicInteger calls = new AtomicInteger();
        ModelGateway g =
                new ModelGateway(
                        (u, h, b) -> {
                            calls.incrementAndGet();
                            return reply(200, "{}");
                        });
        ObjectNode r = request("unknown");
        assertThrows(ModelGateway.Problem.class, () -> g.chat(r));
        r.put("provider", "openai").put("apiKey", "secret\r\nInjected: header");
        assertThrows(ModelGateway.Problem.class, () -> g.chat(r));
        r.put("apiKey", "test").put("model", "../bad?key=abc");
        assertThrows(ModelGateway.Problem.class, () -> g.chat(r));
        r.put("model", Catalog.CHAT).put("system", "x".repeat(8001));
        assertThrows(ModelGateway.Problem.class, () -> g.chat(r));
        r.put("system", "");
        r.putArray("messages");
        assertThrows(ModelGateway.Problem.class, () -> g.chat(r));
        assertEquals(0, calls.get());
    }

    @Test
    void upstreamFailuresAndRedirectsNeverDiscloseRawBodies() {
        for (int status : new int[] {301, 400, 401, 403, 404, 422, 429, 500}) {
            ModelGateway g =
                    new ModelGateway((u, h, b) -> reply(status, "credential-should-never-appear"));
            ModelGateway.Problem problem =
                    assertThrows(ModelGateway.Problem.class, () -> g.chat(request("openai")));
            assertEquals(502, problem.status);
            assertFalse(problem.getMessage().contains("credential-should-never-appear"));
        }
    }

    @Test
    void emptyTextIsReportedAsFailure() {
        ModelGateway g = new ModelGateway((u, h, b) -> reply(200, "{\"choices\":[]}"));
        assertThrows(ModelGateway.Problem.class, () -> g.chat(request("openai")));
    }

    @ParameterizedTest
    @ValueSource(strings = {Catalog.CHAT})
    void visualExplanationGuidanceReachesStreamingResponses(String model) throws Exception {
        String guidance = "Include one fenced star-explain block when a visual helps.";
        ObjectNode request = request("openai").put("model", model).put("system", guidance);
        JsonNode body = ModelGateway.prepare(request, true).body;
        assertEquals(model, body.path("model").asText());
        assertTrue(body.path("stream").asBoolean());
        assertTrue(body.path("input").path(0).path("content").asText().contains(guidance));
    }

    @Test
    void requestTimeAndSearchAreBoundToSupportedModels() throws Exception {
        ObjectNode r =
                request("openai")
                        .put("model", "gpt-6.3-astra")
                        .put("timeZone", "Europe/London")
                        .put("webSearch", true);
        ModelGateway.Prepared p = ModelGateway.prepare(r, true);
        assertTrue(
                p.body.path("input")
                        .path(0)
                        .path("content")
                        .asText()
                        .contains("time zone: Europe/London"));
        assertEquals("web_search", p.body.path("tools").path(0).path("type").asText());
        r.put("timeZone", "not-a-zone");
        assertTrue(
                ModelGateway.prepare(r, false)
                        .body
                        .path("input")
                        .path(0)
                        .path("content")
                        .asText()
                        .contains("time zone: Z"));
        ObjectNode other =
                request("deepseek").put("model", "deepseek-flash").put("webSearch", true);
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(other, false));
    }

    @ParameterizedTest
    @ValueSource(strings = {"low", "medium", "high", "xhigh", "max"})
    void homepageChatModesSetOfficialResponsesParameters(String mode) throws Exception {
        String model = Catalog.CHAT, effort = mode, reasoningMode = "standard";
        ObjectNode request =
                request("openai").put("chatMode", mode).put("model", model).put("webSearch", true);
        ModelGateway.Prepared prepared = ModelGateway.prepare(request, true);
        assertEquals("https://api.openai.com/v1/responses", prepared.uri.toString());
        assertEquals(model, prepared.body.path("model").asText());
        assertTrue(prepared.body.path("stream").asBoolean());
        assertEquals("web_search", prepared.body.path("tools").path(0).path("type").asText());
        JsonNode reasoning = prepared.body.path("reasoning");
        assertEquals(effort, reasoning.path("effort").asText("none"));
        assertEquals(reasoningMode, reasoning.path("mode").asText("standard"));
        request.put("chatMode", "unknown");
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(request, true));
    }
}
