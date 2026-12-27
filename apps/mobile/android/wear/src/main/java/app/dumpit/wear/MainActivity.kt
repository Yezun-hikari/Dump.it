package app.dumpit.wear

import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.activity.viewModels
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.TransformingLazyColumnScope
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.AlertDialog
import androidx.wear.compose.material3.AlertDialogDefaults
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.ColorScheme
import androidx.wear.compose.material3.Icon
import androidx.wear.compose.material3.ListHeader
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import androidx.wear.input.RemoteInputIntentHelper

private const val INPUT = "text"
private val PRIORITY = mapOf(1 to Color(0xFFFF7066), 2 to Color(0xFFFF9A14), 3 to Color(0xFF5297FF))

class MainActivity : ComponentActivity() {
    private val model: MainModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) setUp(intent)
        setContent {
            MaterialTheme(ColorScheme(primary = Color(0xFF6FDBB2), onPrimary = Color(0xFF003827))) {
                AppScaffold { if (model.connected) TaskList(model) else Setup(model) }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setUp(intent)
    }

    override fun onResume() {
        super.onResume()
        if (model.connected) model.refresh()
    }

    /**
     * Address and token from "adb shell am start", because typing a token on a watch is no fun. Only while nothing is
     * set up: otherwise any app on the watch could redirect new tasks to its own server.
     */
    private fun setUp(intent: Intent) {
        if (model.connected || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        model.server = intent.getStringExtra("server") ?: return
        model.token = intent.getStringExtra("token") ?: return
        model.connect()
    }
}

@Composable
private fun Screen(content: TransformingLazyColumnScope.() -> Unit) {
    val state = rememberTransformingLazyColumnState()
    ScreenScaffold(state) { padding -> TransformingLazyColumn(state = state, contentPadding = padding, content = content) }
}

/** Opens the input of the watch: voice, keyboard, or the keyboard of the phone. */
@Composable
private fun rememberInput(@StringRes label: Int, onText: (String) -> Unit): () -> Unit {
    val launcher = rememberLauncherForActivityResult(StartActivityForResult()) { result ->
        result.data?.let(RemoteInput::getResultsFromIntent)?.getCharSequence(INPUT)?.let { onText(it.toString()) }
    }
    val text = stringResource(label)
    return {
        val intent = RemoteInputIntentHelper.createActionRemoteInputIntent()
        RemoteInputIntentHelper.putRemoteInputsExtra(intent, listOf(RemoteInput.Builder(INPUT).setLabel(text).build()))
        launcher.launch(intent)
    }
}

@Composable
private fun Setup(model: MainModel) {
    val editServer = rememberInput(R.string.server) { model.server = it }
    val editToken = rememberInput(R.string.token) { model.token = it }
    Screen {
        item { ListHeader { Text(stringResource(R.string.app_name)) } }
        item { Row(stringResource(R.string.server), model.server, onClick = editServer) }
        item { Row(stringResource(R.string.token), stringResource(if (model.token.isEmpty()) R.string.token_hint else R.string.token_set), onClick = editToken) }
        item {
            Button(onClick = model::connect, modifier = Modifier.fillMaxWidth(), enabled = !model.busy && model.server.isNotBlank() && model.token.isNotBlank()) {
                Text(stringResource(R.string.connect))
            }
        }
        model.error?.let { item { Notice(it, isError = true) } }
    }
}

@Composable
private fun TaskList(model: MainModel) {
    val context = LocalContext.current
    val add = rememberInput(R.string.add_task) { text ->
        model.add(text) { Toast.makeText(context, R.string.added, Toast.LENGTH_SHORT).show() }
    }
    var asked by remember { mutableStateOf<Task?>(null) }
    var disconnecting by remember { mutableStateOf(false) }
    val tasks = model.tasks

    fun TransformingLazyColumnScope.group(@StringRes title: Int, list: List<Task>) {
        if (list.isEmpty()) return
        item { ListHeader { Text(stringResource(title)) } }
        items(list, key = { it.id }) { task ->
            Row(task.title, task.due, PRIORITY[task.priority], enabled = task.canComplete && !model.busy) { asked = task }
        }
    }
    Screen {
        item {
            Button(onClick = add, modifier = Modifier.fillMaxWidth(), icon = { Icon(painterResource(R.drawable.ic_add), null) }) {
                Text(stringResource(R.string.add_task))
            }
        }
        model.error?.let { item { Notice(it, isError = true) } }
        if (model.unsent.isNotEmpty()) item { Notice(stringResource(R.string.waiting, model.unsent.size)) }
        if (tasks != null) {
            group(R.string.overdue, tasks.overdue)
            group(R.string.today, tasks.today)
            if (tasks.overdue.isEmpty() && tasks.today.isEmpty()) item { Notice(stringResource(R.string.empty)) }
        }
        item { Row(stringResource(R.string.refresh), enabled = !model.busy, onClick = model::refresh) }
        item { Row(stringResource(R.string.disconnect)) { disconnecting = true } }
    }

    Confirm(asked != null, stringResource(R.string.complete), asked?.title.orEmpty(), { asked = null }) { asked?.let(model::complete) }
    Confirm(disconnecting, stringResource(R.string.disconnect), stringResource(R.string.disconnect_text), { disconnecting = false }, model::disconnect)
}

@Composable
private fun Row(label: String, detail: String = "", color: Color? = null, enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        enabled = enabled,
        colors = ButtonDefaults.filledTonalButtonColors(),
        secondaryLabel = if (detail.isEmpty()) null else ({ Text(detail, color = color ?: Color.Unspecified) }),
    ) {
        Text(label, color = color ?: Color.Unspecified, maxLines = 3, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Notice(text: String, isError: Boolean = false) {
    Text(
        text,
        modifier = Modifier.fillMaxWidth(),
        color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        style = MaterialTheme.typography.bodySmall,
    )
}

@Composable
private fun Confirm(visible: Boolean, title: String, text: String, onDismiss: () -> Unit, onConfirm: () -> Unit) {
    AlertDialog(
        visible = visible,
        onDismissRequest = onDismiss,
        confirmButton = { AlertDialogDefaults.ConfirmButton(onClick = { onConfirm(); onDismiss() }) },
        title = { Text(title) },
        text = { Text(text) },
    )
}
