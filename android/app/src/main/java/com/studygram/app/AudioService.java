package com.studygram.app;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.os.*;
import androidx.core.app.NotificationCompat;

// Preserve an existing, user-joined call. This service never opens a microphone.
public class AudioService extends Service {
    static final int ONGOING = 301;
    static final String CHANNEL = "active_audio";
    private PendingIntent action(String name) {
        return PendingIntent.getService(this,0,new Intent(this,AudioService.class).setAction(name),PendingIntent.FLAG_IMMUTABLE);
    }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            stopSelf(); return START_NOT_STICKY;
        }
        if (intent.getAction()!=null) {
            if (!StudyDevicePlugin.control("callControl",intent.getAction(),0)) stopSelf();
            return START_NOT_STICKY;
        }
        if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager.class)
            .createNotificationChannel(new NotificationChannel(CHANNEL,"Ongoing audio",NotificationManager.IMPORTANCE_LOW));
        Intent reopen = new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(this,0,reopen,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(this,CHANNEL)
            .setContentTitle("StudyGram audio session")
            .setContentText("Tap to return, mute or leave")
            .addAction(R.drawable.ic_studygram,"Mute mic",action("mute"))
            .addAction(R.drawable.ic_studygram,"Leave",action("leave"))
            .setContentIntent(tap).setSmallIcon(R.drawable.ic_studygram)
            .setOnlyAlertOnce(true).setOngoing(true).setUsesChronometer(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).build();
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(ONGOING,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE | ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(ONGOING,n);
        } catch (RuntimeException denied) { stopSelf(); }
        return START_NOT_STICKY;
    }
    @Override public void onDestroy(){ stopForeground(STOP_FOREGROUND_REMOVE); super.onDestroy(); }
}
