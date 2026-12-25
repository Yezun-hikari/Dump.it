package app.dumpit.mobile;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import org.json.JSONException;
import org.json.JSONObject;

public class ReminderReceiver extends BroadcastReceiver {

    static final String FIRE = "fire", COMPLETE = "complete", SNOOZE = "snooze", STOP = "stop", PLACE = "place";

    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            switch (String.valueOf(intent.getAction())) {
                case COMPLETE, SNOOZE, STOP -> button(context, intent.getAction(), new JSONObject(intent.getStringExtra("reminder")));
                case PLACE -> Places.crossed(context, intent);
                case FIRE -> Reminders.fire(context);
                default -> { // reboot, app update, clock or time zone changed
                    Reminders.fire(context);
                    Places.register(context);
                    Widgets.update(context);
                }
            }
        } catch (JSONException e) {
            Log.e("Dumpit", "Reminder not readable", e);
        }
    }

    private static void button(Context context, String action, JSONObject reminder) throws JSONException {
        if (!action.equals(STOP)) Events.action(context, reminder.getString("task_id"), action);
        if (action.equals(SNOOZE)) Reminders.snooze(context, reminder);
        AlarmService.stop(context, reminder);
        context.getSystemService(NotificationManager.class).cancel(reminder.optString("tag"), 0);
    }
}
