package app.cardpick.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.telephony.SmsMessage;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Listens for incoming bank credit card SMS messages locally on-device.
 * OTPs and verification codes are immediately ignored and never stored.
 */
public class SmsReceiver extends BroadcastReceiver {
    public static final String PREFS_NAME = "cardpick_native_sms";
    public static final String KEY_PENDING = "pending_sms_json";
    private static final int MAX_PENDING = 100;

    private static final Pattern OTP_PATTERN = Pattern.compile(
        "\\b(otp|one[\\s-]?time[\\s-]?password|verification\\s+code|security\\s+code|mpin|cvv)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern AMOUNT_PATTERN = Pattern.compile(
        "(rs\\.?|inr|₹)\\s*[0-9]",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern CARD_ACTION_PATTERN = Pattern.compile(
        "\\b(spent|debited|charged|used\\s+at|used\\s+for|purchase|refund|reversed|txn|transaction)\\b",
        Pattern.CASE_INSENSITIVE
    );

    public static boolean looksLikeBankCardAlert(String body) {
        if (body == null || body.trim().isEmpty()) return false;
        if (OTP_PATTERN.matcher(body).find()) return false;
        String lower = body.toLowerCase(Locale.ROOT);
        if (!lower.contains("card") && !lower.contains("ending") && !lower.contains("xx")) {
            return false;
        }
        return AMOUNT_PATTERN.matcher(body).find() && CARD_ACTION_PATTERN.matcher(body).find();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !"android.provider.Telephony.SMS_RECEIVED".equals(intent.getAction())) {
            return;
        }
        Bundle bundle = intent.getExtras();
        if (bundle == null) return;
        Object[] pdus = (Object[]) bundle.get("pdus");
        String format = bundle.getString("format");
        if (pdus == null || pdus.length == 0) return;

        StringBuilder fullBody = new StringBuilder();
        long timestampMs = System.currentTimeMillis();
        for (Object pdu : pdus) {
            if (!(pdu instanceof byte[])) continue;
            SmsMessage msg = SmsMessage.createFromPdu((byte[]) pdu, format);
            if (msg != null) {
                if (msg.getMessageBody() != null) fullBody.append(msg.getMessageBody());
                if (msg.getTimestampMillis() > 0) timestampMs = msg.getTimestampMillis();
            }
        }

        String text = fullBody.toString().trim();
        if (!looksLikeBankCardAlert(text)) return;

        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_PENDING, "[]"));
            JSONObject item = new JSONObject();
            item.put("body", text);
            item.put("dateMs", timestampMs);
            arr.put(item);
            while (arr.length() > MAX_PENDING) {
                arr.remove(0);
            }
            prefs.edit().putString(KEY_PENDING, arr.toString()).apply();
            NotificationHelper.show(
                context,
                "Card spend detected",
                "Tap CardPick to review and log your new bank SMS alert."
            );
        } catch (Exception ignored) {
            // Never crash broadcast receiver
        }
    }
}
