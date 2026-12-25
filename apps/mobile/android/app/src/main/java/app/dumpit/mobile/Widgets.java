package app.dumpit.mobile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** The home screen widgets. They only show what the app wrote last with updateWidget. */
public final class Widgets {

    static final String VIEW = "widget_view_"; // + widget id: the chosen view

    public static class Tasks extends AppWidgetProvider {

        @Override
        public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            update(context);
        }

        @Override
        public void onDeleted(Context context, int[] ids) {
            SharedPreferences.Editor editor = Store.prefs(context).edit();
            for (int id : ids) editor.remove(VIEW + id);
            editor.apply();
        }
    }

    public static class Add extends AppWidgetProvider {

        @Override
        public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            update(context);
        }
    }

    public static class Productivity extends AppWidgetProvider {

        @Override
        public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            update(context);
        }
    }

    /** Light or dark as set in the app. When it follows the system, the launcher switches by itself (Android 12+). */
    static final class Colors {

        final Boolean dark;
        final boolean systemDark;
        final Integer accent;

        Colors(Context context) {
            JSONObject data = Store.object(context, Store.WIDGET);
            dark = data.isNull("dark") ? null : (Boolean) data.optBoolean("dark");
            systemDark = (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            accent = parseColor(data.optString("accent"));
        }

        void set(RemoteViews views, int id, String method, int light, int night) {
            if (dark == null && Build.VERSION.SDK_INT >= 31) views.setColorInt(id, method, light, night);
            else views.setInt(id, method, (dark == null ? systemDark : dark) ? night : light);
        }

        void setAccent(RemoteViews views, int id, String method) {
            if (accent != null) views.setInt(id, method, accent);
            else set(views, id, method, 0xFF017C59, 0xFF64B895);
        }
    }

    static Integer parseColor(String text) {
        try {
            return Color.parseColor(text);
        } catch (RuntimeException e) {
            return null;
        }
    }

    static JSONArray views(Context context) {
        JSONArray views = Store.object(context, Store.WIDGET).optJSONArray("views");
        return views == null ? new JSONArray() : views;
    }

    /** The view chosen for this widget, or the first one. Null before the first start and after logout. */
    static JSONObject view(Context context, int widgetId) {
        JSONArray views = views(context);
        String chosen = Store.prefs(context).getString(VIEW + widgetId, "");
        JSONArray match = Lists.filter(views, (v) -> v.optString("view").equals(chosen));
        return match.length() > 0 ? match.optJSONObject(0) : views.optJSONObject(0);
    }

    static void update(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : manager.getAppWidgetIds(new ComponentName(context, Tasks.class))) {
            manager.updateAppWidget(id, tasks(context, id));
            if (Build.VERSION.SDK_INT < 31) manager.notifyAppWidgetViewDataChanged(id, R.id.list);
        }
        manager.updateAppWidget(new ComponentName(context, Add.class), add(context));
        manager.updateAppWidget(new ComponentName(context, Productivity.class), productivity(context));
    }

    private static PendingIntent open(Context context, String target) {
        return PendingIntent.getActivity(context, 0, MainActivity.open(context, target), PendingIntent.FLAG_IMMUTABLE);
    }

    private static RemoteViews tasks(Context context, int id) {
        Context local = Store.localized(context);
        Colors colors = new Colors(context);
        JSONObject view = view(context, id);
        String title = view == null ? local.getString(R.string.app_name) : view.optString("title");
        String date = Store.object(context, Store.WIDGET).optString("date");
        if (view != null && !date.isEmpty() && !date.equals(LocalDate.now().toString())) {
            Locale locale = local.getResources().getConfiguration().getLocales().get(0);
            title = local.getString(R.string.widget_as_of, title, LocalDate.parse(date).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.SHORT).withLocale(locale)));
        }

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_tasks);
        views.setTextViewText(R.id.title, title);
        views.setTextViewText(R.id.empty, local.getString(view == null ? R.string.widget_no_data : R.string.widget_empty));
        views.setContentDescription(R.id.add, local.getString(R.string.add_task));
        colors.set(views, R.id.background, "setColorFilter", 0xFFFFFFFF, 0xFF191713);
        colors.set(views, R.id.title, "setTextColor", 0xFF221F1A, 0xFFEAE8E3);
        colors.set(views, R.id.empty, "setTextColor", 0xFF6C6861, 0xFF9E9B95);
        colors.setAccent(views, R.id.add, "setColorFilter");

        if (Build.VERSION.SDK_INT >= 31) {
            // All rows go into one system call of at most 1 MB; the app sends at most 100.
            // Not the service: Android 16 loads its rows in parallel to this update and then restores the old title.
            WidgetTasksService.Rows rows = new WidgetTasksService.Rows(context, id);
            rows.onDataSetChanged();
            RemoteViews.RemoteCollectionItems.Builder items = new RemoteViews.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(1);
            for (int i = 0; i < rows.getCount(); i++) items.addItem(rows.getItemId(i), rows.getViewAt(i));
            views.setRemoteAdapter(R.id.list, items.build());
        } else {
            views.setRemoteAdapter(R.id.list, new Intent(context, WidgetTasksService.class).setData(Uri.fromParts("widget", String.valueOf(id), null)));
        }
        views.setEmptyView(R.id.list, R.id.empty);
        views.setPendingIntentTemplate(R.id.list, PendingIntent.getActivity(
            context, 0, new Intent(context, WidgetClickActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)));
        views.setOnClickPendingIntent(R.id.add, open(context, "dumpit://addtask"));
        views.setOnClickPendingIntent(R.id.empty, open(context, "/"));
        views.setOnClickPendingIntent(R.id.title, view == null ? open(context, "/") : PendingIntent.getActivity(
            context, id, new Intent(context, WidgetConfigActivity.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return views;
    }

    private static RemoteViews add(Context context) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_add);
        views.setContentDescription(R.id.add, Store.localized(context).getString(R.string.add_task));
        views.setOnClickPendingIntent(R.id.add, open(context, "dumpit://addtask"));
        return views;
    }

    private static RemoteViews productivity(Context context) {
        Context local = Store.localized(context);
        Colors colors = new Colors(context);
        JSONObject data = Store.object(context, Store.WIDGET);
        int done = Lists.completedToday(data, LocalDate.now().toString()), goal = data.optInt("daily_goal");
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_productivity);
        views.setTextViewText(R.id.title, local.getString(R.string.widget_productivity));
        views.setTextViewText(R.id.text, goal > 0 ? local.getString(R.string.widget_progress, done, goal) : local.getString(R.string.widget_completed, done));
        views.setProgressBar(R.id.progress, Math.max(goal, 1), Math.min(done, goal), false);
        views.setViewVisibility(R.id.progress, goal > 0 ? View.VISIBLE : View.GONE);
        colors.set(views, R.id.background, "setColorFilter", 0xFFFFFFFF, 0xFF191713);
        colors.set(views, R.id.title, "setTextColor", 0xFF221F1A, 0xFFEAE8E3);
        colors.set(views, R.id.text, "setTextColor", 0xFF6C6861, 0xFF9E9B95);
        views.setOnClickPendingIntent(android.R.id.background, open(context, "dumpit://productivity"));
        return views;
    }
}
