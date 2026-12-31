package com.studygram.app;

import android.app.*;
import android.content.*;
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
    static boolean validId(String s) {
        if (s==null || s.length()!=36) return false;
        try { return UUID.fromString(s).toString().equals(s); } catch (IllegalArgumentException bad) { return false; }
    }
    static void channels(Context ctx) {
        StudyAlerts.channel(ctx,true);
        StudyAlerts.channel(ctx,false);
    }
    static String alertText(String category) {
        if ("comment_reply".equals(category)) return "New reply in a channel discussion";
        if ("comment".equals(category)) return "New comment on a channel post";
        if ("reply".equals(category)) return "New reply in a chat";
        if ("direct".equals(category)) return "New private message";
        if ("channel".equals(category)) return "New channel post";
        if ("group".equals(category)) return "New group message";
        return "New message";
    }
    @Override public void onNewToken(String token) {
        // The signed-in UI renews registration on resume. Never persist tokens in web storage.
        getSharedPreferences(PREFS,MODE_PRIVATE).edit().putBoolean("renew",true).apply();
        StudyDevicePlugin.renewIfVisible();
    }
    @Override public void onMessageReceived(RemoteMessage m) {
        Map<String,String> d=m.getData();
        show(this,d.get("recipient"),d.get("kind"),d.get("conversation"),d.get("event"),m.getSentTime(),d.get("category"));
    }
    // An announcement and its invitation can use the same event UUID. FCM can
    // redeliver either one after a silent close, including across process restarts.
    static void remember(SharedPreferences recent,String key,long value) {
        Map<String,?> all=recent.getAll();
        SharedPreferences.Editor edit=recent.edit();
        long oldest=Long.MAX_VALUE, now=System.currentTimeMillis();
        String first=null;
        int kept=0;
        for(Map.Entry<String,?> item:all.entrySet()) {
            long when=Math.abs((Long)item.getValue());
            if(now-when>3700000L){ edit.remove(item.getKey()); continue; }
            kept++;
            if(when<oldest){oldest=when;first=item.getKey();}
        }
        if(kept>=256 && first!=null) edit.remove(first);
        edit.putLong(key,value).apply();
    }
    // Opening the chat from the app icon does not trigger Android's auto-cancel.
    // Match the exact event under the same lock used to post new alerts.
    static synchronized void dismissRead(Context ctx,String owner,String chat,String event) {
        if (!validId(owner) || !validId(chat) || !validId(event)
                || !owner.equals(ctx.getSharedPreferences(PREFS,MODE_PRIVATE).getString("owner",null))) return;
        String key=owner+":"+chat+":"+event;
        remember(ctx.getSharedPreferences("study_read_alerts",MODE_PRIVATE),key,System.currentTimeMillis());
        dismissMessage(ctx.getSystemService(NotificationManager.class),chat,key);
    }
    private static void dismissMessage(NotificationManager nm,String chat,String key) {
        for(android.service.notification.StatusBarNotification active:nm.getActiveNotifications()){
            if (active.getId()==201 && (("chat:"+chat).equals(active.getTag()) || ("chat:"+chat+":"+key.substring(key.lastIndexOf(':')+1)).equals(active.getTag())) &&
                key.equals(active.getNotification().extras.getString("study_event"))) nm.cancel(active.getTag(),201);
        }
    }
    static void show(Context ctx,String recipient,String kind,String chat,String event,long sent) {
        show(ctx,recipient,kind,chat,event,sent,null);
    }
    static synchronized void show(Context ctx,String recipient,String kind,String chat,String event,long sent,String category) {
        SharedPreferences prefs=ctx.getSharedPreferences(PREFS,MODE_PRIVATE);
        if (!validId(recipient) || !recipient.equals(prefs.getString("owner",null)) || !validId(chat) || !validId(event)) return;
        if("message".equals(kind) && ctx.getSharedPreferences("study_mutes",Context.MODE_PRIVATE)
                .getLong(recipient+":"+chat,0L)>System.currentTimeMillis())return;
        boolean call="call".equals(kind);
        NotificationManager nm=ctx.getSystemService(NotificationManager.class);
        String tag= "message".equals(kind) ? "chat:"+chat+(category==null?"":":"+event) : "call:"+event;
        SharedPreferences recent=ctx.getSharedPreferences("study_audio_events",Context.MODE_PRIVATE);
        String key=recipient+":"+chat+":"+event;
        boolean ended="ended".equals(kind);
        long previous=recent.getLong(key,0L);
        if (ended || call) {
            if (ended) {
                remember(recent,key,-System.currentTimeMillis());
                nm.cancel(tag,201);
            } else {
                if (previous!=0L) return;
                remember(recent,key,System.currentTimeMillis());
            }
            // Cancel only a matching announcement, never a newer chat message.
            dismissMessage(nm,chat,key);
            if(ended) return;
        } else if(previous!=0L || ctx.getSharedPreferences("study_read_alerts",MODE_PRIVATE).contains(key)) return;
        if ((!call && !"message".equals(kind)) || !NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return;
        long remaining=(call ? 45000L : 3600000L)-Math.max(0L,System.currentTimeMillis()-sent);
        if (remaining<=0) return;
        if(visible){
            // IncomingCallListener verifies that an invitation is still live.
            // Visible chat messages use FCM so sender and mute checks still apply.
            if(!call && remaining>3585000L){
                SharedPreferences cues=ctx.getSharedPreferences("study_message_cues",MODE_PRIVATE);
                if(cues.contains(key))return;
                remember(cues,key,System.currentTimeMillis());
                StudyAlerts.cue(ctx,false);
            }
            return;
        }
        Intent open=new Intent(ctx,MainActivity.class).setAction("com.studygram.OPEN")
            .setData(Uri.parse("studygram-internal://open/"+kind+"/"+event))
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("message",call?"":event).putExtra("chat",chat).putExtra("owner",recipient).putExtra("call",call ? event : "");
        PendingIntent tap=PendingIntent.getActivity(ctx,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b=new NotificationCompat.Builder(ctx,StudyAlerts.channel(ctx,call))
            .setContentTitle(call?"StudyGram audio invitation":"StudyGram")
            .setContentText(call?"Tap to view the call":alertText(category))
            .setSmallIcon(R.drawable.ic_studygram).setContentIntent(tap).setAutoCancel(true)
            .setCategory(call?NotificationCompat.CATEGORY_CALL:NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(call?NotificationCompat.PRIORITY_HIGH:NotificationCompat.PRIORITY_DEFAULT)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setTimeoutAfter(remaining);
        if(android.os.Build.VERSION.SDK_INT<26){
            b.setSound(StudyAlerts.sound(ctx,call));
            if(call)b.setVibrate(new long[]{0,300,150,300});
        }
        b.getExtras().putString("study_event",key);
        if (call) b.addAction(0,"View call",tap);
        try { nm.notify(tag,201,b.build()); } catch(SecurityException ignored) { /* notification permission revoked */ }
    }
}
