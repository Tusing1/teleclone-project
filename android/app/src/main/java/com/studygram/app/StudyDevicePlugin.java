package com.studygram.app;

import android.Manifest;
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
    private static WeakReference<StudyDevicePlugin> live=new WeakReference<>(null);
    private SharedPreferences prefs(){return getContext().getSharedPreferences(StudyMessaging.PREFS,Context.MODE_PRIVATE);}
    private boolean configured(){return !FirebaseApp.getApps(getContext()).isEmpty();}
    private boolean permitted(){return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();}
    private JSObject pending;
    private boolean foreground;
    @PluginMethod public void shareProfile(PluginCall call) {
        try {
            String code=java.util.UUID.fromString(call.getString("code")).toString();
            Intent share=new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT,"https://studdybuddyapp.com/profile#"+code);
            getActivity().startActivity(Intent.createChooser(share,"Share my StudyGram profile"));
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
        if(live.get()==this) live.clear();
    }
    @Override protected void handleOnNewIntent(Intent i){capture(i);}
    private synchronized void capture(Intent i){
        if(i==null || !"com.studygram.OPEN".equals(i.getAction())) return;
        String chat=i.getStringExtra("chat"), owner=i.getStringExtra("owner"), call=i.getStringExtra("call");
        if(!StudyMessaging.validId(chat) || !StudyMessaging.validId(owner) || !owner.equals(prefs().getString("owner",null))) return;
        pending=new JSObject().put("chat",chat).put("owner",owner).put("call",StudyMessaging.validId(call)?call:"");
        i.setAction(null);
        notifyListeners("open",new JSObject());
    }
    @PluginMethod public synchronized void consume(PluginCall c){
        JSObject payload=pending;
        pending=null;
        c.resolve(payload==null?new JSObject():payload);
    }
    @PluginMethod public void audio(PluginCall c){
        getActivity().runOnUiThread(()->{
            Intent i=new Intent(getContext(),AudioService.class);
            if(!c.getBoolean("active",false)){getContext().stopService(i);c.resolve();return;}
            if(!foreground || getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                c.reject("Return to the call and allow microphone access."); return;
            }
            try { ContextCompat.startForegroundService(getContext(),i); c.resolve(); }
            catch(RuntimeException e){c.reject("Keep StudyGram open during this call.");}
        });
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
