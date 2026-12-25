package app.dumpit.wear

import java.time.ZoneId
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class ApiTest {
    private val berlin = ZoneId.of("Europe/Berlin")

    @Before
    fun german() = Locale.setDefault(Locale.GERMANY)

    @Test
    fun serverAddresses() {
        assertEquals("https://todo.example.org", serverAddress(" todo.example.org/ "))
        assertEquals("http://192.168.1.5:8080", serverAddress("http://192.168.1.5:8080/"))
        assertNull(serverAddress(""))
        assertNull(serverAddress("my server"))
    }

    @Test
    fun dueTexts() {
        assertEquals("", dueText("2026-12-26", berlin, false))
        assertEquals("14:30", dueText("2026-12-26T14:30:00", berlin, false))
        assertEquals("14:30", dueText("2026-12-26T14:30", berlin, false))
        assertEquals("26.12.2026 00:30", dueText("2026-12-25T23:30:00Z", berlin, true))
    }

    @Test
    fun markdown() {
        assertEquals("Read docs now, a*b*c", plainText("Read [docs](https://x.org) **now**, a*b*c"))
        assertEquals("one two 2 * 3 * 4", plainText("*one* `two` 2 * 3 * 4"))
    }

    @Test
    fun taskLists() {
        val task = """{"id":"%s","content":"%s","priority":1,"due":%s}"""
        val json = """{"lists":[{"title":"overdue","tasks":[${task.format("a", "**Pay**", """{"date":"2026-12-20"}""")}]},
            {"title":"today","tasks":[${task.format("b", "* Note", "null")}]}]}"""
        assertEquals(
            Tasks(listOf(Task("a", "Pay", 1, "20.12.2026", true)), listOf(Task("b", "Note", 1, "", false))),
            parseTasks(json, berlin),
        )
    }
}
