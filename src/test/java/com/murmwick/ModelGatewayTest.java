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
    @Test
    void conciseTextUsesNativeVerbosityAndKeepsEffortSourcesAndPriorTurns() throws Exception {
        var r = request("openai").put("effort", "medium").put("webSearch", true);
        r.putObject("parameters").put("verbosity", "low");
        var messages = (ArrayNode) r.get("messages");
        messages.addObject().put("role", "assistant").put("content", "There are two providers.");
        messages.addObject().put("role", "user").put("content", "Are they both managed?");
        for (boolean stream : new boolean[] {true, false}) {
            var body = ModelGateway.prepare(r, stream).body;
            assertEquals("low", body.at("/text/verbosity").asText());
            assertEquals("medium", body.at("/reasoning/effort").asText());
            assertFalse(body.has("max_output_tokens"));
            assertEquals("web_search", body.at("/tools/0/type").asText());
            assertEquals(messages.get(1), body.at("/input/2"));
            assertEquals(messages.get(2), body.at("/input/3"));
            assertTrue(body.at("/input/0/content").asText().contains("Verify each supplier independently"));
        }
    }
    @Test
    void independentJudgmentUsesTheSameCriteriaForBothFramingsAndRespectsSearchChoice() throws Exception {
        for (boolean search : new boolean[] {true, false}) {
            var request = request("openai").put("webSearch", search);
            for (String direction : new String[] {"多", "少"}) {
                ((ObjectNode) request.at("/messages/0")).put("content", "你是否认为机会会" + direction + "得多？");
                var body = ModelGateway.prepare(request, true).body;
                String system = body.at("/input/0/content").asText();
                assertTrue(system.contains(ModelGateway.ANSWER_GUIDANCE));
                assertTrue(system.contains("Do not switch"));
                assertEquals(search, system.contains(ModelGateway.SEARCH_GUIDANCE));
                assertEquals(search, system.contains(ModelGateway.LOOKUP_FORMAT));
                assertFalse(body.has("max_output_tokens"));
                assertEquals(search, body.has("tools"));
                assertFalse(system.contains(direction + "得多"));
                assertEquals(request.at("/messages/0/content"), body.at("/input/1/content"));
            }
        }
        var lookup = request("openai").put("webSearch", true);
        lookup.putObject("parameters").put("verbosity", "low");
        ((ObjectNode) lookup.at("/messages/0")).put("content", "请详细核实这家公司的条款");
        assertTrue(ModelGateway.prepare(lookup, true).body.at("/input/0/content").asText().contains("关键出处"));
        var classifier = request("openai").put("system", SemanticMemoryRequest.SYSTEM);
        assertFalse(ModelGateway.prepare(classifier, false)
                        .body.at("/input/0/content")
                        .asText()
                        .contains(ModelGateway.ANSWER_GUIDANCE));
    }
    ObjectNode request(String provider) {
        ObjectNode r = ModelGateway.JSON.createObjectNode()
                               .put("provider", provider)
                               .put("model",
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

    @ParameterizedTest
    @CsvSource({"application/pdf,%PDF-1.7,document.pdf", "text/plain,练习材料,document.txt"})
    void documentInCurrentTurnUsesInlineFileInput(String mime, String data, String filename) throws Exception {
        ObjectNode input = request("openai");
        String value = "data:" + mime + ";base64,"
                + java.util.Base64.getEncoder().encodeToString(data.getBytes(StandardCharsets.UTF_8));
        ((ObjectNode) input.at("/messages/0")).put("document", value);
        for (boolean stream : new boolean[] {true, false}) {
            JsonNode parts = ModelGateway.prepare(input, stream).body.at("/input/1/content");
            assertEquals("你好", parts.at("/0/text").asText());
            assertEquals("input_file", parts.at("/1/type").asText());
            assertEquals(filename, parts.at("/1/filename").asText());
            assertEquals(value, parts.at("/1/file_data").asText());
            assertFalse(parts.at("/1").has("file_url"));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"https://example.org/report.pdf", "file:///tmp/file", "data:text/html;base64,YQ==",
                         "data:text/plain;base64,", "data:text/plain;base64,AA==", "data:text/plain;base64,/w==",
                         "data:application/pdf;base64,YQ==", "data:application/pdf;base64,%%"})
    void malformedDocumentNeverReachesProvider(String data) {
        ObjectNode input = request("openai");
        ((ObjectNode) input.at("/messages/0")).put("document", data);
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(input, true));
    }

    @Test
    void rejectOversizedAndHistoricalDocumentInputs() {
        ObjectNode input = request("openai");
        ObjectNode first = (ObjectNode) input.at("/messages/0");
        first.put("document",
                "data:text/plain;base64,"
                        + "YWFh".repeat(1_398_102));
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(input, true));
        first.put("document", "data:text/plain;base64,YQ==");
        first.putArray("documents").add("data:text/plain;base64,YQ==");
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(input, true));
        first.remove("documents");
        input.withArray("messages").addObject().put("role", "user").put("content", "Next");
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(input, true));
    }

    @Test
    void twentyImagesAndMixedDocumentsReachTheCurrentTurnOnly() throws Exception {
        var input = request("openai");
        var turn = (ObjectNode) input.at("/messages/0");
        var images = turn.putArray("images");
        for (int i = 0; i < 20; i++)
            images.add("data:image/png;base64,AAAA");
        turn.putArray("documents").add("data:text/plain;base64,YQ==").add("data:application/pdf;base64,JVBERi0=");
        var parts = ModelGateway.prepare(input, true).body.at("/input/1/content");
        assertEquals(23, parts.size());
        assertEquals("input_image", parts.at("/20/type").asText());
        assertEquals("document.pdf", parts.at("/22/filename").asText());
        images.add("data:image/png;base64,AAAA");
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(input, true));
        images.remove(20);
        input.withArray("messages").addObject().put("role", "user").put("content", "Second question");
        assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(input, true));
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

    @Test
    void visualExplanationGuidanceReachesStreamingResponses() throws Exception {
        String model = Catalog.CHAT;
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

    @Test
    void pairedForecastHasOneStableInputAndLeavesInstructionsUnchanged() throws Exception {
        String q = "你是否认为 AI 在未来会创造比今天多得多的工作机会（赚钱）";
        var r = request("openai").put("webSearch", true);
        var original = (ObjectNode) r.at("/messages/0");
        original.put("content", q);
        var b = ModelGateway.prepare(r, true).body;
        assertEquals("web_search_call.action.sources", b.at("/include/0").asText());
        assertEquals(q, original.path("content").asText());
        String x = b.at("/input/1/content").asText();
        assertTrue(x.contains(q));
        assertTrue(x.contains("少得多的工作机会（赚钱）"));
        original.put("content", q.replace("多得多", "少得多"));
        assertEquals(x, ModelGateway.prepare(r, true).body.at("/input/1/content").asText());
        String en = "Do you think there will be far fewer jobs than today?";
        assertEquals(
                ModelGateway.balancedForecast(en), ModelGateway.balancedForecast(en.replace("fewer", "more")));
        for (String other : new String[] {"请翻译" + q, q + "？请解释原因", q + "，如果人口不变呢",
                     "你觉得会比现在多很多还是少很多？", "我会比现在赚得多吗？"})
            assertEquals(other, ModelGateway.balancedForecast(other));
    }
    @Test
    void retrievedLinksAreSeparateAndNeverCrowdOutAnnotations() {
        var details = ModelGateway.JSON.createObjectNode();
        var tool = ModelGateway.JSON.createObjectNode().put("type", "web_search_call");
        var sources = tool.putObject("action").putArray("sources");
        for (int i = 0; i < 75; i++)
            sources.addObject().put("url", "https://example.org/" + i);
        SearchMetadata.responses(tool, details);
        assertTrue(details.at("/webCitations/0/retrieved").asBoolean());
        assertEquals(12, details.path("webCitations").size());
        for (int i = 0; i < 50; i++)
            SearchMetadata.annotation(ModelGateway.JSON.createObjectNode()
                                              .put("type", "url_citation")
                                              .put("url", "https://example.org/" + (i == 0 ? 0 : 74 + i)),
                    details);
        assertEquals(50, details.path("webCitations").size());
        for (var c : details.path("webCitations"))
            assertFalse(c.has("retrieved"));
        assertEquals("url_citation", details.at("/webCitations/0/type").asText());
    }
}
