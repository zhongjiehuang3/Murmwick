package com.murmwick;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Both public entrances use the same Tomcat for account requests. Bind the idle
 * exemption to a live servlet session on that host, never to a browser flag.
 * The SQL row remains mandatory for every login, including exempt ones.
 * Tomcat requires serializable attributes for a distributable app. Replicas
 * carry a descriptor only. A restored cookie cannot recreate a live binding.
 */
final class AccountLogin implements HttpSessionBindingListener, HttpSessionActivationListener, java.io.Serializable {
    private static final long serialVersionUID=1L;
    private final transient Object original=new Object();
    static final String BINDING="murmwick.account.login", MANAGED="murmwick.account.managed";
    private static final Map<String,AccountLogin> active=new ConcurrentHashMap<>();
    private static final Deque<Ended> history=new ArrayDeque<>();
    private record Ended(long user,String generation,String device,long started,long ended) {}

    final String id=UUID.randomUUID().toString();
    final String nonce,generation,device;
    final long user,started=System.currentTimeMillis();
    private transient volatile HttpSession session;
    private transient volatile boolean unlimited;

    AccountLogin(String nonce,long user,String generation,String agent){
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
        if(previous!=null&&previous!=this)previous.disconnect();
    }
    public void valueUnbound(HttpSessionBindingEvent event){
        session=null;
        if(active.remove(nonce,this))synchronized(history){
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
        return s.getAttribute(BINDING) instanceof AccountLogin login && active.get(login.nonce)==login
            && login.nonce.equals(s.getAttribute(AccountIdleSessions.ATTRIBUTE))
            && Objects.equals(s.getAttribute("murmwick.account.id"),login.user)
            && login.generation.equals(s.getAttribute("murmwick.account.generation"));
    }
    static AccountLogin current(HttpSession s){
        if(s!=null&&s.getAttribute(BINDING) instanceof AccountLogin login&&bound(s))return login;
        throw new StorageFailure(401,"SESSION_ENDED","登录会话已结束，请重新登录原账户。");
    }
    static boolean unlimited(String nonce,long user,String generation){
        AccountLogin login=active.get(nonce);
        return login!=null&&login.user==user&&login.generation.equals(generation)&&login.unlimited;
    }
    static List<String> exemptions(){
        return active.values().stream().filter(login->login.unlimited).map(login->login.nonce).toList();
    }
    private boolean owns(AccountLogin other){
        return other.user==user&&generation.equals(other.generation);
    }
    void setUnlimited(boolean enabled){
        HttpSession target=session;
        if(active.get(nonce)!=this||target==null||target.getAttribute(BINDING)!=this)return;
        target.setMaxInactiveInterval(enabled?-1:AccountServlet.SESSION_SECONDS);
        unlimited=enabled;
    }
    void checkLimit(){
        // Keep room for an ordinary sign-in even when old browsers lose their cookies.
        if(!unlimited&&active.values().stream().filter(this::owns).filter(l->l.unlimited).count()>=16)
            throw new StorageFailure(409,"SESSION_LIMIT","请先退出一个不限时登录。");
    }
    void disconnectOthers(){
        for(AccountLogin other:active.values())if(other!=this&&owns(other))other.disconnect();
    }
    AccountLogin other(String target){
        for(AccountLogin login:active.values())
            if(login!=this&&owns(login)&&login.id.equals(target))return login;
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
                    AccountLogin login=active.get(r.getString(1));
                    long last=r.getLong(2);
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
