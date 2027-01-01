package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ChatStreamTest {
    ObjectNode request(String provider) {
        return new ModelGatewayTest().request(provider);
    }

    static String event(String json) {
        return "data: " + json + "\r\n\r\n";
    }

    static class Capture implements ChatStream.Sink {
        StringBuilder text = new StringBuilder();
        Map<String, ObjectNode> last = new HashMap<>();
        int deltas;

        public void emit(String name, ObjectNode value) {
            last.put(name, value);
            if (name.equals("delta")) {
                deltas++;
                text.append(value.path("text").asText());
            }
        }
    }

    Capture run(ObjectNode req, String content, String type) throws Exception {
        Capture out = new Capture();
        new ChatStream(
                        (p, h) ->
                                h.accept(
                                        200,
                                        type,
                                        new FilterInputStream(
                                                new ByteArrayInputStream(
                                                        content.getBytes(StandardCharsets.UTF_8))) {
                                            public int read(byte[] b, int off, int len)
                                                    throws IOException {
                                                return super.read(b, off, Math.min(1, len));
                                            }
                                        }))
                .run(ModelGateway.prepare(req, true), out);
        return out;
    }

    @Test
    void responsesUsesDeltaAndCompletedWithoutDuplicatingOutput() throws Exception {
        ObjectNode req = request("openai");
        req.put("model", "gpt-6.3-astra");
        ModelGateway.Prepared p = ModelGateway.prepare(req, true);
        assertTrue(p.uri.toString().endsWith("/responses"));
        assertTrue(p.body.path("stream").asBoolean());
        assertFalse(p.body.path("store").asBoolean(true));
        Capture out =
                run(
                        req,
                        event("{\"type\":\"response.output_text.delta\",\"delta\":\"回答\"}")
                                + event(
                                        "{\"type\":\"response.completed\",\"response\":{\"usage\":{\"output_tokens\":2},\"output\":[{\"content\":[{\"type\":\"output_text\",\"text\":\"回答\"}]}]}}"),
                        "text/event-stream");
        assertEquals("回答", out.text.toString());
        assertEquals(2, out.last.get("done").path("usage").path("output_tokens").asInt());
        assertFalse(out.last.get("done").has("outputLimited"));
    }

    @Test
    void finalEnvelopeRecoversTheAnswerAndItsCitationsWithoutInterimText() throws Exception {
        var req = request("openai").put("webSearch", true);
        var interim = ModelGateway.JSON.createObjectNode().put("type", "message").put("phase", "commentary");
        interim.putArray("content").addObject().put("type", "output_text").put("text", "Checking...");
        var item = ModelGateway.JSON.createObjectNode().put("type", "message").put("phase", "final_answer");
        var part = item.putArray("content").addObject().put("type", "output_text").put("text", "Confirmed.");
        var annotation = part.putArray("annotations")
                                 .addObject()
                                 .put("type", "url_citation")
                                 .put("url", "https://example.org/result")
                                 .put("title", "Evidence")
                                 .put("end_index", 4);
        var result = ModelGateway.JSON.createObjectNode();
        result.putArray("output").add(interim).add(item);
        String stream = event("{\"type\":\"response.output_item.added\",\"item\":" + interim + "}")
                + event("{\"type\":\"response.output_text.delta\",\"delta\":\"Checking...\"}")
                + event("{\"type\":\"response.output_item.done\",\"item\":" + interim + "}")
                + event("{\"type\":\"response.output_text.annotation.added\",\"annotation\":" + annotation + "}")
                + event("{\"type\":\"response.completed\",\"response\":" + result + "}");
        for (Capture response :
                List.of(run(req, stream, "text/event-stream"), run(req, result.toString(), "application/json"))) {
            assertEquals("Confirmed.", response.text.toString());
            var citations = response.last.get("done").at("/details/webCitations");
            assertEquals(1, citations.size());
            assertEquals("Evidence", citations.get(0).path("title").asText());
        }
    }

    @Test
    void responsesOutputLimitKeepsTerminalUsageWithOrWithoutVisibleText() throws Exception {
        ObjectNode req = request("openai").put("model", "gpt-6.3-astra");
        String response =
                "{\"status\":\"incomplete\",\"incomplete_details\":{\"reason\":\"max_output_tokens\"},\"usage\":{\"output_tokens\":16}}";
        String end = event("{\"type\":\"response.incomplete\",\"response\":" + response + "}");
        for (String text : List.of("", "Partial answer")) {
            String prefix =
                    text.isEmpty()
                            ? ""
                            : event(
                                    "{\"type\":\"response.output_text.delta\",\"delta\":\""
                                            + text
                                            + "\"}");
            Capture result = run(req, prefix + end, "text/event-stream");
            assertEquals(text, result.text.toString());
            assertTrue(result.last.get("done").path("outputLimited").asBoolean());
            assertEquals(16, result.last.get("done").path("usage").path("output_tokens").asInt());
        }
        Capture fallback = run(req, response, "application/json");
        assertEquals(0, fallback.deltas);
        assertTrue(fallback.last.get("done").path("outputLimited").asBoolean());
        assertThrows(
                ModelGateway.Problem.class,
                () ->
                        run(
                                req,
                                end.replace("max_output_tokens", "content_filter"),
                                "text/event-stream"));
    }

    @Test
    void jsonFallbackRemainsProgressiveAtClientBoundary() throws Exception {
        Capture out =
                run(
                        request("openai"),
                        "{\"output\":[{\"content\":[{\"type\":\"output_text\",\"text\":\"回答\"}]}]}",
                        "application/json");
        assertEquals("回答", out.text.toString());
        assertNotNull(out.last.get("done"));
        assertFalse(out.last.get("done").has("text"));
    }

    @Test
    void prematureEofAndProviderErrorsDoNotReportSuccessOrExposeRawDetails() throws Exception {
        for (String end :
                new String[] {
                    "",
                    event("{\"error\":{\"message\":\"secret-credential\"}}"),
                    event("broken-json")
                }) {
            Capture capture = new Capture();
            String input =
                    event("{\"type\":\"response.output_text.delta\",\"delta\":\"部分\"}") + end;
            ChatStream stream =
                    new ChatStream(
                            (p, h) ->
                                    h.accept(
                                            200,
                                            "text/event-stream",
                                            new ByteArrayInputStream(
                                                    input.getBytes(StandardCharsets.UTF_8))));
            ModelGateway.Problem error =
                    assertThrows(
                            ModelGateway.Problem.class,
                            () ->
                                    stream.run(
                                            ModelGateway.prepare(request("openai"), true),
                                            capture));
            assertEquals("部分", capture.text.toString());
            assertNull(capture.last.get("done"));
            assertFalse(error.getMessage().contains("secret-credential"));
        }
    }

    @Test
    void httpErrorsPrecedeAnySseOutputAndClientDisconnectStopsReading() throws Exception {
        Capture capture = new Capture();
        ChatStream stream =
                new ChatStream(
                        (p, h) ->
                                h.accept(
                                        401,
                                        "application/json",
                                        new ByteArrayInputStream("secret".getBytes())));
        assertThrows(
                ModelGateway.Problem.class,
                () -> stream.run(ModelGateway.prepare(request("openai"), true), capture));
        assertTrue(capture.last.isEmpty());
        ChatStream normal =
                new ChatStream(
                        (p, h) ->
                                h.accept(
                                        200,
                                        "text/event-stream",
                                        new ByteArrayInputStream(
                                                event(
                                                                "{\"type\":\"response.output_text.delta\",\"delta\":\"abc\"}")
                                                        .getBytes())));
        assertThrows(
                IOException.class,
                () ->
                        normal.run(
                                ModelGateway.prepare(request("openai"), true),
                                (e, d) -> {
                                    throw new IOException("disconnected");
                                }));
    }

    @Test
    void searchCitationsSurviveStreamingAndJsonFallback() throws Exception {
        ObjectNode req = request("openai").put("model", "gpt-6.3-astra").put("webSearch", true);
        String annotation =
                "{\"type\":\"url_citation\",\"url\":\"https://example.com\",\"title\":\"Source\",\"start_index\":0,\"end_index\":2}";
        Capture stream =
                run(
                        req,
                        event("{\"type\":\"response.output_text.delta\",\"delta\":\"OK\"}")
                                + event(
                                        "{\"type\":\"response.output_text.annotation.added\",\"annotation\":"
                                                + annotation
                                                + "}")
                                + event("{\"type\":\"response.completed\",\"response\":{}}"),
                        "text/event-stream");
        assertEquals(
                "https://example.com",
                stream.last
                        .get("done")
                        .path("details")
                        .path("webCitations")
                        .path(0)
                        .path("url")
                        .asText());
        Capture json =
                run(
                        req,
                        "{\"output\":[{\"content\":[{\"type\":\"output_text\",\"text\":\"OK\",\"annotations\":["
                                + annotation
                                + "]}]}]}",
                        "application/json");
        assertEquals(
                "Source",
                json.last
                        .get("done")
                        .path("details")
                        .path("webCitations")
                        .path(0)
                        .path("title")
                        .asText());
    }

    @Test
    void publicReasoningSummaryStreamsSeparatelyFromAnswer() throws Exception {
        ObjectNode req = request("openai").put("model", "gpt-6.3-astra");
        assertEquals(
                "auto",
                ModelGateway.prepare(req, true).body.path("reasoning").path("summary").asText());
        Capture out =
                run(
                        req,
                        event(
                                        "{\"type\":\"response.reasoning_summary_text.delta\",\"delta\":\"Public summary\"}")
                                + event(
                                        "{\"type\":\"response.output_text.delta\",\"delta\":\"Answer\"}")
                                + event("{\"type\":\"response.completed\",\"response\":{}}"),
                        "text/event-stream");
        assertEquals("Public summary", out.last.get("reasoning").path("text").asText());
        assertEquals("Answer", out.text.toString());
    }

    @Test
    void providerSearchEvidenceSurvivesStreaming() throws Exception {
        ObjectNode deep = request("openai").put("model", "gpt-6.3-astra").put("webSearch", true);
        Capture d =
                run(
                        deep,
                        event(
                                        "{\"type\":\"response.output_item.done\",\"item\":{\"type\":\"web_search_call\",\"action\":{\"sources\":[{\"url\":\"https://example.org\",\"title\":\"Source\"}]}}}")
                                + event(
                                        "{\"type\":\"response.output_text.delta\",\"delta\":\"Done\"}")
                                + event("{\"type\":\"response.completed\",\"response\":{}}"),
                        "text/event-stream");
        assertTrue(d.last.get("done").path("details").path("webSearchUsed").asBoolean());
        assertEquals(
                "https://example.org",
                d.last.get("done")
                        .path("details")
                        .path("webCitations")
                        .path(0)
                        .path("url")
                        .asText());
    }
}
