package com.studygram.app;

import android.app.*;
import android.content.*;
import android.os.Build;
import android.net.Uri;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import java.util.UUID;

public class StudyMessaging extends FirebaseMessagingService {
    static volatile boolean visible;
    static final String PREFS = "study_notifications";
    static final String CALL = "audio_invites", CHAT = "new_messages";
    static boolean validId(String s) {
        if (s==null || s.length()!=36) return false;
        try { return UUID.fromString(s).toString().equals(s); } catch (IllegalArgumentException bad) { return false; }
    }
    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm=ctx.getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CALL,"Audio invitations",NotificationManager.IMPORTANCE_HIGH));
            nm.createNotificationChannel(new NotificationChannel(CHAT,"New messages",NotificationManager.IMPORTANCE_DEFAULT));
        }
    }
    @Override public void onNewToken(String token) {
        // The signed-in UI renews registration on resume. Never persist tokens in web storage.
        getSharedPreferences(PREFS,MODE_PRIVATE).edit().putBoolean("renew",true).apply();
        StudyDevicePlugin.renewIfVisible();
    }
    @Override public void onMessageReceived(RemoteMessage m) {
        Map<String,String> d=m.getData();
        show(this,d.get("recipient"),d.get("kind"),d.get("conversation"),d.get("event"),m.getSentTime());
    }
    static void show(Context ctx,String recipient,String kind,String chat,String event,long sent) {
        SharedPreferences prefs=ctx.getSharedPreferences(PREFS,MODE_PRIVATE);
        if (!validId(recipient) || !recipient.equals(prefs.getString("owner",null)) || !validId(chat) || !validId(event)) return;
        if("message".equals(kind) && ctx.getSharedPreferences("study_mutes",Context.MODE_PRIVATE)
                .getLong(recipient+":"+chat,0L)>System.currentTimeMillis())return;
        boolean call="call".equals(kind);
        NotificationManager nm=ctx.getSystemService(NotificationManager.class);
        String tag= "message".equals(kind) ? "chat:"+chat : "call:"+event;
        if ("ended".equals(kind)) { nm.cancel(tag,201); return; }
        if ((!call && !"message".equals(kind)) || visible || !NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return;
        long remaining=(call ? 45000L : 3600000L)-Math.max(0L,System.currentTimeMillis()-sent);
        if (remaining<=0) return;
        channels(ctx);
        Intent open=new Intent(ctx,MainActivity.class).setAction("com.studygram.OPEN")
            .setData(Uri.parse("studygram-internal://open/"+event))
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("chat",chat).putExtra("owner",recipient).putExtra("call",call ? event : "");
        PendingIntent tap=PendingIntent.getActivity(ctx,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b=new NotificationCompat.Builder(ctx,call?CALL:CHAT)
            .setContentTitle(call?"StudyGram audio invitation":"StudyGram")
            .setContentText(call?"Tap to view the call":"You have a new message")
            .setSmallIcon(R.drawable.ic_studygram).setContentIntent(tap).setAutoCancel(true)
            .setCategory(call?NotificationCompat.CATEGORY_CALL:NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(call?NotificationCompat.PRIORITY_HIGH:NotificationCompat.PRIORITY_DEFAULT)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setTimeoutAfter(remaining);
        if (call) b.addAction(0,"View call",tap);
        try { nm.notify(tag,201,b.build()); } catch(SecurityException ignored) { /* notification permission revoked */ }
    }
}
