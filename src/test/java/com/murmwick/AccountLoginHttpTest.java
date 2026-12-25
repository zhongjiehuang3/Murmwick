package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AccountLoginHttpTest {
    private record Browser(HttpSession session,AccountLogin login) implements AutoCloseable {
        public void close(){login.valueUnbound(null);}
    }

    private Browser browser(AtomicTransactionsTest.Fixture f)throws Exception{
        String nonce=UUID.randomUUID().toString();
        try(Connection c=f.connection()){
            c.setAutoCommit(false);
            AccountIdleSessions.createOrRecover(c,nonce,1,f.generation,true);
            c.commit();
        }
        AccountLogin login=new AccountLogin(nonce,1,f.generation,"Mozilla Android Chrome/123");
        var session=mock(HttpSession.class);
        var attrs=Map.of("murmwick.account.id",1L,"murmwick.account.email","user@example.test",
            "murmwick.account.generation",f.generation,"murmwick.account.hash",f.accountHash,
            AccountIdleSessions.ATTRIBUTE,nonce,AccountLogin.BINDING,login,AccountLogin.MANAGED,true);
        when(session.getAttribute(anyString())).thenAnswer(i->attrs.get(i.getArgument(0)));
        doAnswer(i->{login.valueUnbound(null);return null;}).when(session).invalidate();
        login.valueBound(new HttpSessionBindingEvent(session,AccountLogin.BINDING));
        return new Browser(session,login);
    }

    private JsonNode request(AtomicTransactionsTest.Fixture f,Browser browser,String action,String target,int expected)throws Exception{
        var req=mock(HttpServletRequest.class);
        boolean get=action.equals("sessions")||action.equals("sessionStatus");
        when(req.getMethod()).thenReturn(get?"GET":"POST");
        when(req.getServletPath()).thenReturn("/api/account");
        when(req.getSession(anyBoolean())).thenReturn(browser.session);
        if(get)when(req.getParameter(action)).thenReturn("1");
        else{
            when(req.getHeader("Origin")).thenReturn("https://murmwick.zhongjiehuang.com");
            when(req.getHeader("X-Murmwick-Client")).thenReturn("web");
            when(req.getContentType()).thenReturn("application/json");
            var body=ModelGateway.JSON.createObjectNode().put("action",action)
                .put("expectedEmail","user@example.test").put("current",browser.login.id);
            if(action.equals("sessionTimeout"))body.put("unlimited",Boolean.parseBoolean(target));
            else body.put("id",target);
            var input=new ByteArrayInputStream(body.toString().getBytes(StandardCharsets.UTF_8));
            when(req.getInputStream()).thenReturn(new ServletInputStream(){
                public int read(){return input.read();}
                public boolean isFinished(){return input.available()==0;}
                public boolean isReady(){return true;}
                public void setReadListener(ReadListener listener){}
            });
        }
        var out=new AtomicTransactionsTest.Capture();
        var servlet=new AccountServlet();
        AtomicHttp.run(req,out.response,(a,b)->{
            if(get)servlet.doGet((HttpServletRequest)a,(HttpServletResponse)b);
            else servlet.doPost((HttpServletRequest)a,(HttpServletResponse)b);
        },f.db,f.p,()->{},(c,n)->{});
        assertEquals(expected,out.status.get(),out.bytes::toString);
        return ModelGateway.JSON.readTree(out.bytes.toByteArray());
    }

    @Test
    void settingsArePerLoginAndRemoteLogoutIsConfirmedBeforeInvalidatingTheBrowser()throws Exception{
        Path file=Files.createTempFile("murmwick-session-test-",".properties");
        String previous=System.getProperty("murmwick.account.config");
        try(var f=new AtomicTransactionsTest.Fixture()){
            f.p.setProperty("account.idle.enabled","true");
            try(OutputStream out=Files.newOutputStream(file)){f.p.store(out,"fixture");}
            System.setProperty("murmwick.account.config",file.toString());
            try(Connection c=f.connection();Statement q=c.createStatement()){
                q.execute("CREATE TABLE murmwick_account_idle_gate(id TINYINT PRIMARY KEY,last_clock_millis BIGINT NOT NULL)");
                q.execute("INSERT INTO murmwick_account_idle_gate VALUES(1,0)");
                q.execute("CREATE TABLE murmwick_account_idle_sessions(session_nonce CHAR(36) PRIMARY KEY,user_id BIGINT NOT NULL,user_generation CHAR(36) NOT NULL,last_activity_millis BIGINT NOT NULL,revoked TINYINT NOT NULL)");
            }
            try(var a=browser(f);var b=browser(f)){
                var initial=request(f,a,"sessions","",200);
                assertEquals(2,initial.get("sessions").size());
                assertFalse(initial.get("unlimited").asBoolean());
                assertFalse(initial.has("keys"));
                assertFalse(initial.toString().contains(b.login.nonce));
                request(f,b,"sessionTimeout","true",200);
                verify(b.session).setMaxInactiveInterval(-1);
                assertTrue(request(f,b,"sessionStatus","",200).get("unlimited").asBoolean());
                assertFalse(request(f,a,"sessionStatus","",200).get("unlimited").asBoolean());
                request(f,b,"sessionTimeout","false",200);
                verify(b.session).setMaxInactiveInterval(600);
                request(f,a,"revokeSession",a.login.id,404);
                request(f,a,"revokeSession",b.login.id,200);
                verify(b.session).invalidate();
                assertFalse(request(f,b,"sessionStatus","",200).path("signedIn").asBoolean());
                var end=request(f,a,"sessions","",200);
                assertEquals(1,end.get("sessions").size());
                assertEquals(1,end.get("recent").size());
            }
        }finally{
            if(previous==null)System.clearProperty("murmwick.account.config");
            else System.setProperty("murmwick.account.config",previous);
            Files.deleteIfExists(file);
        }
    }
}
