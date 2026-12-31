package com.studygram.app;

import android.Manifest;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.provider.Settings;
import android.app.NotificationManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.lang.ref.WeakReference;

@CapacitorPlugin(name="StudyDevice", permissions=@Permission(alias="alerts",strings={Manifest.permission.POST_NOTIFICATIONS}))
public class StudyDevicePlugin extends Plugin {
    private static final java.util.concurrent.ExecutorService vaultWorker =
        java.util.concurrent.Executors.newSingleThreadExecutor();
    @PluginMethod public void protectChatKey(PluginCall call) {
        vaultWorker.execute(() -> {
            try {
                String result = ChatKeyVault.process(call.getString("scope"),call.getString("input"),
                    call.getBoolean("opening",false));
                JSObject data=new JSObject();
                data.put("output",result);
                call.resolve(data);
            } catch (Exception e) {
                call.reject("Unable to access your device key. Keep app data intact and retry.");
            }
        });
    }
    @PluginMethod public void onWifi(PluginCall call){
        android.net.ConnectivityManager cm=getContext().getSystemService(android.net.ConnectivityManager.class);
        android.net.NetworkCapabilities caps=cm.getNetworkCapabilities(cm.getActiveNetwork());
        JSObject result=new JSObject();
        result.put("allowed",caps!=null && caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)
            && caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            && caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED));
        call.resolve(result);
    }
    @PluginMethod public void shield(PluginCall call) {
        MainActivity activity=(MainActivity)getActivity();
        if(activity==null){call.reject("No window");return;}
        activity.runOnUiThread(()->{
            if(activity.lock==null || activity.isDestroyed()){call.reject("No window");return;}
            activity.lock.protectRoom(Boolean.TRUE.equals(call.getBoolean("enabled")));
            call.resolve();
        });
    }
    @PluginMethod public void appLock(PluginCall call) {
        MainActivity a=(MainActivity)getActivity();
        a.runOnUiThread(()->{
            if(a.lock==null){call.reject("StudyGram is starting.");return;}
            Boolean enable=call.getBoolean("enabled");
            if(enable==null){
                JSObject state=new JSObject();
                state.put("enabled",a.lock.enabled());
                state.put("available",a.lock.secure());
                call.resolve(state);
            }else a.lock.change(enable,ok->{
                if(!ok){call.reject("Android did not confirm the screen lock.");return;}
                JSObject state=new JSObject();
                state.put("enabled",enable);state.put("available",true);
                call.resolve(state);
            });
        });
    }
    @PluginMethod public void reminder(PluginCall call) {
        try{
            if(StudyReminder.schedule(getContext(),call.getString("owner"),call.getString("id"),call.getLong("time",0L)))call.resolve();
            else call.reject("Enable notifications for reminders.");
        }catch(RuntimeException e){call.reject("Reminder unavailable.");}
    }
    @PluginMethod public void cancelReminders(PluginCall call) {
        String owner=call.getString("owner");
        if(StudyMessaging.validId(owner))StudyReminder.cancelAll(getContext(),owner);
        call.resolve();
    }
    @PluginMethod public void mute(PluginCall call) {
        String owner=call.getString("owner"),chat=call.getString("chat");
        if(!StudyMessaging.validId(owner)||!StudyMessaging.validId(chat)){call.reject("Invalid chat");return;}
        getContext().getSharedPreferences("study_mutes",Context.MODE_PRIVATE).edit()
            .putLong(owner+":"+chat,call.getLong("until",0L)).apply();
        call.resolve();
    }
    private static WeakReference<StudyDevicePlugin> live=new WeakReference<>(null);
    private SharedPreferences prefs(){return getContext().getSharedPreferences(StudyMessaging.PREFS,Context.MODE_PRIVATE);}
    private boolean configured(){return !FirebaseApp.getApps(getContext()).isEmpty();}
    private boolean permitted(){return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();}
    private JSObject pending;
    private boolean foreground;
    static String invitationUrl(String code, boolean quiz, boolean invite) {
        String base="https://studdybuddyapp.com/";
        if (invite && !code.matches("[0-9a-f]{16}")) {
            if (!code.matches("[A-Za-z0-9_-]{4,128}")) throw new IllegalArgumentException();
            return base+"invite/"+code;
        }
        if (!invite && !code.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"))
            throw new IllegalArgumentException();
        String hex=code.replace("-","");
        byte[] bytes=new byte[hex.length()/2];
        for(int i=0;i<bytes.length;i++) bytes[i]=(byte)Integer.parseInt(hex.substring(2*i,2*i+2),16);
        return base+(invite?"i#":quiz?"q#":"p#")+android.util.Base64.encodeToString(bytes,
            android.util.Base64.URL_SAFE | android.util.Base64.NO_PADDING | android.util.Base64.NO_WRAP);
    }

    static android.content.ClipData invitationClip(String link) {
        android.content.ClipData clip=android.content.ClipData.newPlainText("StudyGram invitation",link);
        android.os.PersistableBundle extras=new android.os.PersistableBundle();
        extras.putBoolean("android.content.extra.IS_SENSITIVE",true);
        clip.getDescription().setExtras(extras);
        return clip;
    }

    @PluginMethod public void shareProfile(PluginCall call) {
        try {
            boolean quiz=Boolean.TRUE.equals(call.getBoolean("quiz",false));
            String link=invitationUrl(call.getString("code"),quiz,Boolean.TRUE.equals(call.getBoolean("invite",false)));
            if (Boolean.TRUE.equals(call.getBoolean("copy",false))) {
                getContext().getSystemService(android.content.ClipboardManager.class).setPrimaryClip(invitationClip(link));
                call.resolve();
                return;
            }
            Intent share=new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT,link);
            getActivity().startActivity(Intent.createChooser(share,quiz?"Share study quiz":"Share my StudyGram profile"));
            call.resolve();
        } catch(Exception error) { call.reject("Copy your link instead."); }
    }
    @Override public void load(){
        live=new WeakReference<>(this);
        StudyMessaging.channels(getContext());
        capture(getActivity().getIntent());
    }
    static void renewIfVisible(){
        StudyDevicePlugin p=live.get();
        if(p!=null && StudyMessaging.visible) p.notifyListeners("renew",new JSObject());
    }
    @Override protected void handleOnResume(){foreground=true;renewIfVisible();}
    @Override protected void handleOnPause(){foreground=false;}
    @Override protected void handleOnDestroy(){
        getContext().stopService(new Intent(getContext(),AudioService.class));
        if (live.get()==this && playbackRequested) PlaybackService.requestStop(getContext());
        resetOutput();
        if(live.get()==this) live.clear();
    }
    @Override protected void handleOnNewIntent(Intent i){capture(i);}
    private synchronized void capture(Intent i){
        if(i==null || !"com.studygram.OPEN".equals(i.getAction())) return;
        String chat=i.getStringExtra("chat"), owner=i.getStringExtra("owner"), call=i.getStringExtra("call");
        if(!StudyMessaging.validId(chat) || !StudyMessaging.validId(owner) || !owner.equals(prefs().getString("owner",null))) return;
        String message=i.getStringExtra("message");
        pending=new JSObject().put("message",StudyMessaging.validId(message)?message:"").put("chat",chat).put("owner",owner).put("call",StudyMessaging.validId(call)?call:"");
        i.setAction(null);
        notifyListeners("open",new JSObject());
    }
    @PluginMethod public synchronized void consume(PluginCall c){
        JSObject payload=pending;
        pending=null;
        c.resolve(payload==null?new JSObject():payload);
    }
    static boolean control(String event,String command,long position){
        StudyDevicePlugin p=live.get();
        if(p==null || !p.hasListeners(event)) return false;
        p.notifyListeners(event,new JSObject().put("action",command).put("position",position));
        return true;
    }
    @PluginMethod public void notificationSettings(PluginCall c){
        Intent i=Build.VERSION.SDK_INT>=26 ?
            new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getContext().getPackageName()) :
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+getContext().getPackageName()));
        try { getActivity().startActivity(i); c.resolve(); }
        catch(RuntimeException e){ c.reject("Open StudyGram in Android notification settings."); }
    }
    private volatile boolean playbackRequested;
    @PluginMethod public void playback(PluginCall c){
        Intent i=new Intent(getContext(),PlaybackService.class);
        if(c.getBoolean("stop",false)){
            if(playbackRequested) PlaybackService.requestStop(getContext());
            playbackRequested=false;
            c.resolve();
            return;
        }
        boolean playing=c.getBoolean("playing",false);
        i.putExtra("playing",playing).putExtra("title",c.getString("title","StudyGram audio"))
            .putExtra("duration",c.getLong("duration",0L)).putExtra("position",c.getLong("position",0L))
            .putExtra("speed",c.getDouble("speed",1.0).floatValue());
        try {
            if(playing) {
                ContextCompat.startForegroundService(getContext(),i);
                playbackRequested=true;
            }
            else getContext().startService(i);
            c.resolve();
        } catch(RuntimeException e){ c.reject("Open StudyGram to resume the player."); }
    }
    private boolean routing, oldSpeaker;
    private void resetOutput(){
        if(!routing) return;
        routing=false;
        AudioManager manager=getContext().getSystemService(AudioManager.class);
        try {
            if(Build.VERSION.SDK_INT>=31) manager.clearCommunicationDevice();
            else manager.setSpeakerphoneOn(oldSpeaker);
            manager.setMode(AudioManager.MODE_NORMAL);
        } catch(RuntimeException ignored){}
    }
    @PluginMethod public void output(PluginCall c){
        getActivity().runOnUiThread(()->{
            String choice=c.getString("route","auto");
            if(choice.equals("reset")){resetOutput();c.resolve();return;}
            AudioManager manager=getContext().getSystemService(AudioManager.class);
            try {
                if(!routing){
                    oldSpeaker=manager.isSpeakerphoneOn();
                    manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    routing=true;
                }
                JSArray options=new JSArray();
                if(Build.VERSION.SDK_INT>=31){
                    AudioDeviceInfo ear=null,speaker=null,external=null;
                    for(AudioDeviceInfo d:manager.getAvailableCommunicationDevices()){
                        int type=d.getType();
                        if(type==AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) ear=d;
                        else if(type==AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) speaker=d;
                        else if(type==AudioDeviceInfo.TYPE_BLUETOOTH_SCO || type==AudioDeviceInfo.TYPE_BLE_HEADSET ||
                            type==AudioDeviceInfo.TYPE_WIRED_HEADSET || type==AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                            type==AudioDeviceInfo.TYPE_USB_HEADSET || type==AudioDeviceInfo.TYPE_HEARING_AID) external=d;
                    }
                    if(ear!=null) options.put("Phone");
                    if(speaker!=null) options.put("Speaker");
                    if(external!=null) options.put("Headset");
                    AudioDeviceInfo selected=choice.equals("Speaker") ? speaker : choice.equals("Phone") ? ear :
                        choice.equals("Headset") ? external : external!=null ? external : choice.equals("room") && speaker!=null ? speaker : ear!=null ? ear : speaker;
                    if(selected==null || !manager.setCommunicationDevice(selected)){
                        c.reject("Output unavailable. Check connected devices and retry.");return;
                    }
                    choice=selected==ear ? "Phone" : selected==speaker ? "Speaker" : "Headset";
                } else {
                    options.put("Phone / wired");options.put("Speaker");
                    manager.setSpeakerphoneOn(choice.equals("Speaker"));
                    choice=manager.isSpeakerphoneOn() ? "Speaker" : "Phone / wired";
                }
                c.resolve(new JSObject().put("route",choice).put("options",options));
            } catch(RuntimeException e){resetOutput();c.reject("Audio output unavailable on this device.");}
        });
    }
    static Intent meetIntent(String code) {
        if (code == null || !code.matches("[a-z]{3}-[a-z]{4}-[a-z]{3}")) return null;
        return new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("https://meet.google.com/" + code))
            .addCategory(Intent.CATEGORY_BROWSABLE);
    }
    @PluginMethod public void openMeet(PluginCall c) {
        Intent target = meetIntent(c.getString("code"));
        if (target == null) { c.reject("Invalid meeting code."); return; }
        getActivity().runOnUiThread(() -> {
            try { getActivity().startActivity(target); c.resolve(); }
            catch (ActivityNotFoundException | SecurityException e) { c.reject("No meeting app or browser available."); }
        });
    }
    @PluginMethod public void audio(PluginCall c){
        getActivity().runOnUiThread(()->{
            Intent i=new Intent(getContext(),AudioService.class);
            if(!c.getBoolean("active",false)){getContext().stopService(i);c.resolve();return;}
            boolean listen=c.getBoolean("listen",false);
            i.putExtra("listen",listen);
            if(!foreground || (!listen && getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)){
                c.reject("Return to the call and allow microphone access."); return;
            }
            try { ContextCompat.startForegroundService(getContext(),i); c.resolve(); }
            catch(RuntimeException e){c.reject("Keep StudyGram open during this call.");}
        });
    }
    @PluginMethod public void callCue(PluginCall c){
        String owner=c.getString("owner"),chat=c.getString("chat"),event=c.getString("event");
        if(StudyMessaging.validId(owner) && owner.equals(prefs().getString("owner",null)) &&
           StudyMessaging.validId(chat) && StudyMessaging.validId(event) &&
           getContext().getSharedPreferences("study_audio_events",Context.MODE_PRIVATE)
               .getLong(owner+":"+chat+":"+event,0L)>=0L) StudyAlerts.cue(getContext(),true);
        c.resolve();
    }
    @PluginMethod public void status(PluginCall c){
        c.resolve(new JSObject().put("configured",configured()).put("allowed",permitted())
            .put("owner",prefs().getString("owner","")).put("renew",prefs().getBoolean("renew",false)));
    }
    @PluginMethod public void token(PluginCall c){
        if(!configured()){c.reject("Firebase is missing from this build.");return;}
        if(Build.VERSION.SDK_INT>=33 && !permitted() && c.getBoolean("prompt",false)){
            requestPermissionForAlias("alerts",c,"afterPermission");return;
        }
        afterPermission(c);
    }
    @PermissionCallback private void afterPermission(PluginCall c){
        if(!permitted()){c.reject("Allow notifications in Android settings first.");return;}
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t->{
            if(!t.isSuccessful()){c.reject("Could not register with Google Play services.");return;}
            c.resolve(new JSObject().put("token",t.getResult()));
        });
    }
    @PluginMethod public void dismissRead(PluginCall c){
        StudyMessaging.dismissRead(getContext(),c.getString("owner"),c.getString("chat"),c.getString("event"));
        c.resolve();
    }
    @PluginMethod public void activate(PluginCall c){
        String owner=c.getString("owner");
        if(!configured() || !permitted() || !StudyMessaging.validId(owner)){c.reject("Invalid registration");return;}
        prefs().edit().putString("owner",owner).putBoolean("renew",false).apply();
        FirebaseMessaging.getInstance().setAutoInitEnabled(true);
        c.resolve();
    }
    @PluginMethod public synchronized void disable(PluginCall c){
        pending=null;
        prefs().edit().clear().apply();
        NotificationManager nm=getContext().getSystemService(NotificationManager.class);
        for(android.service.notification.StatusBarNotification n:nm.getActiveNotifications())
            if(n.getId()==201) nm.cancel(n.getTag(),201);
        if(configured()){
            FirebaseMessaging messaging=FirebaseMessaging.getInstance();
            messaging.setAutoInitEnabled(false);
            messaging.deleteToken().addOnCompleteListener(t->c.resolve());
        } else c.resolve();
    }
}
