package app.cardpick.android;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.webkit.JavascriptInterface;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Exposes safe, local-only SMS inbox reading to CardPick WebView as window.CardPickNative.
 * Raw SMS never leave the device; OTPs and promos are dropped in Java before returning.
 */
public class SmsBridge {
    public static final int REQ_SMS_PERMS = 1001;
    private final Activity activity;

    public SmsBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return true;
    }

    @JavascriptInterface
    public boolean hasSmsPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return activity.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
            && activity.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public void requestSmsPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            activity.runOnUiThread(() -> activity.requestPermissions(
                new String[]{ Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS },
                REQ_SMS_PERMS
            ));
        }
    }

    @JavascriptInterface
    public String scanPastSms(int limit) {
        if (!hasSmsPermission()) return "[]";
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
        if (url == null || !url.startsWith("https://")) return;
        Uri uri = Uri.parse(url);
        android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW, uri);
        intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(intent);
        } catch (Exception ignored) {
            // Ignore missing browser
        }
    }

    @JavascriptInterface
    public String consumePendingSms() {
        try {
            SharedPreferences prefs = activity.getSharedPreferences(SmsReceiver.PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(SmsReceiver.KEY_PENDING, "[]");
            prefs.edit().putString(SmsReceiver.KEY_PENDING, "[]").apply();
            return raw == null ? "[]" : raw;
        } catch (Exception ignored) {
            return "[]";
        }
    }
}
