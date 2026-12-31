package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Save
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.HourlyProductionEntity
import com.example.data.OrderStyleEntity
import com.example.data.SewingLineEntity
import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpPanel
import com.example.ui.components.FloorStepper
import com.example.ui.components.FormatUtils
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.PrimaryActionButton
import com.example.ui.components.StatusPill
import com.example.ui.components.syncStatusTone
import com.example.ui.theme.BorderLine
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerText
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusSuccessText
import com.example.ui.theme.StatusWarning
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningText
import com.example.ui.theme.SurfaceSubtle

private val HOUR_SLOTS = listOf(
    "08:00-09:00", "09:00-10:00", "10:00-11:00", "11:00-12:00",
    "13:00-14:00", "14:00-15:00", "15:00-16:00", "16:00-17:00",
    "17:00-18:00", "18:00-19:00",
)

@Composable
fun FloorEntryScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onDateChange: (String) -> Unit,
    onSaveEntry: (
        line: SewingLineEntity, order: OrderStyleEntity, hourSlot: String,
        goodQty: Int, operators: Int, helpers: Int, nptMin: Int, nptReason: String?, remarks: String,
        actualHours: Double?,
    ) -> Unit,
    onDeleteEntry: (HourlyProductionEntity) -> Unit,
) {
    val accessibleLines = state.accessibleLines()
    var selectedLineId by remember(accessibleLines) { mutableStateOf(accessibleLines.firstOrNull()?.id ?: "") }
    val selectedLine = accessibleLines.firstOrNull { it.id == selectedLineId } ?: accessibleLines.firstOrNull()

    val allocatedOrderIds = remember(state.plans, selectedLine?.id) {
        state.plans.filter { it.lineId == selectedLine?.id }.map { it.orderStyleId }.toSet()
    }
    val allocatedOrders = remember(state.orders, allocatedOrderIds) {
        state.orders.filter { it.id in allocatedOrderIds }
    }
    var selectedOrderId by remember(selectedLine?.id, allocatedOrders) {
        mutableStateOf(allocatedOrders.firstOrNull()?.id ?: "")
    }
    val selectedOrder = allocatedOrders.firstOrNull { it.id == selectedOrderId } ?: allocatedOrders.firstOrNull()
    val isAllocatedToLine = selectedOrder != null && selectedOrder.id in allocatedOrderIds

    var isFullDayMode by remember { mutableStateOf(false) }
    var hourSlot by remember { mutableStateOf("15:00-16:00") }
    var goodQty by remember { mutableIntStateOf(80) }
    var operators by remember(selectedLine?.id) { mutableIntStateOf(selectedLine?.stdOperators ?: 30) }
    var helpers by remember(selectedLine?.id) { mutableIntStateOf(selectedLine?.stdHelpers ?: 5) }
    var nptMin by remember { mutableIntStateOf(0) }
    var selectedNptReason by remember { mutableStateOf<String?>(null) }
    var remarks by remember { mutableStateOf("") }
    var actualHoursText by remember { mutableStateOf("") }

    val parsedHoursNum = actualHoursText.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
    val actualHoursInvalid = isFullDayMode && actualHoursText.trim().isNotEmpty() &&
        (parsedHoursNum == null || !parsedHoursNum.isFinite() || parsedHoursNum <= 0.0 || parsedHoursNum > 24.0)
    val parsedActualHours = if (isFullDayMode && !actualHoursInvalid) parsedHoursNum else null

    val canWrite = RbacPolicy.canWriteProduction(state.currentRole)
    val activePlan = remember(state.plans, selectedLine?.id, selectedOrder?.id) {
        state.plans.firstOrNull { it.lineId == selectedLine?.id && it.orderStyleId == selectedOrder?.id }
    }
    val std = selectedOrder?.let { state.latestStandardForOrder(it.id) }
    val smvMin = std?.smv ?: 0.0
    val peakEff = IeFormulaEngine.peakPlanEffByTier(selectedOrder?.complexity, smvMin)
    val directM = IeFormulaEngine.directManpower(operators, helpers)
    val baseShiftHours = activePlan?.let { pl -> state.shifts.firstOrNull { it.id == pl.shiftId }?.netHours }
        ?: state.activeShift?.netHours ?: 10.0
    val baseShiftMinutes = IeFormulaEngine.shiftMinutesFromHours(baseShiftHours)
    val curveLadder = remember(std?.learningCurveCsv, smvMin) {
        val parsed = std?.learningCurveCsv?.let { IeFormulaEngine.parseLearningCurve(it) }.orEmpty()
        if (parsed.isNotEmpty()) parsed else IeFormulaEngine.newStylePlanningLadder(smvMin)
    }
    val runWorkingDay = remember(activePlan?.startDateIso, state.selectedDateIso, state.holidayDates) {
        if (activePlan != null && activePlan.startDateIso <= state.selectedDateIso) {
            ErpDate.workingDaysBetween(activePlan.startDateIso, state.selectedDateIso, state.holidayDates).coerceAtLeast(1)
        } else 0
    }
    val activeCurvePct = if (runWorkingDay >= 1 && curveLadder.isNotEmpty()) {
        curveLadder[(runWorkingDay - 1).coerceAtMost(curveLadder.lastIndex)].toDouble()
    } else 100.0
    val day1CotMin = if (runWorkingDay == 1) {
        (activePlan?.cotMin ?: std?.cotMin ?: 0).coerceAtLeast(0).toDouble()
    } else 0.0
    val shiftMinutes = if (day1CotMin > 0.0) (baseShiftMinutes - day1CotMin).coerceAtLeast(30.0) else baseShiftMinutes
    val shiftHours = shiftMinutes / 60.0
    val dailyTgt = IeFormulaEngine.activeLineDailyTarget(
        hasAllocation = isAllocatedToLine && smvMin > 0.0,
        manpower = directM,
        shiftMinutes = shiftMinutes,
        targetEffPct = peakEff,
        smvMin = smvMin,
        learningCurvePct = activeCurvePct,
    )
    val hourlyTgt = if (dailyTgt > 0) {
        IeFormulaEngine.hourlyTarget(
            manpower = directM,
            workingHours = shiftHours,
            targetEffPct = peakEff,
            learningCurvePct = activeCurvePct,
            smvMin = smvMin,
        )
    } else 0

    val effectiveSlot = if (isFullDayMode) IeFormulaEngine.FULL_DAY_SLOT else hourSlot
    val currentHrIdx = IeFormulaEngine.shiftHourIndex(hourSlot) ?: 1
    val earlierLoggedQty = remember(state.production, selectedLine?.id, selectedOrder?.id, state.selectedDateIso, hourSlot, isFullDayMode) {
        if (isFullDayMode || selectedLine == null || selectedOrder == null) 0
        else state.production
            .filter { p ->
                p.lineId == selectedLine.id &&
                    p.orderStyleId == selectedOrder.id &&
                    p.dateIso == state.selectedDateIso &&
                    p.hourSlot != IeFormulaEngine.FULL_DAY_SLOT &&
                    p.hourSlot != "DAY-TOTAL" &&
                    p.hourSlot != hourSlot &&
                    (IeFormulaEngine.shiftHourIndex(p.hourSlot) ?: Int.MAX_VALUE) <= currentHrIdx
            }
            .sumOf { it.goodQty }
    }
    val cumRes = if (dailyTgt > 0) {
        if (isFullDayMode) {
            IeFormulaEngine.hourlyCumulativeVariance(
                cumActualUpToHour = goodQty,
                perHourTarget = hourlyTgt,
                hourSlot = IeFormulaEngine.FULL_DAY_SLOT,
                dailyCap = dailyTgt,
            )
        } else {
            IeFormulaEngine.hourlyCumulativeVariance(
                cumActualUpToHour = earlierLoggedQty + goodQty,
                perHourTarget = hourlyTgt,
                hourSlot = hourSlot,
                dailyCap = dailyTgt,
            )
        }
    } else null
    val achPct = cumRes?.achievementPct
    val achLevel = achPct?.let { IeFormulaEngine.achievementLevel(it) }

    val sameDayConflictCount = remember(state.production, selectedLine?.id, selectedOrder?.id, state.selectedDateIso, isFullDayMode) {
        if (selectedLine == null || selectedOrder == null) 0
        else state.production.count { p ->
            p.lineId == selectedLine.id &&
                p.orderStyleId == selectedOrder.id &&
                p.dateIso == state.selectedDateIso &&
                p.hourSlot != "DAY-TOTAL" &&
                (if (isFullDayMode) p.hourSlot != IeFormulaEngine.FULL_DAY_SLOT else p.hourSlot == IeFormulaEngine.FULL_DAY_SLOT)
        }
    }

    val existingForSlot = remember(state.production, selectedLine?.id, selectedOrder?.id, state.selectedDateIso, effectiveSlot) {
        if (selectedLine == null || selectedOrder == null) null
        else state.production.firstOrNull { p ->
            p.lineId == selectedLine.id &&
                p.orderStyleId == selectedOrder.id &&
                p.dateIso == state.selectedDateIso &&
                p.hourSlot == effectiveSlot
        }
    }

    val lineInputCheck = remember(state.wipLogs, state.production, selectedOrder?.id, existingForSlot?.id, goodQty) {
        if (selectedOrder == null) {
            IeFormulaEngine.ProductionLineInputValidation(true, null, 0, 0, 0, 0)
        } else {
            val inputTotal = state.wipLogs
                .filter { it.orderStyleId == selectedOrder.id && it.stage == "INPUT" }
                .sumOf { it.qty }
            val finishingTotal = state.wipLogs
                .filter { it.orderStyleId == selectedOrder.id && it.stage == "FINISHING" }
                .sumOf { it.qty }
            val otherSewing = state.production
                .filter { it.orderStyleId == selectedOrder.id && it.id != existingForSlot?.id && it.hourSlot != "DAY-TOTAL" }
                .sumOf { it.goodQty }
            IeFormulaEngine.validateProductionLineInput(
                goodQty = goodQty,
                inputTotal = inputTotal,
                otherSewingTotal = otherSewing,
                finishingTotal = finishingTotal,
                isUpdate = existingForSlot != null,
            )
        }
    }

    val recentLogs = remember(state.production, selectedLine?.id, state.selectedDateIso) {
        state.production
            .filter { it.lineId == selectedLine?.id && it.dateIso == state.selectedDateIso && it.hourSlot != "DAY-TOTAL" }
            .sortedByDescending { it.hourSlot }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Android Floor Operations",
            title = if (isFullDayMode) "Daily Production Entry" else "Hourly Production Entry",
            subtitle = "Hourly or Full-Day bulk logging synced to Supabase with UUID client_sync_id (M = op + hlp).",
        )

        if (!canWrite) {
            ErpAlertBanner(
                title = "Read-Only Access (${state.currentRole.label})",
                message = "Only Supervisors and Admins can submit floor production entries.",
                tone = PillTone.INFO,
            )
        }

        val formPanel: @Composable (Modifier) -> Unit = { mod ->
            val subtitleText = when {
                dailyTgt <= 0 -> "Idle line · No target (allocate a style in Line Loading first)"
                isFullDayMode && cumRes != null -> {
                    val vLabel = if (cumRes.variance >= 0) "+${cumRes.variance}" else "${cumRes.variance}"
                    "Daily target: $dailyTgt pcs (${shiftHours}h) · Var: $vLabel pcs · M=$directM ($operators+$helpers)"
                }
                cumRes != null -> {
                    val vLabel = if (cumRes.variance >= 0) "+${cumRes.variance}" else "${cumRes.variance}"
                    "Hr ${cumRes.hourNumber ?: 1} Cum: ${cumRes.cumActual}/${cumRes.cumTarget} pcs ($vLabel) · $hourlyTgt/hr · M=$directM"
                }
                else -> "M=$directM ($operators op + $helpers hlp)"
            }
            ErpPanel(
                title = if (isFullDayMode) "Log Daily Total (FULL_DAY)" else "Log Hour Output",
                subtitle = subtitleText,
                modifier = mod,
                headerAction = {
                    val (bg, fg, label) = if (achLevel == null || achPct == null || cumRes == null) {
                        Triple(SurfaceSubtle, InkMuted, "No target")
                    } else {
                        val vTag = if (cumRes.variance >= 0) "+${cumRes.variance}" else "${cumRes.variance}"
                        when (achLevel) {
                            IeFormulaEngine.AchievementLevel.GREEN -> Triple(StatusSuccessBg, StatusSuccessText, "${FormatUtils.pct(achPct, 0)} ($vTag)")
                            IeFormulaEngine.AchievementLevel.AMBER -> Triple(StatusWarningBg, StatusWarningText, "${FormatUtils.pct(achPct, 0)} ($vTag)")
                            IeFormulaEngine.AchievementLevel.RED -> Triple(StatusDangerBg, StatusDangerText, "${FormatUtils.pct(achPct, 0)} ($vTag)")
                        }
                    }
                    Box(
                        modifier = Modifier.clip(RoundedCornerShape(16.dp)).background(bg).padding(horizontal = 10.dp, vertical = 4.dp),
                    ) {
                        Text(label, style = MaterialTheme.typography.labelSmall, color = fg)
                    }
                },
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    // Date Picker Stepper
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(
                                onClick = { onDateChange(ErpDate.addDays(state.selectedDateIso, -1)) },
                                modifier = Modifier.testTag("floor_prev_day_btn"),
                            ) {
                                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "Previous day")
                            }
                            Text(
                                "${state.selectedDateIso} (${ErpDate.weekdayShort(state.selectedDateIso)})",
                                style = MaterialTheme.typography.titleSmall,
                                color = InkPrimary,
                            )
                            IconButton(
                                onClick = { onDateChange(ErpDate.addDays(state.selectedDateIso, 1)) },
                                modifier = Modifier.testTag("floor_next_day_btn"),
                            ) {
                                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "Next day")
                            }
                        }
                        OutlinedButton(
                            onClick = { onDateChange(ErpDate.today()) },
                            modifier = Modifier.heightIn(min = 48.dp),
                            shape = RoundedCornerShape(12.dp),
                        ) {
                            Text("Today")
                        }
                    }

                    // Entry Mode Toggle: Hourly vs Daily Total (FULL_DAY)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = !isFullDayMode,
                            onClick = {
                                if (isFullDayMode) {
                                    isFullDayMode = false
                                    goodQty = hourlyTgt
                                }
                            },
                            label = { Text("Hourly Slot") },
                            modifier = Modifier.testTag("mode_hourly_chip"),
                        )
                        FilterChip(
                            selected = isFullDayMode,
                            onClick = {
                                if (!isFullDayMode) {
                                    isFullDayMode = true
                                    goodQty = dailyTgt
                                }
                            },
                            label = { Text("Daily Total (FULL_DAY)") },
                            modifier = Modifier.testTag("mode_full_day_chip"),
                        )
                    }

                    Text("Line", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        accessibleLines.forEach { l ->
                            FilterChip(
                                selected = selectedLine?.id == l.id,
                                onClick = { selectedLineId = l.id },
                                label = { Text("Line ${l.code}") },
                            )
                        }
                    }

                    Text("Allocated Style / Order", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                    if (allocatedOrders.isEmpty()) {
                        ErpAlertBanner(
                            title = "Entry Blocked: No Style Allocated to Line ${selectedLine?.code ?: "-"}",
                            message = "Production can only be logged for a style allocated to this line. Allocate an approved style in Line Loading first.",
                            tone = PillTone.DANGER,
                        )
                    } else {
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            allocatedOrders.forEach { o ->
                                FilterChip(
                                    selected = selectedOrder?.id == o.id,
                                    onClick = { selectedOrderId = o.id },
                                    label = { Text(o.styleId) },
                                )
                            }
                        }
                    }

                    if (!isFullDayMode) {
                        Text("Hour Slot", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            HOUR_SLOTS.forEach { s ->
                                FilterChip(selected = hourSlot == s, onClick = { hourSlot = s }, label = { Text(s) })
                            }
                        }
                    } else {
                        val effHours = IeFormulaEngine.entryWorkingHours(
                            IeFormulaEngine.FULL_DAY_SLOT,
                            shiftHours,
                            parsedActualHours,
                        )
                        val otNote = when {
                            actualHoursInvalid -> "Enter 0.5–24 hours"
                            effHours > 8.0 -> "Includes +${FormatUtils.num(effHours - 8.0)}h OT (blank = default ${FormatUtils.num(shiftHours)}h)"
                            else -> "Regular hours (blank = default ${FormatUtils.num(shiftHours)}h)"
                        }
                        OutlinedTextField(
                            value = actualHoursText,
                            onValueChange = { actualHoursText = it },
                            label = { Text("Actual Working Hours incl. OT (default ${FormatUtils.num(shiftHours)}h)") },
                            supportingText = { Text(otNote, color = if (actualHoursInvalid) StatusDangerText else InkMuted) },
                            isError = actualHoursInvalid,
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth().testTag("floor_actual_hours_input"),
                        )
                    }

                    FloorStepper(
                        label = if (isFullDayMode) "Full-Day Good Output (pcs)" else "Good Output (pcs)",
                        value = goodQty,
                        onValueChange = { goodQty = it },
                        step = if (isFullDayMode) 10 else 1,
                        quickAdd = if (isFullDayMode) 50 else 10,
                        testTagPrefix = "floor_good_qty",
                    )

                    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
                        if (maxWidth < 380.dp) {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                FloorStepper(
                                    label = "Operators",
                                    value = operators,
                                    onValueChange = { operators = it },
                                    step = 1,
                                    testTagPrefix = "floor_ops",
                                )
                                FloorStepper(
                                    label = "Helpers",
                                    value = helpers,
                                    onValueChange = { helpers = it },
                                    step = 1,
                                    testTagPrefix = "floor_hlp",
                                )
                            }
                        } else {
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                FloorStepper(
                                    label = "Operators",
                                    value = operators,
                                    onValueChange = { operators = it },
                                    step = 1,
                                    testTagPrefix = "floor_ops",
                                    modifier = Modifier.weight(1f),
                                )
                                FloorStepper(
                                    label = "Helpers",
                                    value = helpers,
                                    onValueChange = { helpers = it },
                                    step = 1,
                                    testTagPrefix = "floor_hlp",
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                    }

                    FloorStepper(
                        label = "NPT (man-minutes = stop min × affected workers)",
                        value = nptMin,
                        onValueChange = { nptMin = it },
                        step = 5,
                        quickAdd = 30,
                        testTagPrefix = "floor_npt",
                    )

                    if (nptMin > 0) {
                        Text("NPT Reason", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            state.nptReasons.filter { it.active }.forEach { r ->
                                FilterChip(
                                    selected = selectedNptReason == r.name,
                                    onClick = { selectedNptReason = r.name },
                                    label = { Text(r.name) },
                                )
                            }
                        }
                    }

                    OutlinedTextField(
                        value = remarks,
                        onValueChange = { remarks = it },
                        label = { Text("Remarks (optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )

                    if (selectedOrder != null && isAllocatedToLine) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (lineInputCheck.valid) SurfaceSubtle else StatusDangerBg)
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                        ) {
                            Text(
                                text = "Line Input: ${FormatUtils.intComma(lineInputCheck.inputTotal)} pcs · Prior Sewn: ${FormatUtils.intComma(lineInputCheck.otherSewingTotal)} pcs · Avail WIP: ${FormatUtils.intComma(lineInputCheck.availableLineWip)} pcs",
                                style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                                color = if (lineInputCheck.valid) InkSecondary else StatusDangerText,
                            )
                        }
                    }

                    if (isAllocatedToLine && !lineInputCheck.valid && lineInputCheck.error != null) {
                        ErpAlertBanner(
                            title = "Line Input Gate Blocked",
                            message = lineInputCheck.error,
                            tone = PillTone.DANGER,
                        )
                    }

                    if (sameDayConflictCount > 0) {
                        ErpAlertBanner(
                            title = "Entry Blocked: Double-Count Prevention",
                            message = if (isFullDayMode) {
                                "$sameDayConflictCount hourly entry(s) already exist for Line ${selectedLine?.code ?: "-"} · ${selectedOrder?.styleId ?: ""} on ${state.selectedDateIso}. Delete them before saving a FULL_DAY total."
                            } else {
                                "A FULL_DAY entry already exists for Line ${selectedLine?.code ?: "-"} · ${selectedOrder?.styleId ?: ""} on ${state.selectedDateIso}. Delete the FULL_DAY row before logging hourly slots."
                            },
                            tone = PillTone.DANGER,
                        )
                    }

                    PrimaryActionButton(
                        text = if (state.isOnline) {
                            if (isFullDayMode) "Save Daily Total (Queue Sync)" else "Save Hourly Entry (Queue Sync)"
                        } else {
                            "Save Offline to Room Queue"
                        },
                        icon = Icons.Filled.Save,
                        enabled = canWrite && selectedLine != null && selectedOrder != null && isAllocatedToLine && sameDayConflictCount == 0 && lineInputCheck.valid && !actualHoursInvalid,
                        onClick = {
                            val l = selectedLine ?: return@PrimaryActionButton
                            val o = selectedOrder ?: return@PrimaryActionButton
                            onSaveEntry(l, o, effectiveSlot, goodQty, operators, helpers, nptMin, selectedNptReason, remarks, parsedActualHours)
                            remarks = ""
                            actualHoursText = ""
                        },
                        modifier = Modifier.fillMaxWidth().testTag("save_floor_entry_btn"),
                    )
                }
            }
        }

        val summaryPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "${state.selectedDateIso} Entries · Line ${selectedLine?.code ?: "-"}",
                subtitle = "Total: ${FormatUtils.intComma(recentLogs.sumOf { it.goodQty })} pcs · Tap trash to delete",
                modifier = mod,
            ) {
                if (recentLogs.isEmpty()) {
                    Text("No production logs for this line on ${state.selectedDateIso}.", style = MaterialTheme.typography.bodySmall, color = InkMuted)
                } else {
                    Column {
                        recentLogs.forEachIndexed { idx, entry ->
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 6.dp)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            "${if (entry.hourSlot == IeFormulaEngine.FULL_DAY_SLOT) "FULL DAY" else entry.hourSlot} · ${entry.styleCode}",
                                            style = MaterialTheme.typography.titleSmall,
                                            color = InkPrimary,
                                        )
                                        StatusPill(entry.syncStatus, syncStatusTone(entry.syncStatus))
                                    }
                                    val hrsLabel = entry.actualHours?.let { h ->
                                        " · ${FormatUtils.num(h)}h${if (h > 8.0) " OT" else ""}"
                                    } ?: ""
                                    Text(
                                        "Good: ${FormatUtils.intComma(entry.goodQty)} pcs · M=${entry.operators + entry.helpers} (${entry.operators}+${entry.helpers})$hrsLabel · NPT ${entry.nptMin}m${entry.nptReasonName?.let { " ($it)" } ?: ""}",
                                        style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                        color = InkMuted,
                                    )
                                }
                                if (canWrite) {
                                    IconButton(
                                        onClick = { onDeleteEntry(entry) },
                                        modifier = Modifier.testTag("delete_prod_${entry.id.take(8)}"),
                                    ) {
                                        Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete entry", tint = StatusWarning)
                                    }
                                }
                            }
                            if (idx < recentLogs.lastIndex) HorizontalDivider(color = BorderLine)
                        }
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                formPanel(Modifier.weight(1.15f))
                summaryPanel(Modifier.weight(1f))
            }
        } else {
            formPanel(Modifier)
            summaryPanel(Modifier)
        }
        Spacer(Modifier.height(12.dp))
    }
}
