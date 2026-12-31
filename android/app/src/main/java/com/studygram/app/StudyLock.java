package com.studygram.app;

import android.app.Activity;
import android.app.Dialog;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.function.Consumer;

// Device-wide, opt-in gate. Android alone handles biometrics and the screen-lock secret.
final class StudyLock {
    static final int REQUEST=6241;
    final MainActivity activity;
    final SharedPreferences prefs;
    private Dialog cover;
    private Consumer<Boolean> waiting;
    private CancellationSignal cancellation;
    StudyLock(MainActivity owner) {
        activity=owner;
        prefs=owner.getSharedPreferences("study_lock",Context.MODE_PRIVATE);
    }
    private boolean protectedRoom;
    void protectRoom(boolean value){
        protectedRoom=value;
        if(value || enabled()) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
    boolean covered(){return cover!=null && cover.isShowing();}
    boolean enabled(){return prefs.getBoolean("required",false);}
    boolean secure(){return activity.getSystemService(KeyguardManager.class).isDeviceSecure();}
    void change(boolean value, Consumer<Boolean> result){
        if(waiting!=null || !secure()){result.accept(false);return;}
        verify(ok->{
            if(ok){
                prefs.edit().putBoolean("required",value).apply();
                if(value) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else {
                    protectRoom(protectedRoom);
                    if(cover!=null){cover.dismiss();cover=null;}
                }
            }
            result.accept(ok);
        });
    }
    void shield(){
        if(!enabled() || cover!=null || activity.isFinishing() || activity.isDestroyed())return;
        activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        cover=new Dialog(activity,android.R.style.Theme_Material_NoActionBar_Fullscreen);
        cover.setCancelable(false);
        LinearLayout layout=new LinearLayout(activity);
        layout.setBackgroundColor(0xff151a27);
        layout.setGravity(Gravity.CENTER);
        layout.setOrientation(LinearLayout.VERTICAL);
        TextView title=new TextView(activity);
        title.setText(R.string.lock_title);
        title.setTextSize(22);
        title.setTextColor(0xfffafafa);
        title.setPadding(30,20,30,40);
        layout.addView(title);
        Button button=new Button(activity);
        button.setText(R.string.lock_action);
        button.setOnClickListener(view->verify(ok->{
            if(ok && cover!=null){cover.dismiss();cover=null;}
            else title.setText(secure()?R.string.lock_retry:R.string.lock_setup);
        }));
        layout.addView(button);
        cover.setContentView(layout);
        cover.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        cover.show();
    }
    void destroy(){
        waiting=null;
        if(cancellation!=null)cancellation.cancel();
        if(cover!=null)cover.dismiss();
        cover=null;
    }
    void finish(boolean ok){
        Consumer<Boolean> cb=waiting;
        waiting=null;
        cancellation=null;
        if(cb!=null)cb.accept(ok);
    }
    @SuppressWarnings("deprecation")
    private void verify(Consumer<Boolean> cb){
        if(waiting!=null)return;
        waiting=cb;
        try{
            if(!secure()){finish(false);return;}
            if(Build.VERSION.SDK_INT>=30){
                cancellation=new CancellationSignal();
                new BiometricPrompt.Builder(activity).setTitle("Verify for StudyGram")
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                    .build().authenticate(cancellation,activity.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
                        @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){finish(true);}
                        @Override public void onAuthenticationError(int error,CharSequence message){finish(false);}
                    });
            }else{
                Intent check=activity.getSystemService(KeyguardManager.class)
                    .createConfirmDeviceCredentialIntent("StudyGram","Confirm your screen lock");
                if(check==null){finish(false);return;}
                activity.startActivityForResult(check,REQUEST);
            }
        }catch(RuntimeException unavailable){finish(false);}
    }
}
