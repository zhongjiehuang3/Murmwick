package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;

/** Wire protocol only. The gateway owns policy, validation and dispatch. */
interface ModelAdapter {
    static ModelAdapter forProtocol(String protocol) {
        return switch (protocol) {
            case "openai" -> new OpenAiAdapter();
            default -> throw new IllegalArgumentException("Unsupported provider protocol");
        };
    }

    String authorization(String key);
    String chatPath();
    String modelsPath();
    String livePath();
    boolean answerMessage(JsonNode item);
    boolean validModelList(JsonNode body);
    ModelGateway.Prepared encode(ModelGateway.Provider provider, String key, JsonNode model,
            JsonNode messages, String system, int total, boolean classifier, boolean search,
            String effort, ObjectNode parameters, boolean stream) throws IOException;
    ObjectNode decode(ModelGateway.Prepared request, byte[] bytes) throws IOException;
    ChatStream.State stream(ModelGateway.Prepared request, ChatStream.Sink sink);
    boolean maximum(ModelGateway.Prepared request);
    ObjectNode decodeMaximum(ModelGateway.Prepared request, ModelGateway.Reply reply) throws IOException;
}
