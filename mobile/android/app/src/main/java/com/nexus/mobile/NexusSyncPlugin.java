package com.nexus.mobile;

import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.*;

/** Fixed-scope TCP transport for encrypted NEXUS frames inside a Tailscale network. */
@CapacitorPlugin(name="NexusSync")
public class NexusSyncPlugin extends Plugin {
    private static final int LIMIT=512000;
    private final ConcurrentHashMap<String,Socket> sockets=new ConcurrentHashMap<>();
    private final ExecutorService readers=Executors.newCachedThreadPool();
    private final ExecutorService writers=Executors.newSingleThreadExecutor();
    private volatile boolean destroyed=false;
    private byte[] address(String host) throws Exception {
        String[] parts=host.split("\\.",-1);
        if(parts.length!=4)throw new IOException("请使用 Tailscale IPv4 地址");
        byte[] bytes=new byte[4];
        for(int i=0;i<4;i++){
            if(!parts[i].matches("0|[1-9][0-9]{0,2}"))throw new IOException("地址无效");
            int number=Integer.parseInt(parts[i]);
            if(number>255)throw new IOException("地址无效");
            bytes[i]=(byte)number;
        }
        if((bytes[0]&255)!=100 || (bytes[1]&255)<64 || (bytes[1]&255)>127)throw new IOException("只允许连接 Tailscale 地址");
        return bytes;
    }
    private void event(String id,String state,String line){
        if(destroyed)return;
        JSObject value=new JSObject();value.put("id",id);value.put("state",state);
        if(line!=null)value.put("line",line);
        notifyListeners("socket",value);
    }
    private void closeSocket(String id,Socket socket){
        if(!sockets.remove(id,socket))return;
        try{socket.close();}catch(Exception ignored){}
        event(id,"closed",null);
    }
    @PluginMethod public void connect(PluginCall call){
        String id=call.getString("id",""),host=call.getString("host","");
        int port=call.getInt("port",42831);
        final byte[] bytes;
        try{UUID.fromString(id);bytes=address(host);if(port<1024 || port>65535)throw new IOException("端口无效");}
        catch(Exception error){call.reject("Tailscale 地址或端口无效");return;}
        synchronized(sockets){
            if(destroyed || sockets.size()>=20 || sockets.containsKey(id)){call.reject("连接数量超限");return;}
            sockets.put(id,new Socket());
        }
        readers.execute(()->{
            Socket socket=sockets.get(id);
            if(socket==null){call.reject("连接已取消");return;}
            boolean connected=false;
            try{
                socket.connect(new InetSocketAddress(InetAddress.getByAddress(bytes),port),12000);
                socket.setTcpNoDelay(true);socket.setKeepAlive(true);socket.setSoTimeout(60000);
                connected=true;call.resolve();
                InputStream stream=socket.getInputStream();
                ByteArrayOutputStream frame=new ByteArrayOutputStream();
                byte[] buffer=new byte[8192];int count;
                while(!socket.isClosed() && (count=stream.read(buffer))!=-1){
                    for(int i=0;i<count;i++){
                        if(buffer[i]==10){
                            String line=frame.toString(StandardCharsets.UTF_8.name());frame.reset();
                            if(line.equals("{\"ping\":true}")){
                                writers.execute(()->{try{synchronized(socket){socket.getOutputStream().write("{\"pong\":true}\n".getBytes(StandardCharsets.UTF_8));socket.getOutputStream().flush();}}catch(Exception ignored){closeSocket(id,socket);}});
                            }else event(id,"data",line);
                        }else{
                            if(frame.size()>=LIMIT)throw new IOException("同步消息过大");
                            frame.write(buffer[i]);
                        }
                    }
                }
            }catch(Exception error){if(!connected)call.reject("无法连接电脑，请确认两端 Tailscale 和 NEXUS 同步已开启");else event(id,"error",null);}
            finally{closeSocket(id,socket);}
        });
    }
    @PluginMethod public void send(PluginCall call){
        String id=call.getString("id",""),line=call.getString("line","");
        byte[] bytes=(line+"\n").getBytes(StandardCharsets.UTF_8);
        Socket socket=sockets.get(id);
        if(socket==null || bytes.length>LIMIT+1 || line.contains("\n") || line.contains("\r")){call.reject("连接或消息无效");return;}
        writers.execute(()->{try{synchronized(socket){socket.getOutputStream().write(bytes);socket.getOutputStream().flush();}call.resolve();}catch(Exception error){closeSocket(id,socket);call.reject("同步发送失败");}});
    }
    @PluginMethod public void close(PluginCall call){
        String id=call.getString("id","");Socket socket=sockets.get(id);
        if(socket!=null)closeSocket(id,socket);call.resolve();
    }
    @PluginMethod public void reset(PluginCall call){
        for(String id:sockets.keySet()){Socket socket=sockets.get(id);if(socket!=null)closeSocket(id,socket);}
        call.resolve();
    }
    @Override protected void handleOnDestroy(){destroyed=true;for(String id:sockets.keySet()){Socket socket=sockets.get(id);if(socket!=null)closeSocket(id,socket);}readers.shutdownNow();writers.shutdownNow();}
}
