package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LiveWebRtcTest {
    private static final String SDP = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 102\r\n";
    private static final class FakeLive implements RealtimeBridge.Connector, RealtimeBridge.Socket {
        final List<String> sent = new ArrayList<>();
        Consumer<String> incoming;
        ObjectNode offer;
        int calls;

        public CompletableFuture<RealtimeBridge.Socket> open(String model, String key, Consumer<String> receive,
                Runnable closed, Consumer<Throwable> failed) {
            throw new AssertionError("Unexpected second voice connection");
        }

        public CompletableFuture<LiveWebRtc.Connection> negotiate(String key, ObjectNode body, Consumer<String> receive,
                Runnable closed, Consumer<Throwable> failed) {
            try {
                ProviderOperations.beforeExternal();
            } catch (IOException e) {
                throw new AssertionError(e);
            }
            calls++;
            incoming = receive;
            offer = body;
            return CompletableFuture.completedFuture(new LiveWebRtc.Connection(this, SDP));
        }
        public CompletionStage<Void> send(String event) {
            sent.add(event);
            return CompletableFuture.completedFuture(null);
        }
        public void close() {}
    }

    @Test
    void oneWebRtcSessionKeepsDelegationAndReceiptsButNeverDuplicatesMedia() throws Exception {
        try (var h = new ProviderOperationsTest.Harness()) {
            String id = UUID.randomUUID().toString();
            var provider = new FakeLive();
            var messages = new ArrayList<String>();
            var guard = new RealtimeProviderGuardTest.Guard(h);
            var bridge = new RealtimeBridge(RealtimeProviderGuardTest.output(messages), provider, guard);
            var request = (ObjectNode) ModelGateway.JSON.readTree(RealtimeProviderGuardTest.connect(id));
            request.put("sdp", SDP).put("voice", "marin").put("webSearch", true);
            request.putArray("history").addObject().put("role", "user").put("content", "Show me the labels");
            bridge.receive(request.toString());
            assertEquals(1, provider.calls);
            assertEquals("webrtc", provider.offer.at("/transport/type").asText());
            assertEquals(SDP, provider.offer.at("/transport/sdp").asText());
            assertFalse(provider.offer.has("type"));
            assertFalse(provider.offer.toString().contains("test-only-no-real-api-key"));
            var session = provider.offer.path("session");
            assertEquals("gpt-live-1.2", session.path("model").asText());
            assertEquals("marin", session.at("/audio/output/voice").asText());
            assertFalse(session.path("audio").has("format"));
            assertEquals("web_search", session.at("/delegation/responses/tools/0/type").asText());
            assertTrue(session.path("instructions").asText().contains("camera"));
            assertEquals("Show me the labels", session.at("/input/0/content/0/text").asText());
            assertEquals(SDP, ModelGateway.JSON.readTree(messages.get(0)).path("sdp").asText());
            provider.incoming.accept("{\"type\":\"session.started\"}");
            assertEquals(1, messages.size());
            bridge.receive("{\"type\":\"murmwick.webrtc.started\"}");
            assertTrue(messages.get(1).contains("murmwick.ready"));
            provider.incoming.accept("{\"type\":\"session.output_audio.delta\",\"delta\":\"AAAA\"}");
            provider.incoming.accept("{\"type\":\"session.input_audio.append\",\"audio\":\"AAAA\"}");
            assertEquals(2, messages.size());
            provider.incoming.accept("{\"type\":\"session.output_transcript.delta\",\"delta\":\"hello\"}");
            assertTrue(messages.get(2).contains("hello"));
            bridge.receive("{\"type\":\"murmwick.input_audio.mute\"}");
            bridge.receive("{\"type\":\"murmwick.close\"}");
            assertEquals(List.of("{\"type\":\"session.input_audio.mute\"}", "{\"type\":\"session.close\"}"), provider.sent);
            assertFalse(guard.ended);
            provider.incoming.accept("{\"type\":\"session.closed\"}");
            assertEquals("COMPLETED", h.operations.status(h.owner, id).state());
            new RealtimeBridge(RealtimeProviderGuardTest.output(messages), provider,
                    new RealtimeProviderGuardTest.Guard(h)).receive(request.toString());
            assertEquals(1, provider.calls);
        }
    }

    @Test
    void acceptsOnlyBoundedOffersAndOfficialSidebandPaths() throws Exception {
        var offer = RealtimeBridge.sessionConfig(Catalog.find("openai", Catalog.LIVE), "").withObject("/session");
        assertThrows(IllegalArgumentException.class, () -> LiveWebRtc.offer(offer, null));
        assertThrows(IllegalArgumentException.class, () -> LiveWebRtc.offer(offer,
                ModelGateway.JSON.getNodeFactory().textNode(SDP + "x".repeat(65536))));
        var response = ModelGateway.JSON.createObjectNode();
        var session = response.putObject("session").put("id", "live_123");
        response.putObject("transport").put("type", "webrtc").put("sdp", SDP);
        var answer = LiveWebRtc.answer(201, ModelGateway.JSON.writeValueAsBytes(response));
        assertEquals("wss://api.openai.com/v1/live/sessions/live_123/attach", answer.sideband().toString());
        assertEquals(SDP, answer.sdp());
        assertThrows(IOException.class, () -> LiveWebRtc.answer(307, new byte[0]));
        session.put("id", "../other?key=bad");
        assertThrows(IOException.class, () -> LiveWebRtc.answer(201, ModelGateway.JSON.writeValueAsBytes(response)));
    }
}
