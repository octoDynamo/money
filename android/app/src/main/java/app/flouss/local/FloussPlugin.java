package app.flouss.local;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.security.keystore.StrongBoxUnavailableException;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Native side of the Flouss Android app.
 *
 * getDatabaseKey: the 32-byte key the web layer encrypts the database with. It is generated once with
 * SecureRandom and stored only wrapped (AES-256-GCM) by a key that lives in the Android Keystore —
 * in StrongBox secure hardware when the phone has it — and can never be exported. The wrapped blob
 * sits in the app's private storage, which is excluded from every backup (see the manifest).
 *
 * saveFile: lets you pick where an (already encrypted) backup is written, via Android's file picker.
 *
 * takeQuickText / "quickText": text from the Quick Add shortcut or from sharing text to Flouss.
 */
@CapacitorPlugin(name = "Flouss")
public class FloussPlugin extends Plugin {

    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String WRAP_ALIAS = "flouss.db.wrap.v1";
    private static final String PREFS = "flouss.vault";
    private static final String PREF_WRAPPED = "db_key_wrapped_v1";
    private static final int GCM_IV = 12;
    private static final int GCM_TAG_BITS = 128;
    private static final byte[] AAD = "flouss/db-key/v1".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    private static final int MAX_BACKUP_BYTES = 200 * 1024 * 1024;

    private static String pendingQuickText = null;
    private static boolean pendingQuick = false;
    private static FloussPlugin instance = null;

    private byte[] pendingSave = null;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
    }

    // ---- Database key ----------------------------------------------------------------------

    @PluginMethod
    public void getDatabaseKey(PluginCall call) {
        byte[] key = null;
        try {
            key = loadOrCreateKey(getContext());
            JSObject out = new JSObject();
            out.put("key", Base64.encodeToString(key, Base64.NO_WRAP));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("The secure key store couldn't open your data key.", "VAULT_UNAVAILABLE", e);
        } finally {
            if (key != null) Arrays.fill(key, (byte) 0);
        }
    }

    // Only used by "Start over" after the key stopped working: forgets it so a new one is made.
    @PluginMethod
    public void resetDatabaseKey(PluginCall call) {
        try {
            synchronized (FloussPlugin.class) {
                getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().commit();
                KeyStore ks = KeyStore.getInstance(KEYSTORE);
                ks.load(null);
                if (ks.containsAlias(WRAP_ALIAS)) ks.deleteEntry(WRAP_ALIAS);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't reset the key.", e);
        }
    }

    private static synchronized byte[] loadOrCreateKey(Context context) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String stored = prefs.getString(PREF_WRAPPED, null);
        SecretKey wrap = wrappingKey(stored == null);
        if (stored != null) {
            byte[] blob = Base64.decode(stored, Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, wrap, new GCMParameterSpec(GCM_TAG_BITS, blob, 0, GCM_IV));
            cipher.updateAAD(AAD);
            byte[] key = cipher.doFinal(blob, GCM_IV, blob.length - GCM_IV);
            if (key.length != 32) throw new IllegalStateException("Bad key length");
            return key;
        }
        byte[] key = new byte[32];
        new SecureRandom().nextBytes(key);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, wrap); // the Keystore picks a fresh random IV
        cipher.updateAAD(AAD);
        byte[] sealed = cipher.doFinal(key);
        byte[] iv = cipher.getIV();
        byte[] blob = ByteBuffer.allocate(iv.length + sealed.length).put(iv).put(sealed).array();
        if (!prefs.edit().putString(PREF_WRAPPED, Base64.encodeToString(blob, Base64.NO_WRAP)).commit()) {
            throw new IllegalStateException("Couldn't store the wrapped key");
        }
        return key;
    }

    // The Keystore key that wraps the database key. Created once; never leaves secure hardware.
    private static SecretKey wrappingKey(boolean mayCreate) throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        KeyStore.Entry entry = ks.getEntry(WRAP_ALIAS, null);
        if (entry instanceof KeyStore.SecretKeyEntry) return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
        if (!mayCreate) throw new IllegalStateException("The wrapping key is gone (secure storage was reset)");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                return generate(true);
            } catch (StrongBoxUnavailableException e) {
                // No StrongBox chip: fall back to the regular (TEE-backed) Keystore.
            }
        }
        return generate(false);
    }

    private static SecretKey generate(boolean strongBox) throws Exception {
        KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(WRAP_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true);
        if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setUnlockedDeviceRequired(false);
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        gen.init(spec.build());
        return gen.generateKey();
    }

    // ---- Save a backup file ----------------------------------------------------------------

    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "flouss-backup.flouss");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data");
        if (data == null) {
            call.reject("No data");
            return;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.NO_WRAP);
        } catch (IllegalArgumentException e) {
            call.reject("Bad data");
            return;
        }
        if (bytes.length > MAX_BACKUP_BYTES) {
            call.reject("Backup too large");
            return;
        }
        // Only a plain file name: no paths.
        name = name.replaceAll("[^A-Za-z0-9._-]", "_");
        pendingSave = bytes;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "onSaveFilePicked");
    }

    @ActivityCallback
    private void onSaveFilePicked(PluginCall call, ActivityResult result) {
        byte[] bytes = pendingSave;
        pendingSave = null;
        if (call == null) return;
        JSObject out = new JSObject();
        Uri uri = result.getData() != null ? result.getData().getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || bytes == null) {
            out.put("saved", false);
            call.resolve(out);
            return;
        }
        try (OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (os == null) throw new IllegalStateException("Can't open the file");
            os.write(bytes);
            out.put("saved", true);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Couldn't write the backup file.", e);
        } finally {
            Arrays.fill(bytes, (byte) 0);
        }
    }

    // ---- Quick Add text ----------------------------------------------------------------------

    /** Called by MainActivity for the launch intent and for every new intent. */
    static void deliverQuickText(String text) {
        FloussPlugin p = instance;
        if (p != null && p.hasListeners("quickText")) {
            JSObject data = new JSObject();
            data.put("text", text == null ? "" : text);
            p.notifyListeners("quickText", data);
        } else {
            pendingQuick = true;
            pendingQuickText = text;
        }
    }

    @PluginMethod
    public void takeQuickText(PluginCall call) {
        JSObject out = new JSObject();
        out.put("present", pendingQuick);
        out.put("text", pendingQuickText == null ? "" : pendingQuickText);
        pendingQuick = false;
        pendingQuickText = null;
        call.resolve(out);
    }
}
