package com.studygram.app;

import android.system.Os;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** No paths cross the JS bridge. The only readable objects are completed downloads. */
@CapacitorPlugin(name="StudyFiles")
public class StudyFilesPlugin extends Plugin {
    @PluginMethod public void file(PluginCall call) {
        try {
            Store store = new Store(getContext().getFilesDir(),call.getString("owner"));
            store.storage=getContext().getSystemService(android.os.storage.StorageManager.class);
            JSONObject value=store.execute(call.getData());
            call.resolve(new JSObject(value.toString()));
        } catch(Exception e) {
            call.reject("Could not access offline files. Check free space and try again.");
        }
    }

    static final class Store {
        private final File folder;
        private android.os.storage.StorageManager storage;
        private long available() {
            if (android.os.Build.VERSION.SDK_INT >= 26 && storage != null) {
                try { return storage.getAllocatableBytes(storage.getUuidForPath(folder)); }
                catch (IOException | SecurityException ignored) { /* Fall through to the volume. */ }
            }
            return new android.os.StatFs(folder.getAbsolutePath()).getAvailableBytes();
        }
        private static final int CHUNK=262144, MAX_HEADER=65536;
        Store(File root,String owner) throws Exception {
            if(!UUID.fromString(owner).toString().equals(owner)) throw new IOException();
            folder=new File(new File(root,"downloads-v1"),owner);
            if(!folder.isDirectory() && !folder.mkdirs() && !folder.isDirectory()) throw new IOException();
        }
        private String key(String url) throws Exception {
            if(url.isEmpty() || url.length()>16384) throw new IOException();
            byte[] bytes=MessageDigest.getInstance("SHA-256").digest(url.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(bytes,Base64.NO_WRAP|Base64.URL_SAFE|Base64.NO_PADDING);
        }
        private JSONObject header(RandomAccessFile f,boolean complete) throws Exception {
            int n=f.readInt();
            if(n<1 || n>MAX_HEADER) throw new IOException();
            byte[] data=new byte[n]; f.readFully(data);
            JSONObject meta=new JSONObject(new String(data,StandardCharsets.UTF_8));
            if(complete && f.length()-f.getFilePointer()!=meta.getLong("size")) throw new IOException();
            return meta;
        }
        private void remove(File file) throws IOException {
            if(file.exists() && !file.delete()) throw new IOException();
        }
        JSONObject execute(JSONObject input) throws Exception {
            String op=input.getString("op");
            JSONObject result=new JSONObject();
            if(op.equals("list")) {
                JSONArray files=new JSONArray();
                File[] entries=folder.listFiles();
                if(entries==null) throw new IOException();
                for(File entry:entries) {
                    if(entry.getName().endsWith(".part") && System.currentTimeMillis()-entry.lastModified()>86400000L) {
                        remove(entry);
                    }
                    if(!entry.getName().endsWith(".file")) continue;
                    try(RandomAccessFile f=new RandomAccessFile(entry,"r")) {
                        files.put(header(f,true));
                    }
                }
                return result.put("files",files);
            }
            String url=input.getString("url"), id=key(url);
            File file=new File(folder,id+".file"), tmp=new File(folder,id+".part");
            switch(op) {
                case "remove":
                    remove(file);remove(tmp);break;
                case "abort":
                    remove(tmp);break;
                case "start": {
                    long size=input.getLong("size");
                    if(size<0 || size>5L*1024*1024*1024 || size>available()) throw new IOException();
                    byte[] bytes=new JSONObject().put("url",url).put("name",input.getString("name"))
                        .put("size",size).put("type",input.getString("type")).put("savedOffline",true)
                        .put("cachedAt",input.getLong("cachedAt")).toString().getBytes(StandardCharsets.UTF_8);
                    if(bytes.length>MAX_HEADER)throw new IOException();
                    try(RandomAccessFile f=new RandomAccessFile(tmp,"rw")) {
                        f.setLength(0);f.writeInt(bytes.length);f.write(bytes);
                    }
                    break;
                }
                case "append":
                    try(RandomAccessFile f=new RandomAccessFile(tmp,"rw")) {
                        long size=header(f,false).getLong("size"), used=f.length()-f.getFilePointer();
                        String data=input.getString("data");
                        if(data.length()>350000 || used!=input.getLong("offset")) throw new IOException();
                        byte[] bytes=Base64.decode(data,Base64.NO_WRAP);
                        if(bytes.length>CHUNK || used+bytes.length>size) throw new IOException();
                        f.seek(f.length());f.write(bytes);
                    }
                    break;
                case "finish":
                    try(RandomAccessFile f=new RandomAccessFile(tmp,"rw")) {
                        header(f,true); f.getFD().sync();
                    }
                    Os.rename(tmp.getAbsolutePath(),file.getAbsolutePath());
                    break;
                case "info":
                case "read":
                    if(!file.exists())return result;
                    try(RandomAccessFile f=new RandomAccessFile(file,"r")) {
                        JSONObject meta=header(f,true);
                        if(!meta.getString("url").equals(url))throw new IOException();
                        result.put("meta",meta);
                        if(op.equals("read")){
                            long offset=input.getLong("offset"), size=meta.getLong("size");
                            if(offset<0 || offset>=size)throw new IOException();
                            f.seek(f.getFilePointer()+offset);
                            byte[] data=new byte[(int)Math.min(size-offset,CHUNK)];f.readFully(data);
                            result.put("data",Base64.encodeToString(data,Base64.NO_WRAP));
                        }
                    }
                    break;
                default:throw new IOException();
            }
            return result;
        }
    }
}
