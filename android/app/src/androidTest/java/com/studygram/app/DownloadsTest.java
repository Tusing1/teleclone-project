package com.studygram.app;

import android.util.Base64;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.json.JSONObject;
import java.io.File;
import java.util.UUID;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class DownloadsTest {
    private final File root=InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir();
    private final String owner="600f7c3a-63b5-4ef2-bb5d-f3334315fc51";
    private JSONObject command(String op) throws Exception{
        return new JSONObject().put("op",op).put("url","https://example.invalid/sample.pdf")
            .put("name","../../sample.pdf").put("type","application/pdf").put("cachedAt",17).put("size",262147);
    }
    private void save(StudyFilesPlugin.Store store)throws Exception {
        store.execute(command("start"));
        store.execute(command("append").put("offset",0).put("data",Base64.encodeToString(new byte[262144],Base64.NO_WRAP)));
        store.execute(command("append").put("offset",262144).put("data","YWJj"));
        store.execute(command("finish"));
    }
    @Test public void privateAtomicFiles()throws Exception{
        String id=UUID.randomUUID().toString();
        StudyFilesPlugin.Store store=new StudyFilesPlugin.Store(root,id);
        save(store);
        assertEquals(1,store.execute(command("list")).getJSONArray("files").length());
        assertFalse(new StudyFilesPlugin.Store(root,UUID.randomUUID().toString()).execute(command("info")).has("meta"));
        store.execute(command("start"));
        try{store.execute(command("finish"));fail("Partial replacement");}catch(java.io.IOException expected){}
        assertEquals("YWJj",store.execute(command("read").put("offset",262144)).getString("data"));
        store.execute(command("remove"));
        assertFalse(store.execute(command("info")).has("meta"));
        try{new StudyFilesPlugin.Store(root,"../other");fail("Invalid account");}catch(IllegalArgumentException expected){}
    }
    @Test public void prepareRestart()throws Exception{save(new StudyFilesPlugin.Store(root,owner));}
    @Test public void verifyRestart()throws Exception{
        StudyFilesPlugin.Store store=new StudyFilesPlugin.Store(root,owner);
        if(InstrumentationRegistry.getArguments().getString("afterRestart")==null)save(store);
        assertEquals("YWJj",store.execute(command("read").put("offset",262144)).getString("data"));
        assertEquals(262147,store.execute(command("info")).getJSONObject("meta").getLong("size"));
        store.execute(command("remove"));
    }
}
