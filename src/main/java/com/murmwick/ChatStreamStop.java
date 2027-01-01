package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/** Only the original session can stop a stream. Disconnects alone still allow receipt recovery. */
final class ChatStreamStop implements AutoCloseable {
    private static final ConcurrentHashMap<String, ChatStreamStop> ACTIVE = new ConcurrentHashMap<>();
    private final String operation, sessionId, tab, email;
    private final Object account, generation, guest;
    // Share the bounded receipt buffers with the owner-only progress reader.
    // No additional transcript is stored, and close removes the registry entry.
    final StringBuffer summary = new StringBuffer(), text = new StringBuffer();
    static final int REPLY_CHUNK = 16384;
    private final byte[] loginHash;
    private Runnable cancelTransport;
    private boolean requested, finished;

    static ChatStreamStop register(HttpSession session, JsonNode request, String operation) throws IOException {
        var stop = new ChatStreamStop(session, request, operation);
        if (ACTIVE.putIfAbsent(operation, stop) != null) {
            throw new IOException("Chat stream is already registered");
        }
        return stop;
    }

    private ChatStreamStop(HttpSession session, JsonNode request, String operation) {
        this.operation = operation;
        sessionId = session.getId();
        tab = request.path("ownerTab").asText();
        email = request.path("expectedEmail").asText();
        account = session.getAttribute("murmwick.account.id");
        Object hash = session.getAttribute("murmwick.account.hash");
        loginHash = hash instanceof byte[] bytes ? bytes.clone() : null;
        generation = session.getAttribute("murmwick.account.generation");
        guest = account == null ? session.getAttribute(GuestSessionServlet.IDENTITY) : null;
    }

    private static ChatStreamStop matching(
            HttpSession session, JsonNode data, String operation, boolean readOnly) {
        var stream = ACTIVE.get(operation);
        if (stream == null || session == null) return null;
        try {
            // A cloud conversation carries the original operation and tab IDs.
            // Only reads with a verified account can cross session boundaries.
            if ((!readOnly || stream.account == null) && !stream.sessionId.equals(session.getId())) return null;
            if (!stream.tab.equals(data.path("ownerTab").asText())
                    || !stream.email.equals(data.path("expectedEmail").asText())
                    || !Objects.equals(stream.account, session.getAttribute("murmwick.account.id"))
                    || !Objects.equals(stream.generation, session.getAttribute("murmwick.account.generation"))
                    || (stream.account == null
                            && !Objects.equals(
                                    stream.guest, session.getAttribute(GuestSessionServlet.IDENTITY)))) {
                return null;
            }
        } catch (IllegalStateException ended) {
            return null;
        }
        return stream;
    }

    static boolean request(HttpSession session, JsonNode data, String operation) {
        var stream = matching(session, data, operation, false);
        return stream != null && stream.request();
    }

    static ChatStreamStop forProgress(HttpSession session, JsonNode data, String operation) {
        var stream = matching(session, data, operation, true);
        if (stream == null) return null;
        if (stream.account == null) return stream.guest != null && stream.email.isEmpty() ? stream : null;
        try {
            Object hash = session.getAttribute("murmwick.account.hash");
            if (!(stream.account instanceof Long) || stream.email.isBlank() || stream.generation == null
                    || stream.loginHash == null || !(hash instanceof byte[] bytes)
                    || !java.security.MessageDigest.isEqual(stream.loginHash, bytes)
                    || !stream.email.equals(session.getAttribute("murmwick.account.email"))) {
                return null;
            }
            return stream;
        } catch (IllegalStateException ended) {
            return null;
        }
    }

    synchronized String snapshot() { return requested || finished ? null : summary.toString(); }

    // Browser and JVM offsets both count UTF-16 units. Never split a pair,
    // including when a high surrogate is waiting for the next upstream event.
    boolean addReplyChunk(com.fasterxml.jackson.databind.node.ObjectNode out, int offset) {
        synchronized (text) {
            int length = text.length();
            if (offset < 0 || offset > length
                    || (offset > 0 && Character.isHighSurrogate(text.charAt(offset - 1)))) {
                return false;
            }
            int end = Math.min(length, offset + REPLY_CHUNK);
            boolean more = end < length;
            if (end > offset && Character.isHighSurrogate(text.charAt(end - 1))) end--;
            out.put("textOffset", offset).put("textDelta", text.substring(offset, end)).put("moreText", more);
            return true;
        }
    }

    private boolean request() {
        Runnable cancel;
        synchronized (this) {
            if (finished) return false;
            if (requested) return true;
            requested = true;
            cancel = cancelTransport;
        }
        if (cancel != null) cancel.run();
        return true;
    }

    void attach(Runnable cancel) {
        synchronized (this) {
            if (!requested) {
                cancelTransport = cancel;
                return;
            }
        }
        cancel.run();
    }

    synchronized void check() throws IOException {
        if (requested) throw new IOException("Chat stream stopped");
    }

    synchronized boolean requested() { return requested; }

    synchronized boolean finish() {
        finished = true;
        cancelTransport = null;
        return requested;
    }

    @Override
    public void close() {
        finish();
        ACTIVE.remove(operation, this);
    }
}
