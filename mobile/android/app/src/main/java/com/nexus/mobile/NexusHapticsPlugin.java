package com.nexus.mobile;

import android.os.Build;
import android.view.HapticFeedbackConstants;
import android.view.View;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NexusHaptics")
public class NexusHapticsPlugin extends Plugin {
    @PluginMethod
    public void play(PluginCall call) {
        String event = call.getString("event", "");
        int effect;
        switch (event) {
            case "output":
                effect = Build.VERSION.SDK_INT >= 34
                    ? HapticFeedbackConstants.SEGMENT_FREQUENT_TICK
                    : HapticFeedbackConstants.CLOCK_TICK;
                break;
            case "grab":
                effect = Build.VERSION.SDK_INT >= 34
                    ? HapticFeedbackConstants.DRAG_START
                    : HapticFeedbackConstants.LONG_PRESS;
                break;
            case "submit":
                effect = HapticFeedbackConstants.VIRTUAL_KEY;
                break;
            case "saved":
                effect = Build.VERSION.SDK_INT >= 30
                    ? HapticFeedbackConstants.CONFIRM
                    : HapticFeedbackConstants.CONTEXT_CLICK;
                break;
            default:
                call.reject("Unknown haptic event");
                return;
        }
        getActivity().runOnUiThread(() -> {
            View view = getBridge().getWebView();
            if (view.hasWindowFocus()) view.performHapticFeedback(effect);
            call.resolve();
        });
    }
}
