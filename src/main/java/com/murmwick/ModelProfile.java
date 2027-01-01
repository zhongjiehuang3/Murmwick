package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.util.Objects;

/** Immutable routing identities. No request or saved chat can select an origin. */
final class ModelProfile {
    static final ModelProfile ACTIVE = load();
    final String id, name, protocol, base, chat, live;
    final ModelAdapter adapter;
    private final JsonNode catalog;

    private static ModelProfile load() {
        try (var input = ModelProfile.class.getResourceAsStream("/catalog.json")) {
            // Do not initialize ModelGateway or Catalog while loading the profile.
            return new ModelProfile(new ObjectMapper().readTree(Objects.requireNonNull(input)));
        } catch (IOException failure) {
            throw new ExceptionInInitializerError(failure);
        }
    }

    ModelProfile(JsonNode source) {
        catalog = source.deepCopy();
        JsonNode providers = catalog.path("providers"), models = catalog.path("models");
        if (!providers.isArray() || providers.size() != 1 || !models.isArray() || models.size() != 2)
            throw new IllegalArgumentException("Expected one active provider with chat and voice");
        JsonNode provider = providers.get(0);
        id = provider.path("id").asText("");
        name = provider.path("name").asText("");
        protocol = provider.path("protocol").asText("");
        base = provider.path("baseUrl").asText("");
        if (!id.matches("[a-z][a-z0-9_-]{0,31}") || name.isBlank()
                || !base.matches("https://[a-z0-9-]+(?:[.][a-z0-9-]+)*[.][a-z]+(?:/[A-Za-z0-9_-]+)+")
                || URI.create(base).getHost() == null
                || ("openai".equals(id) && !"api.openai.com".equals(URI.create(base).getHost())))
            throw new IllegalArgumentException("Invalid official provider configuration");
        adapter = ModelAdapter.forProtocol(protocol);
        chat = role(models.get(0), "chat");
        live = role(models.get(1), "realtime");
        if (chat.equals(live)) throw new IllegalArgumentException("Duplicate model ID");
    }

    private String role(JsonNode model, String role) {
        String value = model.path("id").asText("");
        boolean found = false;
        for (JsonNode category : model.path("categories")) found |= role.equals(category.asText());
        if (!found || !value.matches("[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}")
                || !id.equals(model.path("provider").asText())
                || !(id + "|" + value).equals(model.path("uid").asText()))
            throw new IllegalArgumentException("Invalid model role " + role);
        return value;
    }

    JsonNode publicCatalog() { return catalog.deepCopy(); }
}
