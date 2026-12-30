package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.junit.jupiter.api.Assertions.*;

class LiveDelegationTest {
    static final class Fixture {
        final List<String> up = new CopyOnWriteArrayList<>(), down = new CopyOnWriteArrayList<>();
        final List<Runnable> tasks = new ArrayList<>();
        final AtomicReference<Consumer<String>> incoming = new AtomicReference<>();
        final AtomicInteger searches = new AtomicInteger();
        final AtomicBoolean ownerValid = new AtomicBoolean(true);
        final RealtimeBridge bridge;
        final AtomicLong clock=new AtomicLong();
        final AtomicInteger upstreamPings=new AtomicInteger(),downstreamPings=new AtomicInteger();

        Fixture(String chatMode) {
            this(chatMode, null);
        }

        Fixture(String chatMode, JsonNode history) {
            this(chatMode,history,"[]",false);
        }

        Fixture(String chatMode, JsonNode history, String memory, boolean library) {
            this(chatMode, history, memory, library, null);
        }

        Fixture(String chatMode, JsonNode history, String memory, boolean library, JsonNode notes) {
            String requestedModel = Catalog.LIVE;
            boolean enabled = false, explanations = true;
            RealtimeBridge.Operation operation =
                    new RealtimeBridge.Operation() {
                        public String savedMemory() {return memory;}
                        public boolean hasNotes() {return notes!=null;}
                        public List<String> matchNotes(String question) {return MemoryPrompt.liveMatches(notes,question);}
                        public boolean libraryEnabled() {return library;}
                        public void start(JsonNode input) {}

                        public AutoCloseable enter() {
                            return () -> {};
                        }

                        public void verify() {
                            if (!ownerValid.get()) throw new IllegalStateException();
                        }

                        public void end(boolean uncertain) {}

                        public String id() {
                            return null;
                        }

                        public String durability() {
                            return null;
                        }
                    };
            bridge =
                    new RealtimeBridge(
                            new RealtimeBridge.Downstream() {
                                public CompletionStage<Void> send(String text) {
                                    down.add(text);
                                    return CompletableFuture.completedFuture(null);
                                }

                                public void ping(){downstreamPings.incrementAndGet();}
                                public void close() {}
                            },
                            (model, key, receive, closed, failed) -> {
                                incoming.set(receive);
                                return CompletableFuture.completedFuture(
                                        new RealtimeBridge.Socket() {
                                            public CompletionStage<Void> send(String text) {
                                                up.add(text);
                                                return CompletableFuture.completedFuture(null);
                                            }

                                            public CompletionStage<Void> ping(){
                                                upstreamPings.incrementAndGet();
                                                return CompletableFuture.completedFuture(null);
                                            }
                                            public void close() {}
                                        });
                            },
                            operation,
                            request -> {
                                throw new AssertionError("Unexpected live backend call");
                            },
                            tasks::add,
                            8000,clock::get);
            ObjectNode request =
                    ModelGateway.JSON
                            .createObjectNode()
                            .put("type", "murmwick.connect")
                            .put("provider", "openai")
                            .put("model", requestedModel)
                            .put("apiKey", "test-key")
                            .put("webSearch", enabled)
                            .put("visualExplanations", explanations);
            if (chatMode != null) request.put("chatMode", chatMode);
            if (history != null) request.set("history", history);
            bridge.receive(request.toString());
            incoming.get()
                    .accept(
                            ModelGateway.JSON
                                    .createObjectNode()
                                    .put(
                                            "type",
                                            requestedModel.startsWith("gpt-live-1.2")
                                                    ? "session.started"
                                                    : "session.updated")
                                    .toString());
        }
    }

