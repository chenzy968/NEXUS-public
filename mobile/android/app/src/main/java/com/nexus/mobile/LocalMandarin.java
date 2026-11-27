package com.nexus.mobile;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.io.IOException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.RecognitionListener;
import org.vosk.android.SpeechService;
import org.vosk.android.StorageService;

final class LocalMandarin implements RecognitionListener {
    private static final String ASSET = "vosk-model-small-cn-0.22";
    private static final float SAMPLE_RATE = 16_000;
    private static final Executor LOADER = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Context context;
    private final Callback callback;
    private boolean closed;
    private Model model;
    private Recognizer recognizer;
    private SpeechService service;

    interface Callback {
        void ready();
        void processing();
        void finished(String text);
        void failed(String message);
    }

    LocalMandarin(Context context, Callback callback) {
        this.context = context.getApplicationContext();
        this.callback = callback;
    }

    void start() {
        LOADER.execute(() -> {
            try {
                Model loaded = new Model(StorageService.sync(context, ASSET, "nexus-dictation"));
                main.post(() -> openMicrophone(loaded));
            } catch (IOException | RuntimeException | LinkageError error) {
                main.post(() -> { if (!closed) callback.failed("本地听写模型无法加载，请重试。"); });
            }
        });
    }

    private void openMicrophone(Model loaded) {
        if (closed) { loaded.close(); return; }
        model = loaded;
        try {
            recognizer = new Recognizer(model, SAMPLE_RATE);
            service = new SpeechService(recognizer, SAMPLE_RATE);
            if (!service.startListening(this, 30_000)) throw new IOException("Unable to start recording");
            callback.ready();
        } catch (IOException | RuntimeException error) {
            callback.failed("无法使用麦克风，请检查权限和其他正在录音的应用。");
        }
    }

    void stop() {
        if (closed || service == null) return;
        callback.processing();
        SpeechService active = service;
        LOADER.execute(active::stop);
    }

    void close() {
        closed = true;
        SpeechService oldService = service;
        Recognizer oldRecognizer = recognizer;
        Model oldModel = model;
        service = null;
        recognizer = null;
        model = null;
        LOADER.execute(() -> {
            if (oldService != null) { oldService.cancel(); oldService.shutdown(); }
            if (oldRecognizer != null) oldRecognizer.close();
            if (oldModel != null) oldModel.close();
        });
    }

    private String text(String hypothesis) {
        try {
            return new JSONObject(hypothesis).optString("text").trim()
                .replaceAll("(?<=[\\u3400-\\u9fff])\\s+(?=[\\u3400-\\u9fff])", "");
        } catch (org.json.JSONException error) { return ""; }
    }

    @Override public void onPartialResult(String hypothesis) {}
    @Override public void onResult(String hypothesis) {
        if (closed) return;
        String result = text(hypothesis);
        if (!result.isEmpty()) callback.finished(result);
    }
    @Override public void onFinalResult(String hypothesis) { if (!closed) callback.finished(text(hypothesis)); }
    @Override public void onError(Exception error) { if (!closed) callback.failed("本地听写中断，请重试。"); }
    @Override public void onTimeout() { if (!closed && recognizer != null) callback.finished(text(recognizer.getFinalResult())); }
}
