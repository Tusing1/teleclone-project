package com.studygram.app;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public final class StudyReminder extends BroadcastReceiver {
    private static final String CHANNEL="study_reminders";
    private static SharedPreferences prefs(Context context){return context.getSharedPreferences(CHANNEL,Context.MODE_PRIVATE);}
    static PendingIntent alarm(Context ctx,String id){
        return PendingIntent.getBroadcast(ctx,0,new Intent(ctx,StudyReminder.class)
            .setData(Uri.parse("studygram-internal://reminder/"+id)),PendingIntent.FLAG_IMMUTABLE);
    }
    static boolean schedule(Context ctx,String owner,String id,long when){
        if(!StudyMessaging.validId(owner)||!StudyMessaging.validId(id))return false;
        AlarmManager am=ctx.getSystemService(AlarmManager.class);
        SharedPreferences stored=prefs(ctx);
        if(when<=0){
            am.cancel(alarm(ctx,id));
            stored.edit().remove(id).apply();
            ctx.getSystemService(NotificationManager.class).cancel(id,305);
            return true;
        }
        if(!NotificationManagerCompat.from(ctx).areNotificationsEnabled())return false;
        stored.edit().putString(id,owner).apply();
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,when,alarm(ctx,id));
        return true;
    }
    static void cancelAll(Context ctx,String owner){
        for(String id:prefs(ctx).getAll().keySet()){
            if(owner.equals(prefs(ctx).getString(id,"")))schedule(ctx,owner,id,0);
        }
    }
    @Override public void onReceive(Context ctx,Intent intent){
        if(intent.getData()==null)return;
        String id=intent.getData().getLastPathSegment();
        if(!StudyMessaging.validId(id)||!prefs(ctx).contains(id))return;
        prefs(ctx).edit().remove(id).apply();
        if(StudyMessaging.visible || !NotificationManagerCompat.from(ctx).areNotificationsEnabled())return;
        NotificationManager nm=ctx.getSystemService(NotificationManager.class);
        if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Study reminders",NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open=PendingIntent.getActivity(ctx,305,new Intent(ctx,MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE);
        try{
            nm.notify(id,305,new NotificationCompat.Builder(ctx,CHANNEL).setSmallIcon(R.drawable.ic_studygram)
                .setContentTitle("StudyGram").setContentText("Time for your study reminder")
                .setContentIntent(open).setAutoCancel(true).setTimeoutAfter(3600000).build());
        } catch(SecurityException ignored){ /* Permission changed after scheduling. */ }
    }
}