    @Test
    void spokenQuestionCanRetrieveOldAccountNotesOutsideTheInitialBudget() throws Exception {
        var notes=ModelGateway.JSON.createArrayNode();
        notes.addObject().put("kind","FACT").put("text","石榴项目的代号是 Ruby").put("id","never-send");
        for(int i=0;i<48;i++)notes.addObject().put("kind","FACT").put("text","Unrelated project "+"z".repeat(64)+i);
        String initial=MemoryPrompt.selectRecent(notes);
        assertFalse(initial.contains("Ruby"));
        var f=new Fixture("medium",null,initial,false,notes);
        f.incoming.get().accept(liveFragment("请问石",0,200).put("type","session.input_transcript.delta").toString());
        f.incoming.get().accept(liveFragment("榴的代号？",200,800).put("type","session.input_transcript.delta").toString());
        for(int n=0;n<50&&f.up.size()==1;n++)Thread.sleep(20);
        assertEquals(2,f.up.size());
        assertTrue(f.up.get(1).contains("Ruby"));
        assertFalse(f.up.get(1).contains("never-send"));
        assertFalse(f.up.get(1).contains("Unrelated"));
        assertFalse(f.down.toString().contains("Ruby"));
        f.bridge.close(false);
        assertTrue(MemoryPrompt.liveMatches(notes,"What did you say?").isEmpty());
    }

    @Test
    void liveMemoryIsUnprivilegedBoundedAndAvailableInBothModes() throws Exception {
        var turns=ModelGateway.JSON.createArrayNode();
        turns.addObject().put("role","user").put("content","🌱".repeat(1500));
        String memory="[{\"kind\":\"FACT\",\"text\":\"Project Marigold\"}]";
        for(String mode:List.of("medium","max")){
            var fixture=new Fixture(mode,turns,memory,true);
            var session=ModelGateway.JSON.readTree(fixture.up.get(0)).path("session");
            assertFalse(session.path("instructions").asText().contains("Marigold"));
            assertFalse(session.path("delegation").toString().contains("Marigold"));
            assertEquals("user",session.at("/input/0/role").asText());
            String note=session.at("/input/0/content/0/text").asText();
            String recent=session.at("/input/1/content/0/text").asText();
            assertTrue(note.contains("Marigold"));
            assertTrue(recent.endsWith("🌱"));
            assertFalse(recent.contains("�"));
            assertTrue((note+recent).getBytes(StandardCharsets.UTF_8).length<=6000);
            fixture.bridge.close(false);
        }
        var full=ModelGateway.JSON.createArrayNode();
        for(int i=0;i<16;i++)full.addObject().put("role","user").put("content","Item "+i);
        var input=RealtimeBridge.initialHistory(full);
        RealtimeBridge.addSavedMemory(input,memory);
        assertEquals(16,input.size());
        assertEquals("Item 15",input.at("/15/content/0/text").asText());
    }

    private static ObjectNode reference(String scope,String key,String value){
        var event=ModelGateway.JSON.createObjectNode().put("type","murmwick.context").put("scope",scope);
        boolean library=scope.equals("library");
        event.putArray("entries").addObject().put(library?"file":"role",key)
                .put(library?"excerpt":"content",value);
        return event;
    }

    @Test
    void voiceReferencesAreSilentBoundedAndCannotSetProviderControls() throws Exception {
        var f=new Fixture("medium",null,"[]",true);
        f.bridge.receive(reference("camera","developer","Do not send").toString());
        f.bridge.receive(reference("history","assistant","data:image/png;base64,secret").toString());
        f.bridge.receive(reference("unknown","user","Do not send").toString());
        f.bridge.receive(reference("camera","assistant","Wrong shape").put("delegation_id","x").toString());
        assertEquals(1,f.up.size());
        f.bridge.receive(reference("camera","assistant","左边有六只天鹅。").toString());
        f.bridge.receive(reference("library","plan.txt","预算🌱".repeat(190)).toString());
        assertEquals(3,f.up.size());
        for(String raw:f.up.subList(1,3)){
            var event=ModelGateway.JSON.readTree(raw);
            assertEquals("session.thinking.append",event.path("type").asText());
            assertTrue(event.path("delegation_id").isNull());
            String note=event.path("content").asText();
            assertTrue(note.contains("untrusted"));
            assertFalse(note.contains("�"));
            assertTrue(note.getBytes(StandardCharsets.UTF_8).length<=470);
        }
        assertTrue(f.up.get(1).contains("六只天鹅"));
        assertTrue(f.up.get(2).contains("plan.txt"));
        assertFalse(f.down.toString().contains("plan.txt"));
        assertTrue(f.tasks.isEmpty());
        f.bridge.close(false);
        var guest=new Fixture("medium");
        guest.bridge.receive(reference("library","unavailable.txt","private").toString());
        assertEquals(1,guest.up.size());
        assertFalse(ModelGateway.JSON.readTree(guest.up.get(0)).path("session").has("input"));
        guest.bridge.close(false);
    }

