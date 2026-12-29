package com.studygram.app;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name="StudyHealth")
public class StudyHealthPlugin extends Plugin {
    static String category(int reason) {
        switch (reason) {
            case ApplicationExitInfo.REASON_CRASH: return "android-crash";
            case ApplicationExitInfo.REASON_CRASH_NATIVE: return "native-crash";
            case ApplicationExitInfo.REASON_ANR: return "android-anr";
            default: return null;
        }
    }

    // Do not install a crash handler or collect trace data. Inspect the previous
    // main-process exit on the next launch, on devices that support this API.
    @PluginMethod public void previousExit(PluginCall call) {
        JSObject result = new JSObject();
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                Context ctx = getContext();
                SharedPreferences prefs = ctx.getSharedPreferences("exit-check",Context.MODE_PRIVATE);
                long start = prefs.getLong("since",0);
                String previous = prefs.getString("version","");
                long now = System.currentTimeMillis();
                prefs.edit().putLong("since", now)
                    .putString("version", BuildConfig.VERSION_NAME.replace("-preview","")).apply();
                if (start>0 && start<now && !previous.isEmpty()) {
                    ActivityManager am = ctx.getSystemService(ActivityManager.class);
                    for (ApplicationExitInfo info : am.getHistoricalProcessExitReasons(null,0,8)) {
                        if (!ctx.getPackageName().equals(info.getProcessName())) continue;
                        String kind = category(info.getReason());
                        if (kind!=null && info.getTimestamp()>=start && info.getTimestamp()<now) {
                            result.put("kind",kind);
                            result.put("time",info.getTimestamp());
                            result.put("release",previous);
                        }
                        break;
                    }
                }
            } catch (RuntimeException ignored) { /* Optional on vendor builds. */ }
        }
        call.resolve(result);
    }
}
