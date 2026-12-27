package com.murmwick;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tracks live servlet bindings. A replica descriptor alone is not a login.
 * Only a verified browser ticket can restore an untimed SQL login.
 */
final class AccountLogin implements HttpSessionBindingListener, HttpSessionActivationListener, java.io.Serializable {
    private static final long serialVersionUID=1L;
    private final transient Object original=new Object();
    static final String BINDING="murmwick.account.login", MANAGED="murmwick.account.managed";
    private static final Map<String,AccountLogin> active=new ConcurrentHashMap<>();
    private static final Deque<Ended> history=new ArrayDeque<>();
    private record Ended(long user,String generation,String device,long started,long ended) {}

    final String id;
    final String nonce,generation,device;
    final long user,started;
    private transient volatile HttpSession session;
    transient volatile long renewCookieAfter;
    final boolean unlimited;

    AccountLogin(String nonce,long user,String generation,String agent){
        this(nonce,user,generation,agent,System.currentTimeMillis());
    }
    AccountLogin(String nonce,long user,String generation,String agent,long started){
        this.started=started;
        unlimited=TrustedLogin.untimed(nonce);
        id=unlimited?TrustedLogin.managementId(nonce):UUID.randomUUID().toString();
        this.nonce=nonce;
        this.user=user;
        this.generation=generation;
        String ua=Objects.toString(agent,"");
        String browser=ua.contains("Edg")?"Edge":ua.contains("Firefox/")||ua.contains("FxiOS/")?"Firefox":
            ua.contains("Chrome/")||ua.contains("CriOS/")?"Chrome":ua.contains("Safari/")?"Safari":"Web";
        String platform=ua.contains("iPhone")?"iPhone":ua.contains("iPad")?"iPad":ua.contains("Android")?"Android":
            ua.contains("Windows")?"Windows":ua.contains("Macintosh")?"macOS":ua.contains("Linux")?"Linux":"";
        device=platform.isEmpty()?browser:browser+" · "+platform;
    }

    public void sessionDidActivate(HttpSessionEvent event){
        if(original==null)event.getSession().setMaxInactiveInterval(AccountServlet.SESSION_SECONDS);
    }
    public void valueBound(HttpSessionBindingEvent event){
        if(original==null)return;
        session=event.getSession();
        AccountLogin previous=active.put(nonce,this);
        if(previous==null||previous==this||previous.session==session)return;
        // Two requests can arrive together with a valid ticket but no servlet
        // cookie. Keep both responses usable, even if they arrive out of order.
        if(!unlimited){previous.disconnect();return;}
        HttpSession earlier=previous.session;
        try{
            if(earlier!=null&&earlier.getAttribute(BINDING)==previous)
                earlier.setMaxInactiveInterval(AccountServlet.SESSION_SECONDS);
        }catch(IllegalStateException ended){/* Concurrent expiry. */}
    }
    public void valueUnbound(HttpSessionBindingEvent event){
        session=null;
        if(!active.remove(nonce,this))return;
        if(event!=null){
            try{
                Object replacement=event.getSession().getAttribute(BINDING);
                if(replacement instanceof AccountLogin other&&other!=this&&owns(other))return;
            }catch(IllegalStateException ended){/* Session invalidated. */}
        }
        synchronized(history){
            history.addFirst(new Ended(user,generation,device,started,System.currentTimeMillis()));
            while(history.size()>512)history.removeLast();
        }
    }
    void disconnect(){
        HttpSession target=session;
        try{if(target!=null&&target.getAttribute(BINDING)==this)target.invalidate();}
        catch(IllegalStateException alreadyEnded){/* Concurrent expiry. */}
    }
    static boolean bound(HttpSession s){
        if(!Boolean.TRUE.equals(s.getAttribute(MANAGED)))return true; // pre-upgrade, timed sessions only
        return s.getAttribute(BINDING) instanceof AccountLogin login && login.original!=null && login.session!=null
            && (login.unlimited||active.get(login.nonce)==login)
            && login.nonce.equals(s.getAttribute(AccountIdleSessions.ATTRIBUTE))
            && Objects.equals(s.getAttribute("murmwick.account.id"),login.user)
            && login.generation.equals(s.getAttribute("murmwick.account.generation"));
    }
    static AccountLogin current(HttpSession s){
        if(s!=null&&s.getAttribute(BINDING) instanceof AccountLogin login&&bound(s))return login;
        throw new StorageFailure(401,"SESSION_ENDED","登录会话已结束，请重新登录原账户。");
    }
    private boolean owns(AccountLogin other){
        return other.user==user&&generation.equals(other.generation);
    }
    static void disconnect(String key){
        AccountLogin login=active.get(key);
        if(login!=null)login.disconnect();
    }
    void disconnectOthers(String current){
        for(AccountLogin other:active.values())if(!current.equals(other.nonce)&&owns(other))other.disconnect();
    }
    AccountLogin other(String target){
        for(AccountLogin login:active.values())
            if(login!=this&&owns(login)&&login.id.equals(target))return login;
        return null;
    }
    // Dormant trusted browsers and bindings on the other node must remain
    // visible and revocable even without a local HttpSession.
    String otherNonce(Connection c,String target)throws SQLException {
        if(id.equals(target))return null;
        AccountLogin live=other(target);
        if(live!=null)return live.nonce;
        try(var q=c.prepareStatement("SELECT session_nonce FROM murmwick_account_idle_sessions "+
                "WHERE user_id=? AND user_generation=? AND revoked=0 AND session_nonce LIKE 'u1%'")){
            q.setLong(1,user);q.setString(2,generation);
            try(var r=q.executeQuery()){
                while(r.next()){
                    String key=r.getString(1);
                    if(!key.equals(nonce)&&TrustedLogin.managementId(key).equals(target))return key;
                }
            }
        }
        return null;
    }
    ObjectNode list(Connection c)throws SQLException {
        if(AccountIdleSessions.remaining(c,nonce,user,generation)<=0)
            throw new StorageFailure(401,"SESSION_ENDED","登录会话已结束，请重新登录原账户。");
        ObjectNode out=ModelGateway.JSON.createObjectNode().put("current",id).put("unlimited",unlimited);
        ArrayNode rows=out.putArray("sessions");
        long now=AccountIdleSessions.databaseNow(c);
        String sql="SELECT session_nonce,last_activity_millis FROM murmwick_account_idle_sessions "+
            "WHERE user_id=? AND user_generation=? AND revoked=0 ORDER BY last_activity_millis DESC";
        try(PreparedStatement q=c.prepareStatement(sql)){
            q.setLong(1,user);q.setString(2,generation);
            try(ResultSet r=q.executeQuery()){
                while(r.next()){
                    String key=r.getString(1);
                    AccountLogin login=active.get(key);
                    long last=r.getLong(2);
                    if(login==null&&TrustedLogin.untimed(key)){
                        rows.addObject().put("id",TrustedLogin.managementId(key)).put("lastActivity",last).put("unlimited",true);
                        continue;
                    }
                    if(login==null||!owns(login)||(!login.unlimited&&now-last>=AccountIdleSessions.IDLE_MILLIS))continue;
                    rows.addObject().put("id",login.id).put("device",login.device).put("started",login.started)
                        .put("lastActivity",last).put("unlimited",login.unlimited);
                }
            }
        }
        ArrayNode recent=out.putArray("recent");
        synchronized(history){
            for(Ended old:history)if(user==old.user&&generation.equals(old.generation)){
                recent.addObject().put("device",old.device).put("started",old.started).put("ended",old.ended);
                if(recent.size()==8)break;
            }
        }
        return out;
    }
}
