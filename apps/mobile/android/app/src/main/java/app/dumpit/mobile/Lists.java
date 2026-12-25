package app.dumpit.mobile;

import java.util.function.Predicate;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Pure functions on the stored JSON lists, tested in ListsTest. */
final class Lists {

    static JSONArray filter(JSONArray list, Predicate<JSONObject> keep) {
        JSONArray out = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o != null && keep.test(o)) out.put(o);
        }
        return out;
    }

    static JSONArray due(JSONArray list, long now) {
        return filter(list, (r) -> r.optLong("at") <= now);
    }

    static JSONArray later(JSONArray list, long now) {
        return filter(list, (r) -> r.optLong("at") > now);
    }

    /** The entry with the smallest `at`, or null. */
    static JSONObject next(JSONArray... lists) {
        JSONObject next = null;
        for (JSONArray list : lists) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject r = list.optJSONObject(i);
                if (r != null && (next == null || r.optLong("at") < next.optLong("at"))) next = r;
            }
        }
        return next;
    }

    /** Snoozing twice keeps only the last time. */
    static JSONArray snooze(JSONArray snoozed, JSONObject reminder, long now) throws JSONException {
        JSONArray out = filter(snoozed, (r) -> !r.optString("tag").equals(reminder.optString("tag")));
        long minutes = Math.max(1, reminder.optLong("snooze_minutes", 15));
        return out.put(new JSONObject(reminder.toString()).put("at", now + minutes * 60_000));
    }

    /** Widget data without a task that was completed outside the app. */
    static JSONObject completeInWidget(JSONObject data, String taskId, String today) throws JSONException {
        JSONObject out = new JSONObject(data.toString());
        JSONArray views = out.optJSONArray("views");
        if (views == null) return out;
        boolean found = false;
        for (int i = 0; i < views.length(); i++) {
            JSONObject view = views.getJSONObject(i);
            JSONArray before = view.getJSONArray("tasks");
            JSONArray after = filter(before, (t) -> !t.optString("id").equals(taskId));
            found |= after.length() < before.length();
            view.put("tasks", after);
        }
        if (found) out.put("completed_today", completedToday(out, today) + 1).put("completed_date", today);
        return out;
    }

    /** `date` is the day the app wrote the data, `completed_date` the day of the last completion in the widget. */
    static int completedToday(JSONObject data, String today) {
        return data.optString("completed_date", data.optString("date")).equals(today) ? data.optInt("completed_today") : 0;
    }

    /** Whether crossing the border of a place fires, given what was known before. Entering while inside is no arrival. */
    static boolean crossed(boolean wasInside, boolean entering, String trigger) {
        return wasInside != entering && trigger.equals(entering ? "enter" : "leave");
    }
}
