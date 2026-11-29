package com.taskflowai.taskflowai.presentation.ui.tasks

import android.app.Application
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.taskflowai.taskflowai.data.remote.ApiClient
import com.taskflowai.taskflowai.data.remote.CreateTaskRequest
import com.taskflowai.taskflowai.data.remote.MemberDto
import com.taskflowai.taskflowai.data.remote.TaskDetailDto
import com.taskflowai.taskflowai.data.remote.errorMessage
import com.taskflowai.taskflowai.presentation.ui.Dates
import com.taskflowai.taskflowai.presentation.ui.Labels
import com.taskflowai.taskflowai.presentation.ui.components.Banner
import com.taskflowai.taskflowai.presentation.ui.components.Dropdown
import com.taskflowai.taskflowai.presentation.ui.components.FormField
import com.taskflowai.taskflowai.presentation.ui.components.GhostButton
import com.taskflowai.taskflowai.presentation.ui.components.PrimaryButton
import com.taskflowai.taskflowai.presentation.ui.theme.Taskflow
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/** Values of the task form; `dueMillis` is the picker's UTC-midnight day. */
data class TaskForm(
    val title: String,
    val description: String,
    val priority: Int,
    val assigneeId: String,
    val dueMillis: Long?,
)

/** Creates a task, or edits [taskId] when given (only changed fields are sent). */
class CreateTaskViewModel(application: Application, private val workspaceId: String, private val taskId: String?) : AndroidViewModel(application) {
    /** Active members only: pending invitees cannot be assigned. */
    var members by mutableStateOf<List<MemberDto>>(emptyList())
        private set
    /** The task being edited, once loaded. */
    var original by mutableStateOf<TaskDetailDto?>(null)
        private set
    var saving by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    init {
        viewModelScope.launch(Dispatchers.IO) {
            members = runCatching { ApiClient.workspaceService.getMembers(workspaceId).body() }.getOrNull().orEmpty().filter { it.status == "ACTIVE" }
        }
        if (taskId != null) {
            viewModelScope.launch(Dispatchers.IO) {
                try {
                    val response = ApiClient.taskService.getTask(workspaceId, taskId)
                    original = response.body().takeIf { response.isSuccessful }
                    if (original == null) error = response.errorMessage("This task could not be loaded.")
                } catch (e: Exception) {
                    error = OFFLINE_MESSAGE
                }
            }
        }
    }

    fun initialForm(task: TaskDetailDto) = TaskForm(
        title = task.title,
        description = task.description.orEmpty(),
        priority = task.priority,
        assigneeId = task.assignee?.id.orEmpty(),
        dueMillis = Dates.pickerMillisFromDue(task.dueDate, task.dueDateIsDateOnly),
    )

    fun save(projectId: String?, form: TaskForm, onDone: () -> Unit) {
        val editing = original
        viewModelScope.launch(Dispatchers.IO) {
            saving = true
            try {
                val response = if (editing == null) {
                    ApiClient.taskService.createTask(
                        workspaceId,
                        CreateTaskRequest(
                            title = form.title.trim(),
                            projectId = projectId.orEmpty(),
                            priority = form.priority,
                            description = form.description.trim().ifBlank { null },
                            assigneeId = form.assigneeId.ifBlank { null },
                            dueDate = form.dueMillis?.let(Dates::isoDateFromPicker),
                        ),
                    )
                } else {
                    ApiClient.taskService.editTask(workspaceId, editing.id, changesBody(initialForm(editing), form, editing.version))
                }
                if (response.isSuccessful) {
                    launch(Dispatchers.Main) { onDone() }
                } else {
                    error = response.errorMessage(if (editing == null) "The task could not be created." else "Your changes could not be saved.")
                }
            } catch (e: Exception) {
                error = OFFLINE_MESSAGE
            } finally {
                saving = false
            }
        }
    }

    private companion object {
        const val OFFLINE_MESSAGE = "Cannot reach the server. Check your connection and try again."
    }
}

/** JSON with only the changed fields; explicit nulls clear the assignee or due date. */
internal fun changesBody(before: TaskForm, after: TaskForm, version: Int): RequestBody {
    val json = JSONObject().put("version", version)
    if (after.title.trim() != before.title) json.put("title", after.title.trim())
    if (after.description != before.description) json.put("description", after.description)
    if (after.priority != before.priority) json.put("priority", after.priority)
    if (after.assigneeId != before.assigneeId) json.put("assigneeId", after.assigneeId.ifBlank { null } ?: JSONObject.NULL)
    if (after.dueMillis != before.dueMillis) json.put("dueDate", after.dueMillis?.let(Dates::isoDateFromPicker) ?: JSONObject.NULL)
    return json.toString().toRequestBody("application/json".toMediaType())
}

