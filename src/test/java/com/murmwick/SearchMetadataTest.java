package com.murmwick;

import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SearchMetadataTest {
    @Test
    void hostedSearchUsesResponsesForBothStreamingAndRegularReplies() throws Exception {
        ObjectNode request = new ModelGatewayTest().request("openai").put("webSearch", true);
        for (boolean stream : new boolean[] {false, true}) {
            var prepared = ModelGateway.prepare(request, stream);
            assertEquals("https://api.openai.com/v1/responses", prepared.uri.toString());
            assertEquals("web_search", prepared.body.at("/tools/0/type").asText());
        }
    }

    @Test
    void streamingAndFinalEventsPreserveOnlyOneCopyOfEachWebSource() {
        var details = ModelGateway.JSON.createObjectNode();
        var item = ModelGateway.JSON.createObjectNode().put("type", "web_search_call");
        var sources = item.putObject("action").putArray("sources");
        sources.addObject().put("url", "https://example.org").put("title", "Source");
        sources.addObject().put("url", "file:///not-a-web-source");
        SearchMetadata.responses(item, details);
        SearchMetadata.responses(item, details);
        assertTrue(details.path("webSearchUsed").asBoolean());
        assertEquals(1, details.path("webCitations").size());
        assertEquals("https://example.org", details.at("/webCitations/0/url").asText());
    }
}
