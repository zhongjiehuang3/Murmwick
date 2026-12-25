package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Set;

/** Classify only structured, per-turn provider signals. Never infer from speech or a 403. */
final class LiveRefusal {
    private static final Set<String> CODES=Set.of("content_filter","content_filtered","content_policy_violation",
        "safety_violation","moderation_blocked","response_refused","refusal");

    private static boolean policy(JsonNode detail){
        return CODES.contains(detail.path("code").asText())||CODES.contains(detail.path("type").asText())
            ||CODES.contains(detail.path("reason").asText());
    }
    private static boolean refusedMessage(JsonNode item){
        if("refusal".equals(item.path("type").asText()))return true;
        for(JsonNode part:item.path("content"))if("refusal".equals(part.path("type").asText()))return true;
        return false;
    }
    static boolean response(JsonNode response){
        if(response==null)return false;
        if(policy(response.path("error"))||policy(response.path("incomplete_details"))
            ||policy(response.path("status_details"))||policy(response.at("/status_details/error")))return true;
        for(JsonNode item:response.path("output"))if(refusedMessage(item))return true;
        return false;
    }
    static boolean event(JsonNode event){
        return switch(event.path("type").asText()){
            case "error" -> !event.at("/error/client_event_id").asText().startsWith("mic_")&&policy(event.path("error"));
            case "response.refusal.done","session.response.refused" -> true;
            case "response.output_item.done" -> refusedMessage(event.path("item"));
            case "response.completed","response.incomplete","response.failed","response.done" -> response(event.path("response"));
            default -> false;
        };
    }
    private LiveRefusal(){}
}
