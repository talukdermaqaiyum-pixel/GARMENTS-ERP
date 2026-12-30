package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.LineLoadingPlanEntity
import com.example.data.OrderStyleEntity
import com.example.data.SewingLineEntity
import com.example.data.ShiftEntity
import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpPanel
import com.example.ui.components.FormatUtils
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.PrimaryActionButton
import com.example.ui.components.StatusPill
import com.example.ui.theme.BorderLine
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.OrangeAccent
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.TealPrimary

@Composable
fun LineLoadingScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onAllocate: (SewingLineEntity, OrderStyleEntity, ShiftEntity, String, Int) -> Unit,
    onDeletePlan: (LineLoadingPlanEntity) -> Unit,
) {
    var showAllocateDialog by remember { mutableStateOf(false) }
    val canWrite = RbacPolicy.canWritePlans(state.currentRole)
    val startHorizon = remember(state.selectedDateIso) { ErpDate.addDays(state.selectedDateIso, -4) }
    val totalDays = 30
    val dayWidth = 30.dp
    val labelColWidth = 86.dp

    val approvedOrders = remember(state.orders, state.standards) {
        state.orders.filter { state.approvedStandardForOrder(it.id) != null }
    }

    val forecastByPlanId = remember(
        state.plans,
        state.lines,
        state.orders,
        state.shifts,
        state.standards,
        state.production,
        state.holidayDates,
        state.selectedDateIso,
    ) {
        val lineMap = state.lines.associateBy { it.id }
        val orderMap = state.orders.associateBy { it.id }
        val shiftMap = state.shifts.associateBy { it.id }
        val stdMap = state.standards.associateBy { it.id }
        state.plans.associate { p ->
            val line = lineMap[p.lineId]
            val ord = orderMap[p.orderStyleId]
            val shift = shiftMap[p.shiftId]
            val std = stdMap[p.standardId] ?: state.latestStandardForOrder(p.orderStyleId)
            val smv = std?.smv ?: 18.0
            val manpower = line?.totalManpower ?: 0
            val shiftHrs = shift?.netHours ?: 10.0
            val peakEff = IeFormulaEngine.peakPlanEffByTier(ord?.complexity, smv)
            val curve = std?.learningCurveCsv?.let { IeFormulaEngine.parseLearningCurve(it) }
                ?: IeFormulaEngine.newStylePlanningLadder(smv)

            val entries = state.production.filter {
                it.lineId == p.lineId && it.orderStyleId == p.orderStyleId
            }
            var producedQty = 0
            var lastLogDateIso: String? = null
            var hasLogOnAsOf = false
            val byDate = mutableMapOf<String, Pair<Int, Boolean>>()
            entries.forEach { e ->
                producedQty += e.goodQty
                if (lastLogDateIso == null || e.dateIso > lastLogDateIso!!) lastLogDateIso = e.dateIso
                if (e.dateIso == state.selectedDateIso && e.goodQty > 0) hasLogOnAsOf = true
                val prev = byDate[e.dateIso] ?: (0 to false)
                byDate[e.dateIso] = (prev.first + e.goodQty) to (prev.second || e.hourSlot == IeFormulaEngine.FULL_DAY_SLOT)
            }
            var completedQty = 0
            var completedCount = 0
            byDate.forEach { (dateIso, agg) ->
                if (agg.first > 0 && (dateIso < state.selectedDateIso || agg.second)) {
                    completedQty += agg.first
                    completedCount++
                }
            }

            p.id to IeFormulaEngine.computePlanLiveForecast(
                planQty = p.qty,
                producedQty = producedQty,
                baselineProjectedEndIso = p.projectedEndIso,
                startDateIso = p.startDateIso,
                asOfIso = state.selectedDateIso,
                exFactoryIso = ord?.exFactoryIso,
                manpower = manpower,
                workingHours = shiftHrs,
                targetEffPct = peakEff,
                smvMin = smv,
                learningCurve = curve,
                feedingTimeMin = p.cotMin.toDouble(),
                holidays = state.holidayDates,
                completedDaysQty = completedQty,
                completedDaysCount = completedCount,
                hasLogOnAsOfDate = hasLogOnAsOf,
                lastLogDateIso = lastLogDateIso,
            )
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Visual Schedule",
            title = "Line Loading Gantt",
            subtitle = "Hatched amber COT blocks, Today marker, Friday holiday tint, and red border for >100% overbooked plans.",
            actions = {
                if (canWrite) {
                    PrimaryActionButton(
                        text = "Allocate",
                        icon = Icons.Filled.Add,
                        onClick = { showAllocateDialog = true },
                        modifier = Modifier.testTag("allocate_style_btn"),
                    )
                }
            },
        )

        if (state.orders.size > approvedOrders.size) {
            ErpAlertBanner(
                title = "IE Approval Gate Active",
                message = "${state.orders.size - approvedOrders.size} style(s) are still DRAFT SMV and are blocked from allocation until approved in IE Standards.",
                tone = PillTone.INFO,
            )
        }

        // Legend
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            GanttLegend(TealPrimary, "Planned / Running")
            GanttLegend(StatusSuccess, "On Track (<85%)")
            GanttLegend(OrangeAccent, "COT Block (Hatched)")
            GanttLegend(StatusDanger, "Overbooked / Late")
            GanttLegend(OrangeAccent.copy(alpha = 0.7f), "Forecast Slip")
            GanttLegend(Color(0xFF94A3B8), "Friday Off / Holiday")
        }

        ErpPanel(
            title = "30-Day Line Loading Timeline",
            subtitle = "Scroll horizontally to inspect full style run & ex-factory margin",
        ) {
            val hScroll = rememberScrollState()
            Row(modifier = Modifier.fillMaxWidth()) {
                // Fixed Line Column
                Column(modifier = Modifier.width(labelColWidth)) {
                    Box(modifier = Modifier.height(38.dp), contentAlignment = Alignment.CenterStart) {
                        Text("LINE", style = MaterialTheme.typography.labelSmall, color = InkMuted)
                    }
                    state.accessibleLines().forEach { line ->
                        HorizontalDivider(color = BorderLine)
                        Box(modifier = Modifier.height(64.dp), contentAlignment = Alignment.CenterStart) {
                            Column {
                                Text("Line ${line.code}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                Text(
                                    "${line.stdOperators}+${line.stdHelpers}M",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = InkMuted,
                                )
                            }
                        }
                    }
                }

                // Scrollable Gantt Grid
                Box(modifier = Modifier.weight(1f).horizontalScroll(hScroll)) {
                    val gridWidth = dayWidth * totalDays
                    val todayOffset = ErpDate.daysDiff(startHorizon, state.selectedDateIso)

                    Column(modifier = Modifier.width(gridWidth)) {
                        // Date header row
                        Row(modifier = Modifier.height(38.dp)) {
                            for (i in 0 until totalDays) {
                                val dIso = ErpDate.addDays(startHorizon, i)
                                val isOff = !ErpDate.isWorkingDay(dIso, state.holidayDates)
                                val isToday = dIso == state.selectedDateIso
                                Box(
                                    modifier = Modifier
                                        .width(dayWidth)
                                        .fillMaxHeight()
                                        .background(
                                            when {
                                                isToday -> StatusDanger.copy(alpha = 0.12f)
                                                isOff -> Color(0xFFF1F5F9)
                                                else -> Color.Transparent
                                            }
                                        ),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        Text(
                                            ErpDate.weekdayShort(dIso).take(1),
                                            fontSize = 9.sp,
                                            color = if (isToday) StatusDanger else InkMuted,
                                            fontWeight = FontWeight.Bold,
                                        )
                                        Text(
                                            dIso.takeLast(2),
                                            fontSize = 10.sp,
                                            fontWeight = if (isToday) FontWeight.ExtraBold else FontWeight.Medium,
                                            color = if (isToday) StatusDanger else InkSecondary,
                                        )
                                    }
                                }
                            }
                        }

                        // Line Rows with COT hatched blocks + style bars
                        Box {
                            Column {
                                state.accessibleLines().forEach { line ->
                                    HorizontalDivider(color = BorderLine)
                                    val linePlans = state.plans.filter { it.lineId == line.id }
                                    Box(modifier = Modifier.width(gridWidth).height(64.dp)) {
                                        // Weekend/holiday background bands
                                        Row(modifier = Modifier.fillMaxSize()) {
                                            for (i in 0 until totalDays) {
                                                val dIso = ErpDate.addDays(startHorizon, i)
                                                val isOff = !ErpDate.isWorkingDay(dIso, state.holidayDates)
                                                Box(
                                                    modifier = Modifier
                                                        .width(dayWidth)
                                                        .fillMaxHeight()
                                                        .background(if (isOff) Color(0xFFF1F5F9) else Color.Transparent)
                                                        .border(width = 0.5.dp, color = Color(0xFFEEF2F6)),
                                                )
                                            }
                                        }

                                        // Style allocation bars
                                        linePlans.forEach { plan ->
                                            val startIdx = ErpDate.daysDiff(startHorizon, plan.startDateIso).coerceAtLeast(0)
                                            val endIdx = ErpDate.daysDiff(startHorizon, plan.projectedEndIso).coerceAtMost(totalDays - 1)
                                            val spanDays = (endIdx - startIdx + 1).coerceAtLeast(1)
                                            val order = state.orders.firstOrNull { it.id == plan.orderStyleId }
                                            val fc = forecastByPlanId[plan.id]
                                            val isLate = order != null && plan.projectedEndIso > order.exFactoryIso
                                            val isForecastLate = fc?.isLateForecast == true
                                            val isOver = plan.utilizationPct > 100.0
                                            val hasSlip = fc != null && fc.forecastEndIso > plan.projectedEndIso && fc.paceSource != IeFormulaEngine.ForecastPaceSource.COMPLETED
                                            val fcEndIdx = fc?.let { ErpDate.daysDiff(startHorizon, it.forecastEndIso).coerceAtMost(totalDays - 1) } ?: endIdx
                                            val slipStartIdx = endIdx + 1
                                            val slipSpan = if (hasSlip && fcEndIdx >= slipStartIdx) fcEndIdx - slipStartIdx + 1 else 0
                                            val barColor = when {
                                                isLate || isForecastLate || isOver -> StatusDanger
                                                plan.utilizationPct < 85.0 -> StatusSuccess
                                                else -> TealPrimary
                                            }
                                            val cotWidth = 14.dp

                                            Row(
                                                modifier = Modifier
                                                    .offset(x = dayWidth * startIdx, y = 14.dp)
                                                    .width((dayWidth * spanDays).coerceAtLeast(48.dp))
                                                    .height(36.dp)
                                                    .clip(RoundedCornerShape(7.dp))
                                                    .border(
                                                        BorderStroke(if (isOver || isLate || isForecastLate) 2.dp else 0.dp, if (isOver || isLate || isForecastLate) StatusDanger else Color.Transparent),
                                                        RoundedCornerShape(7.dp),
                                                    ),
                                            ) {
                                                // Hatched amber COT block
                                                Box(
                                                    modifier = Modifier
                                                        .width(cotWidth)
                                                        .fillMaxHeight()
                                                        .background(OrangeAccent.copy(alpha = 0.28f)),
                                                ) {
                                                    Canvas(modifier = Modifier.fillMaxSize()) {
                                                        val step = 6.dp.toPx()
                                                        var y = -size.width
                                                        while (y < size.height + size.width) {
                                                            drawLine(
                                                                color = OrangeAccent,
                                                                start = Offset(0f, y),
                                                                end = Offset(size.width, y + size.width),
                                                                strokeWidth = 1.6.dp.toPx(),
                                                            )
                                                            y += step
                                                        }
                                                    }
                                                }
                                                // Main style block
                                                Box(
                                                    modifier = Modifier
                                                        .weight(1f)
                                                        .fillMaxHeight()
                                                        .background(barColor.copy(alpha = 0.92f))
                                                        .padding(horizontal = 6.dp),
                                                    contentAlignment = Alignment.CenterStart,
                                                ) {
                                                    Text(
                                                        "${plan.styleCode} · ${FormatUtils.pct(plan.utilizationPct, 0)}" +
                                                            if (fc != null && fc.slippageDays > 0) " · +${fc.slippageDays}d" else "",
                                                        color = Color.White,
                                                        fontSize = 10.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis,
                                                    )
                                                }
                                            }
                                            if (slipSpan > 0 && fc != null) {
                                                val slipColor = if (isForecastLate) StatusDanger else OrangeAccent
                                                Box(
                                                    modifier = Modifier
                                                        .offset(x = dayWidth * slipStartIdx, y = 14.dp)
                                                        .width(dayWidth * slipSpan)
                                                        .height(36.dp)
                                                        .clip(RoundedCornerShape(topEnd = 7.dp, bottomEnd = 7.dp))
                                                        .background(slipColor.copy(alpha = 0.22f))
                                                        .border(
                                                            BorderStroke(1.5.dp, slipColor),
                                                            RoundedCornerShape(topEnd = 7.dp, bottomEnd = 7.dp),
                                                        ),
                                                    contentAlignment = Alignment.Center,
                                                ) {
                                                    Text(
                                                        "+${fc.slippageDays}d",
                                                        color = slipColor,
                                                        fontSize = 10.sp,
                                                        fontWeight = FontWeight.ExtraBold,
                                                        maxLines = 1,
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            // Red vertical "TODAY" line spanning all rows
                            if (todayOffset in 0 until totalDays) {
                                Box(
                                    modifier = Modifier
                                        .offset(x = dayWidth * todayOffset + (dayWidth / 2))
                                        .width(2.dp)
                                        .height(64.dp * state.accessibleLines().size)
                                        .background(StatusDanger.copy(alpha = 0.85f)),
                                )
                            }
                        }
                    }
                }
            }
        }

        // Allocations list with delete option & late flags
        ErpPanel(
            title = "Active Allocations",
            subtitle = "Projected end dates automatically skip Fridays & plant holidays",
        ) {
            Column {
                state.plans.forEachIndexed { idx, plan ->
                    val order = state.orders.firstOrNull { it.id == plan.orderStyleId }
                    val fc = forecastByPlanId[plan.id]
                    val isLate = order != null && plan.projectedEndIso > order.exFactoryIso
                    val isForecastLate = fc?.isLateForecast == true
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("Line ${plan.lineCode} · ${plan.styleCode}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                if (plan.utilizationPct > 100.0) StatusPill("Overbooked", PillTone.DANGER)
                                if (isLate) StatusPill("Late vs Ex-F", PillTone.DANGER)
                                else if (isForecastLate) StatusPill("Forecast Late", PillTone.DANGER)
                                else if (fc?.isBehindPlan == true) StatusPill("Slip +${fc.slippageDays}d", PillTone.WARNING)
                            }
                            Text(
                                "${FormatUtils.intComma(plan.qty)} pcs · ${plan.startDateIso} → ${plan.projectedEndIso} · COT ${plan.cotMin}m",
                                style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                color = InkMuted,
                            )
                            if (fc != null && fc.forecastEndIso != plan.projectedEndIso) {
                                val slipLabel = if (fc.slippageDays > 0) "+${fc.slippageDays}d" else "${fc.slippageDays}d"
                                Text(
                                    "Live Forecast → ${fc.forecastEndIso} ($slipLabel) · Rem ${FormatUtils.intComma(fc.remainingQty)} pcs",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum", fontWeight = FontWeight.SemiBold),
                                    color = if (isForecastLate) StatusDanger else if (fc.slippageDays > 0) OrangeAccent else StatusSuccess,
                                )
                            }
                        }
                        if (canWrite) {
                            IconButton(onClick = { onDeletePlan(plan) }) {
                                Icon(Icons.Filled.DeleteOutline, contentDescription = "Remove plan", tint = StatusDanger)
                            }
                        }
                    }
                    if (idx < state.plans.lastIndex) HorizontalDivider(color = BorderLine)
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }

    if (showAllocateDialog) {
        AllocateStyleDialog(
            lines = state.lines,
            approvedOrders = approvedOrders,
            shifts = state.shifts.filter { it.active },
            defaultStart = state.selectedDateIso,
            onDismiss = { showAllocateDialog = false },
            onAllocate = { l, o, sh, st, q ->
                onAllocate(l, o, sh, st, q)
                showAllocateDialog = false
            },
        )
    }
}

@Composable
private fun GanttLegend(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(modifier = Modifier.size(9.dp).clip(CircleShape).background(color))
        Text(label, style = MaterialTheme.typography.labelSmall, color = InkSecondary)
    }
}

@Composable
private fun AllocateStyleDialog(
    lines: List<SewingLineEntity>,
    approvedOrders: List<OrderStyleEntity>,
    shifts: List<ShiftEntity>,
    defaultStart: String,
    onDismiss: () -> Unit,
    onAllocate: (SewingLineEntity, OrderStyleEntity, ShiftEntity, String, Int) -> Unit,
) {
    var selectedLine by remember { mutableStateOf(lines.firstOrNull()) }
    var selectedOrder by remember { mutableStateOf(approvedOrders.firstOrNull()) }
    var selectedShift by remember { mutableStateOf(shifts.firstOrNull()) }
    var startDate by remember { mutableStateOf(defaultStart) }
    var qty by remember { mutableStateOf(approvedOrders.firstOrNull()?.qty?.toString() ?: "5000") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Allocate Approved Style", fontWeight = FontWeight.Bold) },
        text = {
            if (approvedOrders.isEmpty()) {
                Text("No approved SMV styles available. Approve an Operation Bulletin in IE Standards first.")
            } else {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text("Sewing Line", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        lines.forEach { l ->
                            FilterChip(selected = selectedLine?.id == l.id, onClick = { selectedLine = l }, label = { Text("Line ${l.code}") })
                        }
                    }
                    Text("Approved Order / Style", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        approvedOrders.forEach { o ->
                            FilterChip(selected = selectedOrder?.id == o.id, onClick = { selectedOrder = o; qty = o.qty.toString() }, label = { Text(o.styleId) })
                        }
                    }
                    Text("Shift", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        shifts.forEach { sh ->
                            FilterChip(selected = selectedShift?.id == sh.id, onClick = { selectedShift = sh }, label = { Text("${sh.netHours}h") })
                        }
                    }
                    OutlinedTextField(startDate, { startDate = it }, label = { Text("Start Date (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(qty, { qty = it }, label = { Text("Allocation Qty (pcs)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = selectedLine != null && selectedOrder != null && selectedShift != null,
                onClick = {
                    val l = selectedLine ?: return@TextButton
                    val o = selectedOrder ?: return@TextButton
                    val sh = selectedShift ?: return@TextButton
                    onAllocate(l, o, sh, startDate, qty.toIntOrNull() ?: o.qty)
                },
            ) { Text("Create Plan", fontWeight = FontWeight.Bold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
