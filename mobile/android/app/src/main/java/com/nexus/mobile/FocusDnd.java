package com.nexus.mobile;

import android.app.AlarmManager;
import android.app.AutomaticZenRule;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.service.notification.Condition;
import android.util.Log;
import com.getcapacitor.JSObject;

final class FocusDnd {
    private static final int MAX_LEASE = 55_000;
    private static final String NAME = "NEXUS 专注";
    private static final String RULE = "rule";
    private static final String ENABLED = "enabled";
    private static final String DEADLINE = "deadline";
    private static final String ELAPSED = "elapsed";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Runnable expiry;

    private FocusDnd() {}

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("nexus_focus_dnd", Context.MODE_PRIVATE);
    }

    private static Uri conditionId(Context context) {
        return Uri.parse("condition://" + context.getPackageName() + "/desktop-focus");
    }

    private static NotificationManager manager(Context context) {
        return context.getSystemService(NotificationManager.class);
    }

    private static PendingIntent expiryIntent(Context context) {
        Intent intent = new Intent(context, FocusDndExpiryReceiver.class).setAction(context.getPackageName() + ".FOCUS_DND_EXPIRE");
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static JSObject state(Context context) {
        SharedPreferences prefs = preferences(context);
        NotificationManager notifications = manager(context);
        boolean authorized = notifications.isNotificationPolicyAccessGranted();
        String id = prefs.getString(RULE, null);
        AutomaticZenRule rule = authorized && id != null ? notifications.getAutomaticZenRule(id) : null;
        boolean leased = rule != null && rule.isEnabled() && remaining(prefs) > 0;
        boolean active = leased && (Build.VERSION.SDK_INT < 35 || notifications.getAutomaticZenRuleState(id) == Condition.STATE_TRUE);
        JSObject value = new JSObject();
        value.put("configured", prefs.contains(ENABLED));
        value.put("enabled", prefs.getBoolean(ENABLED, false));
        value.put("authorized", authorized);
        value.put("active", active);
        value.put("ruleDisabled", authorized && id != null && (rule == null || !rule.isEnabled()));
        return value;
    }

    static void setEnabled(Context context, boolean enabled) {
        SharedPreferences prefs = preferences(context);
        if (!enabled) release(context);
        SharedPreferences.Editor edited = prefs.edit().putBoolean(ENABLED, enabled);
        String id = prefs.getString(RULE, null);
        if (enabled && id != null && manager(context).isNotificationPolicyAccessGranted() && manager(context).getAutomaticZenRule(id) == null) {
            edited.remove(RULE);
        }
        edited.apply();
    }

    static void renew(Context source, int milliseconds) {
        Context context = source.getApplicationContext();
        SharedPreferences prefs = preferences(context);
        if (milliseconds <= 0 || !prefs.getBoolean(ENABLED, false)) {
            if (milliseconds > 0) Log.d("NexusFocusDnd", "Focus lease ignored because the feature is disabled");
            release(context);
            return;
        }
        NotificationManager notifications = manager(context);
        if (!notifications.isNotificationPolicyAccessGranted()) {
            Log.d("NexusFocusDnd", "Focus lease ignored because notification policy access is missing");
            return;
        }
        String id = prefs.getString(RULE, null);
        if (id == null) {
            id = notifications.addAutomaticZenRule(new AutomaticZenRule(NAME, null,
                new ComponentName(context, MainActivity.class), conditionId(context), null,
                NotificationManager.INTERRUPTION_FILTER_PRIORITY, true));
            if (id == null) throw new IllegalStateException("Android 未创建专注免打扰规则。");
            prefs.edit().putString(RULE, id).apply();
        }
        AutomaticZenRule rule = notifications.getAutomaticZenRule(id);
        if (rule == null || !rule.isEnabled()) {
            Log.d("NexusFocusDnd", "Focus lease ignored because the system rule is disabled");
            return;
        }
        boolean needsStart = prefs.getLong(DEADLINE, 0) == 0;
        long ttl = Math.min(MAX_LEASE, milliseconds);
        if (!prefs.edit().putLong(DEADLINE, System.currentTimeMillis() + ttl)
                .putLong(ELAPSED, SystemClock.elapsedRealtime() + ttl).commit()) {
            throw new IllegalStateException("无法保存本次免打扰的到期时间。");
        }
        arm(context, ttl);
        if (needsStart) {
            notifications.setAutomaticZenRuleState(id, new Condition(rule.getConditionId(), NAME, Condition.STATE_TRUE));
            Log.d("NexusFocusDnd", "Submitted a focus rule activation to Android");
        }
    }

    private static long remaining(SharedPreferences prefs) {
        return Math.min(prefs.getLong(DEADLINE, 0) - System.currentTimeMillis(), prefs.getLong(ELAPSED, 0) - SystemClock.elapsedRealtime());
    }

    static void expire(Context context) {
        SharedPreferences prefs = preferences(context);
        if (prefs.getLong(DEADLINE, 0) == 0) return;
        long left = remaining(prefs);
        if (left <= 0) release(context);
        else arm(context.getApplicationContext(), left);
    }

    private static void arm(Context context, long delay) {
        if (expiry != null) MAIN.removeCallbacks(expiry);
        expiry = () -> {
            try { expire(context); }
            catch (RuntimeException error) { Log.w("NexusFocusDnd", "Unable to expire focus rule", error); }
        };
        MAIN.postDelayed(expiry, delay);
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + delay, expiryIntent(context));
    }

    static void release(Context context) {
        SharedPreferences prefs = preferences(context);
        if (prefs.getLong(DEADLINE, 0) == 0) return;
        NotificationManager notifications = manager(context);
        String id = prefs.getString(RULE, null);
        if (id != null && notifications.isNotificationPolicyAccessGranted()) {
            AutomaticZenRule rule = notifications.getAutomaticZenRule(id);
            if (rule != null) notifications.setAutomaticZenRuleState(id, new Condition(rule.getConditionId(), NAME, Condition.STATE_FALSE));
        }
        prefs.edit().remove(DEADLINE).remove(ELAPSED).apply();
        if (expiry != null) MAIN.removeCallbacks(expiry);
        expiry = null;
        context.getSystemService(AlarmManager.class).cancel(expiryIntent(context));
    }
}
