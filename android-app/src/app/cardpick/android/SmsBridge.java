package app.cardpick.android;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Exposes safe, local-only SMS inbox reading, dedicated app-folder backup,
 * Google Drive share-save, cache clearing, and native PKCE Google OAuth
 * to CardPick WebView as window.CardPickNative.
 */
public class SmsBridge {
    public static final int REQ_SMS_PERMS = 1001;
    private static final String PREFS_APP = "cardpick_native_prefs";
    private static final String KEY_BACKUP_TS = "last_app_backup_ts";
    private static final String KEY_BACKUP_SIZE = "last_app_backup_size";
    private static final String KEY_ANDROID_CLIENT_ID = "android_google_client_id";
    private static final String KEY_PKCE_VERIFIER = "oauth_pkce_verifier";
    private static final String KEY_OAUTH_STATE = "oauth_state";
    private static final String KEY_OAUTH_CLIENT = "oauth_client_id";
    private static final String KEY_ENC_REFRESH = "oauth_enc_refresh_token";
    private static final String KEY_ENC_REFRESH_IV = "oauth_enc_refresh_iv";
    private static final String KEYSTORE_ALIAS = "cardpick_oauth_refresh_key";
    private static final String REDIRECT_URI = "app.cardpick.android:/oauth2redirect";
    private static final String OAUTH_SCOPES = "openid email https://www.googleapis.com/auth/drive.appdata";

    public interface AuthCallback {
        void onAuthResult(String jsonResult);
    }

    public interface OriginVerifier {
        boolean isAllowed();
    }

    private final Activity activity;
    private final OriginVerifier originVerifier;
    private final Runnable clearCacheAction;
    private final AuthCallback authCallback;

    public SmsBridge(Activity activity, OriginVerifier originVerifier, Runnable clearCacheAction, AuthCallback authCallback) {
        this.activity = activity;
        this.originVerifier = originVerifier;
        this.clearCacheAction = clearCacheAction;
        this.authCallback = authCallback;
    }

    private boolean isCallerAllowed() {
        return originVerifier != null && originVerifier.isAllowed();
    }

    private SharedPreferences prefs() {
        return activity.getSharedPreferences(PREFS_APP, Context.MODE_PRIVATE);
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return isCallerAllowed();
    }

    @JavascriptInterface
    public String getAppVersion() {
        if (!isCallerAllowed()) return "";
        try {
            return activity.getPackageManager()
                .getPackageInfo(activity.getPackageName(), 0)
                .versionName;
        } catch (Exception e) {
            return "unknown";
        }
    }

    @JavascriptInterface
    public boolean supportsNativeGoogleAuth() {
        return isCallerAllowed();
    }

    @JavascriptInterface
    public boolean hasNotificationPermission() {
        if (!isCallerAllowed()) return false;
        return NotificationHelper.hasPermission(activity);
    }

    @JavascriptInterface
    public void requestNotificationPermission() {
        if (!isCallerAllowed()) return;
        NotificationHelper.requestPermission(activity);
    }

    @JavascriptInterface
    public boolean showNotification(String title, String body) {
        if (!isCallerAllowed()) return false;
        return NotificationHelper.show(activity, title, body);
    }

    @JavascriptInterface
    public boolean hasNotificationListenerAccess() {
        if (!isCallerAllowed()) return false;
        try {
            String flat = Settings.Secure.getString(
                activity.getContentResolver(),
                "enabled_notification_listeners"
            );
            return flat != null && flat.contains(activity.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public void openNotificationListenerSettings() {
        if (!isCallerAllowed()) return;
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
        } catch (Exception ignored) {
            // Ignore missing settings activity
        }
    }

    private SecretKey getOrCreateKeystoreKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEYSTORE_ALIAS)) {
            KeyStore.SecretKeyEntry entry = (KeyStore.SecretKeyEntry) ks.getEntry(KEYSTORE_ALIAS, null);
            if (entry != null) return entry.getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(
            new KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return kg.generateKey();
    }

    private void storeRefreshTokenSecure(String refreshToken) {
        if (refreshToken == null || refreshToken.trim().isEmpty()) return;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKeystoreKey());
            byte[] iv = cipher.getIV();
            byte[] encrypted = cipher.doFinal(refreshToken.trim().getBytes(StandardCharsets.UTF_8));
            prefs().edit()
                .putString(KEY_ENC_REFRESH, Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .putString(KEY_ENC_REFRESH_IV, Base64.encodeToString(iv, Base64.NO_WRAP))
                .apply();
        } catch (Exception ignored) {
            // Never fall back to plaintext storage
        }
    }