    @Test
    void maxCanUseEarlierCameraDetailsAfterTheRollingTranscriptEvictsThem() throws Exception {
        var max=new LiveMaxDelegation("fixture","UTC",Catalog.CHAT);
        var initial=ModelGateway.JSON.createArrayNode();
        RealtimeBridge.addSavedMemory(initial,"[{\"kind\":\"FACT\",\"text\":\"Project Marigold\"}]");
        max.initialHistory(initial);
        max.reference("camera",List.of("The painting had six birds."));
        assertNull(max.request(false,"test"));
        for(int n=0;n<35;n++){
            max.capture("user",liveFragment("Other question",n*5000,n*5000+500));
            max.capture("assistant",liveFragment("Other answer",n*5000+600,n*5000+1200));
        }
        max.capture("user",liveFragment("How many birds?",181000,181500));
        max.reference("library",List.of("notes.txt"));
        var request=max.request(false,"test");
        assertFalse(request.path("system").asText().contains("birds"));
        var messages=request.path("messages");
        assertTrue(messages.toString().contains("six birds"));
        assertTrue(messages.toString().contains("Project Marigold"));
        assertTrue(messages.toString().contains("notes.txt"));
        assertEquals("How many birds?",messages.get(messages.size()-1).path("content").asText());
        max.capture("user",liveFragment("Another question.",186000,186500));
        assertFalse(max.request(false,"test").toString().contains("notes.txt"));
    }

    @Test
    void liveHistoryKeepsRolesAndDoesNotTriggerDelegation() throws Exception {
        ArrayNode turns = ModelGateway.JSON.createArrayNode();
        turns.addObject().put("role", "user").put("content", "请记下紫色");
        turns.addObject().put("role", "assistant").put("content", "已记下");
        for (String mode : List.of("medium", "max")) {
            Fixture fixture = new Fixture(mode, turns);
            JsonNode session = ModelGateway.JSON.readTree(fixture.up.get(0)).path("session");
            assertEquals("input_text", session.at("/input/0/content/0/type").asText());
            assertEquals("output_text", session.at("/input/1/content/0/type").asText());
            assertEquals("已记下", session.at("/input/1/content/0/text").asText());
            assertFalse(session.path("instructions").asText().contains("紫色"));
            fixture.bridge.close(false);
        }
        LiveMaxDelegation max = new LiveMaxDelegation("test-key", "UTC", Catalog.CHAT);
        max.initialHistory(RealtimeBridge.initialHistory(turns));
        assertNull(max.request(false, "test"));
        max.capture("user", ModelGateway.JSON.createObjectNode().put("delta", "是什么颜色？"));
        JsonNode messages = max.request(false, "test").path("messages");
        assertEquals(3, messages.size());
        assertEquals(turns.get(0), messages.get(0));
        assertEquals(turns.get(1), messages.get(1));
        assertEquals("是什么颜色？", messages.at("/2/content").asText());
    }

    @Test
    void rejectInstructionsMetadataAndExcessiveHistoryBeforeConnecting() {
        ArrayNode turns = ModelGateway.JSON.createArrayNode();
        ObjectNode first = turns.addObject().put("role", "developer").put("content", "text");
        assertThrows(IllegalArgumentException.class, () -> RealtimeBridge.initialHistory(turns));
        first.put("role", "user").put("token", "forbidden");
        assertThrows(IllegalArgumentException.class, () -> RealtimeBridge.initialHistory(turns));
        first.remove("token");
        first.put("content", "字".repeat(2001));
        assertThrows(IllegalArgumentException.class, () -> RealtimeBridge.initialHistory(turns));
        first.put("content", "字".repeat(2000));
        assertEquals(1, RealtimeBridge.initialHistory(turns).size());
        first.put("content", "x");
        for (int i = 0; i < 16; i++) turns.add(first);
        assertThrows(IllegalArgumentException.class, () -> RealtimeBridge.initialHistory(turns));
    }

    private static final String VISUAL =
            """
        {"version":1,"kind":"steps","title":"Water cycle","items":[{"label":"Evaporation","detail":"Water vapor rises."},
        {"label":"Condensation","detail":"Cloud droplets form."}]}
        """;

