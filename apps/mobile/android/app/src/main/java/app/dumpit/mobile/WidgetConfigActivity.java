package app.dumpit.mobile;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import org.json.JSONArray;
import org.json.JSONObject;

/** Chooses the view of a task list widget: when it is placed, and by a tap on its title. */
public class WidgetConfigActivity extends AppCompatActivity {

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        JSONArray views = Widgets.views(this);
        if (views.length() == 0) { // the widget itself says that the app has to be opened first
            finish();
            return;
        }
        String[] titles = new String[views.length()];
        int selected = 0;
        String current = Store.prefs(this).getString(Widgets.VIEW + id, "");
        for (int i = 0; i < titles.length; i++) {
            JSONObject view = views.optJSONObject(i);
            titles[i] = view.optString("title");
            if (view.optString("view").equals(current)) selected = i;
        }
        Context local = Store.localized(this);
        new AlertDialog.Builder(this)
            .setTitle(local.getString(R.string.widget_choose))
            .setSingleChoiceItems(titles, selected, (dialog, i) -> {
                Store.prefs(this).edit().putString(Widgets.VIEW + id, views.optJSONObject(i).optString("view")).commit();
                Widgets.update(this);
                dialog.dismiss();
            })
            .setOnDismissListener((dialog) -> finish())
            .show();
    }
}
