package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/** Both the event stream and the final response can carry the same sources. */
final class SearchMetadata {
    static void responses(JsonNode item, ObjectNode details) {
        if ("web_search_call".equals(item.path("type").asText())) {
            details.put("webSearchUsed", true);
            for (JsonNode source : item.at("/action/sources")) add(source, details, false);
        } else if (ModelProfile.ACTIVE.adapter.answerMessage(item)) {
            for (JsonNode part : item.path("content")) {
                if (!"output_text".equals(part.path("type").asText())) continue;
                for (JsonNode citation : part.path("annotations")) annotation(citation, details);
            }
        }
    }

    static void annotation(JsonNode citation, ObjectNode details) {
        if ("url_citation".equals(citation.path("type").asText())) add(citation, details, true);
    }

    private static void add(JsonNode source, ObjectNode details, boolean cited) {
        String url = source.path("url").asText("");
        if (url.length() > 4096 || !(url.startsWith("https://") || url.startsWith("http://"))) return;
        var links = details.withArray("webCitations");
        int position = links.size();
        for (int i = 0; i < links.size(); i++) {
            if (links.get(i).path("url").asText().equals(url)) {
                // An explicit citation is stronger than a search result for the same URL.
                if (!cited || links.get(i).has("type")) return;
                position = i;
                break;
            }
        }
        if (!cited && position >= 12) return;
        if (position >= 50) {
            // The search may finish before the provider annotates its answer.
            // Displace a result, never a direct citation.
            for (int i=links.size()-1;i>=0;i--)
                if (links.get(i).path("retrieved").asBoolean()) {position=i;break;}
            if (position>=50)return;
        }
        var link = ModelGateway.JSON.createObjectNode().put("url", url)
                .put("title", source.path("title").asText("").replaceAll("[\\p{Cc}\\p{Cf}]", " ").strip())
                .put("end_index", cited ? source.path("end_index").asInt(-1) : -1);
        if (cited) link.put("type", "url_citation");
        else link.put("retrieved",true);
        String title=link.path("title").asText();
        if(title.length()>500)link.put("title",title.substring(0,500));
        if (position == links.size()) links.add(link);
        else links.set(position, link);
    }
}
