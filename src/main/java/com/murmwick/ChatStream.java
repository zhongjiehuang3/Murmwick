package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import java.io.*;
import java.net.SocketTimeoutException;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;

/** Bounded upstream SSE parsing. */
final class ChatStream {
    interface Sink {
        void emit(String event, ObjectNode data) throws IOException;
    }

    interface ResponseHandler {
        void accept(int status, String type, InputStream input) throws IOException;
    }

    interface Transport {
        void call(ModelGateway.Prepared request, ResponseHandler response) throws IOException;
    }

    private final Transport transport;

    ChatStream() { this(null); }
    ChatStream(Transport transport) { this.transport = transport; }
    void run(ModelGateway.Prepared p, Sink sink) throws IOException { run(p, sink, null); }

    void run(ModelGateway.Prepared p, Sink sink, ChatStreamStop stop) throws IOException {
        Transport upstream = transport != null ? transport : (request, handler) -> https(request, handler, stop);
        upstream.call(p, (status, type, input) -> {
            ModelGateway.checkStatus(p.provider, status);
            sink.emit("meta",
                    ModelGateway.JSON.createObjectNode()
                            .put("endpoint", p.uri.toString())
                            .put("provider", p.provider.id)
                            .put("model", p.model));
            if (type != null && type.toLowerCase().contains("application/json")) {
                byte[] bytes = input.readNBytes(2 * 1024 * 1024 + 1);
                if (bytes.length > 2 * 1024 * 1024) throw bad("服务商响应过大。");
                ObjectNode result = ModelGateway.decode(p, bytes);
                String text = result.remove("text").asText();
                if (!text.isEmpty()) sink.emit("delta", ModelGateway.JSON.createObjectNode().put("text", text));
                sink.emit("done", result);
                return;
            }
            if (type == null || !type.toLowerCase().contains("text/event-stream")) {
                throw bad("服务商未返回可识别的流式响应。");
            }
            State state = ModelProfile.ACTIVE.adapter.stream(p, sink);
            StringBuilder event = new StringBuilder();
            long timeLimit = TimeUnit.SECONDS.toNanos(maxSeconds(p));
            try (BufferedReader reader = new BufferedReader(
                         new InputStreamReader(new LimitedInput(input), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (System.nanoTime() - state.started > timeLimit) throw bad("回复时间过长，已结束连接。");
                    if (line.isEmpty()) {
                        if (event.length() > 0) {
                            state.event(event.toString());
                            event.setLength(0);
                        }
                        if (state.done) break;
                    } else if (line.startsWith("data:")) {
                        if (event.length() > 0) event.append('\n');
                        event.append(line.substring(5).stripLeading());
                        if (event.length() > 512 * 1024) throw bad("服务商单段响应过大。");
                    }
                    if (System.nanoTime() - state.lastSent > 10_000_000_000L) {
                        sink.emit("progress", ModelGateway.JSON.createObjectNode().put("status", "generating"));
                        state.lastSent = System.nanoTime();
                    }
                }
            }
            // The last event may arrive without a trailing blank line.
            if (event.length() > 0 && !state.done) state.event(event.toString());
            if (!state.done && !state.finished) throw bad("流式连接提前中断，已收到的文字已保留。");
            if (state.characters == 0 && !state.outputLimited) {
                throw bad("服务商未返回文本，可能触发内容过滤或模型不支持文本对话。");
            }
            ObjectNode result =
                    ModelGateway.JSON.createObjectNode().put("provider", p.provider.id).put("model", p.model);
            if (state.outputLimited) result.put("outputLimited", true);
            if (!state.usage.isEmpty()) result.set("usage", state.usage);
            if (!state.details.isEmpty()) result.set("details", state.details);
            if (!state.warning.isEmpty()) result.put("warning", state.warning);
            sink.emit("done", result);
        });
    }

    private static int maxSeconds(ModelGateway.Prepared p) {
        return ModelProfile.ACTIVE.adapter.maximum(p) ? 300 : 180;
    }

    abstract static class State {
        final ModelGateway.Prepared p;
        final Sink sink;
        final long started = System.nanoTime();
        long lastSent = started;
        final ObjectNode usage = ModelGateway.JSON.createObjectNode();
        final ObjectNode details = ModelGateway.JSON.createObjectNode();
        int characters, summaryCharacters;
        boolean done, finished, outputLimited;
        String warning = "";

        State(ModelGateway.Prepared p, Sink sink) {
            this.p = p;
            this.sink = sink;
        }

        void text(String value) throws IOException {
            if (value.isEmpty()) return;
            characters += value.length();
            if (characters > 1000000) throw bad("回复过长，已结束连接。");
            sink.emit("delta", ModelGateway.JSON.createObjectNode().put("text", value));
            lastSent = System.nanoTime();
        }

        abstract void event(String data) throws IOException;
    }

    private static ModelGateway.Problem bad(String text) { return new ModelGateway.Problem(502, text); }

    static final class LimitedInput extends FilterInputStream {
        int remaining = 8 * 1024 * 1024;
        LimitedInput(InputStream in) { super(in); }

        public int read() throws IOException {
            if (remaining <= 0) throw bad("流式响应过大。");
            int n = in.read();
            if (n >= 0) remaining--;
            return n;
        }

        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) throw bad("流式响应过大。");
            int n = in.read(b, off, Math.min(len, remaining));
            if (n > 0) remaining -= n;
            return n;
        }
    }

    private static void https(ModelGateway.Prepared p, ResponseHandler handler, ChatStreamStop stop)
            throws IOException {
        if (stop != null) {
            cancellableHttps(p, handler, stop);
            return;
        }

        ApiRoutes.requireOfficial(p.uri);
        ProviderOperations.beforeExternal();
        HttpsURLConnection c = (HttpsURLConnection) p.uri.toURL().openConnection();
        c.setRequestMethod("POST");
        c.setConnectTimeout(15000);
        c.setReadTimeout(90000);
        c.setInstanceFollowRedirects(false);
        p.headers.forEach(c::setRequestProperty);
        c.setRequestProperty("Accept", "text/event-stream");
        byte[] body = ModelGateway.JSON.writeValueAsBytes(p.body);
        try {
            ProviderTransportPolicy.writeBody(c, body);
            int status = c.getResponseCode();
            ModelGateway.checkStatus(p.provider, status);
            try (InputStream in = c.getInputStream()) {
                handler.accept(status, c.getContentType(), in);
            }
        } finally {
            c.disconnect();
        }
    }

    private static void cancellableHttps(ModelGateway.Prepared p, ResponseHandler handler, ChatStreamStop stop)
            throws IOException {
        ApiRoutes.requireOfficial(p.uri);
        var request =
                HttpRequest.newBuilder(p.uri)
                        .timeout(Duration.ofSeconds(90))
                        .POST(HttpRequest.BodyPublishers.ofByteArray(ModelGateway.JSON.writeValueAsBytes(p.body)));
        p.headers.forEach(request::header);
        request.setHeader("Accept", "text/event-stream");
        stop.check();
        ProviderOperations.beforeExternal();
        stop.check();
        var pending = ProviderTransportPolicy.client().sendAsync(
                request.build(), HttpResponse.BodyHandlers.ofInputStream());
        stop.attach(() -> pending.cancel(true));
        var deadline = new CompletableFuture<Void>();
        try {
            var response = pending.get(90, TimeUnit.SECONDS);
            try (InputStream input = response.body()) {
                stop.attach(() -> close(input));
                deadline.orTimeout(maxSeconds(p), TimeUnit.SECONDS).whenComplete((ignored, failed) -> {
                    if (failed != null) close(input);
                });
                stop.check();
                handler.accept(
                        response.statusCode(), response.headers().firstValue("Content-Type").orElse(null), input);
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IOException("Provider stream interrupted", interrupted);
        } catch (TimeoutException timeout) {
            throw new SocketTimeoutException("Provider stream did not start in time");
        } catch (CancellationException stopped) {
            throw new IOException("Provider stream cancelled", stopped);
        } catch (ExecutionException failed) {
            if (failed.getCause() instanceof IOException io) throw io;
            throw new IOException("Provider stream failed", failed.getCause());
        } finally {
            deadline.complete(null);
            pending.cancel(true);
        }
    }

    private static void close(InputStream input) {
        try {
            input.close();
        } catch (IOException ignored) {
        }
    }
}
