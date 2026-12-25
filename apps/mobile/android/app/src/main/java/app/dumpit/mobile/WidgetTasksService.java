package app.dumpit.mobile;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

/** The rows of the task list widget. Before Android 12 the launcher asks this service for them. */
public class WidgetTasksService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Rows(this, Integer.parseInt(intent.getData().getSchemeSpecificPart()));
    }

    static class Rows implements RemoteViewsFactory {

        private final Context context;
        private final int widgetId;
        private Widgets.Colors colors;
        private String route;
        private JSONArray tasks = new JSONArray();

        Rows(Context context, int widgetId) {
            this.context = context;
            this.widgetId = widgetId;
        }

        @Override
        public void onDataSetChanged() {
            colors = new Widgets.Colors(context);
            JSONObject view = Widgets.view(context, widgetId);
            tasks = view == null ? new JSONArray() : view.optJSONArray("tasks");
            String[] key = view == null ? new String[] { "" } : view.optString("view").split(":", 2);
            route = "/" + key[0] + (key.length > 1 ? "/" + Uri.encode(key[1]) : "");
        }

        @Override
        public RemoteViews getViewAt(int position) {
            JSONObject task = tasks.optJSONObject(position);
            if (task == null) return null;
            String id = task.optString("id"), content = task.optString("content"), due = task.isNull("due_text") ? "" : task.optString("due_text");
            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_task);
            row.setTextViewText(R.id.content, content);
            row.setTextViewText(R.id.due, due);
            row.setViewVisibility(R.id.due, due.isEmpty() ? View.GONE : View.VISIBLE);
            row.setTextViewText(R.id.project, task.optString("project"));
            row.setContentDescription(R.id.circle, Store.localized(context).getString(R.string.widget_complete, content));
            colors.set(row, R.id.content, "setTextColor", 0xFF221F1A, 0xFFEAE8E3);
            colors.set(row, R.id.project, "setTextColor", 0xFF6C6861, 0xFF9E9B95);
            if (task.optBoolean("is_overdue")) colors.set(row, R.id.due, "setTextColor", 0xFFC72D31, 0xFFF6736D);
            else colors.set(row, R.id.due, "setTextColor", 0xFF6C6861, 0xFF9E9B95);
            // The app's --p1 to --p4.
            switch (task.optInt("priority")) {
                case 1 -> colors.set(row, R.id.circle, "setColorFilter", 0xFFC72D31, 0xFFF6736D);
                case 2 -> colors.set(row, R.id.circle, "setColorFilter", 0xFF9E5701, 0xFFD88A44);
                case 3 -> colors.set(row, R.id.circle, "setColorFilter", 0xFF1F67B9, 0xFF65A1EC);
                default -> colors.set(row, R.id.circle, "setColorFilter", 0xFF89867E, 0xFF807D75);
            }
            Integer color = Widgets.parseColor(task.optString("color"));
            row.setViewVisibility(R.id.dot, color == null ? View.GONE : View.VISIBLE);
            if (color != null) row.setInt(R.id.dot, "setColorFilter", color);
            row.setOnClickFillInIntent(R.id.circle, new Intent().putExtra("complete", id));
            row.setOnClickFillInIntent(R.id.row, new Intent().putExtra("open", route + "?task=" + Uri.encode(id)));
            return row;
        }

        @Override
        public int getCount() {
            return tasks.length();
        }

        @Override
        public long getItemId(int position) {
            JSONObject task = tasks.optJSONObject(position);
            return task == null ? position : task.optString("id").hashCode();
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDestroy() {}
    }
}
