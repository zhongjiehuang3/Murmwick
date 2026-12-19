package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.*;
import java.util.*;

final class Catalog {
    static final String OPEN_PROVIDER = "openai";
    static final JsonNode DATA;
    static final String CHAT = "gpt-6.3-astra";
    static final String LIVE = "gpt-live-1.2";
    private static final Map<String, JsonNode> INDEX = new HashMap<>();
    static {
        try (InputStream stream = Catalog.class.getResourceAsStream("/catalog.json")) {
            DATA = ModelGateway.JSON.readTree(Objects.requireNonNull(stream));
            ApiRoutes.enrich(DATA);
            DATA.path("models").forEach(m -> INDEX.put(m.path("uid").asText(), m));
            if (!INDEX.keySet().equals(Set.of("openai|" + CHAT, "openai|" + LIVE)) || DATA.path("models").size() != 2)
                throw new IOException("Unexpected model catalogue");
        } catch (IOException e) { throw new ExceptionInInitializerError(e); }
    }
    static boolean isOpen(String provider) { return OPEN_PROVIDER.equals(provider); }

    static boolean isPublicRealtimeModel(String model) {
        return LIVE.equals(model);
    }
    static void requireCurrentWebModel(String model) {
        if (!CHAT.equals(model) && !LIVE.equals(model))
            throw new ModelGateway.Problem(400, "该模型已从网页版移除，请重新选择。");
    }

    static void requireOpen(String provider) throws StorageFailure {
        if (!isOpen(provider)) throw new StorageFailure(403, "PROVIDER_DISABLED", "Murmwick 当前仅开放 OpenAI 模型。");
    }

    static JsonNode publicData() { return DATA.deepCopy(); }
    static ArrayNode publicProviders() { return ModelGateway.catalogue(); }

    static JsonNode find(String provider, String model) {
        JsonNode item = INDEX.get(provider + "|" + model);
        if (item == null) throw new ModelGateway.Problem(400, "模型不在当前目录中，请重新选择。");
        return item;
    }
    static boolean contains(JsonNode values, String wanted) {
        for (JsonNode value : values) if (value.asText().equals(wanted)) return true;
        return false;
    }
    static JsonNode chatMode(JsonNode request, String provider, String model) {
        JsonNode choice = request.path("chatMode");
        if (choice.isMissingNode()) return choice;
        JsonNode mode = DATA.path("chatModes").path(choice.asText());
        if (!choice.isTextual() || !isOpen(provider) || !CHAT.equals(model)
                || !model.equals(mode.path("model").asText()) || !choice.asText().equals(mode.path("effort").asText())
                || !contains(find(provider, model).path("reasoning"), choice.asText()))
            throw new ModelGateway.Problem(400, "当前模型与聊天模式不匹配，请重新选择。");
        return mode;
    }
    static String effort(JsonNode request, JsonNode item) {
        String effort = request.path("effort").asText("default");
        if (effort.equals("default") || effort.isBlank()) return "";
        if (!contains(item.path("reasoning"), effort)) throw new ModelGateway.Problem(400, "此模型不支持所选推理强度。");
        return effort;
    }
}