    private String loadRefreshTokenSecure() {
        try {
            String encB64 = prefs().getString(KEY_ENC_REFRESH, "");
            String ivB64 = prefs().getString(KEY_ENC_REFRESH_IV, "");
            if (encB64 == null || encB64.isEmpty() || ivB64 == null || ivB64.isEmpty()) {
                return null;
            }
            byte[] enc = Base64.decode(encB64, Base64.NO_WRAP);
            byte[] iv = Base64.decode(ivB64, Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKeystoreKey(), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(enc), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public boolean hasNativeRefreshToken() {
        if (!isCallerAllowed()) return false;
        String enc = prefs().getString(KEY_ENC_REFRESH, "");
        return enc != null && !enc.isEmpty();
    }

    @JavascriptInterface
    public void clearNativeGoogleSession() {
        if (!isCallerAllowed()) return;
        prefs().edit()
            .remove(KEY_ENC_REFRESH)
            .remove(KEY_ENC_REFRESH_IV)
            .remove(KEY_PKCE_VERIFIER)
            .remove(KEY_OAUTH_STATE)
            .apply();
    }

    /**
     * Silently exchanges the AndroidKeyStore-encrypted refresh token for a fresh 1-hour
     * access token in the background with ZERO popups and ZERO user interaction.
     */
    @JavascriptInterface
    public String refreshNativeGoogleToken() {
        if (!isCallerAllowed()) return "ERR:unauthorized_origin";
        String refreshToken = loadRefreshTokenSecure();
        String clientId = prefs().getString(KEY_ANDROID_CLIENT_ID, "").trim();
        if (refreshToken == null || refreshToken.isEmpty() || clientId.isEmpty()) {
            return "ERR:no_refresh_token";
        }
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                String form = "grant_type=refresh_token"
                    + "&refresh_token=" + URLEncoder.encode(refreshToken, "UTF-8")
                    + "&client_id=" + URLEncoder.encode(clientId, "UTF-8");

                conn = (HttpURLConnection) new URL("https://oauth2.googleapis.com/token").openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(15000);
                conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(form.getBytes(StandardCharsets.UTF_8));
                }

                int status = conn.getResponseCode();
                InputStream is = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
                BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();

                if (status >= 200 && status < 300) {
                    JSONObject tok = new JSONObject(sb.toString());
                    if (tok.has("refresh_token")) {
                        storeRefreshTokenSecure(tok.optString("refresh_token"));
                        tok.remove("refresh_token");
                    }
                    if (authCallback != null) authCallback.onAuthResult(tok.toString());
                } else {
                    String rawErr = sb.toString();
                    if (rawErr.contains("invalid_grant")) {
                        clearNativeGoogleSession();
                        deliverAuthError("invalid_grant");
                    } else {
                        deliverAuthError("refresh_failed");
                    }
                }
            } catch (Exception e) {
                deliverAuthError("network_error");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
        return "OK";
    }

    @JavascriptInterface
    public boolean hasSmsPermission() {
        if (!isCallerAllowed()) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return activity.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
            && activity.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public void requestSmsPermission() {
        if (!isCallerAllowed()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            activity.runOnUiThread(() -> activity.requestPermissions(
                new String[]{ Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS },
                REQ_SMS_PERMS
            ));
        }
    }

    @JavascriptInterface
    public String scanPastSms(int limit) {
        if (!isCallerAllowed() || !hasSmsPermission()) return "[]";
        int maxRows = Math.max(10, Math.min(limit <= 0 ? 1000 : limit, 3000));
        JSONArray out = new JSONArray();
        Cursor cursor = null;
        try {
            ContentResolver cr = activity.getContentResolver();
            Uri inbox = Uri.parse("content://sms/inbox");
            cursor = cr.query(
                inbox,
                new String[]{ "body", "date" },
                null,
                null,
                "date DESC"
            );
            int seen = 0;
            if (cursor != null) {
                int bodyIdx = cursor.getColumnIndex("body");
                int dateIdx = cursor.getColumnIndex("date");
                while (cursor.moveToNext() && seen < maxRows) {
                    seen++;
                    String body = bodyIdx >= 0 ? cursor.getString(bodyIdx) : null;
                    long dateMs = dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L;
                    if (!SmsReceiver.looksLikeBankCardAlert(body)) continue;
                    JSONObject obj = new JSONObject();
                    obj.put("body", body);
                    obj.put("dateMs", dateMs);
                    out.put(obj);
                }
            }
        } catch (Exception ignored) {
            return "[]";
        } finally {
            if (cursor != null) cursor.close();
        }
        return out.toString();
    }

    @JavascriptInterface
    public void openExternal(String url) {
        if (!isCallerAllowed()) return;
        if (url == null || !url.startsWith("https://")) return;
        Uri uri = Uri.parse(url);
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(intent);
        } catch (Exception ignored) {
            // Ignore missing browser
        }
    }

    @JavascriptInterface
    public void clearWebCache() {
        if (!isCallerAllowed()) return;
        if (clearCacheAction != null) {
            activity.runOnUiThread(clearCacheAction);
        }
    }

    @JavascriptInterface
    public String saveFile(String filename, String mimeType, String content) {
        if (!isCallerAllowed()) return "ERR:unauthorized_origin";
        String safeName = (filename == null || filename.trim().isEmpty())
            ? "cardpick-backup.json"
            : filename.replaceAll("[^A-Za-z0-9._-]", "_");
        String mime = (mimeType == null || mimeType.trim().isEmpty())
            ? "application/octet-stream"
            : mimeType;
        byte[] bytes = (content == null ? "" : content).getBytes(StandardCharsets.UTF_8);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = activity.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/CardPick");
                Uri item = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (item == null) return "ERR:Could not create file in Downloads.";
                try (OutputStream os = cr.openOutputStream(item)) {
                    if (os == null) return "ERR:Could not write to Downloads.";
                    os.write(bytes);
                }
                return "OK:Downloads/CardPick/" + safeName;
            }
            File dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (dir == null) return "ERR:Storage unavailable.";
            if (!dir.exists()) dir.mkdirs();
            File target = new File(dir, safeName);
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(bytes);
            }
            return "OK:" + target.getName();
        } catch (Exception e) {
            return "ERR:Could not save file on this phone.";
        }
    }

    /**
     * Ensures official Scoped Storage app folders exist immediately after install:
     * 1) Android/data/app.cardpick.android/files/CardPick/ (app-private external storage)
     * 2) Documents/CardPick/ (user-visible backup folder, created on first mirror)
     */
    public void ensureAppFolder() {
        try {
            File extDir = activity.getExternalFilesDir("CardPick");
            if (extDir != null && !extDir.exists()) {
                extDir.mkdirs();
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                File docsFallback = new File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
                    "CardPick"
                );
                if (!docsFallback.exists()) {
                    docsFallback.mkdirs();
                }
            }
        } catch (Exception ignored) {
            // Safe to ignore; MediaStore handles Documents/CardPick creation on save
        }
    }

    /**
     * Automatically mirrors the latest CardPick backup JSON into BOTH:
     * - Android/data/app.cardpick.android/files/CardPick/cardpick-backup.json
     * - Documents/CardPick/cardpick-backup.json (Android 10+ via MediaStore)
     */
    @JavascriptInterface
    public String autoSaveAppBackup(String jsonContent) {
        if (!isCallerAllowed()) return "ERR:unauthorized_origin";
        if (jsonContent == null || jsonContent.trim().isEmpty()) return "ERR:Empty backup.";
        byte[] bytes = jsonContent.getBytes(StandardCharsets.UTF_8);
        String filename = "cardpick-backup.json";

        // Always keep a copy in Android/data/app.cardpick.android/files/CardPick/
        try {
            File extDir = activity.getExternalFilesDir("CardPick");
            if (extDir != null) {
                if (!extDir.exists()) extDir.mkdirs();
                File privTarget = new File(extDir, filename);
                try (FileOutputStream fos = new FileOutputStream(privTarget)) {
                    fos.write(bytes);
                }
            }
        } catch (Exception ignored) {
            // Continue to MediaStore save
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = activity.getContentResolver();
                Uri existing = null;
                String relPath = Environment.DIRECTORY_DOCUMENTS + "/CardPick/";
                Cursor c = null;
                try {
                    c = cr.query(
                        MediaStore.Files.getContentUri("external"),
                        new String[]{ MediaStore.MediaColumns._ID },
                        MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?",
                        new String[]{ filename, relPath },
                        null
                    );
                    if (c != null && c.moveToFirst()) {
                        long id = c.getLong(0);
                        existing = Uri.withAppendedPath(MediaStore.Files.getContentUri("external"), String.valueOf(id));
                    }
                } finally {
                    if (c != null) c.close();
                }

                Uri targetUri = existing;
                if (targetUri == null) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, relPath);
                    targetUri = cr.insert(MediaStore.Files.getContentUri("external"), values);
                }
                if (targetUri == null) return "ERR:Could not create app folder backup.";
                try (OutputStream os = cr.openOutputStream(targetUri, "wt")) {
                    if (os == null) return "ERR:Could not write app folder backup.";
                    os.write(bytes);
                }
                prefs().edit()
                    .putLong(KEY_BACKUP_TS, System.currentTimeMillis())
                    .putLong(KEY_BACKUP_SIZE, bytes.length)
                    .apply();
                return "OK:Documents/CardPick/" + filename;
            }

            File dir = new File(activity.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS), "CardPick");
            if (!dir.exists()) dir.mkdirs();
            File target = new File(dir, filename);
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(bytes);
            }
            prefs().edit()
                .putLong(KEY_BACKUP_TS, System.currentTimeMillis())
                .putLong(KEY_BACKUP_SIZE, bytes.length)
                .apply();
            return "OK:CardPick/" + filename;
        } catch (Exception e) {
            return "ERR:Could not mirror app backup.";
        }
    }

    @JavascriptInterface
    public String getAppBackupInfo() {
        if (!isCallerAllowed()) return "{}";
        try {
            JSONObject obj = new JSONObject();
            obj.put("folder", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? "Documents/CardPick" : "CardPick");
            obj.put("lastSavedAt", prefs().getLong(KEY_BACKUP_TS, 0L));
            obj.put("sizeBytes", prefs().getLong(KEY_BACKUP_SIZE, 0L));
            return obj.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /**
     * Shares cardpick-backup.json directly to Google Drive (Save to Drive) if installed,
     * falling back to the standard Android Share sheet.
     */
    @JavascriptInterface
    public String shareBackupToDrive(String filename, String jsonContent) {
        if (!isCallerAllowed()) return "ERR:unauthorized_origin";
        String safeName = (filename == null || filename.trim().isEmpty())
            ? "cardpick-backup.json"
            : filename.replaceAll("[^A-Za-z0-9._-]", "_");
        byte[] bytes = (jsonContent == null ? "" : jsonContent).getBytes(StandardCharsets.UTF_8);

        try {
            File shareDir = new File(activity.getCacheDir(), "share");
            if (!shareDir.exists()) shareDir.mkdirs();
            File file = new File(shareDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(file)) {
                fos.write(bytes);
            }
            Uri contentUri = CardPickFileProvider.getShareUri(safeName);

            Intent driveIntent = new Intent(Intent.ACTION_SEND);
            driveIntent.setType("application/json");
            driveIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            driveIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
            driveIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            driveIntent.setPackage("com.google.android.apps.docs");

            PackageManager pm = activity.getPackageManager();
            if (driveIntent.resolveActivity(pm) != null) {
                activity.startActivity(driveIntent);
                return "OK:Google Drive";
            }

            Intent chooser = new Intent(Intent.ACTION_SEND);
            chooser.setType("application/json");
            chooser.putExtra(Intent.EXTRA_STREAM, contentUri);
            chooser.putExtra(Intent.EXTRA_SUBJECT, safeName);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent wrapped = Intent.createChooser(chooser, "Save CardPick backup to Drive");
            wrapped.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(wrapped);
            return "OK:Share sheet";
        } catch (Exception e) {
            return "ERR:Could not open Google Drive share.";
        }
    }

    @JavascriptInterface
    public String getAndroidGoogleClientId() {
        if (!isCallerAllowed()) return "";
        return prefs().getString(KEY_ANDROID_CLIENT_ID, "");
    }

    @JavascriptInterface
    public void setAndroidGoogleClientId(String clientId) {
        if (!isCallerAllowed()) return;
        String clean = clientId == null ? "" : clientId.trim();
        prefs().edit().putString(KEY_ANDROID_CLIENT_ID, clean).commit();
    }

    /**
     * Launches native Google OAuth 2.0 PKCE flow in the system Chrome browser
     * (never inside WebView, so Google's disallowed_useragent restriction never applies).
     */
    @JavascriptInterface
    public String startNativeGoogleSignIn(String rawClientId) {
        if (!isCallerAllowed()) return "ERR:unauthorized_origin";
        String clientId = rawClientId == null ? "" : rawClientId.trim();
        if (clientId.isEmpty()) {
            clientId = prefs().getString(KEY_ANDROID_CLIENT_ID, "").trim();
        }
        if (clientId.isEmpty()) {
            return "ERR:Add your Android OAuth Client ID first.";
        }

        try {
            byte[] verifierBytes = new byte[32];
            byte[] stateBytes = new byte[16];
            SecureRandom sr = new SecureRandom();
            sr.nextBytes(verifierBytes);
            sr.nextBytes(stateBytes);

            String verifier = base64Url(verifierBytes);
            String state = base64Url(stateBytes);
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            String challenge = base64Url(md.digest(verifier.getBytes(StandardCharsets.US_ASCII)));

            prefs().edit()
                .putString(KEY_PKCE_VERIFIER, verifier)
                .putString(KEY_OAUTH_STATE, state)
                .putString(KEY_OAUTH_CLIENT, clientId)
                .putString(KEY_ANDROID_CLIENT_ID, clientId)
                .commit();

            String authUrl = "https://accounts.google.com/o/oauth2/v2/auth"
                + "?client_id=" + URLEncoder.encode(clientId, "UTF-8")
                + "&redirect_uri=" + URLEncoder.encode(REDIRECT_URI, "UTF-8")
                + "&response_type=code"
                + "&access_type=offline"
                + "&scope=" + URLEncoder.encode(OAUTH_SCOPES, "UTF-8")
                + "&code_challenge=" + URLEncoder.encode(challenge, "UTF-8")
                + "&code_challenge_method=S256"
                + "&state=" + URLEncoder.encode(state, "UTF-8")
                + "&prompt=consent%20select_account";

            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            return "OK";
        } catch (Exception e) {
            return "ERR:Could not open browser for Google sign-in.";
        }
    }

    public void handleOAuthRedirect(Uri uri) {
        if (uri == null || authCallback == null) return;
        String error = uri.getQueryParameter("error");
        if (error != null && !error.isEmpty()) {
            deliverAuthError(error);
            return;
        }
        String code = uri.getQueryParameter("code");
        String state = uri.getQueryParameter("state");
        String expectedState = prefs().getString(KEY_OAUTH_STATE, "");
        String verifier = prefs().getString(KEY_PKCE_VERIFIER, "");
        String clientId = prefs().getString(KEY_OAUTH_CLIENT, "");

        prefs().edit().remove(KEY_PKCE_VERIFIER).remove(KEY_OAUTH_STATE).apply();

        if (code == null || code.isEmpty() || !state.equals(expectedState) || verifier.isEmpty() || clientId.isEmpty()) {
            deliverAuthError("invalid_state");
            return;
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                String form = "grant_type=authorization_code"
                    + "&code=" + URLEncoder.encode(code, "UTF-8")
                    + "&client_id=" + URLEncoder.encode(clientId, "UTF-8")
                    + "&redirect_uri=" + URLEncoder.encode(REDIRECT_URI, "UTF-8")
                    + "&code_verifier=" + URLEncoder.encode(verifier, "UTF-8");

                conn = (HttpURLConnection) new URL("https://oauth2.googleapis.com/token").openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(15000);
                conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(form.getBytes(StandardCharsets.UTF_8));
                }

                int status = conn.getResponseCode();
                InputStream is = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
                BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();

                if (status >= 200 && status < 300) {
                    JSONObject tok = new JSONObject(sb.toString());
                    if (tok.has("refresh_token")) {
                        storeRefreshTokenSecure(tok.optString("refresh_token"));
                        // NEVER expose refresh_token to WebView / JavaScript
                        tok.remove("refresh_token");
                    }
                    authCallback.onAuthResult(tok.toString());
                } else {
                    try {
                        JSONObject errObj = new JSONObject(sb.toString());
                        deliverAuthErrorDetail(
                            errObj.optString("error", "token_exchange_failed"),
                            errObj.optString("error_description", "HTTP " + status)
                        );
                    } catch (Exception parseEx) {
                        deliverAuthErrorDetail("token_exchange_failed", "HTTP " + status);
                    }
                }
            } catch (Exception e) {
                deliverAuthError("network_error");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void deliverAuthError(String code) {
        deliverAuthErrorDetail(code, "");
    }

    private void deliverAuthErrorDetail(String code, String description) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("error", code);
            if (description != null && !description.isEmpty()) {
                obj.put("error_description", description);
            }
            authCallback.onAuthResult(obj.toString());
        } catch (Exception ignored) {
            // Ignore
        }
    }

    private static String base64Url(byte[] raw) {
        return Base64.encodeToString(raw, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    @JavascriptInterface
    public String consumePendingSms() {
        if (!isCallerAllowed()) return "[]";
        try {
            SharedPreferences p = activity.getSharedPreferences(SmsReceiver.PREFS_NAME, Context.MODE_PRIVATE);
            String raw = p.getString(SmsReceiver.KEY_PENDING, "[]");
            p.edit().putString(SmsReceiver.KEY_PENDING, "[]").apply();
            return raw == null ? "[]" : raw;
        } catch (Exception ignored) {
            return "[]";
        }
    }
}