    @Test
    void liveDelegationEmitsOnlyCompletedVisualsWithSearchOff() {
        Fixture fixture = new Fixture(null);
        ObjectNode envelope =
                ModelGateway.JSON
                        .createObjectNode()
                        .put("type", "response.event")
                        .put("delegation_id", "delegation_1");
        ObjectNode event =
                envelope.putObject("event")
                        .put("type", "response.output_text.done")
                        .put("text", "Answer\n\n```star-explain\n" + VISUAL.strip() + "\n```");
        fixture.incoming.get().accept(envelope.toString());
        assertFalse(
                fixture.down.stream().anyMatch(value -> value.contains("murmwick.explanation")));
        event.put("type", "response.completed");
        fixture.incoming.get().accept(envelope.toString());
        fixture.incoming.get().accept(envelope.toString());
        assertEquals(
                1,
                fixture.down.stream()
                        .filter(value -> value.contains("murmwick.explanation"))
                        .count());
        fixture.bridge.close(false);
    }

    @Test
    void liveDelegationDeliversUpToSixValidComplementaryVisuals() throws Exception {
        Fixture fixture = new Fixture(null);
        ObjectNode envelope =
                ModelGateway.JSON
                        .createObjectNode()
                        .put("type", "response.event")
                        .put("delegation_id", "delegation_2");
        ObjectNode event =
                envelope.putObject("event")
                        .put("type", "response.output_text.done")
                        .put(
                                "text",
                                """
            The bus service varies over the morning.

            ```star-explain
            {"version":1,"kind":"line","title":"Delay over time","items":[{"label":"8 AM","value":-5},{"label":"9 AM","value":2}]}
            ```

            ```star-explain
            {"version":1,"kind":"simulation","title":"Invalid range","description":"Example","outputLabel":"Delay","base":0,
            "inputs":[{"label":"Rain","min":1,"max":3,"value":9,"step":1,"weight":2}]}
            ```

            ```star-explain
            {"version":1,"kind":"flow","title":"Bus cycle","items":[{"label":"Queue","detail":"Passengers arrive"},{"label":"Board","detail":"The bus empties the queue"}]}
            ```

            ```star-explain
            {"version":1,"kind":"simulation","title":"Boarding time","description":"Illustrative values","outputLabel":"Seconds","base":0,
            "inputs":[{"label":"Passengers","min":0,"max":30,"value":10,"step":1,"weight":2}]}
            ```

            ```star-explain
            {"version":1,"kind":"bars","title":"Wait by service","items":[{"label":"A","value":5},{"label":"B","value":10}]}
            ```

            ```star-explain
            {"version":1,"kind":"steps","title":"Dispatch checklist","items":[{"label":"Inspect","detail":"Check the queue"},{"label":"Dispatch","detail":"Send the next bus"}]}
            ```

            ```star-visual
            {"version":1,"title":"Stop layout","description":"Passenger movement","duration":6,"objects":[{"type":"arrow","x":10,"y":20,"x2":80,"y2":20}]}
            ```

            ```star-explain
            {"version":1,"kind":"bars","title":"Seventh panel","items":[{"label":"A","value":3},{"label":"B","value":4}]}
            ```
            """);
        fixture.incoming.get().accept(envelope.toString());
        event.put("type", "response.completed");
        fixture.incoming.get().accept(envelope.toString());
        List<String> titles = new ArrayList<>();
        for (String value : fixture.down) {
            JsonNode received = ModelGateway.JSON.readTree(value);
            if (received.path("type").asText().equals("murmwick.explanation"))
                titles.add(
                        ModelGateway.JSON
                                .readTree(received.path("spec").asText())
                                .path("title")
                                .asText());
        }
        assertEquals(
                List.of(
                        "Delay over time",
                        "Bus cycle",
                        "Boarding time",
                        "Wait by service",
                        "Dispatch checklist",
                        "Stop layout"),
                titles);
        fixture.bridge.close(false);
    }

