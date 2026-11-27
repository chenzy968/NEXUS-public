package com.nexus.mobile;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;

@CapacitorPlugin(name = "NexusDictation", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class NexusDictationPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable listeningLimit = this::finishListening;
    private final Runnable resultLimit = () -> fail("系统语音识别没有返回结果，请重试。", "TIMEOUT");
    private SpeechRecognizer speech;
    private LocalMandarin local;
    private PluginCall pending;

    private boolean hasOnDevice() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    @PluginMethod public void start(PluginCall call) {
        main.post(() -> {
            if (pending != null) { call.reject("已有听写正在进行。"); return; }
            pending = call;
            if (getPermissionState("microphone") == PermissionState.GRANTED) beginAvailable();
            else requestPermissionForAlias("microphone", call, "microphoneResult");
        });
    }

    @PermissionCallback private void microphoneResult(PluginCall call) {
        if (pending != call) return;
        if (getPermissionState("microphone") == PermissionState.GRANTED) beginAvailable();
        else fail("请在系统设置中允许 NEXUS 使用麦克风。", "PERMISSION");
    }

    private void beginAvailable() {
        if (hasOnDevice()) begin(true);
        else if (SpeechRecognizer.isRecognitionAvailable(getContext())) begin(false);
        else beginLocal();
    }

    private void beginLocal() {
        clearRecognizer();
        publish("starting");
        local = new LocalMandarin(getContext(), new LocalMandarin.Callback() {
            @Override public void ready() { publish("listening"); }
            @Override public void processing() { awaitResult(); }
            @Override public void finished(String text) { resolveText(text); }
            @Override public void failed(String message) { fail(message, "RECOGNITION"); }
        });
        local.start();
    }

    private void begin(boolean onDevice) {
        try {
            SpeechRecognizer recognizer = onDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                : SpeechRecognizer.createSpeechRecognizer(getContext());
            speech = recognizer;
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {
                    if (speech == recognizer) publish("listening");
                }
                @Override public void onEndOfSpeech() {
                    if (speech == recognizer) awaitResult();
                }
                @Override public void onResults(Bundle results) {
                    if (speech != recognizer) return;
                    ArrayList<String> values = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    resolveText(values == null || values.isEmpty() ? "" : values.get(0).trim());
                }
                @Override public void onError(int error) {
                    if (speech == recognizer) recognitionError(onDevice, error);
                }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float volume) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onPartialResults(Bundle results) {}
                @Override public void onEvent(int type, Bundle params) {}
            });
            Intent input = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag())
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            recognizer.startListening(input);
            main.postDelayed(listeningLimit, 30_000);
        } catch (RuntimeException error) {
            if (onDevice && SpeechRecognizer.isRecognitionAvailable(getContext())) {
                clearRecognizer();
                begin(false);
            } else beginLocal();
        }
    }

    private void recognitionError(boolean onDevice, int error) {
        if (onDevice && (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE)
            && SpeechRecognizer.isRecognitionAvailable(getContext())) {
            clearRecognizer();
            begin(false);
            return;
        }
        if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ||
            error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ||
            error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED) {
            beginLocal();
            return;
        }
        String message = switch (error) {
            case SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "没听清，请再说一次。";
            case SpeechRecognizer.ERROR_SERVER -> "系统听写服务暂时不可用，请重试。";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "请在系统设置中允许 NEXUS 使用麦克风。";
            case SpeechRecognizer.ERROR_AUDIO -> "无法使用麦克风，请检查是否被其他应用占用。";
            default -> "系统语音识别暂时不可用，请重试。";
        };
        fail(message, "RECOGNITION");
    }

    private void publish(String phase) {
        JSObject state = new JSObject();
        state.put("phase", phase);
        notifyListeners("state", state);
    }

    private void awaitResult() {
        main.removeCallbacks(listeningLimit);
        main.removeCallbacks(resultLimit);
        main.postDelayed(resultLimit, 10_000);
        publish("processing");
    }

    private void finishListening() {
        if (speech == null) return;
        try {
            speech.stopListening();
            if (pending != null) awaitResult();
        } catch (RuntimeException error) { fail("听写已中断，请重试。", "RECOGNITION"); }
    }

    @PluginMethod public void stop(PluginCall call) {
        main.post(() -> { if (local != null) local.stop(); else finishListening(); call.resolve(); });
    }

    @PluginMethod public void cancel(PluginCall call) {
        main.post(() -> { fail("听写已取消。", "CANCELLED"); call.resolve(); });
    }

    private void fail(String message, String code) {
        PluginCall call = pending;
        pending = null;
        clearRecognizer();
        if (call != null) call.reject(message, code);
    }

    private void resolveText(String text) {
        if (text.isEmpty()) { fail("没听清，请再说一次。", "NO_MATCH"); return; }
        PluginCall call = pending;
        pending = null;
        clearRecognizer();
        JSObject value = new JSObject();
        value.put("text", text);
        if (call != null) call.resolve(value);
    }

    private void clearRecognizer() {
        main.removeCallbacks(listeningLimit);
        main.removeCallbacks(resultLimit);
        SpeechRecognizer old = speech;
        speech = null;
        if (old != null) old.destroy();
        LocalMandarin oldLocal = local;
        local = null;
        if (oldLocal != null) oldLocal.close();
    }

    @Override protected void handleOnPause() {
        if (speech != null || local != null) fail("听写已取消。", "CANCELLED");
    }

    @Override protected void handleOnDestroy() { fail("听写已取消。", "CANCELLED"); }
}
