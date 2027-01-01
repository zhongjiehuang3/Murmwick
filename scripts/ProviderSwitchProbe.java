package com.murmwick;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Set;

/** Run with assertions enabled against the isolated WAR in verify-provider-switch.py. */
public final class ProviderSwitchProbe {
    public static void main(String[] args) throws Exception {
        String provider = args[0], base = args[1], chat = args[2], voice = args[3];
        var request = ModelGateway.JSON.createObjectNode()
                              .put("provider", provider)
                              .put("model", chat)
                              .put("apiKey", "fixture-only")
                              .put("webSearch", true)
                              .put("chatMode", "max")
                              .put("baseUrl", "https://untrusted.invalid");
        request.putArray("messages").addObject().put("role", "user").put("content", "Test");
        var prepared = ModelGateway.prepare(request, true);
        assert ModelGateway.PROVIDERS.keySet().equals(Set.of(provider));
        assert prepared.uri.toString().equals(base + "/responses");
        assert prepared.headers.get("Authorization").equals("Bearer fixture-only");
        assert prepared.body.at("/reasoning/effort").asText().equals("max");
        assert prepared.body.at("/tools/0/type").asText().equals("web_search");
        assert ApiRoutes.models(prepared.provider).equals(base + "/models");
        assert ApiRoutes.LIVE_SESSIONS.equals(base + "/live/sessions");
        assert ApiRoutes.realtime(voice).equals("wss" + base.substring(5) + "/live/sessions");
        assert DesktopConnection.chatModel("").equals(chat);
        ApiRoutes.requireOfficial(prepared.uri);
        try {
            ModelGateway.prepare(request.deepCopy().put("provider", args[4]), false);
            throw new AssertionError("Inactive credential namespace accepted");
        } catch (ModelGateway.Problem expected) {
            assert expected.status == 400;
        }
        try {
            ApiRoutes.requireOfficial(java.net.URI.create(args[5] + "/responses"));
            throw new AssertionError("Inactive origin accepted");
        } catch (ModelGateway.Problem expected) {
            assert expected.status == 400;
        }

        String wire = """
                data: {"type":"response.reasoning_summary_text.delta","delta":"Brief"}

                data: {"type":"response.output_text.delta","delta":"Answer"}

                data: {"type":"response.completed","response":{"usage":{"output_tokens":1}}}

                """;
        var events = new ArrayList<String>();
        new ChatStream((p, handler)
                               -> handler.accept(200, "text/event-stream",
                                       new ByteArrayInputStream(wire.getBytes(StandardCharsets.UTF_8))))
                .run(prepared, (kind, body) -> events.add(kind + ":" + body.path("text").asText()));
        assert events.equals(java.util.List.of("meta:", "reasoning:Brief", "delta:Answer", "done:")) : events;
    }
}
