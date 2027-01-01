package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static com.murmwick.ModelGateway.*;

/** OpenAI Responses and Live. Convert wire data into Murmwick events/results. */
final class OpenAiAdapter implements ModelAdapter {
    @Override
    public String authorization(String key) {
        return "Bearer " + key;
    }

    @Override
    public String chatPath() {
        return "/responses";
    }

    @Override
    public String modelsPath() {
        return "/models";
    }

    @Override
    public String livePath() {
        return "/live/sessions";
    }

    @Override
    public boolean validModelList(JsonNode body) {
        return body != null && body.path("data").isArray();
    }

    @Override
    public Prepared encode(Provider p, String key, JsonNode modelInfo, JsonNode messages, String system, int total,
            boolean classifier, boolean search, String effort, ObjectNode parameters, boolean stream)
            throws IOException {
        String model = modelInfo.path("id").asText();
        ObjectNode body = JSON.createObjectNode();
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("Authorization", authorization(key));
        body.put("model", model);
        ArrayNode input = body.putArray("input");
        input.addObject().put("role", "system").put("content", system);
        for (JsonNode message : messages) {
            String role = message.path("role").asText();
            String text = message.path("content").asText();
            ObjectNode entry = input.addObject().put("role", role);
            List<String> images = new ArrayList<>();
            if (!message.path("image").asText("").isBlank()) images.add(message.path("image").asText());
            if (message.path("images").isArray()) {
                for (JsonNode image : message.path("images")) {
                    images.add(image.asText());
                }
            }

            // Only inline, current-turn documents. Never resolve client URLs or library IDs.
            boolean hasSingleDocument = message.has("document");
            boolean hasDocumentList = message.has("documents");
            if (hasSingleDocument || hasDocumentList) {
                if (message != messages.get(messages.size() - 1)
                        || !role.equals("user")
                        || (hasSingleDocument && hasDocumentList)
                        || (hasDocumentList && (!message.path("documents").isArray()
                                || message.path("documents").size() > 64))) {
                    throw invalidDocument();
                }
            }

            if (images.isEmpty() && !hasSingleDocument && !hasDocumentList) {
                if (!classifier && message == messages.get(messages.size() - 1)
                        && !parameters.has("response_format")) {
                    String balanced = balancedForecast(text);
                    if (total + system.length() + balanced.length() - text.length() <= 100000) text = balanced;
                }
                entry.put("content", text);
                continue;
            }

            if (images.size() > 20 || !role.equals("user")) {
                throw new Problem(400, "每条用户消息最多添加 20 张图片。");
            }
            ArrayNode parts = entry.putArray("content");
            parts.addObject().put("type", "input_text").put("text", text);
            for (String image : images) {
                String url = MediaGateway.validatedFile(JSON.createObjectNode().put("file", image), true);
                ObjectNode part = parts.addObject().put("type", "input_image").put("image_url", url);
                if (parameters.has("image_detail")) part.set("detail", parameters.path("image_detail"));
            }
            if (hasSingleDocument) addDocument(parts, message.path("document"));
            if (hasDocumentList) {
                for (JsonNode document : message.path("documents")) {
                    addDocument(parts, document);
                }
            }
        }
        if (search) {
            body.putArray("tools").addObject().put("type", "web_search");
            body.putArray("include").add("web_search_call.action.sources");
        }

        ObjectNode reasoning = body.putObject("reasoning").put("summary", "auto");
        if (!effort.isEmpty()) reasoning.put("effort", effort);
        boolean responses = true;
        Parameters.chat(body, parameters, modelInfo, responses);
        if (responses) body.put("store", false);
        if (stream) body.put("stream", true);
        return new Prepared(
                p, model, URI.create(ApiRoutes.chat(p, model, stream)), headers, body, parameters, responses);
    }

    private static Problem invalidDocument() { return new Problem(400, "文档内容或编码无效，无法发送给模型。"); }

