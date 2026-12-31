package com.studygram.app;

import android.app.NotificationManager;
import android.content.Context;
import android.content.ComponentName;
import android.content.pm.ServiceInfo;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import static org.junit.Assert.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.util.UUID;

@RunWith(AndroidJUnit4.class)
public class DeliveryTest {
    private final Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
    @Test public void threeCommentAlertsStaySeparate() throws Exception {
        String me=UUID.randomUUID().toString(),room=UUID.randomUUID().toString();
        String[] ids={UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString()};
        String[] categories={"comment","comment_reply","comment"};
        android.content.SharedPreferences prefs=context.getSharedPreferences(StudyMessaging.PREFS,0);
        String old=prefs.getString("owner",null);
        boolean visible=StudyMessaging.visible;
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        assertTrue(nm.areNotificationsEnabled());
        String prefix="chat:"+room+":";
        try {
            StudyMessaging.visible=false;
            prefs.edit().putString("owner",me).apply();
            for(int i=0;i<3;i++)StudyMessaging.show(context,me,"message",room,ids[i],System.currentTimeMillis(),categories[i]);
            for(String id:ids)awaitNotification(prefix+id,true);
            java.util.Set<android.app.PendingIntent> taps=new java.util.HashSet<>();
            for(android.service.notification.StatusBarNotification n:nm.getActiveNotifications()){
                for(int i=0;i<3;i++)if((prefix+ids[i]).equals(n.getTag())){
                    assertEquals(StudyMessaging.alertText(categories[i]),n.getNotification().extras.getString(android.app.Notification.EXTRA_TEXT));
                    taps.add(n.getNotification().contentIntent);
                }
            }
            assertEquals(3,taps.size());
            StudyMessaging.dismissRead(context,me,room,ids[1]);
            awaitNotification(prefix+ids[1],false);
            assertTrue(present(prefix+ids[0]) && present(prefix+ids[2]));
            assertEquals("New private message",StudyMessaging.alertText("direct"));
            assertEquals("New channel post",StudyMessaging.alertText("channel"));
            assertEquals("New group message",StudyMessaging.alertText("group"));
            assertEquals("New message",StudyMessaging.alertText("unexpected"));
        } finally {
            for(String id:ids)nm.cancel(prefix+id,201);
            prefs.edit().putString("owner",old).apply();
            StudyMessaging.visible=visible;
        }
    }
    @Test public void invitationSharesAndCopiesKeepAllBits() {
        String code="4bedf8ab-17e5-4934-a33b-46b956a8ea8d";
        String prefix="https://studdybuddyapp.com/";
        String quiz=StudyDevicePlugin.invitationUrl(code,true,false);
        assertEquals(prefix+"q#S-34qxflSTSjO0a5VqjqjQ",quiz);
        assertEquals(prefix+"p#S-34qxflSTSjO0a5VqjqjQ",StudyDevicePlugin.invitationUrl(code,false,false));
        assertEquals(prefix+"i#q83vABI0Vng",StudyDevicePlugin.invitationUrl("abcdef0012345678",false,true));
        assertEquals(prefix+"invite/Other-01",StudyDevicePlugin.invitationUrl("Other-01",false,true));
        android.content.ClipData clip=StudyDevicePlugin.invitationClip(quiz);
        assertEquals(quiz,clip.getItemAt(0).getText().toString());
        assertTrue(clip.getDescription().getExtras().getBoolean("android.content.extra.IS_SENSITIVE"));
    }

