package com.studygram.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    StudyLock lock;
    @Override protected void onCreate(android.os.Bundle state) {
        registerPlugin(StudyHealthPlugin.class);
        registerPlugin(StudyDevicePlugin.class);
        registerPlugin(StudyFilesPlugin.class);
        super.onCreate(state);
        lock=new StudyLock(this);
        lock.shield();
    }
    @Override public void onResume() {
        StudyMessaging.visible = true;
        super.onResume();
    }
    @Override public void onStop(){
        if(lock!=null)lock.shield();
        super.onStop();
    }
    @Override public void onDestroy(){
        if(lock!=null)lock.destroy();
        super.onDestroy();
    }
    @Override public void onActivityResult(int request,int result,android.content.Intent intent){
        if(request==StudyLock.REQUEST && lock!=null){lock.finish(result==RESULT_OK);return;}
        super.onActivityResult(request,result,intent);
    }
    @Override public void onPause() {
        StudyMessaging.visible = false;
        super.onPause();
    }
}
