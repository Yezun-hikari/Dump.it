package app.dumpit.mobile;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows reminders. Only the next one has a system alarm; when it fires, everything due is shown and the next one is set. */
final class Reminders {

    static final String CHANNEL = "reminders", CHANNEL_URGENT = "urgent", CHANNEL_GENERAL = "general";

    static void replace(Context context, JSONArray list) {
        synchronized (Store.class) {
            fire(context); // the new list no longer contains what is due at this moment
            Store.put(context, Store.REMINDERS, Lists.later(list, System.currentTimeMillis()));
            setAlarm(context);
        }
    }

    static void fire(Context context) {
        synchronized (Store.class) {
            long now = System.currentTimeMillis();
            for (String key : new String[] { Store.REMINDERS, Store.SNOOZED }) {
                JSONArray list = Store.list(context, key);
                JSONArray due = Lists.due(list, now);
                for (int i = 0; i < due.length(); i++) show(context, due.optJSONObject(i));
                if (due.length() > 0) Store.put(context, key, Lists.later(list, now));
            }
            setAlarm(context);
        }
    }

    static void snooze(Context context, JSONObject reminder) throws JSONException {
        synchronized (Store.class) {
            Store.put(context, Store.SNOOZED, Lists.snooze(Store.list(context, Store.SNOOZED), reminder, System.currentTimeMillis()));
            setAlarm(context);
        }
    }

    private static void setAlarm(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent fire = PendingIntent.getBroadcast(
            context, 0, new Intent(context, ReminderReceiver.class).setAction(ReminderReceiver.FIRE), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        JSONObject next = Lists.next(Store.list(context, Store.REMINDERS), Store.list(context, Store.SNOOZED));
        if (next == null) {
            alarms.cancel(fire);
        } else if (Build.VERSION.SDK_INT >= 31 && !alarms.canScheduleExactAlarms()) { // Android 12: the user can take it away
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.optLong("at"), fire);
        } else if (next.optBoolean("is_urgent")) {
            alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(next.optLong("at"), open(context, next)), fire);
        } else {
            // shortcut: in Doze Android allows one of these per 9 minutes; setAlarmClock has no limit but shows a clock icon all day
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.optLong("at"), fire);
        }
    }

    static void show(Context context, JSONObject reminder) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
        if (reminder.optBoolean("is_urgent") && AlarmService.start(context, reminder)) return;
        notify(context, reminder, reminder(context, CHANNEL, reminder).build());
    }

    static void notify(Context context, JSONObject n, Notification notification) {
        context.getSystemService(NotificationManager.class).notify(n.optString("tag"), 0, notification);
    }

    static NotificationCompat.Builder reminder(Context context, String channel, JSONObject reminder) {
        Context local = Store.localized(context);
        return builder(context, channel, reminder)
            .setWhen(reminder.optLong("at", System.currentTimeMillis()))
            .setShowWhen(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .addAction(0, local.getString(R.string.done), action(context, ReminderReceiver.COMPLETE, reminder))
            .addAction(0, local.getString(R.string.snooze), action(context, ReminderReceiver.SNOOZE, reminder));
    }

    static NotificationCompat.Builder builder(Context context, String channel, JSONObject n) {
        createChannels(context);
        String body = n.isNull("body") ? null : n.optString("body", null);
        return new NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_logo)
            .setColor(context.getColor(R.color.brand))
            .setContentTitle(n.optString("title"))
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(open(context, n))
            .setAutoCancel(true);
    }

    static PendingIntent open(Context context, JSONObject n) {
        return PendingIntent.getActivity(context, 0, MainActivity.open(context, n.isNull("route") ? "/" : n.optString("route")), PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent action(Context context, String action, JSONObject reminder) {
        Intent intent = new Intent(context, ReminderReceiver.class)
            .setAction(action)
            .setData(Uri.fromParts("reminder", reminder.optString("tag"), null)) // makes the PendingIntent unique
            .putExtra("reminder", reminder.toString());
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void createChannels(Context context) {
        Context local = Store.localized(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, local.getString(R.string.channel_reminders), NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel urgent = new NotificationChannel(CHANNEL_URGENT, local.getString(R.string.channel_urgent), NotificationManager.IMPORTANCE_HIGH);
        urgent.setSound(null, null); // AlarmService plays the sound until it is stopped
        manager.createNotificationChannel(urgent);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_GENERAL, local.getString(R.string.channel_general), NotificationManager.IMPORTANCE_DEFAULT));
    }
}
