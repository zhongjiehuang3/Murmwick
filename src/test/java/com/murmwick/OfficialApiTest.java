package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OfficialApiTest {
    ObjectNode request(String model, String task) {
        return new ParameterGatewayTest().req("openai", model, task);
    }

    MediaGateway.Response response(String text) {
        return new MediaGateway.Response(
                200, "application/json", text.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void catalogAndProviderListContainOnlyManufacturerOwnedIntegrations() {
        assertEquals(Set.of("openai"), ModelGateway.PROVIDERS.keySet());
        assertEquals(
                List.of(Catalog.CHAT, Catalog.LIVE), ModelGateway.PROVIDERS.get("openai").models);
    }

    @Test
    void noRemovedMediaOrBatchDispatch() {
        for (String id :
                List.of(
                        "gpt-image-2.6-flare",
                        "gpt-transcribe",
                        "text-embedding-3-large",
                        "gpt-live-1",
                        "gpt-realtime-2.1")) {
            assertThrows(ModelGateway.Problem.class, () -> Catalog.find("openai", id));
            assertThrows(
                    ModelGateway.Problem.class,
                    () ->
                            new MediaGateway(
                                            (method, uri, h, mime, bytes) -> {
                                                throw new AssertionError("unexpected network");
                                            })
                                    .run(request(id, "image")));
        }
    }

    @Test
    void removedProvidersCannotReachChatMediaBatchOrRealtime() {
        for (String removed :
                List.of("openrouter", "pollinations", "groq", "siliconflow", "custom", "xai")) {
            ObjectNode r = request("gpt-6.3-astra", "chat").put("provider", removed);
            assertThrows(
                    ModelGateway.Problem.class,
                    () ->
                            new ModelGateway(
                                            (a, b, c) -> {
                                                throw new AssertionError();
                                            })
                                    .chat(r));
            assertThrows(
                    ModelGateway.Problem.class,
                    () ->
                            new MediaGateway(
                                            (a, b, c, d, e) -> {
                                                throw new AssertionError();
                                            })
                                    .run(r));
            assertThrows(
                    ModelGateway.Problem.class,
                    () ->
                            new BatchGateway(
                                            (a, b, c, d, e) -> {
                                                throw new AssertionError();
                                            })
                                    .run(r));
            RealtimeBridge bridge =
                    new RealtimeBridge(
                            new RealtimeBridge.Downstream() {
                                public java.util.concurrent.CompletionStage<Void> send(String s) {
                                    return CompletableFuture.completedFuture(null);
                                }

                                public void close() {}
                            },
                            (a, b, c, d, e) -> {
                                throw new AssertionError();
                            });
            r.put("type", "murmwick.connect").put("model", "gpt-realtime-2.1");
            bridge.receive(r.toString());
        }
    }

    @Test
    void outboundWhitelistRejectsForeignHostsAndMalformedOfficialUrls() {
        for (String bad :
                List.of(
                        "http://api.openai.com/v1/chat/completions",
                        "https://openrouter.ai/api/v1/chat/completions",
                        "https://api.openai.com.evil.example/v1/chat/completions",
                        "https://test@api.openai.com/v1/chat/completions",
                        "https://api.openai.com:8443/v1/chat/completions",
                        "https://127.0.0.1/v1/chat/completions"))
            assertThrows(
                    ModelGateway.Problem.class, () -> ApiRoutes.requireOfficial(URI.create(bad)));
        for (ModelGateway.Provider p : ModelGateway.PROVIDERS.values())
            assertDoesNotThrow(
                    () ->
                            ApiRoutes.requireOfficial(
                                    URI.create(ApiRoutes.chat(p, p.example, true))));
        assertTrue(
                ApiRoutes.realtime("gpt-live-1.2")
                        .startsWith("wss://api.openai.com/v1/live/sessions"));
    }

    @Test
    void imageResponseSettingsSkipLargeSourceWithoutChangingOutputLimits() throws Exception {
        ObjectNode body = ModelGateway.JSON.createObjectNode().put("model", "gpt-image-2.6-flare");
        body.putArray("images")
                .addObject()
                .put("image_url", "data:image/png;base64," + "A".repeat(4 * 1024 * 1024));
        body.put("output_format", "webp").put("n", 2);
        ObjectNode options =
                MediaGateway.imageResponseOptions(ModelGateway.JSON.writeValueAsBytes(body));
        assertEquals(2, options.path("n").asInt());
        assertEquals("webp", options.path("output_format").asText());
        assertEquals(2, options.size());
        ObjectNode defaults =
                MediaGateway.imageResponseOptions("{}".getBytes(StandardCharsets.UTF_8));
        assertEquals(1, defaults.path("n").asInt());
        assertEquals("png", defaults.path("output_format").asText());
        assertThrows(
                java.io.IOException.class,
                () -> MediaGateway.imageResponseOptions("[]".getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    void publishedSourceMatchesBuiltFilesAndNeverAcceptsPaths() throws Exception {
        JsonNode manifest = CallSources.read(null);
        assertTrue(manifest.path("files").size() > 10);
        for (JsonNode entry : manifest.path("files")) {
            String name = entry.path("name").asText();
            JsonNode file = CallSources.read(name);
            Path source =
                    Path.of(
                            name.startsWith("server/")
                                    ? "src/main/java/com/murmwick/" + name.substring(7)
                                    : "src/main/webapp/" + name.substring(8));
            assertEquals(Files.readString(source), file.path("content").asText());
            assertEquals(entry.path("sha256"), file.path("sha256"));
            assertEquals(64, file.path("sha256").asText().length());
        }
        for (String path :
                List.of(
                        "../../etc/passwd",
                        "/etc/passwd",
                        "server/../../../.env",
                        "server/ModelGateway.java?apiKey=secret"))
            assertEquals(
                    404,
                    assertThrows(ModelGateway.Problem.class, () -> CallSources.read(path)).status);
    }
}
