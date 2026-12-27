package com.murmwick;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.*;
import java.util.*;

/**
 * Only an explicit opt-in issues a persistent browser cookie. It contains no
 * password, provider keys or session ID. The current account credentials and
 * the revocable, committed SQL row must both validate before we can rebind it.
 */
final class TrustedLogin {
    static final String COOKIE="__Host-MurmwickLogin";
    // Browsers cap persistent cookie lifetimes. Roll this window forward on
    // verified use without changing the revocable login shared by open tabs.
    private static final int COOKIE_SECONDS=400*24*60*60;
    private static final String PURPOSE="murmwick/untimed-login/v1";
    private static final SecureRandom RANDOM=new SecureRandom();
    private TrustedLogin(){}

    // Regular logins use strictly validated UUIDs. This separate namespace
    // fits the same CHAR(36) key and can only be minted by the server.
    static boolean untimed(String key){return key!=null&&key.matches("u1[0-9a-f]{34}");}
    private static String key(byte[] token){
        // Lowercase hex also works with case-insensitive MySQL collations.
        return "u1"+HexFormat.of().formatHex(FileStorage.hash(token),0,17);
    }
    static String managementId(String key){return AtomicPayloads.id("untimed-management-v1",key);}
    private static byte[] vault(Properties p){
        byte[] key=Base64.getDecoder().decode(p.getProperty("vault.key",""));
        if(key.length!=32)throw StorageFailure.unavailable();
        return key;
    }
    private static Cookie cookie(String value){
        Cookie c=new Cookie(COOKIE,value);
        c.setHttpOnly(true);c.setSecure(true);c.setPath("/");c.setAttribute("SameSite","Lax");
        c.setMaxAge(value.isEmpty()?0:COOKIE_SECONDS);
        return c;
    }
    static void clear(HttpServletResponse res){res.addCookie(cookie(""));}
    record Issued(String key,Cookie cookie){}
    static Issued issue(Properties config,AccountLogin login,byte[] hash)throws Exception{
        var info=ModelGateway.JSON.createObjectNode().put("user",login.user).put("generation",login.generation)
            .put("credential",FileStorage.hash(hash)).put("started",login.started);
        byte[] iv=new byte[12];RANDOM.nextBytes(iv);
        byte[] ciphertext=AccountServlet.crypt(true,ModelGateway.JSON.writeValueAsBytes(info),vault(config),iv,PURPOSE);
        byte[] token=Arrays.copyOf(iv,iv.length+ciphertext.length);
        System.arraycopy(ciphertext,0,token,iv.length,ciphertext.length);
        return new Issued(key(token),cookie(Base64.getUrlEncoder().withoutPadding().encodeToString(token)));
    }

