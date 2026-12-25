package app.dumpit.mobile;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import org.json.JSONException;

/** Invisible. A widget list has one click target for all rows, and only an activity may open the app from there. */
public class WidgetClickActivity extends Activity {

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String complete = getIntent().getStringExtra("complete"), open = getIntent().getStringExtra("open");
        try {
            if (complete != null) Events.action(this, complete, "complete");
            else if (open != null) startActivity(MainActivity.open(this, open));
        } catch (JSONException e) {
            Log.e("Dumpit", "Task not completed", e);
        }
        finish();
    }
}
