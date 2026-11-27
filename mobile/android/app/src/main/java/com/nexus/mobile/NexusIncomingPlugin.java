package com.nexus.mobile;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "NexusIncoming")
public class NexusIncomingPlugin extends Plugin {
    private static final int MAX_FILES = 3;
    private static final int MAX_BYTES = 25_000_000;
    private static final int MAX_TEXT = 8000;
    private final ArrayDeque<JSObject> pending = new ArrayDeque<>();
    private final ThreadPoolExecutor reader = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(3));
    private volatile boolean closed;

    @Override public void load() {
        reader.execute(() -> {
            File[] files = directory().listFiles();
            long expiry = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1);
            if (files != null) for (File file : files) if (file.lastModified() < expiry) file.delete();
        });
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        try {
            String action = intent.getAction();
            if (Intent.ACTION_PROCESS_TEXT.equals(action)) {
                CharSequence selection = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
                if (selection == null || selection.length() == 0) return;
                JSObject batch = new JSObject();
                batch.put("text", selection.subSequence(0, Math.min(MAX_TEXT, selection.length())).toString());
                if (selection.length() > MAX_TEXT) batch.put("notice", "选中文字较长，已添加前 8000 字。");
                publish(batch);
            } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action) || Intent.ACTION_VIEW.equals(action)) {
                LinkedHashSet<Uri> candidates = new LinkedHashSet<>();
                add(candidates, intent.getData());
                if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                    ArrayList<Uri> streams = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri.class);
                    if (streams != null) for (Uri uri : streams) {
                        add(candidates, uri);
                        if (candidates.size() > MAX_FILES) break;
                    }
                } else {
                    add(candidates, IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class));
                }
                ClipData clip = intent.getClipData();
                if (clip != null) for (int i = 0; i < clip.getItemCount() && candidates.size() <= MAX_FILES; i++) {
                    add(candidates, clip.getItemAt(i).getUri());
                }
                if (!candidates.isEmpty()) reader.execute(() -> read(new ArrayList<>(candidates), intent.getType()));
            }
        } catch (RejectedExecutionException busy) {
            fail("已有文件正在读取，请稍后重试。");
        } catch (RuntimeException invalid) {
            fail("无法读取所选内容。");
        }
    }

    private void add(LinkedHashSet<Uri> candidates, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme()) &&
            !(getContext().getPackageName() + ".fileprovider").equals(uri.getAuthority())) candidates.add(uri);
    }

    private File directory() { return new File(getContext().getCacheDir(), "incoming-attachments"); }

    private void read(List<Uri> candidates, String fallbackType) {
        JSArray files = new JSArray();
        JSObject result = new JSObject();
        for (Uri uri : candidates.subList(0, Math.min(MAX_FILES, candidates.size()))) {
            if (closed) break;
            try { files.put(stage(uri, fallbackType)); }
            catch (TooLarge error) { result.put("notice", "有文件超过 25 MB，未添加。"); }
            catch (IOException | RuntimeException error) { result.put("notice", "有文件无法读取。"); }
        }
        if (candidates.size() > MAX_FILES && !result.has("notice")) result.put("notice", "每次最多添加 3 个附件。");
        result.put("files", files);
        publish(result);
    }

    private JSObject stage(Uri uri, String fallbackType) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        String name = "附件";
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0 && !cursor.isNull(index)) name = cursor.getString(index);
                int size = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (size >= 0 && cursor.getLong(size) > MAX_BYTES) throw new TooLarge();
            }
        }
        String type = resolver.getType(uri);
        if (type == null) type = fallbackType;
        File directory = directory();
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Attachment cache unavailable");
        String id = UUID.randomUUID().toString();
        File file = new File(directory, id);
        boolean finished = false;
        try (InputStream input = resolver.openInputStream(uri); FileOutputStream output = new FileOutputStream(file)) {
            if (input == null) throw new IOException("Attachment stream unavailable");
            byte[] buffer = new byte[32 * 1024];
            int total = 0;
            for (int length; (length = input.read(buffer)) != -1;) {
                if (Thread.currentThread().isInterrupted() || closed) throw new IOException("Attachment read cancelled");
                total += length;
                if (total > MAX_BYTES) throw new TooLarge();
                output.write(buffer, 0, length);
            }
            finished = true;
        } finally {
            if (!finished) file.delete();
        }
        JSObject result = new JSObject();
        result.put("id", id);
        result.put("uri", Uri.fromFile(file).toString());
        result.put("name", name.length() <= 160 ? name : name.substring(0, 128) + "…" + name.substring(name.length() - 31));
        result.put("mime", type == null ? "" : type);
        return result;
    }

    private void fail(String notice) {
        JSObject result = new JSObject();
        result.put("notice", notice);
        publish(result);
    }

    private void publish(JSObject result) {
        synchronized (pending) {
            if (closed) { discardFiles(result); return; }
            if (pending.size() >= 3) discardFiles(pending.removeFirst());
            pending.addLast(result);
        }
        getActivity().runOnUiThread(() -> { if (!closed) notifyListeners("available", new JSObject()); });
    }

    @PluginMethod public void takePending(PluginCall call) {
        JSObject result = new JSObject();
        synchronized (pending) {
            result.put("batches", new JSArray(pending));
            pending.clear();
        }
        call.resolve(result);
    }

    @PluginMethod public void release(PluginCall call) {
        String id = call.getString("id", "");
        if (id.matches("[a-f0-9-]{36}")) new File(directory(), id).delete();
        call.resolve();
    }

    private void discardFiles(JSObject batch) {
        org.json.JSONArray files = batch.optJSONArray("files");
        if (files != null) for (int i = 0; i < files.length(); i++) {
            String id = files.optJSONObject(i).optString("id");
            new File(directory(), id).delete();
        }
    }

    @Override protected void handleOnDestroy() {
        closed = true;
        reader.shutdownNow();
        synchronized (pending) {
            for (JSObject batch : pending) discardFiles(batch);
            pending.clear();
        }
    }

    private static class TooLarge extends IOException {}
}