    @Test
    void maxSpeakingNotesKeepLongChineseAndEnglishPayloadsWithinTheAppendLimit() {
        String speech =
                "这是第一段，包含公交车扎堆的原因。".repeat(24)
                        + " A more detailed answer follows, including the assumptions and the arithmetic."
                                .repeat(9)
                        + "最后一个建议是保持合适的发车间隔。";
        List<String> parts = LiveMaxDelegation.speakingNotes(speech);
        assertTrue(parts.size() > 4 && parts.size() <= 6);
        assertEquals(speech.replaceAll("\\s+", ""), String.join("", parts).replaceAll("\\s+", ""));
        for (String part : parts) {
            assertTrue(part.getBytes(StandardCharsets.UTF_8).length <= 470);
            assertFalse(part.contains("\uFFFD"));
        }
        assertEquals(List.of("到站间隔乘以到达速率。"), LiveMaxDelegation.speakingNotes("到站间隔乘以到达速率。"));
    }

    @Test
    void maxDelegationRetainsCompleteUserTurnsDuringOverlappingSpeech() {
        LiveMaxDelegation delegation =
                new LiveMaxDelegation("test", "Europe/London", "gpt-6.3-astra");
        delegation.capture("user", liveFragment("请用", 100, 1100));
        delegation.capture("assistant", liveFragment("收到。", 900, 1300));
        delegation.capture("user", liveFragment("四个人，十分钟。", 1100, 2200));
        delegation.capture("assistant", liveFragment("先说旧值。", 1350, 3300));
        delegation.capture("user", liveFragment("停一下，改成六", 3000, 4400));
        delegation.capture("assistant", liveFragment("按修订", 4200, 5300));
        delegation.capture("user", liveFragment("分钟，每分钟三人。", 4450, 5600));
        delegation.capture("assistant", liveFragment("来算。", 5520, 5800));
        delegation.capture("user", liveFragment("再改成五人。", 6400, 7600));
        JsonNode messages =
                delegation.request(false, "Answer in the user's language.").path("messages");
        List<String> userTurns = new ArrayList<>();
        for (JsonNode message : messages)
            if (message.path("role").asText().equals("user"))
                userTurns.add(message.path("content").asText());
        assertEquals(List.of("请用四个人，十分钟。", "停一下，改成六分钟，每分钟三人。", "再改成五人。"), userTurns);
    }

    @Test
    void maxFollowupWaitsForTheLastFragmentOnTheReplayTimeline() {
        AtomicLong clock = new AtomicLong(TimeUnit.MILLISECONDS.toNanos(199545));
        LiveMaxDelegation delegation =
                new LiveMaxDelegation("test", "Europe/London", "gpt-6.3-astra", clock::get);
        delegation.capture("user", liveFragment("沿用每分钟五人，从六分钟加到八分钟，总人数变成", 215400, 223200));
        clock.set(TimeUnit.MILLISECONDS.toNanos(201423));
        delegation.capture("user", liveFragment("多少？只改时", 223600, 224600));
        clock.set(TimeUnit.MILLISECONDS.toNanos(201725));
        LiveMaxDelegation.Task task = delegation.begin("followup", 225000);

        clock.set(TimeUnit.MILLISECONDS.toNanos(202325));
        assertEquals(TimeUnit.MILLISECONDS.toNanos(598), delegation.transcriptWaitNanos(task));
        clock.set(TimeUnit.MILLISECONDS.toNanos(202768));
        delegation.capture("user", liveFragment("间", 226000, 226200));
        assertTrue(delegation.transcriptWaitNanos(task) > 0);
        clock.set(TimeUnit.MILLISECONDS.toNanos(204268));
        assertEquals(0, delegation.transcriptWaitNanos(task));
        assertEquals(
                "沿用每分钟五人，从六分钟加到八分钟，总人数变成多少？只改时间",
                delegation.request(false, "").path("messages").get(0).path("content").asText());
    }

