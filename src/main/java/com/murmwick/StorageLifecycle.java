package com.murmwick;

import jakarta.servlet.ServletContextEvent;
import jakarta.servlet.ServletContextListener;
import jakarta.servlet.ServletContext;
import jakarta.servlet.ServletRequestEvent;
import jakarta.servlet.ServletRequestListener;
import java.sql.DriverManager;
import java.sql.SQLException;
import com.mysql.cj.jdbc.AbandonedConnectionCleanupThread;
import jakarta.servlet.annotation.WebListener;
import java.util.concurrent.*;

@WebListener
public final class StorageLifecycle implements ServletContextListener, ServletRequestListener {
    interface Initializer { FileStorage create()throws Exception; }
    private final Initializer initializer;
    private final Object lock=new Object();
    private ScheduledExecutorService retries;
    private boolean closing,initializing,reportedFailure;

    public StorageLifecycle(){this(()->{
        var config=AccountServlet.config();
        return "true".equals(config.getProperty("storage.coordinator"))?new FileStorage(config):null;
    });}
    StorageLifecycle(Initializer initializer){this.initializer=initializer;}

    public void contextInitialized(ServletContextEvent event) {
        synchronized(lock){
            if(closing||retries!=null)return;
            retries=Executors.newSingleThreadScheduledExecutor(work->{Thread thread=new Thread(work,"murmwick-storage-initialization");thread.setDaemon(true);return thread;});
            retries.scheduleWithFixedDelay(()->attempt(event.getServletContext()),0,5,TimeUnit.SECONDS);
        }
    }

    // Do not log JDBC messages, queries, URLs or configuration. Distinguish
    // startup retries by exception category, SQL state and application frame.
    static String startupReason(Throwable error){
        var reason=new StringBuilder();
        for(int i=0;error!=null&&i<5;i++,error=error.getCause()){
            if(i>0)reason.append(" > ");
            reason.append(error.getClass().getSimpleName());
            if(error instanceof java.sql.SQLException sql){
                String state=sql.getSQLState();
                if(state!=null&&state.matches("[0-9A-Z]{5}"))reason.append(" state=").append(state);
                reason.append(" errno=").append(sql.getErrorCode());
            }
            for(var frame:error.getStackTrace()){
                if(!frame.getClassName().startsWith("com.murmwick."))continue;
                reason.append(" at ").append(frame.getClassName().substring("com.murmwick.".length()))
                      .append('.').append(frame.getMethodName()).append('(').append(frame.getLineNumber()).append(')');
                break;
            }
        }
        return reason.toString();
    }

    void attempt(ServletContext context){
        synchronized(lock){if(closing||initializing||FileStorage.active!=null)return;initializing=true;}
        FileStorage candidate=null;
        try{
            candidate=initializer.create();
            synchronized(lock){
                if(!closing&&FileStorage.active==null&&candidate!=null){FileStorage.active=candidate;candidate=null;reportedFailure=false;}
            }
        }catch(Exception failure){
            synchronized(lock){
                int poolState=SingleDatabaseConnections.closePoolAfterFailure(!closing);
                if (!closing) {
                    try {
                        if (SingleDatabase.mobileCompute(AccountServlet.config())) {
                            OperationalDiagnostics.mobileFailure("storage-initialization", failure);
                        }
                    } catch (java.io.IOException ignored) { }
                }
                if(!closing&&!reportedFailure){context.log((poolState==2?"Murmwick storage remains unavailable: pool shutdown is unconfirmed; restart required. ":"Murmwick storage remains unavailable: initialization will retry. ")+startupReason(failure));reportedFailure=true;}
            }
        }finally{
            // A constructor finishing after shutdown must never publish a coordinator.
            if(candidate!=null)try{candidate.close();}catch(Exception failure){context.log("Murmwick storage requires recovery before reopening.");}
            synchronized(lock){initializing=false;}
        }
    }

    @Override public void requestDestroyed(ServletRequestEvent event) {
        // The response guard has consumed any commit proof. Container worker
        // threads outlive this request and can serve a different application.
        AtomicDatabase.clearConfirmation();
    }

    private static void releaseDriver(ServletContext context) {
        ClassLoader owner=StorageLifecycle.class.getClassLoader();
        if(context.getClassLoader()!=owner)return;
        DriverManager.drivers().filter(driver->driver.getClass().getClassLoader()==owner
                &&driver.getClass().getName().equals("com.mysql.cj.jdbc.Driver")).forEach(driver->{
            if(AbandonedConnectionCleanupThread.class.getClassLoader()==owner)
                AbandonedConnectionCleanupThread.checkedShutdown();
            try{DriverManager.deregisterDriver(driver);}
            catch(SQLException failure){context.log("Murmwick could not unregister its JDBC driver.");}
        });
    }

    public void contextDestroyed(ServletContextEvent event) {
        FileStorage service;ScheduledExecutorService executor;
        synchronized(lock){closing=true;executor=retries;if(executor!=null)executor.shutdownNow();service=FileStorage.active;FileStorage.active=null;}
        SingleDatabaseConnections.fenceForShutdown();
        if(service==null){int state=SingleDatabaseConnections.terminateForShutdown();if(state==2)event.getServletContext().log("Murmwick pool shutdown is unconfirmed; restart required.");}
        if(executor!=null)try{executor.awaitTermination(20,TimeUnit.SECONDS);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
        if(service!=null)try{service.close();}catch(Exception failure){event.getServletContext().log("Murmwick storage requires recovery before reopening.");}
        releaseDriver(event.getServletContext());
    }
}