    record Ticket(String key,long user,String generation,byte[] credential,long started){}
    static Ticket decode(Properties config,String value){
        if(value==null||!value.matches("[A-Za-z0-9_-]{48,512}"))return null;
        try{
            byte[] token=Base64.getUrlDecoder().decode(value);
            byte[] clear=AccountServlet.crypt(false,Arrays.copyOfRange(token,12,token.length),vault(config),
                Arrays.copyOf(token,12),PURPOSE);
            JsonNode info=ModelGateway.JSON.readTree(clear);
            return new Ticket(key(token),info.get("user").longValue(),info.get("generation").textValue(),
                info.get("credential").binaryValue(),info.get("started").longValue());
        }catch(GeneralSecurityException|IllegalArgumentException|IOException invalid){return null;}
    }
    record Identity(String email,byte[] hash){}
    static Identity verify(Connection c,Ticket ticket)throws SQLException{
        try(var q=c.prepareStatement("SELECT u.email,u.password_hash FROM users u JOIN murmwick_account_idle_sessions s "+
                "ON s.user_id=u.id AND s.user_generation=u.generation "+
                "WHERE s.session_nonce=? AND s.revoked=0 AND u.id=? AND u.generation=? AND u.active=1")){
            q.setString(1,ticket.key);q.setLong(2,ticket.user);q.setString(3,ticket.generation);
            try(var r=q.executeQuery()){
                if(!r.next())return null;
                byte[] hash=r.getBytes(2);
                if(!MessageDigest.isEqual(ticket.credential,FileStorage.hash(hash)))return null;
                return new Identity(r.getString(1),hash);
            }
        }
    }
    private static boolean needsBinding(HttpSession s,Ticket ticket){
        if(s==null||s.getAttribute("murmwick.account.id")==null)return true;
        // A delayed response or a different account in another tab must never
        // replace the session that is currently using this browser.
        return !AccountLogin.bound(s)&&Objects.equals(s.getAttribute("murmwick.account.id"),ticket.user)
            &&ticket.generation.equals(s.getAttribute("murmwick.account.generation"));
    }
    static void bind(HttpServletRequest req,Ticket ticket,Identity identity){
        HttpSession session=req.getSession(true);
        synchronized(session){
            if(!needsBinding(session,ticket))return;
            req.changeSessionId();
            var login=new AccountLogin(ticket.key,ticket.user,ticket.generation,req.getHeader("User-Agent"),ticket.started);
            session.setAttribute(AccountLogin.MANAGED,true);
            session.setAttribute(AccountIdleSessions.ATTRIBUTE,ticket.key);
            session.setAttribute("murmwick.account.generation",ticket.generation);
            session.setAttribute("murmwick.account.email",identity.email);
            session.setAttribute("murmwick.account.hash",identity.hash);
            session.setAttribute(AccountLogin.BINDING,login);
            session.setMaxInactiveInterval(-1);
            session.setAttribute("murmwick.account.id",ticket.user);
        }
    }
    private static String presented(HttpServletRequest req){
        Cookie[] cookies=req.getCookies();
        if(cookies==null)return null;
        String value=null;
        for(Cookie c:cookies)if(COOKIE.equals(c.getName())){
            if(value!=null)return null;
            value=c.getValue();
        }
        return value;
    }
    // Call only after account and SQL session admission. This also upgrades
    // existing session cookies. A servlet session alone cannot mint a ticket.
    static void renew(Properties config,HttpServletRequest req,HttpServletResponse res,HttpSession s){
        long now=System.currentTimeMillis();
        if(!(s.getAttribute(AccountLogin.BINDING) instanceof AccountLogin login)
                ||!login.unlimited||now<login.renewCookieAfter||!AccountLogin.bound(s))return;
        String value=presented(req);
        Ticket ticket=decode(config,value);
        if(ticket==null||!login.nonce.equals(ticket.key)||login.user!=ticket.user
                ||!login.generation.equals(ticket.generation)
                ||!(s.getAttribute("murmwick.account.hash") instanceof byte[] hash)
                ||!MessageDigest.isEqual(ticket.credential,FileStorage.hash(hash)))return;
        res.addCookie(cookie(value));
        AtomicHttp.afterCommit(req,()->login.renewCookieAfter=now+86_400_000L);
    }
    // Enter only through an admitted same-site account/API request. A live
    // session uses the normal admission checks without any extra SQL reads.
    static void resume(HttpServletRequest req)throws Exception{
        HttpSession s=req.getSession(false);
        if(s!=null&&s.getAttribute("murmwick.account.id")!=null&&AccountLogin.bound(s))return;
        String value=presented(req);
        if(value==null)return;
        FileStorage service=FileStorage.get();
        if(service.atomic==null||!AccountServlet.idleEnabled(service.config))return;
        Ticket ticket=decode(service.config,value);
        if(ticket==null||!needsBinding(s,ticket))return;
        service.ensureReady();
        Identity identity=service.atomic.database.run(UUID.randomUUID().toString(),c->{
            service.atomic.transientCapacity(c,AccountIdleSessions.LOGIN_PHYSICAL_BOUND);
            if(AccountIdleSessions.remaining(c,ticket.key,ticket.user,ticket.generation)!=Long.MAX_VALUE)return null;
            return verify(c,ticket);
        });
        if(identity!=null)bind(req,ticket,identity);
    }
}