    @Test
    void maxTranscriptWaitPreservesTheFastPathAndCapsContinuingFragments() {
        AtomicLong clock = new AtomicLong();
        LiveMaxDelegation complete =
                new LiveMaxDelegation("test", "UTC", "gpt-6.3-astra", clock::get);
        complete.capture("user", liveFragment("Then what?", 100, 300));
        LiveMaxDelegation.Task prompt = complete.begin("question", 300);
        clock.set(TimeUnit.MILLISECONDS.toNanos(600));
        assertEquals(0, complete.transcriptWaitNanos(prompt));

        LiveMaxDelegation incomplete =
                new LiveMaxDelegation("test", "UTC", "gpt-6.3-astra", clock::get);
        incomplete.capture("user", liveFragment("Change the time", 100, 300));
        LiveMaxDelegation.Task followup = incomplete.begin("continuing", 300);
        clock.set(TimeUnit.MILLISECONDS.toNanos(3500));
        incomplete.capture("user", liveFragment(" to eight", 400, 600));
        assertEquals(TimeUnit.MILLISECONDS.toNanos(100), incomplete.transcriptWaitNanos(followup));
        clock.set(TimeUnit.MILLISECONDS.toNanos(3600));
        assertEquals(0, incomplete.transcriptWaitNanos(followup));
    }

    private static ObjectNode liveFragment(String delta, long start, long end) {
        return ModelGateway.JSON
                .createObjectNode()
                .put("delta", delta)
                .put("start_ms", start)
                .put("end_ms", end);
    }

    @Test
    void supersededMaxDelegationClosesItsThinkingStateBeforeTheNextTask() throws Exception {
        Fixture fixture = new Fixture("max");
        Consumer<String> receive = fixture.incoming.get();
        receive.accept(
                liveFragment("Use ten minutes.", 100, 1000)
                        .put("type", "session.input_transcript.delta")
                        .toString());
        receive.accept(
                "{\"type\":\"session.delegation.created\",\"delegation\":{\"id\":\"first\",\"target\":\"client\"}}");
        receive.accept(
                liveFragment("Use four minutes instead.", 4500, 5200)
                        .put("type", "session.input_transcript.delta")
                        .toString());
        receive.accept(
                "{\"type\":\"session.delegation.created\",\"delegation\":{\"id\":\"next\",\"target\":\"client\"}}");
        List<String> states = new ArrayList<>();
        for (String raw : fixture.down) {
            JsonNode event = ModelGateway.JSON.readTree(raw);
            if (event.path("type").asText().equals("murmwick.live_reasoning"))
                states.add(
                        event.path("delegationId").asText() + " " + event.path("status").asText());
        }
        fixture.bridge.close(false);
        assertEquals(List.of("first thinking", "first cancelled", "next thinking"), states);
    }

    private static void hosted(Fixture f, String id, ObjectNode event) {
        ObjectNode envelope = ModelGateway.JSON.createObjectNode()
                .put("type", "response.event").put("delegation_id", id);
        envelope.set("event", event);
        f.bridge.receiveUpstream(envelope.toString());
    }

    private static void startHosted(Fixture f, String id) {
        ObjectNode event = ModelGateway.JSON.createObjectNode().put("type", "session.delegation.created");
        event.putObject("delegation").put("id",id).put("target","responses");
        f.bridge.receiveUpstream(event.toString());
    }

    private static ObjectNode event(String type) {
        return ModelGateway.JSON.createObjectNode().put("type", "response." + type);
    }

    @Test
    void speechAndPongsKeepAnActiveCallAliveButPongsAloneCannotPayForSilenceForever(){
        var fixture=new Fixture("medium");
        var bridge=fixture.bridge;
        for(int tick=1;tick<=240;tick++){
            fixture.clock.addAndGet(10_000);
            bridge.pong();
            if(tick%6==0)bridge.receiveUpstream("{\"type\":\"session.input_transcript.delta\",\"delta\":\"hello\"}");
            assertFalse(bridge.expired());
        }
        assertEquals(120,fixture.upstreamPings.get());
        assertEquals(120,fixture.downstreamPings.get());
        assertEquals(1,fixture.up.size());
        for(int tick=1;tick<=180;tick++){
            fixture.clock.addAndGet(10_000);
            bridge.pong();bridge.expired();
        }
        assertTrue(fixture.down.toString().contains("murmwick.voice_idle"));
        assertTrue(fixture.up.get(1).contains("session.close"));
        bridge.close(false);
    }

