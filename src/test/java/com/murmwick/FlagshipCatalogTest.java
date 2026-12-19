package com.murmwick;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class FlagshipCatalogTest {
    @Test
    void fiveEffortsMatchTheChatModelAndNoLegacyLevelIsAccepted() {
        var modes = Catalog.DATA.path("chatModes");
        var levels = new ArrayList<String>();
        modes.fieldNames().forEachRemaining(levels::add);
        assertEquals(List.of("low", "medium", "high", "xhigh", "max"), levels);
        assertEquals(
                levels,
                ModelGateway.JSON.convertValue(
                        Catalog.find("openai", Catalog.CHAT).path("reasoning"), List.class));
        for (String legacy : List.of("instant", "pro", "extra-high", "maximum", "none")) {
            var request = new ModelGatewayTest().request("openai").put("chatMode", legacy);
            assertThrows(ModelGateway.Problem.class, () -> ModelGateway.prepare(request, true));
        }
    }

    @Test
    void modelsOnlyAcceptTheirOwnTransport() throws Exception {
        assertEquals(
                "https://api.openai.com/v1/responses",
                ModelGateway.prepare(new ModelGatewayTest().request("openai"), true)
                        .uri
                        .toString());
        assertEquals("wss://api.openai.com/v1/live/sessions", ApiRoutes.realtime(Catalog.LIVE));
        for (String id :
                List.of(Catalog.CHAT, "gpt-live-1", "gpt-live-1.1", "gpt-realtime-2.1", "gpt-live-transcribe"))
            assertThrows(ModelGateway.Problem.class, () -> ApiRoutes.realtime(id));
    }
}
