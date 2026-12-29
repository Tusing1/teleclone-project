package com.studygram.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.annotation.RequiresApi;
import androidx.core.app.NotificationManagerCompat;

final class StudyAlerts {
    private StudyAlerts() {}
    static Uri sound(Context ctx, boolean call) {
        String name=ctx.getResources().getResourceEntryName(call?R.raw.sg_call:R.raw.sg_message);
        return Uri.parse("android.resource://"+ctx.getPackageName()+"/raw/"+name);
    }
    static AudioAttributes attributes(boolean call) {
        return new AudioAttributes.Builder().setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(call ? AudioAttributes.USAGE_NOTIFICATION_RINGTONE : AudioAttributes.USAGE_NOTIFICATION).build();
    }
    @RequiresApi(26)
    static boolean customized(NotificationChannel old, int importance) {
        return old!=null && (old.getImportance()!=importance ||
            !Settings.System.DEFAULT_NOTIFICATION_URI.equals(old.getSound()) ||
            old.shouldVibrate() || old.shouldShowLights() || old.canBypassDnd() || !old.canShowBadge() ||
            (Build.VERSION.SDK_INT>=29 && old.hasUserSetImportance()) ||
            (Build.VERSION.SDK_INT>=30 && old.hasUserSetSound()));
    }
    // Android keeps channel preferences across app updates. Never change a
    // channel selected by the user, including when the user silenced it.
    static String channel(Context ctx, boolean call) {
        String id=call?"study_calls_v2":"study_messages_v2";
        if(Build.VERSION.SDK_INT<26)return id;
        NotificationManager nm=ctx.getSystemService(NotificationManager.class);
        int importance=call?NotificationManager.IMPORTANCE_HIGH:NotificationManager.IMPORTANCE_DEFAULT;
        String previous=call?"audio_invites":"new_messages";
        if(nm.getNotificationChannel(id)!=null)return id;
        if(customized(nm.getNotificationChannel(previous),importance))return previous;
        NotificationChannel c=new NotificationChannel(id,call?"Calls and live classes":"Chat messages",importance);
        c.setDescription(call?"Voice calls and live group or channel audio":"New messages in StudyGram");
        c.setSound(sound(ctx,call),attributes(call));
        c.enableVibration(call);
        nm.createNotificationChannel(c);
        return id;
    }
    // In-app cues use the selected Android notification sound and stream.
    // Never request focus, change routing or touch the system volume.
    static void cue(Context ctx, boolean call) {
        try {
            if(!StudyMessaging.visible || !NotificationManagerCompat.from(ctx).areNotificationsEnabled())return;
            NotificationManager nm=ctx.getSystemService(NotificationManager.class);
            if(nm.getCurrentInterruptionFilter()!=NotificationManager.INTERRUPTION_FILTER_ALL ||
               ctx.getSystemService(AudioManager.class).getRingerMode()!=AudioManager.RINGER_MODE_NORMAL)return;
            for(android.service.notification.StatusBarNotification item:nm.getActiveNotifications())
                if(item.getId()==AudioService.ONGOING)return;
            Uri uri=sound(ctx,call);
            if(Build.VERSION.SDK_INT>=26){
                NotificationChannel c=nm.getNotificationChannel(channel(ctx,call));
                if(c==null || c.getImportance()<NotificationManager.IMPORTANCE_DEFAULT || c.getSound()==null)return;
                uri=c.getSound();
            }
            Ringtone r=RingtoneManager.getRingtone(ctx.getApplicationContext(),uri);
            if(r==null || !StudyMessaging.visible)return;
            r.setAudioAttributes(attributes(call));
            r.play();
            new Handler(Looper.getMainLooper()).postDelayed(r::stop,call?1200:500);
        } catch(RuntimeException ignored) { /* A removed sound or a revoked permission must stay quiet. */ }
    }
}