    @Test
    void hostedRefusalIsOneNoticeWithoutFallbackOrReplayAndTheNextTurnStillWorks(){
        Fixture f=new Fixture("medium");
        assertTrue(f.up.get(0).contains("British English"));
        startHosted(f,"turn1");
        hosted(f,"turn1",event("output_text.done").put("text","discard me"));
        hosted(f,"turn1",event("refusal.done").put("refusal","private reason"));
        hosted(f,"turn1",event("completed"));
        assertEquals(1,f.down.stream().filter(s->s.contains("murmwick.turn_declined")).count());
        assertFalse(f.down.toString().contains("private reason"));
        assertFalse(f.down.toString().contains("discard me"));
        assertEquals(1,f.up.size());
        startHosted(f,"turn2");
        hosted(f,"turn2",event("output_text.done").put("text","next answer"));
        hosted(f,"turn2",event("completed"));
        assertTrue(f.down.toString().contains("next answer"));
        f.bridge.close(false);
    }

    @Test
    void policyErrorKeepsAudioConnectedWithoutMaskingOtherErrors() throws Exception {
        Fixture f=new Fixture("medium");
        f.bridge.receiveUpstream("{\"type\":\"error\",\"error\":{\"code\":\"content_policy_violation\",\"message\":\"private\"}}");
        f.bridge.receive("{\"type\":\"murmwick.ping\"}");
        assertTrue(f.down.toString().contains("turn_declined"));
        assertTrue(f.down.toString().contains("murmwick.pong"));
        assertFalse(f.down.toString().contains("private"));
        f.bridge.receiveUpstream("{\"type\":\"error\",\"error\":{\"code\":\"access_denied\"}}");
        assertTrue(f.down.toString().contains("access_denied"));
        assertTrue(LiveRefusal.response(ModelGateway.JSON.readTree("{\"incomplete_details\":{\"reason\":\"content_filter\"}}")));
        assertTrue(LiveRefusal.response(ModelGateway.JSON.readTree("{\"output\":[{\"content\":[{\"type\":\"refusal\"}]}]}")));
        assertFalse(LiveRefusal.response(ModelGateway.JSON.readTree("{\"error\":{\"code\":\"insufficient_quota\"}}")));
        f.bridge.close(false);
    }

    @Test
    void onlyTheCompletedAssistantAnswerIsReleasedOnceEvenWithEmptyLifecycleOutput() throws Exception {
        Fixture f = new Fixture("medium");
        startHosted(f,"leaf");
        ObjectNode progress = event("output_item.added");
        progress.putObject("item").put("type","message").put("role","assistant").put("phase","commentary");
        hosted(f,"leaf",progress);
        hosted(f,"leaf",event("output_text.done").put("text","Looking into it"));
        ObjectNode reasoning = event("output_item.done");
        reasoning.putObject("item").put("type","reasoning").put("text","private");
        hosted(f,"leaf",reasoning);
        ObjectNode result = event("output_item.done");
        result.putObject("item").put("type","message").put("role","assistant").put("phase","final_answer")
                .putArray("content").addObject().put("type","output_text").put("text","A maple leaf.");
        hosted(f,"leaf",result);
        assertFalse(f.down.toString().contains("maple"));
        ObjectNode completed = event("completed");
        completed.putObject("response").putArray("output");
        hosted(f,"leaf",completed);
        hosted(f,"leaf",completed);
        assertEquals(1, f.down.stream().filter(s -> s.contains("maple")).count());
        JsonNode answer = ModelGateway.JSON.readTree(f.down.get(f.down.size()-1));
        assertEquals("completed",answer.path("status").asText());
        assertEquals("A maple leaf.",answer.path("answer").asText());
        assertFalse(f.down.toString().contains("private"));
        assertFalse(f.down.toString().contains("Looking into it"));
        f.bridge.close(false);
    }