private class CreateTaskViewModelFactory(private val app: Application, private val workspaceId: String, private val taskId: String?) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = CreateTaskViewModel(app, workspaceId, taskId) as T
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateTaskScreen(
    workspaceId: String,
    /** Project for a new task; null when editing. */
    projectId: String?,
    /** The task to edit; null creates a new task. */
    taskId: String? = null,
    onClose: (changed: Boolean) -> Unit,
) {
    val application = LocalContext.current.applicationContext as Application
    val vm: CreateTaskViewModel = viewModel(key = "task-form-${taskId ?: "new"}", factory = CreateTaskViewModelFactory(application, workspaceId, taskId))
    val c = Taskflow.colors
    val editing = taskId != null
    var title by rememberSaveable { mutableStateOf("") }
    var description by rememberSaveable { mutableStateOf("") }
    var priority by rememberSaveable { mutableStateOf(0) }
    var assigneeId by rememberSaveable { mutableStateOf("") }
    var dueMillis by rememberSaveable { mutableStateOf<Long?>(null) }
    var prefilled by rememberSaveable { mutableStateOf(false) }
    var pickingDate by remember { mutableStateOf(false) }

    // Fill the form once with the task being edited.
    LaunchedEffect(vm.original) {
        val task = vm.original
        if (task != null && !prefilled) {
            val form = vm.initialForm(task)
            title = form.title
            description = form.description
            priority = form.priority
            assigneeId = form.assigneeId
            dueMillis = form.dueMillis
            prefilled = true
        }
    }

    Column(Modifier.fillMaxSize().background(c.canvas).imePadding()) {
        Row(
            Modifier.fillMaxWidth().background(c.surface).statusBarsPadding().padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = { onClose(false) }) { Icon(Icons.Filled.Close, contentDescription = "Discard", tint = c.fgMuted) }
            Text(if (editing) "Edit task" else "New task", style = MaterialTheme.typography.titleMedium, color = c.fg)
        }
        HorizontalDivider(color = c.line)

        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Banner(vm.error)
            FormField(
                "Title", title, { title = it },
                placeholder = "e.g. Review the onboarding emails",
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
            )
            FormField(
                "Description", description, { description = it },
                hint = "Optional", singleLine = false, minLines = 3,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            Dropdown("Priority", Labels.priorities.map { it to Labels.priority(it) }, priority, { priority = it })
            Dropdown(
                "Assignee",
                listOf("" to "Unassigned") + vm.members.map { it.user.id to (it.user.fullName ?: it.user.email) },
                assigneeId,
                { assigneeId = it },
            )
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Due date", style = MaterialTheme.typography.labelLarge, color = c.fg)
                Box {
                    FormField("Due date", dueMillis?.let(Dates::displayDateFromPicker) ?: "", {}, hideLabel = true, placeholder = "No due date")
                    // The field is display-only; a tap opens the calendar.
                    Box(Modifier.matchParentSize().clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClickLabel = "Choose a due date") { pickingDate = true })
                }
                if (dueMillis != null) GhostButton("Remove due date", onClick = { dueMillis = null }, color = c.fgMuted)
            }
        }

        HorizontalDivider(color = c.line)
        Row(Modifier.fillMaxWidth().background(c.surface).navigationBarsPadding().padding(12.dp), horizontalArrangement = Arrangement.End) {
            PrimaryButton(
                if (editing) "Save changes" else "Create task",
                onClick = { vm.save(projectId, TaskForm(title, description, priority, assigneeId, dueMillis)) { onClose(true) } },
                enabled = title.isNotBlank() && (!editing || prefilled),
                loading = vm.saving,
            )
        }
    }

    if (pickingDate) {
        val state = rememberDatePickerState(initialSelectedDateMillis = dueMillis)
        DatePickerDialog(
            onDismissRequest = { pickingDate = false },
            confirmButton = {
                GhostButton("Set date", onClick = {
                    dueMillis = state.selectedDateMillis
                    pickingDate = false
                })
            },
            dismissButton = { GhostButton("Cancel", color = c.fgMuted, onClick = { pickingDate = false }) },
        ) { DatePicker(state = state) }
    }
}
