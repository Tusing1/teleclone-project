package com.studygram.app;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.*;
import android.media.session.*;
import android.os.*;

// Controls only. The account-scoped player owns the audio and saved position.
public final class PlaybackService extends Service {
    static final String CHANNEL = "study_playback";
    static final int ID = 302;
    private MediaSession session;
    // Keep cleanup from a previous session from removing a newer player's controls.
    private static long sessionNumber;
    private long number;
    static void requestStop(Context context) {
        // Serialize a quick tap on Stop behind the pending foreground start.
        // stopService() between enqueue and startForeground() can crash Android.
        Intent stop = new Intent(context,PlaybackService.class).setAction("finish-playback");
        try { context.startService(stop); }
        catch (IllegalStateException background) { context.stopService(stop); }
    }
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable expire = this::stopSelf;
    private boolean playing;
    // The WebView audio element owns media focus. A second focus owner here
    // would pause the very player controlled by this notification.
    private final BroadcastReceiver unplug = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (playing && AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) command("pause",0);
        }
    };
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onCreate() {
        super.onCreate();
        number = ++sessionNumber;
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL,"Audio player",NotificationManager.IMPORTANCE_LOW));
        }
        androidx.core.content.ContextCompat.registerReceiver(this,unplug,new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
        session = new MediaSession(this,"StudyGram");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { command("play",0); }
            @Override public void onPause() { command("pause",0); }
            @Override public void onStop() { command("stop",0); }
            @Override public void onSeekTo(long position) { command("seek",position); }
            @Override public void onRewind() { command("back",0); }
            @Override public void onFastForward() { command("forward",0); }
        });
    }
    private void command(String action,long position) {
        if (!StudyDevicePlugin.control("player",action,position) || action.equals("stop")) stopSelf();
    }
    private Notification.Action button(int icon,String title,String action) {
        Intent i = new Intent(this,PlaybackService.class).setAction(action);
        return new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this,icon),title,
            PendingIntent.getService(this,0,i,PendingIntent.FLAG_IMMUTABLE)).build();
    }
    @Override public int onStartCommand(Intent i,int flags,int startId) {
        if (i == null) { stopSelf(); return START_NOT_STICKY; }
        if ("finish-playback".equals(i.getAction())) {
            stopSelfResult(startId);
            return START_NOT_STICKY;
        }
        if (i.getAction()!=null) {
            if (session.isActive()) command(i.getAction(),0); else stopSelf();
            return START_NOT_STICKY;
        }
        handler.removeCallbacks(expire);
        playing=i.getBooleanExtra("playing",false);
        if (!playing && !session.isActive()) { stopSelf(); return START_NOT_STICKY; }
        String title=i.getStringExtra("title");
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE,title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST,"StudyGram")
            .putLong(MediaMetadata.METADATA_KEY_DURATION,i.getLongExtra("duration",0)).build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE |
                PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP | PlaybackState.ACTION_REWIND | PlaybackState.ACTION_FAST_FORWARD)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,i.getLongExtra("position",0),
                playing ? i.getFloatExtra("speed",1f) : 0f).build());
        Intent open=new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        session.setSessionActivity(PendingIntent.getActivity(this,ID,open,PendingIntent.FLAG_IMMUTABLE));
        session.setActive(true);
        Notification.Builder builder=Build.VERSION.SDK_INT>=26 ? new Notification.Builder(this,CHANNEL) : new Notification.Builder(this);
        Notification n=builder.setSmallIcon(R.drawable.ic_studygram).setContentTitle(title).setContentText("StudyGram")
            .setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(playing)
            .setContentIntent(session.getController().getSessionActivity())
            .addAction(button(android.R.drawable.ic_media_rew,"Back 15 seconds","back"))
            .addAction(playing ? button(android.R.drawable.ic_media_pause,"Pause","pause") : button(android.R.drawable.ic_media_play,"Play","play"))
            .addAction(button(android.R.drawable.ic_media_ff,"Ahead 15 seconds","forward"))
            .addAction(button(android.R.drawable.ic_menu_close_clear_cancel,"Stop","stop"))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0,1,2)).build();
        try {
            if (playing) {
                if (Build.VERSION.SDK_INT>=29) startForeground(ID,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                else startForeground(ID,n);
            } else {
                // Keep the paused notice tied to the service so teardown also
                // retires a pending notification update on slow devices.
                if (Build.VERSION.SDK_INT >= 33) stopForeground(STOP_FOREGROUND_LEGACY);
                else stopForeground(false);
                getSystemService(NotificationManager.class).notify(ID,n);
                handler.postDelayed(expire,300000);
            }
        } catch (RuntimeException e) { stopSelf(); }
        return START_NOT_STICKY;
    }
    @Override public void onDestroy() {
        handler.removeCallbacks(expire);
        unregisterReceiver(unplug);
        session.release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.cancel(ID);
        // Android can finish posting the paused update after the first cancel.
        final long closing = number;
        handler.postDelayed(() -> {
            if (sessionNumber == closing) manager.cancel(ID);
        }, 750);
        super.onDestroy();
    }
}
