package com.taskflowai.taskflowai.presentation.ui.tasks

import com.taskflowai.taskflowai.data.remote.RiskAssessmentDto
import com.taskflowai.taskflowai.data.remote.WarningDto
import org.junit.Assert.assertEquals
import org.junit.Test

class RiskWarningsTest {
    private fun assessment(warnings: List<WarningDto>?) =
        RiskAssessmentDto(riskLevel = "UNAVAILABLE", riskScore = null, factors = emptyList(), warnings = warnings)

    @Test
    fun readsWarningsOfTheLatestAssessmentOnly() {
        val latest = assessment(listOf(WarningDto("NO_RECENT_UPDATES", "No updates for 9 days")))
        val older = assessment(listOf(WarningDto("POSTPONED_REPEATEDLY", "Due date moved later 2 times")))
        assertEquals(listOf("No updates for 9 days"), currentWarnings(listOf(latest, older)))
    }

    @Test
    fun skipsMalformedEntriesAndOlderServers() {
        assertEquals(emptyList<String>(), currentWarnings(listOf(assessment(null))))
        assertEquals(emptyList<String>(), currentWarnings(null))
        assertEquals(listOf("ok"), currentWarnings(listOf(assessment(listOf(WarningDto("X", null), WarningDto("Y", " "), WarningDto("Z", "ok"))))))
    }
}
