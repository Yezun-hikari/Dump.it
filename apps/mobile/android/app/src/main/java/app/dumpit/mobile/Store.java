package app.dumpit.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Everything the native side keeps on disk. Read-modify-write needs `synchronized (Store.class)`. */
final class Store {

    static final String REMINDERS = "reminders", SNOOZED = "snoozed", ACTIONS = "actions", PLACES = "places", WIDGET = "widget";

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("dumpit", Context.MODE_PRIVATE);
    }

    static JSONArray list(Context context, String key) {
        try {
            return new JSONArray(prefs(context).getString(key, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static JSONObject object(Context context, String key) {
        try {
            return new JSONObject(prefs(context).getString(key, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** Written at once: the process may be killed as soon as a receiver returns. */
    static void put(Context context, String key, Object json) {
        prefs(context).edit().putString(key, json.toString()).commit();
    }

    static synchronized String deviceId(Context context) {
        String id = prefs(context).getString("device_id", null);
        if (id == null) {
            id = UUID.randomUUID().toString();
            prefs(context).edit().putString("device_id", id).commit();
        }
        return id;
    }

    /** Resources in the language of the app, which can differ from the system's. */
    static Context localized(Context context) {
        String lang = object(context, WIDGET).optString("lang");
        if (lang.isEmpty()) return context;
        Configuration configuration = new Configuration(context.getResources().getConfiguration());
        configuration.setLocale(Locale.forLanguageTag(lang));
        return context.createConfigurationContext(configuration);
    }
}
