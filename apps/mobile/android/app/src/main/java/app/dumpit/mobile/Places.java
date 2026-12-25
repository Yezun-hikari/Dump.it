package app.dumpit.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Location reminders with the system's proximity alerts, without Play services. */
@SuppressLint("MissingPermission") // register() checks it first
final class Places {

    static void replace(Context context, JSONArray list) throws JSONException {
        synchronized (Store.class) {
            JSONArray old = Store.list(context, Store.PLACES);
            LocationManager manager = context.getSystemService(LocationManager.class);
            JSONArray next = new JSONArray();
            for (int i = 0; i < list.length(); i++) {
                JSONObject place = list.getJSONObject(i);
                // An unchanged place keeps its state, otherwise every sync could look like an arrival.
                JSONArray same = Lists.filter(old, (o) -> samePlace(o, place));
                if (same.length() > 0) place.put("inside", same.getJSONObject(0).opt("inside")); // null = unknown stays absent
                next.put(place);
            }
            Set<String> ids = new HashSet<>();
            for (int i = 0; i < next.length(); i++) ids.add(next.getJSONObject(i).getString("id"));
            for (int i = 0; i < old.length(); i++) {
                JSONObject place = old.getJSONObject(i);
                if (ids.contains(place.getString("id"))) continue;
                manager.removeProximityAlert(alert(context, place));
                // A place stays listed until its task is done, so a notification still shown is outdated.
                NotificationManagerCompat.from(context).cancel(place.getString("tag"), 0);
            }
            Store.put(context, Store.PLACES, next);
            register(context);
        }
    }

    private static boolean samePlace(JSONObject a, JSONObject b) {
        for (String key : new String[] { "id", "lat", "lng", "radius_m", "trigger" }) {
            if (!a.optString(key).equals(b.optString(key))) return false;
        }
        return true;
    }

    static void register(Context context) {
        if (!granted(context)) return;
        LocationManager manager = context.getSystemService(LocationManager.class);
        JSONArray list = Store.list(context, Store.PLACES);
        for (int i = 0; i < list.length(); i++) {
            JSONObject place = list.optJSONObject(i);
            PendingIntent alert = alert(context, place);
            manager.removeProximityAlert(alert);
            // shortcut: in the background Android checks only every 30 minutes; a foreground service would be needed for more
            manager.addProximityAlert(place.optDouble("lat"), place.optDouble("lng"), (float) place.optDouble("radius_m"), -1, alert);
        }
        if (Lists.filter(list, (p) -> !p.has("inside")).length() > 0) findStart(context, manager);
    }

    /** Android reports "entering" also for a place the phone is already in, so the state at the start must be known. */
    private static void findStart(Context context, LocationManager manager) {
        for (String provider : new String[] { "fused", LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER }) {
            if (!manager.getProviders(true).contains(provider)) continue;
            LocationManagerCompat.getCurrentLocation(manager, provider, (CancellationSignal) null, ContextCompat.getMainExecutor(context), (here) -> {
                synchronized (Store.class) {
                    JSONArray list = Store.list(context, Store.PLACES);
                    for (int i = 0; i < list.length(); i++) {
                        JSONObject place = list.optJSONObject(i);
                        try {
                            if (!place.has("inside")) place.put("inside", here != null && isInside(here, place));
                        } catch (JSONException e) {
                            throw new IllegalStateException(e);
                        }
                    }
                    Store.put(context, Store.PLACES, list);
                }
            });
            return;
        }
    }

    static void crossed(Context context, Intent intent) throws JSONException {
        boolean entering = intent.getBooleanExtra(LocationManager.KEY_PROXIMITY_ENTERING, false);
        synchronized (Store.class) {
            JSONArray list = Store.list(context, Store.PLACES);
            JSONArray match = Lists.filter(list, (p) -> p.optString("id").equals(intent.getData().getSchemeSpecificPart()));
            if (match.length() == 0) return;
            JSONObject place = match.getJSONObject(0);
            boolean fires = place.has("inside") && Lists.crossed(place.getBoolean("inside"), entering, place.getString("trigger"));
            place.put("inside", entering);
            Store.put(context, Store.PLACES, list);
            if (fires) Reminders.show(context, place);
        }
    }

    static boolean granted(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private static boolean isInside(Location here, JSONObject place) {
        float[] distance = new float[1];
        Location.distanceBetween(here.getLatitude(), here.getLongitude(), place.optDouble("lat"), place.optDouble("lng"), distance);
        return distance[0] <= place.optDouble("radius_m");
    }

    private static PendingIntent alert(Context context, JSONObject place) {
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(ReminderReceiver.PLACE).setData(Uri.fromParts("place", place.optString("id"), null));
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
    }
}