    private static void addDocument(ArrayNode parts, JsonNode document) {
        if (!document.isTextual()) throw invalidDocument();
        String url = document.textValue();
        int comma = url.indexOf(',');
        if (comma < 0) throw invalidDocument();
        String extension = switch (url.substring(0, comma)) {
            case "data:application/pdf;base64" -> "pdf";
            case "data:text/plain;base64" -> "txt";
            case "data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64" -> "docx";
            case "data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64" -> "xlsx";
            case "data:application/vnd.openxmlformats-officedocument.presentationml.presentation;base64" -> "pptx";
            default -> throw invalidDocument();
        };
        String data = url.substring(comma + 1);
        if (data.isEmpty() || data.length() > ((4 * 1024 * 1024 + 2) / 3) * 4) throw invalidDocument();
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(data);
        } catch (IllegalArgumentException invalid) {
            throw invalidDocument();
        }
        if (bytes.length == 0 || bytes.length > 4 * 1024 * 1024) throw invalidDocument();
        if (extension.equals("pdf")) {
            if (bytes.length < 5 || bytes[0] != '%' || bytes[1] != 'P' || bytes[2] != 'D' || bytes[3] != 'F'
                    || bytes[4] != '-') {
                throw invalidDocument();
            }
        } else if (extension.equals("txt")) {
            try {
                if (StandardCharsets.UTF_8.newDecoder()
                                .decode(java.nio.ByteBuffer.wrap(bytes))
                                .toString()
                                .indexOf('\0')
                        >= 0) {
                    throw invalidDocument();
                }
            } catch (java.nio.charset.CharacterCodingException invalid) {
                throw invalidDocument();
            }
        } else if (bytes.length < 4 || bytes[0] != 'P' || bytes[1] != 'K' || bytes[2] != 3 || bytes[3] != 4) {
            throw invalidDocument();
        }
        parts.addObject().put("type", "input_file").put("filename", "document." + extension).put("file_data", url);
    }

    @Override
    public boolean maximum(Prepared request) {
        return request.responses && Catalog.CHAT.equals(request.model)
                && "max".equals(request.body.path("reasoning").path("effort").asText());
    }

    @Override
    public ObjectNode decodeMaximum(Prepared prepared, Reply reply) throws IOException {
        JsonNode response = JSON.readTree(reply.body);
        if (LiveRefusal.response(response)) return JSON.createObjectNode().put("declined", true);
        checkStatus(prepared.provider, reply.status);
        String model = response == null ? "" : response.path("model").asText();
        if (response == null || !"completed".equals(response.path("status").asText())
                || !"max".equals(response.path("reasoning").path("effort").asText())
                || !model.matches(
                        java.util.regex.Pattern.quote(prepared.model) + "(?:-[0-9]{4}-[0-9]{2}-[0-9]{2})?")) {
            throw new Problem(
                    502, "Live maximum response was incomplete or the provider did not confirm maximum effort.");
        }
        ObjectNode result = decode(prepared, reply.body);
        result.putObject("effectiveBackend").put("model", model).put("reasoningEffort", "max");
        return result;
    }

    static boolean reachedOutputLimit(JsonNode response) {
        return "max_output_tokens".equals(response.path("incomplete_details").path("reason").asText());
    }

    // Some text-only envelopes omit type and role. Never flatten tool data or
    // a progress update into an answer, even if it contains an output_text part.
    @Override
    public boolean answerMessage(JsonNode item) {
        return "message".equals(item.path("type").asText("message"))
                && "assistant".equals(item.path("role").asText("assistant"))
                && !"commentary".equals(item.path("phase").asText());
    }

    @Override
    public ObjectNode decode(Prepared prepared, byte[] bytes) throws IOException {
        Provider p = prepared.provider;
        String model = prepared.model;
        boolean responses = prepared.responses;
        ObjectNode parameters = prepared.parameters;
        JsonNode response;
        try {
            response = JSON.readTree(bytes);
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new Problem(502, "服务商返回了无法识别的 JSON 响应。");
        }
        if (response == null || !response.isObject()) throw new Problem(502, "服务商返回了无法识别的响应。");
        StringBuilder answer = new StringBuilder();
        JsonNode usage;
        if (responses) {
            for (JsonNode entry : response.path("output")) {
                if (answerMessage(entry)) {
                    for (JsonNode part : entry.path("content")) {
                        if (part.path("type").asText().equals("output_text")) {
                            answer.append(part.path("text").asText(""));
                        }
                    }
                }
            }
            usage = response.path("usage");
        } else {
            JsonNode content = response.path("choices").path(0).path("message").path("content");
            if (content.isTextual()) {
                answer.append(content.asText());
            } else if (content.isArray()) {
                for (JsonNode part : content) {
                    answer.append(part.path("text").asText(""));
                }
            }
            usage = response.path("usage");
        }

        boolean outputLimited =
                responses && "incomplete".equals(response.path("status").asText()) && reachedOutputLimit(response);
        if (answer.toString().isBlank() && !outputLimited) {
            throw new Problem(502, "服务商未返回文本，可能触发内容过滤或该模型不支持文本对话。");
        }
        ObjectNode out =
                JSON.createObjectNode().put("text", answer.toString()).put("provider", p.id).put("model", model);
        if (outputLimited) out.put("outputLimited", true).put("warning", OUTPUT_LIMIT_WARNING);
        if (usage.isObject()) out.set("usage", usage);

        ObjectNode details = out.putObject("details");
        if (parameters.has("logprobs") || parameters.has("top_logprobs")) {
            if (responses) {
                ArrayNode logs = details.putArray("logprobs");
                for (JsonNode output : response.path("output")) {
                    for (JsonNode part : output.path("content")) {
                        if (part.has("logprobs")) logs.add(part.path("logprobs"));
                    }
                }
            } else if (response.path("choices").path(0).has("logprobs")) {
                details.set("logprobs", response.path("choices").path(0).path("logprobs"));
            }
        }
        if (response.has("citations")) details.set("citations", response.path("citations"));
        if (responses) {
            for (JsonNode entry : response.path("output")) {
                SearchMetadata.responses(entry, details);
            }
        }
        return out;
    }

    @Override
    public ChatStream.State stream(Prepared request, ChatStream.Sink sink) {
        return new Events(request, sink);
    }

    private final class Events extends ChatStream.State {
        private boolean commentary;
        Events(Prepared request, ChatStream.Sink sink) { super(request, sink); }
        private static Problem bad(String message) { return new Problem(502, message); }

        void finish(String reason) {
            if (reason.isEmpty()) return;
            finished = true;
            if (reason.equals("length") || reason.equals("max_tokens") || reason.equals("MAX_TOKENS")) {
                warning = ModelGateway.OUTPUT_LIMIT_WARNING;
            } else if (reason.equals("content_filter") || reason.equals("SAFETY") || reason.equals("REFUSAL")) {
                warning = "部分内容被调用平台的安全规则截断。";
            }
        }

        @Override
        void event(String data) throws IOException {
            if (data.equals("[DONE]")) {
                done = true;
                return;
            }
            JsonNode event;
            try {
                event = ModelGateway.JSON.readTree(data);
            } catch (com.fasterxml.jackson.core.JsonProcessingException x) {
                throw bad("服务商流式数据格式异常。");
            }
            if (event == null || !event.isObject()) throw bad("服务商流式数据格式异常。");
            String type = event.path("type").asText();
            if (event.hasNonNull("error") || type.equals("error") || type.equals("response.failed")) {
                throw bad("模型流式回复失败，请检查平台状态、账户权限及请求设置。");
            }
            if (event.path("usage").isObject()) usage.setAll((ObjectNode) event.path("usage"));
            if (event.has("citations")) details.set("citations", event.path("citations"));

            if (p.responses) {
                if (type.startsWith("response.web_search_call.")) details.put("webSearchUsed", true);
                if (type.equals("response.output_item.added")) commentary = !answerMessage(event.path("item"));
                if (type.equals("response.output_item.done")) {
                    SearchMetadata.responses(event.path("item"), details);
                    commentary = false;
                }
                if (commentary && type.startsWith("response.output_text.")) return;
                if (type.equals("response.output_text.delta") || type.equals("response.refusal.delta")) {
                    text(event.path("delta").asText());
                }
                if (type.equals("response.reasoning_summary_text.delta")) {
                    String summary = event.path("delta").asText();
                    summaryCharacters += summary.length();
                    if (summaryCharacters <= 100000) {
                        sink.emit("reasoning", ModelGateway.JSON.createObjectNode().put("text", summary));
                    }
                }
                if (type.equals("response.output_text.annotation.added")) {
                    SearchMetadata.annotation(event.path("annotation"), details);
                }
                if (type.equals("response.output_text.delta") && event.path("logprobs").isArray()
                        && (p.parameters.has("logprobs") || p.parameters.has("top_logprobs"))) {
                    details.withArray("logprobs").addAll((ArrayNode) event.path("logprobs"));
                }

                if (type.equals("response.completed") || type.equals("response.incomplete")) {
                    JsonNode response = event.path("response");
                    if (response.path("usage").isObject()) usage.setAll((ObjectNode) response.path("usage"));
                    for (JsonNode item : response.path("output")) {
                        SearchMetadata.responses(item, details);
                    }

                    // Some streams carry the answer only in the final envelope.
                    if (characters == 0) {
                        for (JsonNode item : response.path("output")) {
                            if (answerMessage(item)) {
                                for (JsonNode part : item.path("content")) {
                                    if (part.path("type").asText().equals("output_text")) {
                                        text(part.path("text").asText());
                                    }
                                    if (part.path("type").asText().equals("refusal")) {
                                        text(part.path("refusal").asText());
                                    }
                                }
                            }
                        }
                    }
                    if (type.equals("response.incomplete")) {
                        outputLimited = reachedOutputLimit(response);
                        warning = outputLimited ? ModelGateway.OUTPUT_LIMIT_WARNING
                                                : "模型返回了未完成的回复，已保留收到的文字。";
                    }
                    done = true;
                }
            } else {
                JsonNode choice = event.path("choices").path(0), content = choice.path("delta").path("content");
                if (content.isTextual()) {
                    text(content.asText());
                } else if (content.isArray()) {
                    for (JsonNode part : content) {
                        text(part.path("text").asText());
                    }
                }
                text(choice.path("delta").path("refusal").asText());
                finish(choice.path("finish_reason").asText(""));
                if (choice.path("logprobs").path("content").isArray()
                        && (p.parameters.has("logprobs") || p.parameters.has("top_logprobs"))) {
                    details.withArray("logprobs").addAll((ArrayNode) choice.path("logprobs").path("content"));
                }
            }
        }
    }
}
