package com.studygram.app;
import android.app.ApplicationExitInfo;
import static org.junit.Assert.*;
import org.junit.Test;
public class HealthTest {
    @Test public void labelProcessFailuresOnly() {
        assertEquals("native-crash", StudyHealthPlugin.category(ApplicationExitInfo.REASON_CRASH_NATIVE));
        assertEquals("android-crash", StudyHealthPlugin.category(ApplicationExitInfo.REASON_CRASH));
        assertEquals("android-anr", StudyHealthPlugin.category(ApplicationExitInfo.REASON_ANR));
        assertNull(StudyHealthPlugin.category(ApplicationExitInfo.REASON_USER_REQUESTED));
        assertNull(StudyHealthPlugin.category(ApplicationExitInfo.REASON_LOW_MEMORY));
        assertNull(StudyHealthPlugin.category(ApplicationExitInfo.REASON_EXIT_SELF));
        assertNull(StudyHealthPlugin.category(-1));
    }
}
