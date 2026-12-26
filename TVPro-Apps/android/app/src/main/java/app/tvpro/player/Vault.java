package app.tvpro.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.Arrays;
import javax.crypto.*;
import javax.crypto.spec.*;

/**
 * Encrypted storage for the source address and the playlist; both contain the provider login.
 * A random data key encrypts them, and a key that never leaves the Android Keystore wraps it.
 */
final class Vault {
    private static final String ALIAS = "tvpro-vault", MODE = "AES/GCM/NoPadding";
    private static final int CHUNK = 1 << 20;
    private final SharedPreferences prefs;
    private final File file;

    Vault(Context c) { prefs = c.getSharedPreferences("vault", Context.MODE_PRIVATE); file = new File(c.getFilesDir(), "playlist.bin"); }

    private static SecretKey master() throws GeneralSecurityException, IOException {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        Key k = ks.getKey(ALIAS, null);
        if (k != null) return (SecretKey) k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }

    private static byte[] seal(SecretKey k, byte[] b, int n) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance(MODE);
        c.init(Cipher.ENCRYPT_MODE, k);
        byte[] iv = c.getIV(), body = c.doFinal(b, 0, n), out = Arrays.copyOf(iv, 12 + body.length);
        System.arraycopy(body, 0, out, 12, body.length);
        return out;
    }

    private static byte[] open(SecretKey k, byte[] b) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance(MODE);
        c.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, b, 0, 12));
        return c.doFinal(b, 12, b.length - 12);
    }

    private SecretKey dataKey() throws GeneralSecurityException, IOException {
        String saved = prefs.getString("key", null);
        if (saved != null) return new SecretKeySpec(open(master(), Base64.decode(saved, Base64.NO_WRAP)), "AES");
        byte[] raw = new byte[32];
        new SecureRandom().nextBytes(raw);
        prefs.edit().putString("key", Base64.encodeToString(seal(master(), raw, raw.length), Base64.NO_WRAP)).commit();
        return new SecretKeySpec(raw, "AES");
    }

    synchronized void save(String source, byte[] playlist) throws GeneralSecurityException, IOException {
        SecretKey k = dataKey();
        File tmp = new File(file.getPath() + ".tmp");
        try (DataOutputStream out = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(tmp)))) {
            for (int at = 0; at < playlist.length; at += CHUNK) {
                byte[] part = Arrays.copyOfRange(playlist, at, Math.min(playlist.length, at + CHUNK)), sealed = seal(k, part, part.length);
                out.writeInt(sealed.length);
                out.write(sealed);
            }
        }
        if (!tmp.renameTo(file)) throw new IOException("Could not save the playlist");
        byte[] s = source.getBytes(StandardCharsets.UTF_8);
        prefs.edit().putString("source", Base64.encodeToString(seal(k, s, s.length), Base64.NO_WRAP)).commit();
    }

    boolean has() { return prefs.contains("source") && file.exists(); }

    synchronized String source() throws GeneralSecurityException, IOException {
        return new String(open(dataKey(), Base64.decode(prefs.getString("source", ""), Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    synchronized byte[] playlist() throws GeneralSecurityException, IOException {
        SecretKey k = dataKey();
        ByteArrayOutputStream all = new ByteArrayOutputStream((int) file.length());
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(file)))) {
            while (true) {
                int n;
                try { n = in.readInt(); } catch (EOFException e) { break; }
                byte[] b = new byte[n];
                in.readFully(b);
                all.write(open(k, b));
            }
        }
        return all.toByteArray();
    }

    synchronized void clear() {
        file.delete();
        prefs.edit().clear().commit();
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(ALIAS); } catch (GeneralSecurityException | IOException ignored) { }
    }
}
