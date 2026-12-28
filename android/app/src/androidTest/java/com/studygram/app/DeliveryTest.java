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
    @Test public void firebaseIsOptIn() {
        assertEquals("studygram-21ce2",FirebaseApp.getInstance().getOptions().getProjectId());
        assertFalse(FirebaseMessaging.getInstance().isAutoInitEnabled());
    }
    @Test public void localServicesArePrivate() throws Exception {
        for (Class<?> cls:new Class[]{StudyMessaging.class,AudioService.class}) {
            ServiceInfo info=context.getPackageManager().getServiceInfo(new ComponentName(context,cls),0);
            assertFalse(info.exported);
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
