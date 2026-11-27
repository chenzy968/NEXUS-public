package com.nexus.mobile;

import android.content.Intent;
import android.provider.Settings;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NexusFocusDnd")
public class NexusFocusDndPlugin extends Plugin {
    private void apply(PluginCall call, Runnable operation) {
        getActivity().runOnUiThread(() -> {
            try {
                operation.run();
                call.resolve(FocusDnd.state(getContext()));
            } catch (RuntimeException error) {
                android.util.Log.w("NexusFocusDnd", "Android rejected a focus DND operation", error);
                call.reject(error.getMessage() == null ? "无法修改 Android 免打扰。" : error.getMessage());
            }
        });
    }

    @PluginMethod public void snapshot(PluginCall call) {
        apply(call, () -> FocusDnd.expire(getContext()));
    }

    @PluginMethod public void setEnabled(PluginCall call) {
        apply(call, () -> FocusDnd.setEnabled(getContext(), call.getBoolean("enabled", false)));
    }

    @PluginMethod public void renew(PluginCall call) {
        apply(call, () -> FocusDnd.renew(getContext(), call.getInt("remainingMs", 0)));
    }

    @PluginMethod public void openPermission(PluginCall call) {
        apply(call, () -> getActivity().startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)));
    }

    @Override protected void handleOnDestroy() {
        try { FocusDnd.release(getContext()); }
        catch (RuntimeException error) { android.util.Log.w("NexusFocusDnd", "Unable to release focus rule", error); }
    }
}
