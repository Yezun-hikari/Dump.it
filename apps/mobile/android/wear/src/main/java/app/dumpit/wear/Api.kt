package app.dumpit.wear

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import org.json.JSONException
import org.json.JSONObject

data class Task(val id: String, val title: String, val priority: Int, val due: String, val canComplete: Boolean)
data class Tasks(val overdue: List<Task> = emptyList(), val today: List<Task> = emptyList())

class ApiException(val status: Int, message: String) : Exception(message)

/** Together the same tasks as the Today view of the web app, see todayTasks in packages/shared/src/view.ts. */
private const val OVERDUE = "(overdue | (no date & deadline before: today)) & !assigned to: others"
private const val TODAY = "(date: today | (no date & deadline: today)) & !assigned to: others"

class Api(private val server: String, private val token: String) {
    /** The answer as text, so that it can be stored for the next start. */
    fun load(): String = request("GET", "/tasks/filter?lang=en&query=" + URLEncoder.encode("$OVERDUE, $TODAY", "UTF-8"))
    fun add(text: String, lang: String) { request("POST", "/tasks/quick", JSONObject().put("text", text).put("lang", lang)) }
    fun complete(id: String) { request("POST", "/tasks/$id/complete", JSONObject()) }

    private fun request(method: String, path: String, body: JSONObject? = null): String {
        val connection = URL("$server/api/v1$path").openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 10_000
            connection.readTimeout = 15_000
            connection.instanceFollowRedirects = false // would turn a POST into a GET
            connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = connection.responseCode
            if (status in 200..299) return connection.inputStream.use { it.readBytes().decodeToString() }
            val answer = connection.errorStream?.use { it.readBytes().decodeToString() }.orEmpty()
            throw ApiException(status, errorMessage(answer) ?: "HTTP $status")
        } finally {
            connection.disconnect()
        }
    }
}

private fun errorMessage(answer: String): String? =
    try { JSONObject(answer).getJSONObject("error").getString("message") } catch (_: JSONException) { null }

/** Null when it cannot be an address. */
fun serverAddress(input: String): String? {
    val text = input.trim().trimEnd('/')
    val url = if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(text)) text else "https://$text"
    return try { url.takeIf { URL(it).host.isNotEmpty() && ' ' !in it } } catch (_: IOException) { null }
}

fun parseTasks(json: String, zone: ZoneId): Tasks {
    val lists = JSONObject(json).getJSONArray("lists")
    fun list(index: Int, showDate: Boolean) = lists.getJSONObject(index).getJSONArray("tasks").let { tasks ->
        List(tasks.length()) { i ->
            val task = tasks.getJSONObject(i)
            val content = task.getString("content")
            Task(
                id = task.getString("id"),
                title = plainText(content.removePrefix("* ")),
                priority = task.getInt("priority"),
                due = task.optJSONObject("due")?.let { dueText(it.getString("date"), zone, showDate) }.orEmpty(),
                canComplete = !content.startsWith("* "),
            )
        }
    }
    return Tasks(list(0, true), list(1, false))
}

/** `date` is a day, a local time, or a fixed time that ends with Z. */
fun dueText(date: String, zone: ZoneId, showDate: Boolean): String {
    val time = when {
        'T' !in date -> null
        date.endsWith('Z') -> LocalDateTime.ofInstant(Instant.parse(date), zone)
        else -> LocalDateTime.parse(date)
    }
    val day = time?.toLocalDate() ?: LocalDate.parse(date)
    return listOfNotNull(
        if (showDate) day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)) else null,
        time?.format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)),
    ).joinToString(" ")
}

/** Task names may contain Markdown. */
fun plainText(content: String): String = content
    .replace(Regex("""!?\[([^\]]*)]\([^)]*\)"""), "$1")
    .replace(Regex("""(\*\*|~~|`)(.+?)\1"""), "$2")
    .replace(Regex("""(?<![\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])"""), "$1")
