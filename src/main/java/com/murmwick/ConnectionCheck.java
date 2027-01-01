package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.*;
import java.net.URI;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;

/** Read-only credential check. Never generates model output or follows redirects. */
final class ConnectionCheck {
    interface Transport { ModelGateway.Reply get(URI uri,Map<String,String> headers)throws IOException; }
    private final Transport transport;
    ConnectionCheck(){this(ConnectionCheck::https);}
    ConnectionCheck(Transport transport){this.transport=transport;}
    ObjectNode run(JsonNode request)throws IOException {
        ModelGateway.Provider p=ModelGateway.PROVIDERS.get(request.path("provider").asText());
        if(p==null)throw new ModelGateway.Problem(400,"请选择支持的官方厂商。");
        String key=request.path("apiKey").asText().trim();
        if(!key.matches("[\\x21-\\x7e]{1,4096}"))throw new ModelGateway.Problem(400,"请填写有效的 API Key。");
        Map<String,String> headers=Map.of("Accept","application/json","Authorization",ModelProfile.ACTIVE.adapter.authorization(key));
        ModelGateway.Reply reply=transport.get(URI.create(ApiRoutes.models(p)),headers);
        if(reply.status==401||reply.status==403)return ModelGateway.JSON.createObjectNode().put("status","rejected").put("reason","credentials");
        if(reply.status==404||reply.status==405)return ModelGateway.JSON.createObjectNode().put("status","unsupported");
        if(reply.status!=200)throw new ModelGateway.Problem(502,"官方 API 检查失败，请稍后重试。");
        JsonNode body=ModelGateway.JSON.readTree(reply.body);
        if(!ModelProfile.ACTIVE.adapter.validModelList(body))throw new ModelGateway.Problem(502,"官方 API 检查响应无效。");
        return ModelGateway.JSON.createObjectNode().put("status","verified");
    }
    private static ModelGateway.Reply https(URI uri,Map<String,String> headers)throws IOException {
        ApiRoutes.requireOfficial(uri);ProviderOperations.beforeExternal();var reply=ProviderTransportPolicy.get(uri,headers,12,2*1024*1024);
        return new ModelGateway.Reply(reply.status(),reply.status()==200?reply.bytes():new byte[0]);
    }
}
