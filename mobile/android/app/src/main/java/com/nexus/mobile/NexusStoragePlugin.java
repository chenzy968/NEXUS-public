package com.nexus.mobile;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name="NexusStorage")
public class NexusStoragePlugin extends Plugin {
    private Store helper;
    private static final Set<String> KINDS=new java.util.HashSet<>(java.util.Arrays.asList("event","note","memory","timetable"));
    private static final Set<String> META=new java.util.HashSet<>(java.util.Arrays.asList("deviceId","ai","chat","accent","welcome","chatArchiveVersion"));
    private static final java.util.regex.Pattern CHAT_KEY = java.util.regex.Pattern.compile("chat:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}");
    private static final java.util.regex.Pattern CHAT_TURN_KEY = java.util.regex.Pattern.compile("chat-turn:[1-9][0-9]{0,15}");
    private static final Set<String> SECRETS=new java.util.HashSet<>(java.util.Arrays.asList("ai-key","peer-settings"));
    private static final String KEY_ALIAS="nexus-mobile-storage-v1";
    @Override public void load(){helper=new Store(getContext());}
    private static class Store extends SQLiteOpenHelper {
        Store(Context context){super(context,"nexus.db",null,1);}
        @Override public void onCreate(SQLiteDatabase db){db.execSQL("CREATE TABLE records (id TEXT PRIMARY KEY, json TEXT NOT NULL)");db.execSQL("CREATE TABLE conflicts (id TEXT PRIMARY KEY, json TEXT NOT NULL)");db.execSQL("CREATE TABLE meta (id TEXT PRIMARY KEY, json TEXT NOT NULL)");db.execSQL("CREATE TABLE images (id TEXT PRIMARY KEY, data TEXT NOT NULL)");}
        @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion){throw new IllegalStateException("Unsupported database migration");}
    }
    private JSArray rows(SQLiteDatabase db,String table)throws Exception{JSArray array=new JSArray();try(Cursor cursor=db.rawQuery("SELECT json FROM "+table,null)){while(cursor.moveToNext()){if(array.length()>=10000)throw new Exception("本地记录过多");array.put(new JSONObject(cursor.getString(0)));}}return array;}
    @PluginMethod public void load(PluginCall call){getBridge().execute(()->{try{SQLiteDatabase db=helper.getReadableDatabase();JSObject result=new JSObject(),meta=new JSObject();try(Cursor cursor=db.rawQuery("SELECT id,json FROM meta",null)){while(cursor.moveToNext())meta.put(cursor.getString(0),new JSONObject(cursor.getString(1)).get("value"));}result.put("records",rows(db,"records"));result.put("conflicts",rows(db,"conflicts"));result.put("meta",meta);call.resolve(result);}catch(Exception e){call.reject("本地数据库无法读取，原数据已保留。",e);}});}
    private void put(SQLiteDatabase db,String table,String id,String json,int maximum)throws Exception{if(json.getBytes(StandardCharsets.UTF_8).length>maximum)throw new Exception("单条本地数据过大");ContentValues value=new ContentValues();value.put("id",id);value.put("json",json);if(db.insertWithOnConflict(table,null,value,SQLiteDatabase.CONFLICT_REPLACE)<0)throw new Exception("数据库写入失败");}
    @PluginMethod public void write(PluginCall call) {
        getBridge().execute(() -> {
            SQLiteDatabase db = null;
            boolean transaction = false;
            Exception failure = null;
            try {
                db = helper.getWritableDatabase();
                db.beginTransaction();
                transaction = true;
                JSArray records = call.getArray("records");
                if (records != null) {
                    if (records.length() > 10000) throw new Exception("记录过多");
                    for (int i = 0; i < records.length(); i++) {
                        JSONObject record = records.getJSONObject(i);
                        String kind = record.getString("kind"), id = record.getString("id");
                        if (!KINDS.contains(kind) || !id.matches("[a-zA-Z0-9:_-]{1,240}")) throw new Exception("记录无效");
                        put(db, "records", kind + ":" + id, record.toString(), 1200000);
                    }
                }
                JSArray conflicts = call.getArray("conflicts");
                if (conflicts != null) {
                    if (conflicts.length() > 100) throw new Exception("冲突过多");
                    db.delete("conflicts", null, null);
                    for (int i = 0; i < conflicts.length(); i++) put(db, "conflicts", String.valueOf(i), conflicts.getJSONObject(i).toString(), 1900000);
                }
                JSObject meta = call.getObject("meta");
                if (meta != null && meta.names() != null) {
                    JSONArray names = meta.names();
                    for (int i = 0; i < names.length(); i++) {
                        String key = names.getString(i);
                        if (!META.contains(key) && !CHAT_KEY.matcher(key).matches() && !CHAT_TURN_KEY.matcher(key).matches()) throw new Exception("未知配置");
                        Object value = meta.get(key);
                        if ("welcome".equals(key) && !"pending".equals(value) && !"done".equals(value)) {
                            throw new Exception("欢迎页状态无效");
                        }
                        put(db, "meta", key, new JSONObject().put("value", value).toString(), 1200000);
                    }
                }
                try (Cursor cursor = db.rawQuery("SELECT COUNT(*),SUM(length(CAST(json AS BLOB))) FROM records", null)) {
                    if (cursor.moveToFirst() && (cursor.getInt(0) > 10000 || cursor.getLong(1) > 30000000)) throw new Exception("同步数据超过当前版本容量");
                }
                db.setTransactionSuccessful();
            } catch (Exception error) {
                failure = error;
            } finally {
                if (transaction) try { db.endTransaction(); } catch (Exception error) { failure = error; }
            }
            if (failure == null) call.resolve();
            else call.reject("数据未保存：" + failure.getMessage(), failure);
        });
    }
    private SecretKey key()throws Exception{KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);if(store.containsAlias(KEY_ALIAS))return (SecretKey)store.getKey(KEY_ALIAS,null);KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());return generator.generateKey();}
    @PluginMethod public void getSecret(PluginCall call){try{String name=call.getString("key","");if(!SECRETS.contains(name))throw new Exception("未知密钥类型");String encrypted=getContext().getSharedPreferences("nexus-secrets",Context.MODE_PRIVATE).getString(name,null);JSObject result=new JSObject();if(encrypted==null)result.put("value",JSONObject.NULL);else{String[] parts=encrypted.split("\\.");Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));result.put("value",new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8));}call.resolve(result);}catch(Exception e){call.reject("安全存储无法解密，请重新配置。",e);}}
    @PluginMethod public void setSecret(PluginCall call){try{String name=call.getString("key","");if(!SECRETS.contains(name))throw new Exception("未知密钥类型");String value=call.getString("value");var editor=getContext().getSharedPreferences("nexus-secrets",Context.MODE_PRIVATE).edit();if(value==null)editor.remove(name);else{if(value.length()>100000)throw new Exception("配置过大");Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));String encrypted=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);editor.putString(name,encrypted);}if(!editor.commit())throw new Exception("安全存储写入失败");call.resolve();}catch(Exception e){call.reject("密钥未保存。",e);}}
    private File imageFile(String id)throws Exception{java.util.UUID.fromString(id);File folder=new File(getContext().getFilesDir(),"nexus-images");if(!folder.exists()&&!folder.mkdirs())throw new Exception("图片目录不可用");return new File(folder,id+".data");}
    @PluginMethod public void putImage(PluginCall call){getBridge().execute(()->{try{String id=call.getString("id",""),data=call.getString("dataUrl","");if(data.length()>6000000||!data.matches("^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$"))throw new Exception("图片无效");File destination=imageFile(id),temporary=new File(destination.getParentFile(),id+".tmp");Files.write(temporary.toPath(),data.getBytes(StandardCharsets.US_ASCII));Files.move(temporary.toPath(),destination.toPath(),StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);call.resolve();}catch(Exception e){call.reject("图片未保存。",e);}});}
    @PluginMethod public void getImage(PluginCall call){getBridge().execute(()->{try{File file=imageFile(call.getString("id",""));JSObject result=new JSObject();if(file.length()>6000000)throw new Exception("图片过大");result.put("dataUrl",file.exists()?new String(Files.readAllBytes(file.toPath()),StandardCharsets.US_ASCII):JSONObject.NULL);call.resolve(result);}catch(Exception e){call.reject("图片无法读取。",e);}});}
    @PluginMethod public void exportMarkdown(PluginCall call){String text=call.getString("content","");if(text.length()>1000000){call.reject("笔记过大。");return;}String name=call.getString("name","笔记").replaceAll("[<>:\"/\\\\|?*]","_");if(!name.toLowerCase(java.util.Locale.ROOT).endsWith(".md"))name+=".md";Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType("text/markdown");intent.putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(call,intent,"saveMarkdown");}
    @ActivityCallback private void saveMarkdown(PluginCall call,ActivityResult result){if(call==null)return;if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null||result.getData().getData()==null){call.resolve();return;}try(OutputStream stream=getContext().getContentResolver().openOutputStream(result.getData().getData(),"wt")){if(stream==null)throw new Exception("目标文件不可写");stream.write(call.getString("content","").getBytes(StandardCharsets.UTF_8));call.resolve();}catch(Exception e){call.reject("笔记导出失败。",e);}}
}
