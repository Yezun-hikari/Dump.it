package app.dumpit.mobile;

import android.app.PendingIntent;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import org.json.JSONObject;

/** Full-screen alarm over the lock screen. Shows what AlarmService rings for and closes with it. */
public class AlarmActivity extends AppCompatActivity {

    private static AlarmActivity current;

    static void refresh() {
        if (current != null) current.bind();
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        int flags = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        if (Build.VERSION.SDK_INT < 27) flags |= WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
        getWindow().addFlags(flags);
        setContentView(R.layout.alarm);
        current = this;
        bind();
    }

    private void bind() {
        JSONObject reminder = AlarmService.ringing;
        if (reminder == null) {
            finish();
            return;
        }
        this.<TextView>findViewById(R.id.title).setText(reminder.optString("title"));
        this.<TextView>findViewById(R.id.body).setText(reminder.isNull("body") ? "" : reminder.optString("body"));
        button(R.id.stop, R.string.stop, ReminderReceiver.STOP, reminder);
        button(R.id.snooze, R.string.snooze, ReminderReceiver.SNOOZE, reminder);
        button(R.id.done, R.string.done, ReminderReceiver.COMPLETE, reminder);
    }

    private void button(int id, int label, String action, JSONObject reminder) {
        Button button = findViewById(id);
        button.setText(Store.localized(this).getString(label));
        button.setOnClickListener((v) -> {
            try {
                Reminders.action(this, action, reminder).send();
            } catch (PendingIntent.CanceledException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (current == this) current = null;
    }
}
