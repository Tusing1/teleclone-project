package com.studygram.app;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Device-local wrapping only. The chat protocol and key identities stay unchanged. */
final class ChatKeyVault {
    private static final String ALIAS="studygram.chat.wrap.v1";
    private static synchronized SecretKey key(boolean create) throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey)ks.getKey(ALIAS,null);
        if (!create) throw new IllegalStateException();
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }
    static String process(String scope,String input,boolean opening) throws Exception {
        if(scope==null || !scope.matches("(current|history):[a-zA-Z0-9_-]{1,80}") ||
           input==null || input.isEmpty() || input.length()>512*1024) throw new IllegalArgumentException();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        byte[] body;
        if(opening) {
            byte[] raw=Base64.decode(input,Base64.NO_WRAP);
            if(raw.length<=28)throw new IllegalArgumentException();
            cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,raw,0,12));
            body=Arrays.copyOfRange(raw,12,raw.length);
        } else {
            cipher.init(Cipher.ENCRYPT_MODE,key(true));
            body=input.getBytes(StandardCharsets.UTF_8);
        }
        cipher.updateAAD(("StudyGram/1/"+scope).getBytes(StandardCharsets.UTF_8));
        byte[] result=cipher.doFinal(body);
        if(opening)return new String(result,StandardCharsets.UTF_8);
        byte[] iv=cipher.getIV();
        if(iv.length!=12)throw new IllegalStateException();
        byte[] raw=Arrays.copyOf(iv,iv.length+result.length);
        System.arraycopy(result,0,raw,iv.length,result.length);
        return Base64.encodeToString(raw,Base64.NO_WRAP);
    }
}
