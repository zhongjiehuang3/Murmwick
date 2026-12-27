package com.murmwick;

import com.fasterxml.jackson.databind.node.ArrayNode;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AttachmentTransferTest {
    private static ArrayNode plan(long size, byte[] hash) {
        var list = ModelGateway.JSON.createArrayNode();
        list.addObject().put("name", "project.dmg").put("mime", "application/octet-stream")
                .put("size", size).put("sha256", Base64.getEncoder().encodeToString(hash));
        return list;
    }
    private static String op() { return UUID.randomUUID().toString(); }

    @Test
    void maximumAndPartialCancellation() throws Exception {
        try (var f = new AtomicTransactionsTest.Fixture()) {
            assertThrows(StorageFailure.class, () -> f.files.reserve(1, op(), plan(500_000_001, new byte[32]), 1));
            String operation = op();
            f.files.reserve(1, operation, plan(500_000_000, new byte[32]), 1);
            assertEquals(500_000_000, f.count("SELECT reserved_bytes FROM file_storage_users"));
            f.files.uploadSegment(f.ingress(), 1, operation, 0, new byte[ChunkedPayloadStore.CHUNK_BYTES]);
            assertThrows(StorageFailure.class, () -> f.files.uploadSegment(f.ingress(), 1, operation, 239, new byte[1]));
            assertThrows(StorageFailure.class, () -> f.files.uploadSegment(f.ingress(), 1, operation, -1, null));
            assertEquals("CANCELLED", f.files.cancel(1, operation).path("state").asText());
            assertEquals(0, f.count("SELECT reserved_bytes FROM file_storage_users"));
            assertEquals(0, f.count("SELECT COUNT(*) FROM murmwick_payload_chunks"));
            assertEquals(0, f.count("SELECT COUNT(*) FROM library_files"));
        }
    }

    @Test
    void reserveRetryVerifyPublishDownloadTrashAndPurge() throws Exception {
        try (var f = new AtomicTransactionsTest.Fixture()) {
            String operation = op();
            int chunk = ChunkedPayloadStore.CHUNK_BYTES;
            byte[] bytes = new byte[chunk * 2 + 137];
            new Random(20).nextBytes(bytes);
            var reserve = f.files.reserve(1, operation, plan(bytes.length, FileStorage.hash(bytes)), 1);
            String file = reserve.path("id").asText();
            var request = f.ingress();
            assertThrows(StorageFailure.class, () -> f.files.uploadSegment(request, 1, operation, 0, new byte[1]));
            for (int n : new int[]{0,0,1,2}) {
                byte[] data = Arrays.copyOfRange(bytes,n*chunk,Math.min(bytes.length,(n+1)*chunk));
                var result=f.files.uploadSegment(request,1,operation,n,data);
                assertEquals("RESERVED",result.path("state").asText());
                assertEquals(n,result.path("index").asInt());
            }
            assertThrows(StorageFailure.class, () -> f.files.uploadSegment(request,1,operation,0,new byte[chunk]));
            assertThrows(StorageFailure.class, () -> f.files.readSegment(1,file,0));
            for(int i=0;i<2;i++){
                var committed=f.files.uploadSegment(request,1,operation,-1,null);
                assertEquals("COMMITTED",committed.path("state").asText());
                assertEquals(file,committed.path("id").asText());
            }
            assertEquals(bytes.length,f.count("SELECT used_bytes FROM file_storage_users"));
            assertEquals(0,f.count("SELECT reserved_bytes FROM file_storage_users"));
            assertEquals(3,f.count("SELECT COUNT(*) FROM murmwick_payload_chunks"));
            for(int i=0;i<3;i++){
                var result=f.files.readSegment(1,file,i);
                assertArrayEquals(Arrays.copyOfRange(bytes,i*chunk,Math.min(bytes.length,(i+1)*chunk)),
                        Base64.getDecoder().decode(result.path("data").asText()));
            }
            f.files.trash(1,op(),file,false);
            assertThrows(StorageFailure.class, () -> f.files.readSegment(1,file,0));
            f.files.delete(1,op(),file);
            assertEquals(0,f.count("SELECT used_bytes FROM file_storage_users"));
            assertEquals(0,f.count("SELECT COUNT(*) FROM murmwick_payload_chunks"));
        }
    }
}
