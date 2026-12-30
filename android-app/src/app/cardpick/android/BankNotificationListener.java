package app.cardpick.android;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Official Android NotificationListenerService that captures bank credit card spend/refund
 * notifications locally on-device (works for bank apps and Google Messages push alerts).
 * OTPs, MPINs, CVVs, personal chats, and CardPick's own notifications are ignored immediately.
 */
public class BankNotificationListener extends NotificationListenerService {
    private static final int MAX_PENDING = 100;

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        // Never re-read our own notifications (prevents any echo loop)
        if (pkg == null || pkg.equals(getPackageName())) return;

        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        // Skip ongoing/sticky system banners (music players, downloads, etc.)
        if (sbn.isOngoing()) return;

        Bundle extras = n.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        CharSequence bigCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);

        StringBuilder sb = new StringBuilder();
        if (titleCs != null && titleCs.length() > 0) sb.append(titleCs).append(" ");
        if (bigCs != null && bigCs.length() > 0) {
            sb.append(bigCs);
        } else if (textCs != null && textCs.length() > 0) {
            sb.append(textCs);
        }

        String combined = sb.toString().replaceAll("\\s+", " ").trim();
        if (!SmsReceiver.looksLikeBankCardAlert(combined)) return;

        long postTime = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
        enqueueAlert(this, combined, postTime);
    }

    public static void enqueueAlert(Context context, String text, long timestampMs) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(SmsReceiver.PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(SmsReceiver.KEY_PENDING, "[]"));
            // Avoid queuing identical body within the same minute
            for (int i = arr.length() - 1; i >= Math.max(0, arr.length() - 15); i--) {
                JSONObject prev = arr.optJSONObject(i);
                if (prev == null) continue;
                String prevBody = prev.optString("body", "");
                long prevTs = prev.optLong("dateMs", 0L);
                if (prevBody.equals(text) && Math.abs(timestampMs - prevTs) < 60_000L) {
                    return;
                }
            }
            JSONObject item = new JSONObject();
            item.put("body", text);
            item.put("dateMs", timestampMs);
            arr.put(item);
            while (arr.length() > MAX_PENDING) {
                arr.remove(0);
            }
            prefs.edit().putString(SmsReceiver.KEY_PENDING, arr.toString()).apply();
        } catch (Exception ignored) {
            // Never crash notification listener service
        }
    }
}
