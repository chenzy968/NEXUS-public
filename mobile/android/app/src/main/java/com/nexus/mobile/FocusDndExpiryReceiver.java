package com.nexus.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

public class FocusDndExpiryReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        try {
            if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
                FocusDnd.release(context);
            } else {
                FocusDnd.expire(context);
            }
        } catch (RuntimeException error) {
            Log.w("NexusFocusDnd", "Unable to release focus rule", error);
        }
    }
}
