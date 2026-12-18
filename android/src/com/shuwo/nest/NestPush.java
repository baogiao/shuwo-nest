package com.shuwo.nest;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import com.xiaomi.mipush.sdk.MiPushClient;

import org.json.JSONObject;

/** Xiaomi MiPush client registration and alias helpers. */
final class NestPush {
    static final String PREFS = "nest_push_prefs";

    private NestPush() {
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, 0);
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }

    private static boolean isXiaomiDevice() {
        String maker = String.valueOf(Build.MANUFACTURER).toLowerCase();
        if (maker.contains("xiaomi") || maker.contains("redmi") || maker.contains("poco")) {
            return true;
        }
        try {
            Class<?> sp = Class.forName("android.os.SystemProperties");
            Object miui = sp.getMethod("get", String.class).invoke(null, "ro.miui.ui.version.name");
            if (miui != null && !String.valueOf(miui).trim().isEmpty()) {
                return true;
            }
            Object hyper = sp.getMethod("get", String.class).invoke(null, "ro.mi.os.version.name");
            return hyper != null && !String.valueOf(hyper).trim().isEmpty();
        } catch (Throwable ignored) {
            return false;
        }
    }

    static void ensureRegistered(Context context) {
        Context app = context.getApplicationContext();
        SharedPreferences p = prefs(app);
        String appId = clean(p.getString("app_id", ""));
        String appKey = clean(p.getString("app_key", ""));
        if (appId.isEmpty() || appKey.isEmpty()) {
            return;
        }
        try {
            MiPushClient.registerPush(app, appId, appKey);
        } catch (Throwable t) {
            p.edit().putString("last_error", "注册小米推送失败：" + t.getClass().getSimpleName()).apply();
            return;
        }
        String regId = clean(p.getString("reg_id", ""));
        String alias = clean(p.getString("alias", "")).toLowerCase();
        if (!regId.isEmpty() && !alias.isEmpty() && !p.getBoolean("alias_set", false)) {
            try {
                MiPushClient.setAlias(app, alias, null);
            } catch (Throwable ignored) {
            }
        }
    }

    static void configure(Context context, String appId, String appKey, String alias) {
        Context app = context.getApplicationContext();
        SharedPreferences p = prefs(app);
        String newId = clean(appId);
        String newKey = clean(appKey);
        String newAlias = clean(alias).toLowerCase();
        String oldId = clean(p.getString("app_id", ""));
        String oldKey = clean(p.getString("app_key", ""));
        String oldAlias = clean(p.getString("alias", "")).toLowerCase();

        SharedPreferences.Editor edit = p.edit();
        if (!newAlias.isEmpty()) {
            edit.putString("alias", newAlias);
        }
        if (newId.isEmpty() || newKey.isEmpty()) {
            edit.apply();
            return;
        }
        if (!newId.equals(oldId) || !newKey.equals(oldKey)) {
            edit.putString("app_id", newId)
                    .putString("app_key", newKey)
                    .putString("reg_id", "")
                    .putBoolean("registered", false)
                    .putBoolean("alias_set", false)
                    .putString("last_error", "")
                    .apply();
            try {
                MiPushClient.registerPush(app, newId, newKey);
            } catch (Throwable t) {
                p.edit().putString("last_error", "注册小米推送失败：" + t.getClass().getSimpleName()).apply();
            }
            return;
        }
        edit.apply();

        String regId = clean(p.getString("reg_id", ""));
        if (regId.isEmpty()) {
            try {
                MiPushClient.registerPush(app, newId, newKey);
            } catch (Throwable ignored) {
            }
            return;
        }
        if (!newAlias.isEmpty() && (!newAlias.equals(oldAlias) || !p.getBoolean("alias_set", false))) {
            try {
                if (!oldAlias.isEmpty() && !oldAlias.equals(newAlias)) {
                    MiPushClient.unsetAlias(app, oldAlias, null);
                }
                p.edit().putBoolean("alias_set", false).apply();
                MiPushClient.setAlias(app, newAlias, null);
            } catch (Throwable ignored) {
            }
        }
    }

    static void setAlias(Context context, String alias) {
        Context app = context.getApplicationContext();
        SharedPreferences p = prefs(app);
        String next = clean(alias).toLowerCase();
        String old = clean(p.getString("alias", "")).toLowerCase();
        SharedPreferences.Editor edit = p.edit();
        if (!next.isEmpty()) {
            edit.putString("alias", next);
        }
        edit.apply();
        if (next.isEmpty() || next.equals(old)) {
            return;
        }
        String appId = clean(p.getString("app_id", ""));
        if (appId.isEmpty() || clean(p.getString("reg_id", "")).isEmpty()) {
            return;
        }
        try {
            if (!old.isEmpty()) {
                MiPushClient.unsetAlias(app, old, null);
            }
            p.edit().putBoolean("alias_set", false).apply();
            MiPushClient.setAlias(app, next, null);
        } catch (Throwable ignored) {
        }
    }

    static void disable(Context context) {
        Context app = context.getApplicationContext();
        try {
            MiPushClient.unregisterPush(app);
        } catch (Throwable ignored) {
        }
        SharedPreferences p = prefs(app);
        p.edit()
                .remove("app_id")
                .remove("app_key")
                .remove("reg_id")
                .remove("registered")
                .remove("alias_set")
                .remove("last_error")
                .apply();
    }

    static void onRegistered(Context context, String regId) {
        Context app = context.getApplicationContext();
        SharedPreferences p = prefs(app);
        p.edit()
                .putString("reg_id", clean(regId))
                .putBoolean("registered", !clean(regId).isEmpty())
                .putString("last_error", "")
                .apply();
        String alias = clean(p.getString("alias", "")).toLowerCase();
        if (!alias.isEmpty() && !p.getBoolean("alias_set", false)) {
            try {
                MiPushClient.setAlias(app, alias, null);
            } catch (Throwable ignored) {
            }
        }
    }

    static void onRegisterFailed(Context context, String reason) {
        prefs(context).edit()
                .putBoolean("registered", false)
                .putBoolean("alias_set", false)
                .putString("last_error", clean(reason).isEmpty() ? "注册失败" : clean(reason))
                .apply();
    }

    static void onAliasResult(Context context, boolean ok, String reason) {
        SharedPreferences.Editor edit = prefs(context).edit();
        if (ok) {
            edit.putBoolean("alias_set", true).putString("last_error", "");
        } else {
            edit.putBoolean("alias_set", false).putString("last_error", clean(reason));
        }
        edit.apply();
    }

    /** True only when MiPush is registered and the alias is active. */
    static boolean isReady(Context context) {
        SharedPreferences p = prefs(context);
        return p.getBoolean("registered", false)
                && p.getBoolean("alias_set", false)
                && !clean(p.getString("reg_id", "")).isEmpty();
    }

    static String statusJson(Context context) {
        SharedPreferences p = prefs(context);
        JSONObject o = new JSONObject();
        try {
            String regId = clean(p.getString("reg_id", ""));
            o.put("hasConfig", !clean(p.getString("app_id", "")).isEmpty() && !clean(p.getString("app_key", "")).isEmpty());
            o.put("registered", p.getBoolean("registered", false) && !regId.isEmpty());
            o.put("regIdTail", regId.length() > 6 ? regId.substring(regId.length() - 6) : regId);
            o.put("alias", clean(p.getString("alias", "")));
            o.put("aliasSet", p.getBoolean("alias_set", false));
            o.put("lastError", clean(p.getString("last_error", "")));
            o.put("supported", isXiaomiDevice());
            o.put("manufacturer", clean(Build.MANUFACTURER));
        } catch (Exception ignored) {
        }
        return o.toString();
    }
}
