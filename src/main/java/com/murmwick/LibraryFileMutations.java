package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.*;

/** Bounded workspace operations over existing published files and chunk transactions. */
final class LibraryFileMutations {
    private final AtomicPayloads payloads;
    LibraryFileMutations(AtomicFileStorage storage){payloads=storage.payloads;}
    static final int GROUP_SIZE=32,CHAT_FILES=256;
    private static StorageFailure invalidGroup(){return new StorageFailure(400,"INVALID_FILE_GROUP","文件选择无效或超出单次处理上限。");}
    static List<String> selected(JsonNode ids){
        if(!ids.isArray()||ids.isEmpty()||ids.size()>GROUP_SIZE)throw invalidGroup();
        var result=new LinkedHashSet<String>();
        for(JsonNode value:ids)if(!result.add(FileStorage.operationId(value.asText())))throw invalidGroup();
        return List.copyOf(result);
    }
    static Set<String> chatFiles(JsonNode payload){
        Set<String> ids=new LinkedHashSet<>();
        for(var message:payload.path("messages")){
            if("user".equals(message.path("role").asText())){
                Set<String> borrowed=new HashSet<>();
                for(var ref:message.path("borrowedFileIds"))borrowed.add(ref.asText());
                for(var ref:message.path("fileIds"))if(!borrowed.contains(ref.asText()))ids.add(ref.asText());
            }else if("assistant".equals(message.path("role").asText())){
                ids.add(message.path("artifact").path("id").asText());
                for(var ref:message.path("mediaRefs"))ids.add(ref.path("fileId").asText());
            }
        }
        ids.removeIf(v->!v.matches("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"));
        if(ids.size()>CHAT_FILES)throw invalidGroup();
        return ids;
    }
    int trashChat(Connection c,long userId,String generation,JsonNode request)throws Exception{
        try(PreparedStatement q=c.prepareStatement("SELECT payload FROM conversations WHERE user_id=? AND chat_id=? AND revision=? FOR UPDATE")){
            q.setLong(1,userId);q.setString(2,request.path("id").asText());q.setLong(3,request.path("revision").asLong());
            Set<String> files;
            try(ResultSet r=q.executeQuery()){
                if(!r.next())throw new StorageFailure(409,"CHAT_CHANGED","聊天记录已更改，请重新加载。");
                files=chatFiles(ModelGateway.JSON.readTree(r.getString(1)));
            }
            return files.isEmpty()?0:changeFiles(c,userId,generation,request.path("operationId").asText(),List.copyOf(files),false,true);
        }
    }
    // AtomicHttp already owns the transaction, space check and idempotent receipt.
    // No part of a failed group is committed. Larger files keep the segmented protocol.
    int changeFiles(Connection c,long userId,String generation,String operation,List<String> files,boolean purge,boolean fromChat)throws Exception{
        if(files.isEmpty()||files.size()>(fromChat?CHAT_FILES:GROUP_SIZE)||fromChat&&purge)throw invalidGroup();
        if(!FileStorage.lockUser(c,userId).equals(generation))throw StorageFailure.unavailable();
        String marks=String.join(",",Collections.nCopies(files.size(),"?"));
        var plans=new ArrayList<ChunkedPayloadStore.Plan>();
        long total=0;
        String scan="SELECT l.id,l.size_bytes,l.content IS NOT NULL,f.deleting_op,f.plan_json,m.state FROM library_files l "
            +"LEFT JOIN murmwick_file_payloads f ON f.file_id=l.id LEFT JOIN murmwick_payload_manifests m ON m.payload_id=l.id "
            +"WHERE l.user_id=? AND l.owner_generation=? AND l.deleted_at IS "+(purge?"NOT ":"")+"NULL AND l.id IN ("+marks+") FOR UPDATE";
        try(PreparedStatement q=c.prepareStatement(scan)){
            q.setLong(1,userId);q.setString(2,generation);int n=3;for(String id:files)q.setString(n++,id);
            try(ResultSet r=q.executeQuery()){while(r.next()){
                if(r.getBoolean(3)||r.getString(5)==null)throw new StorageFailure(503,"LEGACY_CAPACITY_MIGRATION_REQUIRED","历史文件尚未通过分段容量校验。");
                if(r.getString(4)!=null||!"PUBLISHED".equals(r.getString(6)))throw StorageFailure.pending();
                var plan=AtomicPayloads.parse(ModelGateway.JSON.readTree(r.getString(5)));
                payloads.owner(plan,userId+":"+generation,"FILE");
                if(!plan.id().equals(r.getString(1))||plan.byteCount()!=r.getLong(2))throw StorageFailure.unavailable();
                total=Math.addExact(total,plan.byteCount());plans.add(plan);
            }}
        }
        if(!fromChat&&plans.size()!=files.size())throw new StorageFailure(404,"FILE_NOT_FOUND","请刷新文件库后重新选择文件。");
        if(plans.isEmpty())return 0;
        if(purge){
            if(total>AtomicDatabase.MAX_CHUNK_TRANSACTION_BYTES)throw invalidGroup();
            var metadata=ModelGateway.JSON.createArrayNode();
            for(var plan:plans)metadata.addObject().put("id",plan.id());
            // This receipt links retired manifests to the deletion, even after
            // the library rows are gone. AtomicHttp stores the HTTP replay separately.
            try(var q=c.prepareStatement("INSERT INTO file_storage_operations(op_id,user_id,user_generation,request_hash,kind,node_id,state,logical_bytes,physical_bytes,primary_physical_bytes,files_json) VALUES(?,?,?,?,'DELETE',1,'COMMITTED',?,0,0,?)")){
                q.setString(1,operation);q.setLong(2,userId);q.setString(3,generation);
                q.setBytes(4,FileStorage.hash(("DELETE_GROUP:"+files).getBytes(StandardCharsets.UTF_8)));
                q.setLong(5,total);q.setString(6,metadata.toString());q.executeUpdate();
            }
            for(var plan:plans){
                try(PreparedStatement q=c.prepareStatement("UPDATE murmwick_file_payloads SET deleting_op=? WHERE file_id=? AND deleting_op IS NULL")){
                    q.setString(1,operation);q.setString(2,plan.id());if(q.executeUpdate()!=1)throw StorageFailure.pending();
                }
                ChunkedPayloadStore.retire(c,plan);
                for(int i=0;i<plan.chunkCount();i++)ChunkedPayloadStore.deleteChunk(c,plan,i);
                ChunkedPayloadStore.finishCancel(c,plan);
                LibraryFolders.removePlacement(c,userId,generation,plan.id());
            }
            try(PreparedStatement q=c.prepareStatement("UPDATE file_storage_users SET used_bytes=used_bytes-? WHERE user_id=? AND generation=? AND used_bytes>=?")){
                q.setLong(1,total);q.setLong(2,userId);q.setString(3,generation);q.setLong(4,total);
                if(q.executeUpdate()!=1)throw new SQLException("Quota cleanup mismatch");
            }
        }
        String change=purge?"DELETE FROM library_files":"UPDATE library_files SET deleted_at=CURRENT_TIMESTAMP";
        try(PreparedStatement q=c.prepareStatement(change+" WHERE user_id=? AND owner_generation=? AND deleted_at IS "+(purge?"NOT ":"")+"NULL AND id IN ("+marks+")")){
            q.setLong(1,userId);q.setString(2,generation);int n=3;for(String id:files)q.setString(n++,id);
            if(q.executeUpdate()!=plans.size())throw StorageFailure.pending();
        }
        return plans.size();
    }
}
