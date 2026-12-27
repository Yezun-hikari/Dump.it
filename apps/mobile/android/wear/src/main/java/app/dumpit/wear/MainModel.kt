package app.dumpit.wear

import android.app.Application
import android.content.Context
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import java.io.IOException
import java.time.ZoneId
import java.util.Locale
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException

class MainModel(private val app: Application) : AndroidViewModel(app) {
    private val prefs = app.getSharedPreferences("dumpit", Context.MODE_PRIVATE)
    private val requests = Mutex() // one after the other, so that no unsent task goes out twice
    private var api: Api? = prefs.getString("server", null)?.let { Api(it, prefs.getString("token", "")!!) }

    var connected by mutableStateOf(api != null); private set
    var tasks by mutableStateOf<Tasks?>(prefs.getString("tasks", null)?.let { parseTasks(it, ZoneId.systemDefault()) }); private set
    /** Added without a connection. */
    var unsent by mutableStateOf(JSONArray(prefs.getString("unsent", "[]")).let { list -> List(list.length()) { list.getString(it) } }); private set
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set

    // What the setup screen shows.
    var server by mutableStateOf("")
    var token by mutableStateOf("")

    fun connect() = run {
        val address = serverAddress(server) ?: return@run fail(R.string.bad_server)
        val candidate = Api(address, token.trim())
        show(withContext(Dispatchers.IO) { candidate.load() })
        prefs.edit { putString("server", address).putString("token", token.trim()) }
        api = candidate
        token = ""
        connected = true
    }

    fun disconnect() {
        prefs.edit { clear() }
        api = null
        connected = false
        tasks = null
        unsent = emptyList()
        error = null
    }

    fun refresh() = run { sync() }

    fun add(text: String, onSent: () -> Unit) {
        if (text.isBlank()) return
        keep(unsent + text)
        run {
            sync()
            if (unsent.isEmpty()) onSent()
        }
    }

    fun complete(task: Task) = run {
        val api = api ?: return@run
        withContext(Dispatchers.IO) { api.complete(task.id) }
        sync()
    }

    private suspend fun sync() {
        val api = api ?: return
        while (unsent.isNotEmpty()) {
            try {
                withContext(Dispatchers.IO) { api.add(unsent.first(), if (Locale.getDefault().language == "de") "de" else "en") }
            } catch (e: ApiException) {
                if (e.status != 400) throw e
                error = e.message // would be refused again every time
            }
            if (this.api !== api) return
            keep(unsent.drop(1))
        }
        val answer = withContext(Dispatchers.IO) { api.load() }
        if (this.api === api) show(answer)
    }

    private fun show(answer: String) {
        tasks = parseTasks(answer, ZoneId.systemDefault())
        prefs.edit { putString("tasks", answer) }
    }

    private fun keep(list: List<String>) {
        unsent = list
        prefs.edit { putString("unsent", JSONArray(list).toString()) }
    }

    private fun fail(@StringRes text: Int) { error = app.getString(text) }

    private fun run(action: suspend CoroutineScope.() -> Unit) {
        viewModelScope.launch {
            requests.withLock {
                busy = true
                error = null
                try {
                    action()
                } catch (e: ApiException) {
                    when (e.status) {
                        401 -> fail(R.string.bad_token)
                        403 -> fail(R.string.read_only)
                        else -> error = e.message
                    }
                } catch (_: JSONException) {
                    fail(R.string.bad_server)
                } catch (_: IOException) {
                    fail(R.string.offline)
                } finally {
                    busy = false
                }
            }
        }
    }
}
