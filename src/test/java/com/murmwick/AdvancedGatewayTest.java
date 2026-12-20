package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AdvancedGatewayTest {
    MediaGateway.Response response(String body) {
        return new MediaGateway.Response(
                200, "application/json", body.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void liveConversationUsesItsOwnProtocolAndRequiresConfirmedClose() throws Exception {
        List<String> up = new ArrayList<>(), down = new ArrayList<>();
        AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        AtomicReference<Boolean> uncertain = new AtomicReference<>();
        RealtimeBridge.Operation operation =
                new RealtimeBridge.Operation() {
                    public void start(JsonNode input) {}

                    public AutoCloseable enter() {
                        return () -> {};
                    }

                    public void verify() {}

                    public void end(boolean value) {
                        uncertain.set(value);
                    }

                    public String id() {
                        return null;
                    }

                    public String durability() {
                        return null;
                    }
                };
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                down.add(s);
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (model, key, receive, closed, failed) -> {
                            incoming.set(receive);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String s) {
                                            up.add(s);
                                            return CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        },
                        operation);
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"test-key\",\"voice\":\"marin\",\"transcriptMode\":\"conversation\",\"parameters\":{\"instructions\":\"Be concise.\"}}");
        JsonNode start = ModelGateway.JSON.readTree(up.get(0));
        assertEquals("session.start", start.path("type").asText());
        assertEquals("gpt-live-1.2", start.path("session").path("model").asText());
        assertEquals(
                24000, start.path("session").path("audio").path("format").path("rate").asInt());
        assertEquals(
                "marin", start.path("session").path("audio").path("output").path("voice").asText());
        assertEquals("wss://api.openai.com/v1/live/sessions", ApiRoutes.realtime("gpt-live-1.2"));
        String identity = start.path("session").path("instructions").asText();
        assertTrue(identity.contains("Be concise."));
        assertTrue(identity.contains("gpt-live-1.2"));
        assertTrue(identity.contains("gpt-6.3-astra"));
        assertTrue(identity.contains("separate Responses backend"));
        incoming.get().accept("{\"type\":\"session.started\"}");
        bridge.receive("{\"type\":\"input_audio_buffer.append\",\"audio\":\"AAA=\"}");
        assertEquals(
                "session.input_audio.append",
                ModelGateway.JSON.readTree(up.get(1)).path("type").asText());
        bridge.receive("{\"type\":\"murmwick.input_audio.mute\",\"event_id\":\"mute_1\"}");
        assertEquals(
                "session.input_audio.mute",
                ModelGateway.JSON.readTree(up.get(2)).path("type").asText());
        assertEquals("mute_1", ModelGateway.JSON.readTree(up.get(2)).path("event_id").asText());
        incoming.get()
                .accept("{\"type\":\"session.input_audio.muted\",\"client_event_id\":\"mute_1\"}");
        assertTrue(down.stream().anyMatch(s -> s.contains("mute_1")));
        incoming.get()
                .accept(
                        "{\"type\":\"session.output_transcript.delta\",\"delta\":\"hello\",\"start_ms\":1,\"end_ms\":20,\"secret\":\"private\"}");
        assertTrue(down.stream().anyMatch(s -> s.contains("hello")));
        assertFalse(String.join("", down).contains("private"));
        bridge.receive("{\"type\":\"murmwick.close\"}");
        assertEquals("session.close", ModelGateway.JSON.readTree(up.get(3)).path("type").asText());
        assertNull(uncertain.get());
        incoming.get().accept("{\"type\":\"session.closed\",\"reason\":\"close_requested\"}");
        assertEquals(Boolean.FALSE, uncertain.get());
        assertTrue(down.stream().anyMatch(s -> s.contains("murmwick.closed")));
    }

    @Test
    void liveVoice11DelegatesComplexRequestsToIndependentResponsesModel() throws Exception {
        List<String> upstream = new ArrayList<>(), downstream = new ArrayList<>();
        AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String value) {
                                downstream.add(value);
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (model, key, receive, closed, failed) -> {
                            assertEquals("gpt-live-1.2", model);
                            incoming.set(receive);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String value) {
                                            upstream.add(value);
                                            return CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        });
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"test-key\",\"effort\":\"xhigh\"}");
        JsonNode session = ModelGateway.JSON.readTree(upstream.get(0)).path("session");
        assertEquals("wss://api.openai.com/v1/live/sessions", ApiRoutes.realtime("gpt-live-1.2"));
        assertEquals("gpt-live-1.2", session.path("model").asText());
        assertTrue(session.path("instructions").asText().contains("multi-step reasoning"));
        assertTrue(session.path("instructions").asText().contains("Attach file"));
        assertTrue(session.path("instructions").asText().contains("Restore sound"));
        assertTrue(session.path("instructions").asText().contains("wait for a clear invitation"));
        JsonNode backend = session.path("delegation").path("responses");
        assertEquals("gpt-6.3-astra", backend.path("model").asText());
        assertEquals("medium", backend.path("reasoning").path("effort").asText());
        assertFalse(backend.has("tools"));
        incoming.get().accept("{\"type\":\"session.started\"}");
        incoming.get()
                .accept("{\"type\":\"session.delegation.created\",\"delegation\":{\"id\":\"d1\"}}");
        incoming.get()
                .accept(
                        "{\"type\":\"response.event\",\"delegation_id\":\"d1\",\"event\":{\"type\":\"response.completed\"}}");
        assertTrue(
                downstream.stream()
                        .anyMatch(
                                value ->
                                        value.contains("murmwick.live_reasoning")
                                                && value.contains("thinking")));
        assertTrue(
                downstream.stream()
                        .anyMatch(
                                value ->
                                        value.contains("murmwick.live_reasoning")
                                                && value.contains("completed")));
    }

    @Test
    void liveVoice11AppliesTheHomepageModeWithoutChangingTheVoice() throws Exception {
        String[][] choices = {
            {"low", "gpt-6.3-astra", "low"},
            {"medium", "gpt-6.3-astra", "medium"},
            {"high", "gpt-6.3-astra", "high"},
            {"xhigh", "gpt-6.3-astra", "xhigh"},
            {"unknown", "", ""}
        };
        for (String[] choice : choices) {
            List<String> sent = new ArrayList<>();
            RealtimeBridge bridge =
                    new RealtimeBridge(
                            new RealtimeBridge.Downstream() {
                                public CompletionStage<Void> send(String text) {
                                    return CompletableFuture.completedFuture(null);
                                }

                                public void close() {}
                            },
                            (model, key, receive, closed, failed) -> {
                                assertEquals("gpt-live-1.2", model);
                                return CompletableFuture.completedFuture(
                                        new RealtimeBridge.Socket() {
                                            public CompletionStage<Void> send(String text) {
                                                sent.add(text);
                                                return CompletableFuture.completedFuture(null);
                                            }

                                            public void close() {}
                                        });
                            });
            bridge.receive(
                    ModelGateway.JSON
                            .createObjectNode()
                            .put("type", "murmwick.connect")
                            .put("provider", "openai")
                            .put("model", "gpt-live-1.2")
                            .put("apiKey", "test-key")
                            .put("voice", "marin")
                            .put("chatMode", choice[0])
                            .put("webSearch", true)
                            .toString());
            if (choice[1].isEmpty()) {
                assertTrue(sent.isEmpty(), "An invalid mode must not connect to the provider");
                continue;
            }
            assertEquals(1, sent.size(), choice[0]);
            JsonNode session = ModelGateway.JSON.readTree(sent.get(0)).path("session");
            assertEquals("gpt-live-1.2", session.path("model").asText());
            assertEquals("marin", session.path("audio").path("output").path("voice").asText());
            JsonNode backend = session.path("delegation").path("responses");
            assertEquals(choice[1], backend.path("model").asText(), choice[0]);
            assertEquals(choice[2], backend.path("reasoning").path("effort").asText(), choice[0]);
            assertEquals(choice[2].isEmpty(), !backend.has("reasoning"), choice[0]);
            assertFalse(backend.path("reasoning").has("mode"));
            assertEquals("web_search", backend.path("tools").path(0).path("type").asText());
            assertTrue(session.path("instructions").asText().contains(choice[1]));
            bridge.close(false);
        }
    }

    @Test
    void liveMaxUsesTextMaxAndReportsProviderModeAfterTheVoiceAcceptsTheResult() throws Exception {
        List<String> up = new CopyOnWriteArrayList<>(), down = new CopyOnWriteArrayList<>();
        var commentary = new CompletableFuture<JsonNode>();
        AtomicInteger calls = new AtomicInteger();
        ModelGateway gateway =
                new ModelGateway(
                        (uri, headers, body) -> {
                            JsonNode request = ModelGateway.JSON.readTree(body);
                            assertEquals("https://api.openai.com/v1/responses", uri.toString());
                            assertEquals("gpt-6.3-astra", request.path("model").asText());
                            assertEquals("max", request.path("reasoning").path("effort").asText());
                            assertFalse(request.path("reasoning").has("mode"));
                            assertEquals(
                                    "Explain the result for seven steps.",
                                    request.path("input")
                                            .get(request.path("input").size() - 1)
                                            .path("content")
                                            .asText());
                            assertEquals(
                                    "web_search",
                                    request.path("tools").path(0).path("type").asText());
                            calls.incrementAndGet();
                            return new ModelGateway.Reply(
                                    200,
                                    """
                {"status":"completed","model":"gpt-6.3-astra-2026-11-23","reasoning":{"effort":"max"},
                 "output":[{"type":"message","content":[
                   {"type":"output_text","text":"The checked result is 42.",
                    "annotations":[{"type":"url_citation","url":"https://example.com/result","title":"Source"}]}]}]}
                """
                                            .getBytes(StandardCharsets.UTF_8));
                        });
        RealtimeBridge.Operation operation =
                new RealtimeBridge.Operation() {
                    public void start(JsonNode input) {}

                    public AutoCloseable enter() {
                        return () -> {};
                    }

                    public void verify() {}

                    public void end(boolean uncertain) {}

                    public String id() {
                        return null;
                    }

                    public String durability() {
                        return null;
                    }
                };
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String text) {
                                down.add(text);
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (model, key, incoming, closed, failed) -> {
                            assertEquals("gpt-live-1.2", model);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String frame) {
                                            up.add(frame);
                                            if (frame.contains("session.commentary.append")) {
                                                try {
                                                    commentary.complete(
                                                            ModelGateway.JSON.readTree(frame));
                                                } catch (Exception error) {
                                                    commentary.completeExceptionally(error);
                                                }
                                            }
                                            return CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        },
                        operation,
                        gateway::chatForLiveMax,
                        Runnable::run,
                        8000);

        bridge.receive(
                """
            {"type":"murmwick.connect","provider":"openai","model":"gpt-live-1.2","apiKey":"test-key",
             "voice":"marin","chatMode":"max","webSearch":true,"visualExplanations":true}
            """);
        JsonNode session = ModelGateway.JSON.readTree(up.get(0)).path("session");
        assertEquals("gpt-live-1.2", session.path("model").asText());
        assertEquals("marin", session.path("audio").path("output").path("voice").asText());
        assertEquals("client", session.path("delegation").path("type").asText());
        assertFalse(session.path("delegation").has("responses"));
        assertTrue(session.path("instructions").asText().contains("gpt-6.3-astra"));
        bridge.receiveUpstream("{\"type\":\"session.started\"}");
        bridge.receiveUpstream(
                "{\"type\":\"session.input_transcript.delta\",\"delta\":\"Explain the result\",\"start_ms\":100,\"end_ms\":900}");
        String delegation =
                "{\"type\":\"session.delegation.created\",\"offset_ms\":1200,\"delegation\":{\"id\":\"d1\",\"target\":\"client\"}}";
        bridge.receiveUpstream(delegation);
        bridge.receiveUpstream(
                "{\"type\":\"session.input_transcript.delta\",\"delta\":\" for seven steps.\",\"start_ms\":950,\"end_ms\":1250}");
        bridge.receiveUpstream(delegation);
        JsonNode message = commentary.get(5, TimeUnit.SECONDS);
        assertEquals("d1", message.path("delegation_id").asText());
        assertEquals("The checked result is 42.", message.path("content").asText());
        assertEquals(1, calls.get());
        assertTrue(down.stream().anyMatch(text -> text.contains("\"status\":\"completed\"")
                && text.contains("\"answer\":\"The checked result is 42.\"")));
        bridge.receiveUpstream(
                ModelGateway.JSON
                        .createObjectNode()
                        .put("type", "session.commentary.appended")
                        .set("client_event_id", message.path("event_id"))
                        .toString());
        assertTrue(
                down.stream()
                        .anyMatch(
                                text ->
                                        text.contains("\"status\":\"completed\"")
                                                && text.contains("\"reasoningEffort\":\"max\"")
                                                && text.contains("gpt-6.3-astra-2026-11-23")));
        assertTrue(
                down.stream()
                        .anyMatch(
                                text ->
                                        text.contains("murmwick.live_citation")
                                                && text.contains("https://example.com/result")));
        assertTrue(down.stream().noneMatch(text -> text.contains("test-key")));
        bridge.close(false);
    }

    @Test
    void liveDisconnectWithoutProviderConfirmationIsUnknown() {
        AtomicReference<Boolean> uncertain = new AtomicReference<>();
        RealtimeBridge.Operation op =
                new RealtimeBridge.Operation() {
                    public void start(JsonNode n) {}

                    public AutoCloseable enter() {
                        return () -> {};
                    }

                    public void verify() {}

                    public void end(boolean v) {
                        uncertain.set(v);
                    }

                    public String id() {
                        return null;
                    }

                    public String durability() {
                        return null;
                    }
                };
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (m, k, r, c, f) ->
                                CompletableFuture.completedFuture(
                                        new RealtimeBridge.Socket() {
                                            public CompletionStage<Void> send(String s) {
                                                return CompletableFuture.completedFuture(null);
                                            }

                                            public void close() {}
                                        }),
                        op);
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"key\"}");
        bridge.close(false);
        assertEquals(Boolean.TRUE, uncertain.get());
    }

    @Test
    void liveSearchUsesHostedToolOnlyWhenEnabledAndRelaysBoundedStatus() throws Exception {
        List<String> up = new ArrayList<>(), down = new ArrayList<>();
        AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                down.add(s);
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (model, key, receive, closed, failed) -> {
                            incoming.set(receive);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String s) {
                                            up.add(s);
                                            return CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        });
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"test-key\",\"webSearch\":true,\"parameters\":{\"instructions\":\"Be concise.\"}}");
        JsonNode session = ModelGateway.JSON.readTree(up.get(0)).path("session"),
                responses = session.path("delegation").path("responses");
        assertEquals("gpt-6.3-astra", responses.path("model").asText());
        assertEquals("auto", responses.path("tool_choice").asText());
        assertEquals("web_search", responses.path("tools").path(0).path("type").asText());
        assertTrue(session.path("instructions").asText().contains("Be concise."));
        assertTrue(session.path("instructions").asText().contains("<|SpawnThinking|>"));
        assertFalse(session.has("tools"));
        incoming.get().accept("{\"type\":\"session.started\"}");
        incoming.get()
                .accept(
                        "{\"type\":\"response.event\",\"event\":{\"type\":\"response.web_search_call.searching\",\"private\":\"do-not-relay\"}}");
        incoming.get()
                .accept(
                        "{\"type\":\"response.event\",\"event\":{\"type\":\"response.web_search_call.completed\"}}");
        incoming.get()
                .accept(
                        "{\"type\":\"response.event\",\"event\":{\"type\":\"response.output_item.done\",\"item\":{\"type\":\"web_search_call\",\"status\":\"failed\"}}}");
        assertEquals(
                List.of("searching", "completed", "failed"),
                down.stream()
                        .map(
                                s -> {
                                    try {
                                        return ModelGateway.JSON.readTree(s);
                                    } catch (Exception e) {
                                        throw new RuntimeException(e);
                                    }
                                })
                        .filter(e -> e.path("type").asText().equals("murmwick.live_search"))
                        .map(e -> e.path("status").asText())
                        .toList());
        assertFalse(String.join("", down).contains("do-not-relay"));
        bridge.close(true);
        ObjectNode noSearch =
                RealtimeBridge.sessionConfig(Catalog.find("openai", "gpt-live-1.2"), "");
        assertFalse(noSearch.path("session").path("delegation").path("responses").has("tools"));
    }

    @Test
    void liveSearchCitationsAreBoundedDeduplicatedAndGroupedByDelegation() throws Exception {
        List<String> down = new ArrayList<>();
        AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                down.add(s);
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (model, key, receive, closed, failed) -> {
                            incoming.set(receive);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String s) {
                                            return CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        });
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"key\",\"webSearch\":true}");
        incoming.get().accept("{\"type\":\"session.started\"}");
        String valid =
                "{\"type\":\"response.event\",\"delegation_id\":\"d1\",\"event\":{\"type\":\"response.output_text.annotation.added\",\"annotation\":{\"type\":\"url_citation\",\"url\":\"https://example.com/page\",\"title\":\"Example\\nTitle\"}}}";
        incoming.get().accept(valid);
        incoming.get().accept(valid);
        for (String invalid :
                List.of(
                        "javascript:alert(1)",
                        "http://example.com",
                        "https://127.0.0.1/x",
                        "https://evil.test/x",
                        "https://example.com@evil.com/x",
                        "https://example.com:8443/x")) {
            ObjectNode e =
                    ModelGateway.JSON
                            .createObjectNode()
                            .put("type", "response.event")
                            .put("delegation_id", "d1");
            ObjectNode annotation =
                    e.putObject("event")
                            .put("type", "response.output_text.annotation.added")
                            .putObject("annotation");
            annotation.put("type", "url_citation").put("url", invalid).put("title", "unsafe");
            incoming.get().accept(e.toString());
        }
        ObjectNode done =
                ModelGateway.JSON
                        .createObjectNode()
                        .put("type", "response.event")
                        .put("delegation_id", "d2");
        ObjectNode msg =
                done.putObject("event")
                        .put("type", "response.output_item.done")
                        .putObject("item")
                        .put("type", "message");
        msg.putArray("content")
                .addObject()
                .putArray("annotations")
                .addObject()
                .put("type", "url_citation")
                .put("url", "https://news.example.org/story")
                .put("title", "News");
        incoming.get().accept(done.toString());
        List<JsonNode> citations =
                down.stream()
                        .map(
                                s -> {
                                    try {
                                        return ModelGateway.JSON.readTree(s);
                                    } catch (Exception e) {
                                        throw new RuntimeException(e);
                                    }
                                })
                        .filter(e -> e.path("type").asText().equals("murmwick.live_citation"))
                        .toList();
        assertEquals(2, citations.size());
        assertEquals("d1", citations.get(0).path("delegationId").asText());
        assertEquals("Example Title", citations.get(0).path("title").asText());
        assertEquals("d2", citations.get(1).path("delegationId").asText());
        for (int i = 0; i < 20; i++) {
            ObjectNode e =
                    ModelGateway.JSON
                            .createObjectNode()
                            .put("type", "response.event")
                            .put("delegation_id", "d1");
            e.putObject("event")
                    .put("type", "response.output_text.annotation.added")
                    .putObject("annotation")
                    .put("type", "url_citation")
                    .put("url", "https://example.com/" + i)
                    .put("title", "Source");
            incoming.get().accept(e.toString());
        }
        assertEquals(11, down.stream().filter(s -> s.contains("murmwick.live_citation")).count());
        bridge.close(true);
    }

    @Test
    void liveDisconnectedBrowserStillClosesUpstreamAndWaitsForConfirmation() {
        AtomicReference<Boolean> uncertain = new AtomicReference<>();
        AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        List<String> up = new ArrayList<>();
        AtomicBoolean browserGone = new AtomicBoolean();
        RealtimeBridge.Operation op =
                new RealtimeBridge.Operation() {
                    public void start(JsonNode n) {}

                    public AutoCloseable enter() {
                        return () -> {};
                    }

                    public void verify() {}

                    public void end(boolean v) {
                        uncertain.set(v);
                    }

                    public String id() {
                        return null;
                    }

                    public String durability() {
                        return null;
                    }
                };
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                if (browserGone.get())
                                    throw new AssertionError("sent to disconnected browser");
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (m, k, r, c, f) -> {
                            incoming.set(r);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String s) {
                                            up.add(s);
                                            return CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        },
                        op);
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"key\"}");
        incoming.get().accept("{\"type\":\"session.started\"}");
        browserGone.set(true);
        bridge.disconnected(true);
        assertTrue(up.get(1).contains("session.close"));
        assertNull(uncertain.get());
        incoming.get().accept("{\"type\":\"session.output_audio.delta\",\"delta\":\"AAA=\"}");
        assertNull(uncertain.get());
        incoming.get().accept("{\"type\":\"session.closed\",\"reason\":\"expired\"}");
        assertEquals(Boolean.TRUE, uncertain.get());
    }

    @Test
    void liveCleanBrowserCloseWaitsForProviderConfirmation() {
        AtomicReference<Boolean> uncertain = new AtomicReference<>();
        AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        List<String> up = new ArrayList<>();
        RealtimeBridge.Operation op =
                new RealtimeBridge.Operation() {
                    public void start(JsonNode n) {}

                    public AutoCloseable enter() {
                        return () -> {};
                    }

                    public void verify() {}

                    public void end(boolean v) {
                        uncertain.set(v);
                    }

                    public String id() {
                        return null;
                    }

                    public String durability() {
                        return null;
                    }
                };
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (m, k, r, c, f) -> {
                            incoming.set(r);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String s) {
                                            up.add(s);
                                            return CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        },
                        op);
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"key\"}");
        incoming.get().accept("{\"type\":\"session.started\"}");
        bridge.disconnected(false);
        assertTrue(up.get(1).contains("session.close"));
        assertNull(uncertain.get());
        incoming.get().accept("{\"type\":\"session.closed\",\"reason\":\"close_requested\"}");
        assertEquals(Boolean.FALSE, uncertain.get());
    }

    @Test
    void liveCloseDropsQueuedAudioBeforeSendingClose() {
        AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        CompletableFuture<Void> held = new CompletableFuture<>();
        List<String> up = new ArrayList<>();
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (m, k, r, c, f) -> {
                            incoming.set(r);
                            return CompletableFuture.completedFuture(
                                    new RealtimeBridge.Socket() {
                                        public CompletionStage<Void> send(String s) {
                                            up.add(s);
                                            return s.contains("session.input_audio.append")
                                                    ? held
                                                    : CompletableFuture.completedFuture(null);
                                        }

                                        public void close() {}
                                    });
                        });
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"key\"}");
        incoming.get().accept("{\"type\":\"session.started\"}");
        bridge.receive("{\"type\":\"input_audio_buffer.append\",\"audio\":\"AAA=\"}");
        bridge.receive("{\"type\":\"input_audio_buffer.append\",\"audio\":\"AAA=\"}");
        bridge.disconnected(true);
        assertEquals(2, up.size());
        held.complete(null);
        assertEquals(3, up.size());
        assertTrue(up.get(2).contains("session.close"));
        incoming.get().accept("{\"type\":\"session.closed\"}");
    }

    @Test
    void accentKeepsUserInstructionsAndRejectsUnknownValues() {
        ObjectNode session =
                ModelGateway.JSON.createObjectNode().put("instructions", "Be concise.");
        RealtimeBridge.applyAccent(session, "british", false);
        assertTrue(session.path("instructions").asText().contains("Be concise."));
        assertTrue(session.path("instructions").asText().contains("British English"));
        assertThrows(
                IllegalArgumentException.class,
                () -> RealtimeBridge.applyAccent(session, "untrusted", false));
        assertThrows(
                IllegalArgumentException.class,
                () -> RealtimeBridge.applyAccent(session, "american", true));
    }

    @Test
    void realtimeRejectsWrongOriginKeysAndUnsafeClientEvents() {
        assertFalse(new RealtimeEndpoint.Origin().checkOrigin("https://evil.example"));
        assertTrue(new RealtimeEndpoint.Origin().checkOrigin("https://murmwick.zhongjiehuang.com"));
        ObjectNode event =
                ModelGateway.JSON
                        .createObjectNode()
                        .put("type", "input_audio_buffer.append")
                        .put("audio", "!");
        assertThrows(
                IllegalArgumentException.class, () -> RealtimeBridge.validateEvent(event, false));
        event.put("type", "response.create");
        assertThrows(
                IllegalArgumentException.class, () -> RealtimeBridge.validateEvent(event, true));
        event.putObject("response").put("model", "other-model");
        assertThrows(
                IllegalArgumentException.class, () -> RealtimeBridge.validateEvent(event, false));
    }

    @Test
    void disconnectWhileConnectingClosesLateSocket() {
        CompletableFuture<RealtimeBridge.Socket> pending = new CompletableFuture<>();
        AtomicBoolean closed = new AtomicBoolean();
        RealtimeBridge bridge =
                new RealtimeBridge(
                        new RealtimeBridge.Downstream() {
                            public CompletionStage<Void> send(String s) {
                                return CompletableFuture.completedFuture(null);
                            }

                            public void close() {}
                        },
                        (a, b, c, d, e) -> pending);
        bridge.receive(
                "{\"type\":\"murmwick.connect\",\"provider\":\"openai\",\"model\":\"gpt-live-1.2\",\"apiKey\":\"test-key\"}");
        bridge.close();
        pending.complete(
                new RealtimeBridge.Socket() {
                    public CompletionStage<Void> send(String s) {
                        throw new AssertionError();
                    }

                    public void close() {
                        closed.set(true);
                    }
                });
        assertTrue(closed.get());
    }
}
