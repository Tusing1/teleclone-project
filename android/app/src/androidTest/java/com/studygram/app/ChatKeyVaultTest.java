package com.studygram.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class ChatKeyVaultTest {
    @Test public void roundTripAndFreshNonces() throws Exception {
        String a=ChatKeyVault.process("current:test","mock backup value",false);
        String b=ChatKeyVault.process("current:test","mock backup value",false);
        assertNotEquals(a,b);
        assertFalse(a.contains("mock"));
        assertEquals("mock backup value",ChatKeyVault.process("current:test",a,true));
    }
    @Test public void wrongAccountAndWrongPurposeRejected() throws Exception {
        String sealed=ChatKeyVault.process("current:test","mock value",false);
        for(String other:new String[]{"current:another","history:test"}){
            try{ChatKeyVault.process(other,sealed,true);fail("wrong scope");}
            catch(Exception expected){}
        }
    }
}
