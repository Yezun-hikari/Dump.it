package app.dumpit.mobile;

import android.content.Context;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Events for the web app. Actions are kept on disk until the app acknowledges them, the rest only in memory. */
final class Events {

    private static JSONArray transientEvents = new JSONArray();

    private static JSONObject event(String name, Object payload) throws JSONException {
        return new JSONObject().put("id", UUID.randomUUID().toString()).put("event", name).put("payload", payload);
    }

    static void add(String name, Object payload) throws JSONException {
        synchronized (Store.class) {
            transientEvents.put(event(name, payload));
        }
        NativePlugin.signal("dumpit-events");
    }

    static void action(Context context, String taskId, String action) throws JSONException {
        String at = Instant.now().truncatedTo(ChronoUnit.MILLIS).toString();
        JSONObject payload = new JSONObject().put("task_id", taskId).put("action", action).put("at", at);
        synchronized (Store.class) {
            Store.put(context, Store.ACTIONS, Store.list(context, Store.ACTIONS).put(event("reminder_action", payload)));
            if (action.equals("complete")) {
                Store.put(context, Store.WIDGET, Lists.completeInWidget(Store.object(context, Store.WIDGET), taskId, LocalDate.now().toString()));
                Store.put(context, Store.SNOOZED, Lists.filter(Store.list(context, Store.SNOOZED), (r) -> !r.optString("task_id").equals(taskId)));
            }
        }
        if (action.equals("complete")) Widgets.update(context);
        NativePlugin.signal("dumpit-events");
    }

    static JSONArray pending(Context context) {
        synchronized (Store.class) {
            JSONArray all = Store.list(context, Store.ACTIONS);
            for (int i = 0; i < transientEvents.length(); i++) all.put(transientEvents.opt(i));
            return all;
        }
    }

    static void acknowledge(Context context, String id) {
        synchronized (Store.class) {
            transientEvents = Lists.filter(transientEvents, (e) -> !e.optString("id").equals(id));
            Store.put(context, Store.ACTIONS, Lists.filter(Store.list(context, Store.ACTIONS), (e) -> !e.optString("id").equals(id)));
        }
    }
}
