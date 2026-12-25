package app.dumpit.mobile;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Log;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.IntentCompat;
import com.getcapacitor.BridgeActivity;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    /** `target` is a route or a dumpit:// link. */
    static Intent open(Context context, String target) {
        Uri uri = target.startsWith("dumpit:") ? Uri.parse(target) : Uri.fromParts("route", target, null);
        return new Intent(Intent.ACTION_VIEW, uri, context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    @Override
    protected void onCreate(Bundle state) {
        // Android repeats the last intent when it restores the app; a share must not arrive twice.
        if (state != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) setIntent(new Intent(Intent.ACTION_MAIN));
        registerPlugin(NativePlugin.class);
        super.onCreate(state);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript("!!window.dumpitBack?.()", (handled) -> {
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        try {
            String action = String.valueOf(intent.getAction());
            if (action.startsWith(Intent.ACTION_SEND)) {
                Events.add("share", share(intent));
            } else if (intent.getData() != null) {
                Uri uri = intent.getData();
                Events.add("open", "route".equals(uri.getScheme()) ? uri.getSchemeSpecificPart() : uri.toString());
            }
        } catch (JSONException e) {
            Log.e("Dumpit", "Intent not readable", e);
        }
    }

    private JSONObject share(Intent intent) throws JSONException {
        boolean comment = intent.getComponent() != null && intent.getComponent().getClassName().endsWith(".ShareComment");
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        JSONObject share = new JSONObject()
            .put("target", comment ? "comment" : "task")
            .put("title", title != null ? title : intent.getStringExtra(Intent.EXTRA_TITLE));
        if (text != null) share.put(text.toString().trim().matches("https?://\\S+") ? "url" : "text", text.toString().trim());

        List<Uri> uris = Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())
            ? IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri.class)
            : null;
        Uri single = uris == null ? IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class) : null;
        if (single != null) uris = List.of(single);
        if (uris != null) {
            JSONArray files = new JSONArray();
            for (Uri uri : uris) {
                // Another app must not make us upload our own private files.
                boolean foreign = ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) && !String.valueOf(uri.getAuthority()).contains(getPackageName());
                if (foreign) files.put(file(uri, intent.getType()));
            }
            share.put("files", files);
        }
        return share;
    }

    private JSONObject file(Uri uri, String fallbackType) throws JSONException {
        String type = null, name = null;
        try (Cursor cursor = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            type = getContentResolver().getType(uri);
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        } catch (RuntimeException e) {
            Log.w("Dumpit", "No name for shared file", e); // reading it fails too and is reported there
        }
        return new JSONObject()
            .put("uri", uri.toString())
            .put("name", name != null ? name : String.valueOf(uri.getLastPathSegment()))
            .put("type", type != null ? type : fallbackType);
    }
}