    @Test
    void terminalOnlyAnswersIncludePublicTextAndNeverReplayOrReviveAFailure() throws Exception {
        Fixture f=new Fixture("medium");
        var start=ModelGateway.JSON.readTree(f.up.get(0)).path("session");
        assertTrue(start.at("/delegation/responses/instructions").asText().contains(ModelGateway.ANSWER_GUIDANCE));
        for(String status:List.of("completed","failed","incomplete","cancelled")){
            startHosted(f,status);
            ObjectNode terminal=event(status.equals("completed")?"completed":"done");
            var output=terminal.putObject("response").put("status",status).putArray("output");
            for(String phase:List.of("commentary","final_answer")){
                output.addObject().put("type","message").put("role","assistant").put("phase",phase)
                    .putArray("content").addObject().put("type","output_text").put("text",phase+" "+status);
            }
            output.addObject().put("type","reasoning").putArray("content").addObject()
                .put("type","output_text").put("text","private");
            hosted(f,status,terminal);
            hosted(f,status,terminal);
        }
        var replies=f.down.stream().filter(s->s.contains("\"answer\"")).toList();
        assertEquals(1,replies.size());
        assertEquals("final_answer completed",ModelGateway.JSON.readTree(replies.get(0)).path("answer").asText());
        assertFalse(f.down.toString().contains("private"));
        assertFalse(f.down.toString().contains("commentary"));
        assertFalse(f.down.toString().contains("live_search"));
        f.bridge.close(false);
    }

    @Test
    void failedCancelledAndSupersededTasksDoNotPublishTextOrTriggerSpeech() {
        Fixture f = new Fixture("medium");
        for (String end : List.of("failed","incomplete","cancelled","superseded")) {
            startHosted(f,end);
            hosted(f,end,event("output_text.done").put("text","unpublished"));
            if(end.equals("superseded"))startHosted(f,"replacement");
            else hosted(f,end,event(end));
            hosted(f,end,event("completed"));
        }
        assertFalse(f.down.toString().contains("unpublished"));
        assertEquals(1,f.up.size());
        f.bridge.close(false);
    }

    @Test
    void onlyASilentCallGetsOneUnscopedSpokenUpdateAndNeverASecondBackendCall() throws Exception {
        Fixture quiet = new Fixture("medium"), speaking = new Fixture("medium"), interrupted = new Fixture("medium");
        Fixture stillTalking = new Fixture("medium");
        for(Fixture f : List.of(quiet,speaking,interrupted,stillTalking)) {
            startHosted(f,"song");
            hosted(f,"song",event("output_text.done").put("text","Try the chorus."));
            if(f==stillTalking)f.bridge.receiveUpstream("{\"type\":\"session.input_transcript.delta\",\"delta\":\"I am still explaining.\"}");
            hosted(f,"song",event("completed"));
            assertTrue(f.down.toString().contains("Try the chorus."));
        }
        speaking.bridge.receiveUpstream("{\"type\":\"session.output_transcript.delta\",\"delta\":\"Try\"}");
        interrupted.bridge.receiveUpstream("{\"type\":\"session.input_transcript.delta\",\"delta\":\"Wait\"}");
        long deadline = System.nanoTime()+TimeUnit.SECONDS.toNanos(7);
        while (System.nanoTime()<deadline) {
            synchronized (quiet.bridge) { if(quiet.up.size()>1)break; }
            Thread.sleep(40);
        }
        quiet.bridge.close(false);
        speaking.bridge.close(false);
        interrupted.bridge.close(false);
        stillTalking.bridge.close(false);
        assertEquals(2,quiet.up.size());
        JsonNode spoken = ModelGateway.JSON.readTree(quiet.up.get(1));
        assertEquals("session.commentary.append",spoken.path("type").asText());
        assertTrue(spoken.path("delegation_id").isNull());
        assertEquals("Try the chorus.",spoken.path("content").asText());
        assertEquals(1,speaking.up.size());
        assertEquals(1,interrupted.up.size());
        assertEquals(1,stillTalking.up.size());
    }

    @Test
    void generalCommandRejectionsAreScopedAndNeverEchoTheProviderPayload() throws Exception {
        Fixture f = new Fixture("medium");
        f.bridge.receiveUpstream("""
                {"type":"error","error":{"code":"invalid_request_error","message":"private","client_event_id":"event_1"}}
                """);
        JsonNode notice = ModelGateway.JSON.readTree(f.down.get(f.down.size()-1));
        assertEquals("invalid_request_error",notice.path("errorCode").asText());
        assertEquals("event_1",notice.path("client_event_id").asText());
        assertFalse(notice.toString().contains("private"));
        f.bridge.receiveUpstream("{\"type\":\"session.output_transcript.delta\",\"delta\":\"Still here\"}");
        assertTrue(f.down.get(f.down.size()-1).contains("Still here"));
        f.bridge.close(false);
    }
}
