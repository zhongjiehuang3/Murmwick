package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpSession;

/** One live relay has one durable SENT ticket; a crashed relay can never reconnect that ID. */
final class RealtimeOperation implements RealtimeBridge.Operation {
    private MemoryPrompt.Snapshot memory;
    private JsonNode notes;
    public boolean hasNotes(){return notes!=null&&!notes.isEmpty();}
    public java.util.List<String> matchNotes(String question){return MemoryPrompt.liveMatches(notes,question);}
    private boolean library;
    public String savedMemory(){return memory==null?"[]":memory.context();}
    public boolean libraryEnabled(){return library;}
    private final HttpSession session;private ProviderOperations.Ticket ticket;private String id;private boolean ended;private FileStorage service;private boolean account;private volatile long idleDeadlineNanos=Long.MAX_VALUE;
    RealtimeOperation(HttpSession session){this.session=session;}
    public void start(JsonNode input)throws Exception {
        if (!Catalog.isPublicRealtimeModel(input.path("model").asText())) {
            throw new ModelGateway.Problem(400, "请选择 GPT-Live-1.2 开始语音对话。");
        }
        id=FileStorage.operationId(input.path("operationId").asText());service=FileStorage.get();service.ensureReady();if(service.atomic==null)throw StorageFailure.unavailable();
        account=!input.path("expectedEmail").asText().isBlank();refreshIdle();
        ProviderOperations.Owner owner=ProviderIdentity.from(session,input,service.atomic);ProviderOperations operations=service.atomic.providers;
        if(owner.identity().startsWith("account:")){
            if(!(session.getAttribute("murmwick.account.id") instanceof Long user)
                    ||!(session.getAttribute("murmwick.account.generation") instanceof String generation))
                throw new StorageFailure(401,"ACCOUNT_CHANGED","账户已更改。");
            library=input.path("librarySearch").isBoolean()&&input.path("librarySearch").asBoolean();
            // Only the authenticated workspace can supply memories. Rank them using
            // the caller's last question, never the assistant's closing remark.
            var query=ModelGateway.JSON.createObjectNode();
            var messages=query.putArray("messages");
            for(JsonNode turn:input.path("history"))if("user".equals(turn.path("role").asText()))messages.add(turn);
            memory=MemoryPrompt.read(service.atomic,owner,user,generation,query,frozen->notes=frozen);
            if(memory!=null&&!"[]".equals(memory.context())){
                owner=MemoryPrompt.guard(owner,memory);
                input=MemoryPrompt.apply(input.deepCopy(),memory);
            }
        }
        var claimed=operations.claim(owner,id,"realtime:live-session",input);if(!claimed.state().equals("CLAIMED"))throw ProviderOperations.pending(id);ticket=operations.dispatch(owner,id,"realtime:live-session",input);
    }
    public AutoCloseable enter(){if(ticket==null)throw new IllegalStateException("Realtime dispatch not claimed");return ticket.enter();}
    private void refreshIdle()throws Exception {
        long started=System.nanoTime(),remaining=AccountServlet.providerIdle(service,session,account);
        idleDeadlineNanos=remaining==Long.MAX_VALUE?Long.MAX_VALUE:started+java.util.concurrent.TimeUnit.MILLISECONDS.toNanos(remaining);
        if(idleDeadlineNanos!=Long.MAX_VALUE&&System.nanoTime()-idleDeadlineNanos>=0)throw new StorageFailure(401,"SESSION_ENDED","登录会话已结束，请重新登录原账户。");
    }
    public void verify()throws Exception {if(ticket!=null){refreshIdle();ticket.verifyOwnerAndAuthority();}}
    public void verifyControl()throws Exception {if(ticket!=null){refreshIdle();ticket.beforeNetwork();}}
    public void verifyAudio()throws Exception {if(idleDeadlineNanos!=Long.MAX_VALUE&&System.nanoTime()-idleDeadlineNanos>=0)refreshIdle();}
    public String id(){return id;}
    public String durability(){return ticket==null?null:ticket.lease.mode();}
    public synchronized void end(boolean uncertain){
        notes=null;
        memory=null;
        if(ended||ticket==null)return;ended=true;
        if(uncertain){ticket.unknown();return;}
        try{ticket.complete(200,ModelGateway.JSON.createObjectNode().put("type","realtime").put("status","relay_ended").put("audioRetained",false).put("providerBillingMayContinue",true).put("text","实时中继已结束。音频不保留，也不会使用原操作编号重新连接；服务商可能仍在处理此前输入。"));}
        catch(Exception unknown){ticket.unknown();}
    }
}
