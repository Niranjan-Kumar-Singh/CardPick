package app.cardpick.android;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

/**
 * Shared local notification helper for CardPick Android companion app.
 * Never leaks raw SMS text onto lock-screen notifications.
 */
public final class NotificationHelper {
    public static final String CHANNEL_ID = "cardpick_alerts";
    public static final String CHANNEL_NAME = "CardPick Alerts";
    public static final int REQ_NOTIF_PERM = 1002;
    private static int nextId = 3000;

    private NotificationHelper() {}

    public static boolean hasPermission(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    public static void requestPermission(Activity activity) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.runOnUiThread(() -> activity.requestPermissions(
                new String[]{ Manifest.permission.POST_NOTIFICATIONS },
                REQ_NOTIF_PERM
            ));
        }
    }

    public static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_DEFAULT
        );
        ch.setDescription("Bill due dates, cap alerts, and detected card spends");
        nm.createNotificationChannel(ch);
    }

    public static boolean show(Context ctx, String title, String body) {
        if (!hasPermission(ctx)) return false;
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return false;

        Intent launch = new Intent(ctx, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, launch, flags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(ctx, CHANNEL_ID)
            : new Notification.Builder(ctx);

        builder
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title == null || title.trim().isEmpty() ? "CardPick" : title.trim())
            .setContentText(body == null ? "" : body.trim())
            .setAutoCancel(true)
            .setContentIntent(pi);

        nm.notify(nextId++, builder.build());
        return true;
    }
}
