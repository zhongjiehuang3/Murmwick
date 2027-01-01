package com.murmwick;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ApiServletIdleStreamTest {
    private static String event(String text) {
        return "data: {\"type\":\"response.output_text.delta\",\"delta\":\"" + text + "\"}\n\n";
    }

    @Test
    void anExplicitStopRequiresTheOriginalSessionAndCommitsOnlyThePartialReply() throws Exception {
        try (var h = new ProviderOperationsTest.Harness()) {
            String id = UUID.randomUUID().toString(), first = event("partial reply");
            var input =
                    ModelGateway.JSON
                            .createObjectNode()
                            .put("operationId", id)
                            .put("ownerTab", "a".repeat(32))
                            .put("expectedEmail", "");
            var owner = mock(HttpSession.class);
            when(owner.getId()).thenReturn("original-session");
            var stranger = mock(HttpSession.class);
            when(stranger.getId()).thenReturn("another-session");
            var ticket = h.ticket(id, h.input(id));
            byte[] bytes =
                    (first
                                    + event("not delivered")
                                    + "data: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\"}}\n\n")
                            .getBytes(StandardCharsets.UTF_8);
            byte[] raw = input.toString().getBytes(StandardCharsets.UTF_8);
            var calls = new java.util.concurrent.atomic.AtomicInteger();
            var servlet = new ApiServlet();
            var other = new AtomicTransactionsTest.Capture();
            var response = new AtomicTransactionsTest.Capture();
            try (var stop = ChatStreamStop.register(owner, input, id)) {
                stop.attach(calls::incrementAndGet);
                assertFalse(
                        ChatStreamStop.request(
                                owner, input.deepCopy().put("ownerTab", "b".repeat(32)), id));
                var fake =
                        new ChatStream(
                                (prepared, handler) ->
                                        handler.accept(
                                                200,
                                                "text/event-stream",
                                                new InputStream() {
                                                    int index;

                                                    public int read() throws IOException {
                                                        if (index == first.length()) {
                                                            servlet.doPost(
                                                                    stopRequest(stranger, raw),
                                                                    other.response);
                                                            assertEquals(404, other.status.get());
                                                            assertEquals(0, calls.get());
                                                            servlet.doPost(
                                                                    stopRequest(owner, raw),
                                                                    response.response);
                                                            assertEquals(
                                                                    202, response.status.get());
                                                            assertEquals(1, calls.get());
                                                            throw new IOException(
                                                                    "Synthetic transport interruption");
                                                        }
                                                        return index < bytes.length
                                                                ? bytes[index++] & 255
                                                                : -1;
                                                    }

                                                    public int read(
                                                            byte[] buffer, int offset, int length)
                                                            throws IOException {
                                                        int value = read();
                                                        if (value < 0) return -1;
                                                        buffer[offset] = (byte) value;
                                                        return 1;
                                                    }
                                                }));
                var result = new AtomicTransactionsTest.Capture();
                var gate = new ResultReadGate(() -> 600000, () -> true);
                try (var context = ticket.enter()) {
                    ProviderOperations.beforeExternal();
                    new ApiServlet(fake)
                            .relayStream(
                                    result.response,
                                    ModelGateway.prepare(
                                            new ModelGatewayTest().request("openai"), true),
                                    h.operations,
                                    h.owner,
                                    ticket,
                                    gate,
                                    stop);
                }
                assertTrue(result.bytes.toString().contains("partial reply"));
                assertFalse(result.bytes.toString().contains("not delivered"));
                var stored = h.other().status(h.owner, id);
                assertEquals("COMPLETED", stored.state());
                assertEquals("partial reply", stored.result().path("text").asText());
                assertTrue(stored.result().path("stopped").asBoolean());
            }
            assertFalse(ChatStreamStop.request(owner, input, id));
        }
    }

    private static AtomicTransactionsTest.Capture progress(HttpSession session, byte[] raw) throws Exception {
        var request = stopRequest(session, raw);
        when(request.getPathInfo()).thenReturn("/provider-operation");
        when(request.getHeader("X-Murmwick-Progress")).thenReturn("summary-v1");
        var result = new AtomicTransactionsTest.Capture();
        new ApiServlet().doPost(request, result.response);
        verify(result.response).setHeader("Cache-Control", "no-store");
        return result;
    }

    @Test
    void publicSummaryIsBoundToTheLiveGuestStreamAndDoesNotNeedAHeavySlot() throws Exception {
        String id = UUID.randomUUID().toString();
        var input = ModelGateway.JSON.createObjectNode()
                            .put("operationId", id)
                            .put("ownerTab", "a".repeat(32))
                            .put("expectedEmail", "");
        var owner = mock(HttpSession.class);
        when(owner.getId()).thenReturn("session");
        when(owner.getAttribute(GuestSessionServlet.IDENTITY)).thenReturn("guest");
        var raw = ModelGateway.JSON.writeValueAsBytes(input);
        try (var permit = ProviderAdmission.tryEnter(); var stream = ChatStreamStop.register(owner, input, id)) {
            assertNotNull(permit);
            stream.summary.append("public ");
            assertEquals("public ",
                    ModelGateway.JSON.readTree(progress(owner, raw).bytes.toByteArray())
                            .path("reasoningSummary")
                            .asText());
            stream.summary.append("summary");
            var body = ModelGateway.JSON.readTree(progress(owner, raw).bytes.toByteArray());
            assertEquals("public summary", body.path("reasoningSummary").asText());
            assertEquals("SENT", body.path("operationState").asText());
            assertEquals(3, body.size());
            assertEquals(204, progress(null, raw).status.get());
            assertEquals(204,
                    progress(owner,
                            ModelGateway.JSON.writeValueAsBytes(input.deepCopy().put("ownerTab", "b".repeat(32))))
                            .status.get());
            assertEquals(413, progress(owner, new byte[2049]).status.get());
            when(owner.getAttribute(GuestSessionServlet.IDENTITY)).thenReturn("another guest");
            assertEquals(204, progress(owner, raw).status.get());
            when(owner.getAttribute(GuestSessionServlet.IDENTITY)).thenReturn("guest");
            assertFalse(stream.requested());
        }
        assertEquals(204, progress(owner, raw).status.get());
    }

    @Test
    void liveReplyUsesBoundedReplayableOffsetsAndStopsAtTheSessionBoundary() throws Exception {
        String id = UUID.randomUUID().toString();
        var input = ModelGateway.JSON.createObjectNode()
                            .put("operationId", id)
                            .put("ownerTab", "a".repeat(32))
                            .put("expectedEmail", "");
        var owner = mock(HttpSession.class);
        when(owner.getId()).thenReturn("session");
        when(owner.getAttribute(GuestSessionServlet.IDENTITY)).thenReturn("guest");
        byte[] raw = ModelGateway.JSON.writeValueAsBytes(input);
        try (var stream = ChatStreamStop.register(owner, input, id)) {
            String first = "字".repeat(ChatStreamStop.REPLY_CHUNK - 1);
            stream.text.append(first).append("🌊后续");
            for (int attempt = 0; attempt < 2; attempt++) {
                var part = replyProgress(owner, raw, "0");
                assertEquals(first, part.path("textDelta").asText());
                assertTrue(part.path("moreText").asBoolean());
            }
            stream.text.append("追加");
            var rest = replyProgress(owner, raw, String.valueOf(first.length()));
            assertEquals(first.length(), rest.path("textOffset").asInt());
            assertEquals("🌊后续追加", rest.path("textDelta").asText());
            assertFalse(rest.path("moreText").asBoolean());
            assertEquals("",
                    replyProgress(owner, raw, String.valueOf(stream.text.length())).path("textDelta").asText());
            for (String invalid : new String[] {"-1", "1000001", "16384", "01", "abc"}) {
                var request = stopRequest(owner, raw);
                when(request.getPathInfo()).thenReturn("/provider-operation");
                when(request.getHeader("X-Murmwick-Progress")).thenReturn("summary-v1");
                when(request.getHeader("X-Murmwick-Reply-Offset")).thenReturn(invalid);
                var result = new AtomicTransactionsTest.Capture();
                new ApiServlet().doPost(request, result.response);
                assertEquals(400, result.status.get());
                assertEquals(0, result.bytes.size());
            }
            when(owner.getAttribute(GuestSessionServlet.IDENTITY)).thenReturn("other");
            assertTrue(replyProgress(owner, raw, "0").isMissingNode());
        }
        assertTrue(replyProgress(owner, raw, "0").isMissingNode());
    }

    private static com.fasterxml.jackson.databind.JsonNode replyProgress(
            HttpSession session, byte[] raw, String offset) throws Exception {
        var request = stopRequest(session, raw);
        when(request.getPathInfo()).thenReturn("/provider-operation");
        when(request.getHeader("X-Murmwick-Progress")).thenReturn("summary-v1");
        when(request.getHeader("X-Murmwick-Reply-Offset")).thenReturn(offset);
        var result = new AtomicTransactionsTest.Capture();
        new ApiServlet().doPost(request, result.response);
        assertEquals(result.bytes.size() == 0 ? 204 : 200, result.status.get());
        return ModelGateway.JSON.readTree(result.bytes.toByteArray());
    }

    @Test
    void secondLoginCanReadButCannotCancelOrCrossAccounts() throws Exception {
        var id = UUID.randomUUID().toString();
        var input = ModelGateway.JSON.createObjectNode()
                            .put("operationId", id)
                            .put("ownerTab", "a".repeat(32))
                            .put("expectedEmail", "owner@example.test");
        var computer = mock(HttpSession.class);
        var phone = mock(HttpSession.class);
        when(computer.getId()).thenReturn("computer");
        when(phone.getId()).thenReturn("phone");
        for (var session : java.util.List.of(computer, phone)) {
            when(session.getAttribute("murmwick.account.id")).thenReturn(1L);
            when(session.getAttribute("murmwick.account.email")).thenReturn("owner@example.test");
            when(session.getAttribute("murmwick.account.generation")).thenReturn("generation");
            when(session.getAttribute("murmwick.account.hash")).thenReturn(new byte[] {1});
        }
        try (var stream = ChatStreamStop.register(computer, input, id)) {
            stream.summary.append("earlier");
            stream.text.append("hello");
            var reader = ChatStreamStop.forProgress(phone, input, id);
            assertSame(stream, reader);
            assertEquals("earlier", reader.snapshot());
            var chunk = ModelGateway.JSON.createObjectNode();
            assertTrue(reader.addReplyChunk(chunk, 0));
            assertEquals("hello", chunk.path("textDelta").asText());
            stream.text.append(" there");
            assertTrue(reader.addReplyChunk(chunk, 5));
            assertEquals(" there", chunk.path("textDelta").asText());
            assertFalse(ChatStreamStop.request(phone, input, id));
            assertFalse(stream.requested());
            assertNull(ChatStreamStop.forProgress(phone, input.deepCopy().put("ownerTab", "b".repeat(32)), id));
            when(phone.getAttribute("murmwick.account.id")).thenReturn(2L);
            assertNull(ChatStreamStop.forProgress(phone, input, id));
            when(phone.getAttribute("murmwick.account.id")).thenReturn(1L);
            when(phone.getAttribute("murmwick.account.generation")).thenReturn("recreated");
            assertNull(ChatStreamStop.forProgress(phone, input, id));
            when(phone.getAttribute("murmwick.account.generation")).thenReturn("generation");
            when(phone.getAttribute("murmwick.account.hash")).thenReturn(new byte[] {2});
            assertNull(ChatStreamStop.forProgress(phone, input, id));
            assertTrue(ChatStreamStop.request(computer, input, id));
        }
    }

    @Test
    void liveSummaryRejectsReplacedLoginEvenWithTheOriginalTab() throws Exception {
        String id = UUID.randomUUID().toString();
        var input = ModelGateway.JSON.createObjectNode()
                            .put("operationId", id)
                            .put("ownerTab", "a".repeat(32))
                            .put("expectedEmail", "test@example.test");
        var session = mock(HttpSession.class);
        when(session.getId()).thenReturn("session");
        when(session.getAttribute("murmwick.account.id")).thenReturn(1L);
        when(session.getAttribute("murmwick.account.email")).thenReturn("test@example.test");
        when(session.getAttribute("murmwick.account.generation")).thenReturn("generation");
        when(session.getAttribute("murmwick.account.hash")).thenReturn(new byte[] {1});
        try (var stream = ChatStreamStop.register(session, input, id)) {
            assertSame(stream, ChatStreamStop.forProgress(session, input, id));
            when(session.getAttribute("murmwick.account.hash")).thenReturn(new byte[] {2});
            assertNull(ChatStreamStop.forProgress(session, input, id));
        }
    }

    private static HttpServletRequest stopRequest(HttpSession session, byte[] body)
            throws IOException {
        var request = mock(HttpServletRequest.class);
        when(request.getPathInfo()).thenReturn("/provider-stop");
        when(request.getHeader("X-Murmwick-Client")).thenReturn("web");
        when(request.getHeader("Origin")).thenReturn("https://murmwick.zhongjiehuang.com");
        when(request.getContentType()).thenReturn("application/json");
        when(request.getSession(false)).thenReturn(session);
        var input = new ByteArrayInputStream(body);
        when(request.getInputStream())
                .thenReturn(
                        new ServletInputStream() {
                            public int read() {
                                return input.read();
                            }

                            public boolean isFinished() {
                                return input.available() == 0;
                            }

                            public boolean isReady() {
                                return true;
                            }

                            public void setReadListener(ReadListener listener) {}
                        });
        return request;
    }

    @Test
    void servletStopsDeliveringExpiredStreamButDurablyKeepsTheWholePaidResult() throws Exception {
        try (var h = new ProviderOperationsTest.Harness()) {
            String id = UUID.randomUUID().toString(),
                    first = event("visible-before-expiry"),
                    second = event("private-after-expiry"),
                    all =
                            first
                                    + second
                                    + "data: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\"}}\n\n";
            var input = h.input(id);
            h.operations.claim(h.owner, id, "test:generate", input);
            var ticket = h.operations.dispatch(h.owner, id, "test:generate", input);
            AtomicLong time = new AtomicLong();
            byte[] bytes = all.getBytes(StandardCharsets.UTF_8);
            int cutoff = first.getBytes(StandardCharsets.UTF_8).length;
            var fake =
                    new ChatStream(
                            (prepared, handler) ->
                                    handler.accept(
                                            200,
                                            "text/event-stream",
                                            new InputStream() {
                                                int index;

                                                public int read() {
                                                    if (index == cutoff) time.set(2_000_000);
                                                    return index < bytes.length
                                                            ? bytes[index++] & 255
                                                            : -1;
                                                }

                                                public int read(byte[] b, int off, int len) {
                                                    int value = read();
                                                    if (value < 0) return -1;
                                                    b[off] = (byte) value;
                                                    return 1;
                                                }
                                            }));
            var gate =
                    new ResultReadGate(
                            () -> {
                                if (time.get() >= 2_000_000)
                                    throw new StorageFailure(401, "SESSION_ENDED", "ended");
                                return 1;
                            },
                            () -> true,
                            time::get);
            var res = new AtomicTransactionsTest.Capture();
            var servlet = new ApiServlet(fake);
            try (var context = ticket.enter()) {
                ProviderOperations.beforeExternal();
                servlet.relayStream(
                        res.response,
                        ModelGateway.prepare(new ModelGatewayTest().request("openai"), true),
                        h.operations,
                        h.owner,
                        ticket,
                        gate);
            }
            String delivered = res.bytes.toString(StandardCharsets.UTF_8);
            assertTrue(delivered.contains("visible-before-expiry"));
            assertFalse(delivered.contains("private-after-expiry"));
            assertTrue(delivered.contains("SESSION_ENDED"));
            var stored = h.other().status(h.owner, id);
            assertEquals("COMPLETED", stored.state());
            assertEquals(
                    "visible-before-expiryprivate-after-expiry",
                    stored.result().path("text").asText());
        }
    }

    @Test
    void servletContinuesToPersistPaidOutputAfterTheClientDisconnects() throws Exception {
        try (var h = new ProviderOperationsTest.Harness()) {
            String id = UUID.randomUUID().toString(),
                    all =
                            "data: {\"type\":\"response.reasoning_summary_text.delta\",\"delta\":\"public summary\"}\n\n"
                                    + event("durable-result")
                                    + "data: {\"type\":\"response.completed\",\"response\":{\"status\":\"completed\"}}\n\n";
            var input = h.input(id);
            h.operations.claim(h.owner, id, "test:generate", input);
            var ticket = h.operations.dispatch(h.owner, id, "test:generate", input);
            var fake =
                    new ChatStream(
                            (prepared, handler) ->
                                    handler.accept(
                                            200,
                                            "text/event-stream",
                                            new ByteArrayInputStream(
                                                    all.getBytes(StandardCharsets.UTF_8))));
            var gate = new ResultReadGate(() -> 600000, () -> true);
            HttpServletResponse res = mock(HttpServletResponse.class);
            when(res.getOutputStream())
                    .thenReturn(
                            new ServletOutputStream() {
                                public boolean isReady() {
                                    return true;
                                }

                                public void setWriteListener(WriteListener listener) {}

                                public void write(int value) throws IOException {
                                    throw new EOFException("synthetic disconnect");
                                }
                            });
            var session=mock(HttpSession.class);
            when(session.getId()).thenReturn("original");
            try (var context = ticket.enter(); var stop=ChatStreamStop.register(session,input,id)) {
                ProviderOperations.beforeExternal();
                new ApiServlet(fake)
                        .relayStream(
                                res,
                                ModelGateway.prepare(
                                        new ModelGatewayTest().request("openai"), true),
                                h.operations,
                                h.owner,
                                ticket,
                                gate,stop);
                assertEquals("public summary",stop.summary.toString());
                assertEquals("durable-result",stop.text.toString());
            }
            assertEquals("public summary",h.other().status(h.owner,id).result().path("reasoningSummary").asText());
            assertEquals(
                    "durable-result", h.other().status(h.owner, id).result().path("text").asText());
        }
    }
}
