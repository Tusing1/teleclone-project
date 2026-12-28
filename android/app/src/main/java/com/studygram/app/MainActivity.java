package com.studygram.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override protected void onCreate(android.os.Bundle state) {
        registerPlugin(StudyDevicePlugin.class);
        registerPlugin(StudyFilesPlugin.class);
        super.onCreate(state);
    }
    @Override public void onResume() {
        StudyMessaging.visible = true;
        super.onResume();
    }
    @Override public void onPause() {
        StudyMessaging.visible = false;
        super.onPause();
    }
}
