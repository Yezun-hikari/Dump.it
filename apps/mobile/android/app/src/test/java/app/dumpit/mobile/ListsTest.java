package app.dumpit.mobile;

import static org.junit.Assert.*;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class ListsTest {

    private static JSONObject reminder(String tag, long at) throws Exception {
        return new JSONObject().put("tag", tag).put("at", at).put("task_id", "t").put("snooze_minutes", 10);
    }

    @Test
    public void splitsAtNow() throws Exception {
        JSONArray list = new JSONArray().put(reminder("a", 99)).put(reminder("b", 100)).put(reminder("c", 101));
        assertEquals(2, Lists.due(list, 100).length());
        assertEquals("c", Lists.later(list, 100).getJSONObject(0).getString("tag"));
    }

    @Test
    public void findsTheNextOfAllLists() throws Exception {
        assertNull(Lists.next(new JSONArray(), new JSONArray()));
        assertEquals("b", Lists.next(new JSONArray().put(reminder("a", 5)), new JSONArray().put(reminder("b", 3))).getString("tag"));
    }

    @Test
    public void snoozeReplacesAnEarlierSnooze() throws Exception {
        JSONArray once = Lists.snooze(new JSONArray(), reminder("a", 1), 1_000);
        JSONArray twice = Lists.snooze(once, reminder("a", 1), 2_000);
        assertEquals(1, twice.length());
        assertEquals(602_000, twice.getJSONObject(0).getLong("at"));
        assertEquals(2, Lists.snooze(twice, reminder("b", 1), 0).length());
    }

    @Test
    public void completionLeavesAllWidgetViews() throws Exception {
        JSONObject data = new JSONObject("{date:'2026-12-24',completed_today:4,views:[{tasks:[{id:1},{id:2}]},{tasks:[{id:1}]}]}");
        JSONObject same = Lists.completeInWidget(data, "1", "2026-12-24");
        assertEquals(1, same.getJSONArray("views").getJSONObject(0).getJSONArray("tasks").length());
        assertEquals(0, same.getJSONArray("views").getJSONObject(1).getJSONArray("tasks").length());
        assertEquals(5, Lists.completedToday(same, "2026-12-24"));
        // Tapping the same row again must not count twice.
        assertEquals(5, Lists.completedToday(Lists.completeInWidget(same, "1", "2026-12-24"), "2026-12-24"));
        assertEquals(2, data.getJSONArray("views").getJSONObject(0).getJSONArray("tasks").length());
    }

    @Test
    public void countStartsAgainOnANewDay() throws Exception {
        JSONObject data = new JSONObject("{date:'2026-12-24',completed_today:4,views:[{tasks:[{id:1}]}]}");
        assertEquals(0, Lists.completedToday(data, "2026-12-25"));
        assertEquals(1, Lists.completedToday(Lists.completeInWidget(data, "1", "2026-12-25"), "2026-12-25"));
        assertEquals(new JSONObject().toString(), Lists.completeInWidget(new JSONObject(), "1", "2026-12-25").toString());
    }

    @Test
    public void placesFireOnlyWhenCrossed() throws Exception {
        assertTrue(Lists.crossed(false, true, "enter"));
        assertFalse(Lists.crossed(true, true, "enter")); // already there when the reminder was made
        assertFalse(Lists.crossed(false, true, "leave"));
        assertTrue(Lists.crossed(true, false, "leave"));
    }
}
