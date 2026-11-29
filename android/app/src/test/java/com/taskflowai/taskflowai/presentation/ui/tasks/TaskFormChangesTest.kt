package com.taskflowai.taskflowai.presentation.ui.tasks

import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TaskFormChangesTest {
    private val before = TaskForm("Launch", "Plan", 0, "user-1", 1_795_824_000_000L)

    private fun json(after: TaskForm) = JSONObject(Buffer().also { changesBody(before, after, 7).writeTo(it) }.readUtf8())

    @Test
    fun sendsOnlyTheVersionWhenNothingChanged() {
        val body = json(before)
        assertEquals(7, body.getInt("version"))
        assertEquals(1, body.length())
    }

    @Test
    fun sendsChangedFieldsOnly() {
        val body = json(before.copy(title = " Launch v2 ", priority = 3))
        assertEquals("Launch v2", body.getString("title"))
        assertEquals(3, body.getInt("priority"))
        assertFalse(body.has("description"))
        assertFalse(body.has("assigneeId"))
    }

    @Test
    fun clearsAssigneeAndDueDateWithExplicitNulls() {
        val body = json(before.copy(assigneeId = "", dueMillis = null))
        assertTrue(body.has("assigneeId") && body.isNull("assigneeId"))
        assertTrue(body.has("dueDate") && body.isNull("dueDate"))
    }

    @Test
    fun sendsANewDueDateAsACalendarDay() {
        assertEquals("2026-11-29", json(before.copy(dueMillis = 1_795_910_400_000L)).getString("dueDate"))
    }
}