    @Test public void distinctHighPriorityAudioAndMessageCues() throws Exception {
        if(android.os.Build.VERSION.SDK_INT<26)return;
        StudyMessaging.channels(context);
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        android.app.NotificationChannel calls=nm.getNotificationChannel(StudyAlerts.channel(context,true));
        android.app.NotificationChannel messages=nm.getNotificationChannel(StudyAlerts.channel(context,false));
        assertEquals(NotificationManager.IMPORTANCE_HIGH,calls.getImportance());
        assertTrue(calls.shouldVibrate());
        assertEquals(NotificationManager.IMPORTANCE_DEFAULT,messages.getImportance());
        assertNotEquals(calls.getId(),messages.getId());
        assertNotEquals(calls.getSound(),messages.getSound());
        for(android.app.NotificationChannel channel:new android.app.NotificationChannel[]{calls,messages}){
            try(java.io.InputStream data=context.getContentResolver().openInputStream(channel.getSound())){
                byte[] riff=new byte[4];assertEquals(4,data.read(riff));
                assertEquals("RIFF",new String(riff,java.nio.charset.StandardCharsets.US_ASCII));
            }
        }
    }
    @Test public void respectMutedAndCustomCategories() {
        if(android.os.Build.VERSION.SDK_INT<26)return;
        int normal=NotificationManager.IMPORTANCE_DEFAULT;
        android.app.NotificationChannel old=new android.app.NotificationChannel("original","Chats",normal);
        assertFalse(StudyAlerts.customized(old,normal));
        old.setSound(null,null);
        assertTrue(StudyAlerts.customized(old,normal));
        old.setSound(android.net.Uri.parse("content://media/audio/25"),StudyAlerts.attributes(false));
        assertTrue(StudyAlerts.customized(old,normal));
        assertTrue(StudyAlerts.customized(new android.app.NotificationChannel("blocked","Chats",0),normal));
    }
    @Test public void firebaseIsOptIn() {
        assertEquals("studygram-21ce2",FirebaseApp.getInstance().getOptions().getProjectId());
        assertFalse(FirebaseMessaging.getInstance().isAutoInitEnabled());
    }
    @Test public void meetShortcutAcceptsOnlyCleanCodes() {
        android.content.Intent intent=StudyDevicePlugin.meetIntent("abc-defg-hij");
        assertNotNull(intent);
        assertEquals("https://meet.google.com/abc-defg-hij",intent.getDataString());
        assertEquals(android.content.Intent.ACTION_VIEW,intent.getAction());
        assertTrue(intent.hasCategory(android.content.Intent.CATEGORY_BROWSABLE));
        for(String bad:new String[]{null,"","abc-defg-hij/","abc-defg-hij?authuser=2","other.example","intent://invalid"})
            assertNull(StudyDevicePlugin.meetIntent(bad));
    }
    @Test public void localServicesArePrivate() throws Exception {
        for (Class<?> cls:new Class[]{StudyMessaging.class,AudioService.class,PlaybackService.class}) {
            ServiceInfo info=context.getPackageManager().getServiceInfo(new ComponentName(context,cls),0);
            assertFalse(info.exported);
        }
    }
    private android.app.Notification playbackNotice(boolean present) throws Exception {
        return notification(PlaybackService.ID,present);
    }
    private android.app.Notification notification(int id,boolean present) throws Exception {
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        for(int n=0;n<60;n++){
            android.app.Notification found=null;
            for(android.service.notification.StatusBarNotification item:nm.getActiveNotifications()){
                if(item.getId()==id) found=item.getNotification();
            }
            if((found!=null)==present) return found;
            Thread.sleep(100);
        }
        throw new AssertionError("Player notification did not reach requested state");
    }
    @Test public void lectureListenerHasLeaveOnly() throws Exception {
        android.content.Intent i=new android.content.Intent(context,AudioService.class).putExtra("listen",true);
        try(androidx.test.core.app.ActivityScenario<MainActivity> activity=androidx.test.core.app.ActivityScenario.launch(MainActivity.class)){
            try {
                androidx.core.content.ContextCompat.startForegroundService(context,i);
                android.app.Notification notice=notification(AudioService.ONGOING,true);
                assertEquals(1,notice.actions.length);
                assertEquals("Leave",notice.actions[0].title.toString());
                assertTrue(notice.extras.getString(android.app.Notification.EXTRA_TEXT).contains("Listening"));
            } finally { context.stopService(i); }
            assertNull(notification(AudioService.ONGOING,false));
        }
    }
    @Test public void localPlaybackSessionLifecycle() throws Exception {
        android.content.Intent i=new android.content.Intent(context,PlaybackService.class);
        try(androidx.test.core.app.ActivityScenario<MainActivity> activity=androidx.test.core.app.ActivityScenario.launch(MainActivity.class)){
            try {
                i.putExtra("playing",true).putExtra("position",3000L).putExtra("duration",60000L)
                    .putExtra("title","Offline test");
                androidx.core.content.ContextCompat.startForegroundService(context,i);
                android.app.Notification notice=playbackNotice(true);
                android.media.session.MediaSession.Token token=notice.extras.getParcelable(android.app.Notification.EXTRA_MEDIA_SESSION);
                assertNotNull(token);
                android.media.session.MediaController controller=new android.media.session.MediaController(context,token);
                assertEquals(60000L,controller.getMetadata().getLong(android.media.MediaMetadata.METADATA_KEY_DURATION));
                assertEquals(android.media.session.PlaybackState.STATE_PLAYING,controller.getPlaybackState().getState());
                assertTrue((controller.getPlaybackState().getActions() & android.media.session.PlaybackState.ACTION_SEEK_TO)!=0);
                context.startService(i.putExtra("playing",false));
                for(int n=0;n<40 && controller.getPlaybackState().getState()!=android.media.session.PlaybackState.STATE_PAUSED;n++) Thread.sleep(50);
                assertEquals(android.media.session.PlaybackState.STATE_PAUSED,controller.getPlaybackState().getState());
            } finally { context.stopService(i); }
            assertNull(playbackNotice(false));
        }
    }
    @Test public void rapidStopDoesNotLeaveStalePlayerControls() throws Exception {
        android.content.Intent i=new android.content.Intent(context,PlaybackService.class)
            .putExtra("playing",true).putExtra("title","Stop test");
        try(androidx.test.core.app.ActivityScenario<MainActivity> activity=androidx.test.core.app.ActivityScenario.launch(MainActivity.class)){
            androidx.core.content.ContextCompat.startForegroundService(context,i);
            PlaybackService.requestStop(context);
            Thread.sleep(1200);
            assertNull(playbackNotice(false));
            context.startService(i);
            android.app.Notification current=playbackNotice(true);
            assertEquals("Stop test",current.extras.getString(android.app.Notification.EXTRA_TITLE));
            Thread.sleep(950);
            assertNotNull(playbackNotice(true));
            PlaybackService.requestStop(context);
            assertNull(playbackNotice(false));
        } finally { context.stopService(i); }
    }
    @Test public void protectedRoomRespectsAppLock(){
        android.content.SharedPreferences prefs=context.getSharedPreferences("study_lock",0);
        boolean old=prefs.getBoolean("required",false);
        prefs.edit().putBoolean("required",false).commit();
        int flag=android.view.WindowManager.LayoutParams.FLAG_SECURE;
        try(androidx.test.core.app.ActivityScenario<MainActivity> scenario=androidx.test.core.app.ActivityScenario.launch(MainActivity.class)){
            scenario.onActivity(activity->{
                activity.lock.protectRoom(true);
                assertTrue((activity.getWindow().getAttributes().flags & flag)!=0);
                activity.lock.protectRoom(false);
                assertEquals(0,activity.getWindow().getAttributes().flags & flag);
                prefs.edit().putBoolean("required",true).commit();
                activity.lock.protectRoom(true);
                activity.lock.protectRoom(false);
                assertTrue((activity.getWindow().getAttributes().flags & flag)!=0);
            });
        }finally{prefs.edit().putBoolean("required",old).commit();}
    }
    @Test public void lockStartsCoveredWhenEnabled(){
        android.content.SharedPreferences prefs=context.getSharedPreferences("study_lock",0);
        boolean old=prefs.getBoolean("required",false);
        prefs.edit().putBoolean("required",true).commit();
        try(androidx.test.core.app.ActivityScenario<MainActivity> scenario=androidx.test.core.app.ActivityScenario.launch(MainActivity.class)){
            scenario.onActivity(activity->{
                assertTrue(activity.lock.covered());
                assertTrue((activity.getWindow().getAttributes().flags & android.view.WindowManager.LayoutParams.FLAG_SECURE)!=0);
            });
        }finally{prefs.edit().putBoolean("required",old).commit();}
    }
    @Test public void remindersArePrivateAndCancelable() throws Exception {
        assertFalse(context.getPackageManager().getReceiverInfo(new ComponentName(context, StudyReminder.class),0).exported);
        String a=UUID.randomUUID().toString(), b=UUID.randomUUID().toString();
        assertFalse(StudyReminder.schedule(context,a,"bad",123L));
        if(!androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled())return;
        try {
            assertTrue(StudyReminder.schedule(context,a,b,System.currentTimeMillis()+600000L));
            assertTrue(context.getSharedPreferences("study_reminders",0).contains(b));
            StudyReminder.cancelAll(context,b);
            assertTrue(context.getSharedPreferences("study_reminders",0).contains(b));
            StudyReminder.cancelAll(context,a);
            assertFalse(context.getSharedPreferences("study_reminders",0).contains(b));
        }finally{StudyReminder.schedule(context,a,b,0L);}
    }
    private boolean present(String tag) {
        for(android.service.notification.StatusBarNotification n:context.getSystemService(NotificationManager.class).getActiveNotifications())
            if(tag.equals(n.getTag()))return true;
        return false;
    }
    private void awaitNotification(String tag, boolean expected) {
        long deadline=android.os.SystemClock.elapsedRealtime()+5000;
        while(present(tag)!=expected && android.os.SystemClock.elapsedRealtime()<deadline)
            android.os.SystemClock.sleep(75);
        assertEquals("Notification visibility", expected, present(tag));
    }
    @Test public void openingChatOnlyDismissesMatchingMessage(){
        String me=UUID.randomUUID().toString(),room=UUID.randomUUID().toString(),event=UUID.randomUUID().toString();
        String other=UUID.randomUUID().toString(),call=UUID.randomUUID().toString();
        android.content.SharedPreferences alerts=context.getSharedPreferences(StudyMessaging.PREFS,0);
        String old=alerts.getString("owner",null);
        boolean visible=StudyMessaging.visible;
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        try{
            StudyMessaging.visible=false;
            alerts.edit().putString("owner",me).apply();
            long now=System.currentTimeMillis();
            StudyMessaging.show(context,me,"message",room,event,now);
            StudyMessaging.show(context,me,"call",room,call,now);
            awaitNotification("chat:"+room,true);
            awaitNotification("call:"+call,true);
            StudyMessaging.dismissRead(context,me,room,other);
            StudyMessaging.dismissRead(context,other,room,event);
            StudyMessaging.dismissRead(context,me,other,event);
            android.os.SystemClock.sleep(300);
            assertTrue(present("chat:"+room));
            StudyMessaging.dismissRead(context,me,room,event);
            awaitNotification("chat:"+room,false);
            StudyMessaging.show(context,me,"message",room,event,now);
            android.os.SystemClock.sleep(300);
            assertFalse(present("chat:"+room));
            assertTrue(present("call:"+call));
            String newer=UUID.randomUUID().toString();
            StudyMessaging.show(context,me,"message",room,newer,now+1);
            awaitNotification("chat:"+room,true);
            StudyMessaging.dismissRead(context,me,room,event);
            android.os.SystemClock.sleep(300);
            assertTrue(present("chat:"+room));
        }finally{
            nm.cancel("call:"+call,201);
            nm.cancel("chat:"+room,201);
            alerts.edit().putString("owner",old).apply();
            StudyMessaging.visible=visible;
        }
    }
    @Test public void silentEndWinsOverLateInvitationAndProtectsNextMessage(){
        String me=UUID.randomUUID().toString(),room=UUID.randomUUID().toString(),event=UUID.randomUUID().toString();
        android.content.SharedPreferences alerts=context.getSharedPreferences(StudyMessaging.PREFS,0);
        String old=alerts.getString("owner",null);
        boolean visible=StudyMessaging.visible;
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        try{
            StudyMessaging.visible=false;
            alerts.edit().putString("owner",me).apply();
            long now=System.currentTimeMillis();
            StudyMessaging.show(context,me,"call",room,event,now);
            boolean enabled=androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled();
            if(enabled)awaitNotification("call:"+event,true);
            StudyMessaging.show(context,me,"ended",room,event,now+1);
            StudyMessaging.show(context,me,"message",room,event,now);
            StudyMessaging.show(context,me,"call",room,event,now);
            android.os.SystemClock.sleep(350);
            awaitNotification("call:"+event,false);
            assertFalse(present("chat:"+room));
            StudyMessaging.show(context,me,"message",room,UUID.randomUUID().toString(),now+2);
            if(enabled)awaitNotification("chat:"+room,true);
            StudyMessaging.show(context,me,"ended",room,event,now+1);
            android.os.SystemClock.sleep(300);
            if(androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled())assertTrue(present("chat:"+room));
        }finally{
            nm.cancel("call:"+event,201);
            nm.cancel("chat:"+room,201);
            alerts.edit().putString("owner",old).apply();
            StudyMessaging.visible=visible;
        }
    }
    @Test public void mutedChatAndExpiry(){
        String me=UUID.randomUUID().toString(),room=UUID.randomUUID().toString(),event=UUID.randomUUID().toString();
        android.content.SharedPreferences alerts=context.getSharedPreferences(StudyMessaging.PREFS,0);
        android.content.SharedPreferences mutes=context.getSharedPreferences("study_mutes",0);
        String old=alerts.getString("owner",null);
        boolean visible=StudyMessaging.visible;
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        try{
            StudyMessaging.visible=false;
            alerts.edit().putString("owner",me).apply();
            mutes.edit().putLong(me+":"+room,System.currentTimeMillis()+60000L).apply();
            StudyMessaging.show(context,me,"message",room,event,System.currentTimeMillis());
            for(android.service.notification.StatusBarNotification n:nm.getActiveNotifications())assertNotEquals("chat:"+room,n.getTag());
            mutes.edit().putLong(me+":"+room,1L).apply();
            if(androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled()){
                StudyMessaging.show(context,me,"message",room,event,System.currentTimeMillis());
                boolean found=false;
                for(int i=0;i<20 && !found;i++){
                    for(android.service.notification.StatusBarNotification n:nm.getActiveNotifications())if(("chat:"+room).equals(n.getTag()))found=true;
                    android.os.SystemClock.sleep(50);
                }
                assertTrue(found);
            }
        }finally{
            nm.cancel("chat:"+room,201);
            mutes.edit().remove(me+":"+room).apply();
            alerts.edit().putString("owner",old).apply();
            StudyMessaging.visible=visible;
        }
    }
    @Test public void rejectInvalidOrWrongOwnerWithoutPosting() {
        assertFalse(StudyMessaging.validId("bad"));
        assertFalse(StudyMessaging.validId(null));
        String id=UUID.randomUUID().toString();
        assertTrue(StudyMessaging.validId(id));
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        int count=nm.getActiveNotifications().length;
        StudyMessaging.show(context,id,"message",id,id,System.currentTimeMillis());
        assertEquals(count,nm.getActiveNotifications().length);
    }
}
