package app.dumpit.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.util.Base64;
import android.widget.Toast;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Native side of assets/native.js, which builds window.dumpitNative. */
@CapacitorPlugin(
    name = "Dumpit",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }),
        @Permission(alias = "background", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION })
    }
)
public class NativePlugin extends Plugin {

    private static NativePlugin instance;
    private Runnable applyBars = () -> {};
    private Uri file;
    private OutputStream output;

    static void signal(String event) {
        NativePlugin plugin = instance;
        if (plugin != null) plugin.getBridge().triggerWindowJSEvent(event);
    }

    @Override
    public void load() {
        instance = this;
        String script;
        try (InputStream in = getContext().getAssets().open("native.js"); Scanner scanner = new Scanner(in, StandardCharsets.UTF_8.name())) {
            script = scanner.useDelimiter("\\A").next()
                .replace("__VERSION__", JSONObject.quote(BuildConfig.VERSION_NAME))
                .replace("__DEVICE_ID__", JSONObject.quote(Store.deviceId(getContext())));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        WebViewCompat.addDocumentStartJavaScript(getBridge().getWebView(), script, Set.of("https://localhost"));

        // Photos taken for earlier uploads.
        File[] photos = getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES) == null
            ? null : getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES).listFiles();
        if (photos != null) for (File photo : photos) photo.delete();
        Reminders.fire(getContext()); // a force stop removes all alarms
        Places.register(getContext());
    }

    @Override
    protected void handleOnResume() {
        signal("dumpit-resume");
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration configuration) {
        getActivity().getWindow().getDecorView().post(applyBars); // after Capacitor's SystemBars, which resets them
    }

    // --- events ---

    @PluginMethod
    public void events(PluginCall call) {
        call.resolve(new JSObject().put("events", Events.pending(getContext())));
    }

    @PluginMethod
    public void acknowledge(PluginCall call) {
        Events.acknowledge(getContext(), call.getString("id"));
        call.resolve();
    }

    // --- notifications ---

    @PluginMethod
    public void notify(PluginCall call) {
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            Reminders.notify(getContext(), call.getData(), Reminders.builder(getContext(), Reminders.CHANNEL_GENERAL, call.getData()).build());
        }
        call.resolve();
    }

    @PluginMethod
    public void scheduleReminders(PluginCall call) {
        JSONArray list = call.getArray("list", new JSArray());
        Reminders.replace(getContext(), list);
        if (askedForNotifications(call, list)) return;
        if (Lists.filter(list, (r) -> r.optBoolean("is_urgent")).length() > 0) requestFullScreen();
        call.resolve();
    }

    /** Asks once, when the first reminder exists; then the answer resolves the call. */
    private boolean askedForNotifications(PluginCall call, JSONArray list) {
        if (list.length() == 0 || NotificationManagerCompat.from(getContext()).areNotificationsEnabled() || asked("notifications")) return false;
        requestNotificationPermission(call);
        return true;
    }

    /** Remembers that the user was asked once. */
    private boolean asked(String what) {
        boolean before = Store.prefs(getContext()).getBoolean("asked_" + what, false);
        Store.prefs(getContext()).edit().putBoolean("asked_" + what, true).apply();
        return before;
    }

    private void requestFullScreen() {
        if (Build.VERSION.SDK_INT < 34 || getContext().getSystemService(NotificationManager.class).canUseFullScreenIntent() || asked("full_screen")) return;
        getActivity().runOnUiThread(() -> new AlertDialog.Builder(getActivity())
            .setTitle(R.string.full_screen_title)
            .setMessage(R.string.full_screen_text)
            .setNegativeButton(R.string.not_now, null)
            .setPositiveButton(R.string.settings, (dialog, which) -> getActivity().startActivity(
                new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getContext().getPackageName()))))
            .show());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            notificationResult(call);
            return;
        }
        PermissionState state = getPermissionState("notifications");
        asked("notifications");
        // After two refusals Android no longer asks, so only the settings page helps.
        if (Build.VERSION.SDK_INT >= 33 && state != PermissionState.DENIED && state != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationResult");
        } else {
            startActivityForResult(call, new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName()), "settingsClosed");
        }
    }

    @PermissionCallback
    private void notificationResult(PluginCall call) {
        call.resolve(new JSObject().put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled()));
    }

    @ActivityCallback
    private void settingsClosed(PluginCall call, ActivityResult result) {
        notificationResult(call);
    }

    // --- places ---

    @PluginMethod
    public void scheduleLocationReminders(PluginCall call) throws org.json.JSONException {
        JSONArray list = call.getArray("list", new JSArray());
        Places.replace(getContext(), list);
        if (!askedForNotifications(call, list)) call.resolve();
    }

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) requestPermissionForAlias("location", call, "locationResult");
        else locationResult(call);
    }

    @PermissionCallback
    private void locationResult(PluginCall call) {
        // Android 11+ wants the background permission in a second request; before 10 it does not exist.
        if (Build.VERSION.SDK_INT >= 29 && Places.granted(getContext()) && !backgroundGranted()) requestPermissionForAlias("background", call, "backgroundResult");
        else backgroundResult(call);
    }

    @PermissionCallback
    private void backgroundResult(PluginCall call) {
        Places.register(getContext());
        call.resolve(new JSObject().put("granted", Places.granted(getContext()) && (Build.VERSION.SDK_INT < 29 || backgroundGranted())));
    }

    private boolean backgroundGranted() {
        return getContext().checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    // --- widget, links, bars ---

    @PluginMethod
    public void updateWidget(PluginCall call) {
        JSObject data = call.getData();
        synchronized (Store.class) {
            Store.put(getContext(), Store.WIDGET, data);
            // Logout: nothing of the account may show up later.
            if (data.optJSONArray("views") == null || data.optJSONArray("views").length() == 0) {
                Store.put(getContext(), Store.SNOOZED, new JSONArray());
                Reminders.replace(getContext(), Store.list(getContext(), Store.REMINDERS));
            }
        }
        Widgets.update(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        Uri uri = Uri.parse(call.getString("url", ""));
        if (!Set.of("http", "https", "mailto", "tel").contains(String.valueOf(uri.getScheme()).toLowerCase(java.util.Locale.ROOT))) {
            call.reject("Scheme not allowed");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            toast(R.string.no_app);
        }
        call.resolve();
    }

    @PluginMethod
    public void fileFailed(PluginCall call) {
        toast(R.string.file_failed);
        call.resolve();
    }

    private void toast(int text) {
        getActivity().runOnUiThread(() -> Toast.makeText(getContext(), Store.localized(getContext()).getString(text), Toast.LENGTH_LONG).show());
    }

    @PluginMethod
    public void bars(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark"));
        Integer color = Widgets.parseColor(call.getString("color"));
        applyBars = () -> {
            android.view.Window window = getActivity().getWindow();
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
            if (color != null) window.getDecorView().setBackgroundColor(color);
        };
        getActivity().runOnUiThread(applyBars);
        call.resolve();
    }

    // --- saveFile ---

    @PluginMethod
    public void createFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name"));
        startActivityForResult(call, intent, "fileCreated");
    }

    @ActivityCallback
    private void fileCreated(PluginCall call, ActivityResult result) {
        file = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (file != null) {
            try {
                output = getContext().getContentResolver().openOutputStream(file, "wt");
            } catch (IOException e) {
                call.reject("File not writable", e);
                return;
            }
        }
        call.resolve(new JSObject().put("created", file != null));
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        try {
            output.write(Base64.decode(call.getString("data"), Base64.DEFAULT));
            call.resolve();
        } catch (IOException e) {
            call.reject("Writing failed", e);
        }
    }

    @PluginMethod
    public void closeFile(PluginCall call) {
        try {
            output.close();
            if (!Boolean.TRUE.equals(call.getBoolean("ok"))) DocumentsContract.deleteDocument(getContext().getContentResolver(), file);
            call.resolve();
        } catch (IOException e) {
            call.reject("Saving failed", e);
        }
    }
}
