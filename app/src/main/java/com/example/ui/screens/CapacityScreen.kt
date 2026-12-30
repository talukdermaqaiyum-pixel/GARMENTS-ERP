package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.ui.ErpUiState
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpPanel
import com.example.ui.components.FormatUtils
import com.example.ui.components.FormulaBox
import com.example.ui.components.KpiCard
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.StatusPill
import com.example.ui.theme.BorderLine
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.NavyDeep
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusWarning
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.SurfaceSubtle
import com.example.ui.theme.TealLight
import com.example.ui.theme.TealPrimary

@Composable
fun CapacityScreen(
    state: ErpUiState,
    isExpanded: Boolean,
) {
    // Phase 5: Factory Monthly Capacity inputs (calendar working days & lines come from live data)
    var horizonMonths by remember { mutableIntStateOf(3) }
    var absenteeismText by remember { mutableStateOf("5") }
    var budgetEffText by remember { mutableStateOf("55") }

    val absenteeismPct = (absenteeismText.toDoubleOrNull() ?: 5.0).coerceIn(0.0, 30.0)
    val budgetEffPct = (budgetEffText.toDoubleOrNull() ?: 55.0).coerceIn(20.0, 90.0)
    val defaultShiftHours = state.activeShift?.netHours ?: 10.0

    val monthlyRows = remember(
        state.lines,
        state.orders,
        state.standards,
        state.plans,
        state.shifts,
        state.holidayDates,
        state.selectedDateIso,
        defaultShiftHours,
        absenteeismPct,
        budgetEffPct,
        horizonMonths,
    ) {
        val lineMap = state.lines.associateBy { it.id }
        val orderMap = state.orders.associateBy { it.id }
        val stdById = state.standards.associateBy { it.id }
        val shiftById = state.shifts.associateBy { it.id }

        val planInputs = state.plans.mapNotNull { pl ->
            val ord = orderMap[pl.orderStyleId] ?: return@mapNotNull null
            if (ord.status == "Completed") return@mapNotNull null
            val line = lineMap[pl.lineId] ?: return@mapNotNull null
            val std = stdById[pl.standardId] ?: state.latestStandardForOrder(ord.id)
            val smvVal = std?.smv ?: 0.0
            if (smvVal <= 0.0 || pl.qty <= 0) return@mapNotNull null
            val planShiftHrs = shiftById[pl.shiftId]?.netHours ?: defaultShiftHours
            val tierEff = IeFormulaEngine.peakPlanEffByTier(ord.complexity, smvVal)
            val ladder = IeFormulaEngine.newStylePlanningLadder(smvVal)
            IeFormulaEngine.CapacityPlanInput(
                id = pl.id,
                lineId = pl.lineId,
                lineCode = line.code,
                orderStyleId = ord.id,
                styleCode = ord.styleId,
                buyer = ord.buyer,
                startDateIso = pl.startDateIso,
                qty = pl.qty,
                smvMin = smvVal,
                targetEffPct = tierEff,
                shiftHours = planShiftHrs,
                learningCurve = ladder,
                feedingTimeMin = pl.cotMin.toDouble(),
            )
        }

        IeFormulaEngine.computeMonthlyFactoryCapacity(
            lines = state.lines.map { l ->
                IeFormulaEngine.CapacityLineInput(
                    id = l.id,
                    code = l.code,
                    stdOperators = l.stdOperators,
                    stdHelpers = l.stdHelpers,
                    active = l.active,
                )
            },
            defaultShiftHours = defaultShiftHours,
            absenteeismPct = absenteeismPct,
            efficiencyPct = budgetEffPct,
            holidays = state.holidayDates,
            asOfIso = state.selectedDateIso,
            horizonMonths = horizonMonths,
            plans = planInputs,
        )
    }

    val unallocatedOrders = remember(state.orders, state.plans, state.standards) {
        val allocByOrder = state.plans.groupBy { it.orderStyleId }.mapValues { (_, list) -> list.sumOf { it.qty } }
        state.orders.filter { it.status != "Completed" }.mapNotNull { o ->
            val alloc = allocByOrder[o.id] ?: 0
            val unalloc = (o.qty - alloc).coerceAtLeast(0)
            if (unalloc <= 0) null
            else {
                val smvVal = state.latestStandardForOrder(o.id)?.smv ?: 0.0
                val reqHrs = if (smvVal > 0.0) IeFormulaEngine.requiredMinutes(unalloc, smvVal) / 60.0 else 0.0
                Triple(o, unalloc, reqHrs)
            }
        }
    }

    val activeLinesCount = state.lines.count { it.active }
    val totalCadreM = state.lines.filter { it.active }.sumOf { IeFormulaEngine.directManpower(it.stdOperators, it.stdHelpers) }
    val totalNetCapHrs = monthlyRows.sumOf { it.netCapacityHours }
    val totalBookedHrs = monthlyRows.sumOf { it.bookedHours }
    val totalUnallocHrs = unallocatedOrders.sumOf { it.third }
    val factoryUtilPct = IeFormulaEngine.capacityUtilizationPct(totalBookedHrs, totalNetCapHrs)
    val factoryCapStatus = IeFormulaEngine.capacityStatus(factoryUtilPct)
    val hasFactoryCap = totalNetCapHrs > 0.0

    // Default simulator inputs aligned with Semi-Critical tier (SMV 18m -> Peak Plan Eff 55%)
    var operators by remember { mutableStateOf("30") }
    var helpers by remember { mutableStateOf("5") }
    var hours by remember { mutableStateOf(defaultShiftHours.toInt().toString()) }
    var effPct by remember { mutableStateOf(IeFormulaEngine.peakPlanEffByTier("SEMI_CRITICAL", 18.0).toInt().toString()) }
    var smv by remember { mutableStateOf("18") }
    var orderQty by remember { mutableStateOf("10000") }
    var curveCsv by remember { mutableStateOf("40,60,80,100") }
    var windowDays by remember { mutableStateOf("12") }

    val ops = operators.toIntOrNull() ?: 0
    val hlps = helpers.toIntOrNull() ?: 0
    val m = IeFormulaEngine.directManpower(ops, hlps)
    val hrs = hours.toDoubleOrNull() ?: 0.0
    val eff = effPct.toDoubleOrNull() ?: 0.0
    val smvVal = smv.toDoubleOrNull() ?: 0.0
    val qty = orderQty.toIntOrNull() ?: 0
    val curve = IeFormulaEngine.parseLearningCurve(curveCsv)
    val wDays = windowDays.toIntOrNull() ?: 12

    val netDailyCap = IeFormulaEngine.netDailyCapacity(m, hrs, eff)
    val dailyFullTarget = IeFormulaEngine.dailyTarget(m, hrs, eff, 100.0, smvVal)
    val requiredMin = IeFormulaEngine.requiredMinutes(qty, smvVal)
    val windowCapMin = wDays * netDailyCap
    val utilPct = IeFormulaEngine.capacityUtilizationPct(requiredMin, windowCapMin)
    val capStatus = IeFormulaEngine.capacityStatus(utilPct)

    val simFeedingMin = remember(smvVal) { IeFormulaEngine.lineFeedingTimeMinutes(smvVal) }
    val rampUp = remember(qty, m, hrs, eff, smvVal, curve, state.selectedDateIso, state.holidayDates, simFeedingMin) {
        IeFormulaEngine.calculateRampUp(
            orderQty = qty,
            manpower = m,
            workingHours = hrs,
            targetEffPct = eff,
            smvMin = smvVal,
            learningCurve = curve,
            startDateIso = state.selectedDateIso,
            holidays = state.holidayDates,
            feedingTimeMin = simFeedingMin,
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Planning Engine",
            title = "Capacity & Booking Analysis",
            subtitle = "Unified calendar capacity from $activeLinesCount active lines ($totalCadreM M, ${FormatUtils.num(defaultShiftHours, 1)}h shift). Orders booked into months by planned sewing dates.",
        )

        // Bangladesh Labour Act compliance warning (Audit Report Section D)
        if (hrs > 10.0) {
            ErpAlertBanner(
                title = "Labour Compliance Warning: ${FormatUtils.num(hrs, 1)}h/day exceeds 10h limit",
                message = "Standard Bangladesh Labour Act allows 8h regular + 2h OT (10h/day, 60h/week). Verify active RMG compliance approval before scheduling.",
                tone = PillTone.WARNING,
            )
        }

        // Factory Calendar Capacity KPI Summary
        val kpiRow1: @Composable (Modifier) -> Unit = { mod ->
            KpiCard(
                label = "Net Factory Capacity (${monthlyRows.size}M)",
                value = if (hasFactoryCap) "${FormatUtils.intComma(totalNetCapHrs.toInt())} hrs" else "No data",
                footnote = "$activeLinesCount lines · $totalCadreM M × ${FormatUtils.num(defaultShiftHours, 1)}h · ${absenteeismPct.toInt()}% Ab",
                icon = Icons.Filled.Tune,
                modifier = mod,
            )
        }
        val kpiRow2: @Composable (Modifier) -> Unit = { mod ->
            KpiCard(
                label = "Planned Sewing Booked",
                value = if (hasFactoryCap) "${FormatUtils.intComma(totalBookedHrs.toInt())} hrs" else "No data",
                footnote = "Open ${FormatUtils.intComma((totalNetCapHrs - totalBookedHrs).coerceAtLeast(0.0).toInt())}h · Unalloc ${FormatUtils.intComma(totalUnallocHrs.toInt())}h",
                icon = Icons.Filled.Speed,
                accent = StatusSuccess,
                tint = StatusSuccessBg,
                modifier = mod,
            )
        }
        val kpiRow3: @Composable (Modifier) -> Unit = { mod ->
            KpiCard(
                label = "Booked Utilization",
                value = if (hasFactoryCap) FormatUtils.pct(factoryUtilPct, 1) else "No data",
                footnote = "Unified pool (no 3-group split)",
                icon = Icons.Filled.Schedule,
                accent = if (!hasFactoryCap) InkMuted else when (factoryCapStatus) {
                    IeFormulaEngine.CapacityStatus.OVERBOOKED -> StatusDanger
                    IeFormulaEngine.CapacityStatus.HIGH_LOADING -> StatusWarning
                    else -> StatusSuccess
                },
                tint = if (!hasFactoryCap) SurfaceSubtle else when (factoryCapStatus) {
                    IeFormulaEngine.CapacityStatus.OVERBOOKED -> StatusDangerBg
                    IeFormulaEngine.CapacityStatus.HIGH_LOADING -> StatusWarningBg
                    else -> StatusSuccessBg
                },
                badgeText = if (!hasFactoryCap) "No data" else when (factoryCapStatus) {
                    IeFormulaEngine.CapacityStatus.OVERBOOKED -> "Overbooked"
                    IeFormulaEngine.CapacityStatus.HIGH_LOADING -> "High Load"
                    else -> "Open"
                },
                badgeTone = if (!hasFactoryCap) PillTone.NEUTRAL else when (factoryCapStatus) {
                    IeFormulaEngine.CapacityStatus.OVERBOOKED -> PillTone.DANGER
                    IeFormulaEngine.CapacityStatus.HIGH_LOADING -> PillTone.WARNING
                    else -> PillTone.SUCCESS
                },
                modifier = mod,
            )
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                kpiRow1(Modifier.weight(1f))
                kpiRow2(Modifier.weight(1f))
                kpiRow3(Modifier.weight(1f))
            }
        } else {
            kpiRow1(Modifier.fillMaxWidth())
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                kpiRow2(Modifier.weight(1f))
                kpiRow3(Modifier.weight(1f))
            }
        }

        // Phase 5: Monthly Calendar Capacity & Planned Sewing Bookings Panel
        ErpPanel(
            title = "Monthly Capacity & Planned Sewing Bookings",
            subtitle = "Calculated from actual lines, manpower & working calendar (Fridays & holidays excluded)",
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    listOf(2, 3, 4, 6).forEach { mCount ->
                        FilterChip(
                            selected = horizonMonths == mCount,
                            onClick = { horizonMonths = mCount },
                            label = { Text("${mCount}M") },
                        )
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = absenteeismText,
                        onValueChange = { absenteeismText = it },
                        label = { Text("Absenteeism %") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = budgetEffText,
                        onValueChange = { budgetEffText = it },
                        label = { Text("Factory Eff %") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }

                monthlyRows.forEachIndexed { idx, row ->
                    val statusTone = when {
                        row.netCapacityHours <= 0.0 -> PillTone.NEUTRAL
                        row.status == IeFormulaEngine.CapacityStatus.OVERBOOKED -> PillTone.DANGER
                        row.status == IeFormulaEngine.CapacityStatus.HIGH_LOADING -> PillTone.WARNING
                        else -> PillTone.SUCCESS
                    }
                    val statusLabel = if (row.netCapacityHours <= 0.0) {
                        "No data"
                    } else {
                        "${FormatUtils.pct(row.utilizationPct, 1)} · ${
                            when (row.status) {
                                IeFormulaEngine.CapacityStatus.OVERBOOKED -> "Overbooked"
                                IeFormulaEngine.CapacityStatus.HIGH_LOADING -> "High"
                                else -> "Open"
                            }
                        }"
                    }
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(row.label, style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                Text(
                                    "${row.workingDays} wd (${row.fridays} Fri${if (row.holidays > 0) " · ${row.holidays} hol" else ""}) · ${row.activeLines} lines · ${row.totalManpower} M",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                    color = InkMuted,
                                )
                            }
                            StatusPill(statusLabel, statusTone)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                "Cap: ${FormatUtils.intComma(row.netCapacityHours.toInt())}h · Booked: ${FormatUtils.intComma(row.bookedHours.toInt())}h (${FormatUtils.intComma(row.bookedPcs)} pcs)",
                                style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                color = InkSecondary,
                            )
                            Text(
                                if (row.overbookedHours > 0.0) "Over +${FormatUtils.intComma(row.overbookedHours.toInt())}h" else "Open ${FormatUtils.intComma(row.openHours.toInt())}h",
                                style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
                                color = if (row.overbookedHours > 0.0) StatusDanger else TealPrimary,
                            )
                        }
                        if (row.bookings.isNotEmpty()) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(SurfaceSubtle)
                                    .padding(8.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                row.bookings.forEach { b ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            "${b.styleCode} · L${b.lineCode} (${b.firstSewDate.takeLast(5)}→${b.lastSewDate.takeLast(5)})",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = InkPrimary,
                                        )
                                        Text(
                                            "${FormatUtils.num(b.bookedHours, 1)}h · ${FormatUtils.intComma(b.bookedPcs)} pcs",
                                            style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                                            color = TealPrimary,
                                        )
                                    }
                                }
                            }
                        }
                    }
                    if (idx < monthlyRows.lastIndex) HorizontalDivider(color = BorderLine)
                }

                if (unallocatedOrders.isNotEmpty()) {
                    ErpAlertBanner(
                        title = "${unallocatedOrders.size} Unallocated Order(s) · ${FormatUtils.intComma(totalUnallocHrs.toInt())} hrs",
                        message = unallocatedOrders.take(4).joinToString(" · ") { (o, qtyRem, _) ->
                            "${o.styleId} (${FormatUtils.intComma(qtyRem)} pcs, Ex ${o.exFactoryIso})"
                        } + ". Allocate in Line Loading to book into sewing months.",
                        tone = PillTone.WARNING,
                    )
                }
            }
        }

        val calcPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "Scenario Calculator (Pre-loaded: TRD Test Vector)",
                subtitle = "Adjust inputs to model booking load and completion date",
                modifier = mod,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(operators, { operators = it }, label = { Text("Operators") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(helpers, { helpers = it }, label = { Text("Helpers") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(hours, { hours = it }, label = { Text("Net Hours/Day") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(effPct, { effPct = it }, label = { Text("Target Eff (%)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true, modifier = Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(smv, { smv = it }, label = { Text("Style SMV (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(orderQty, { orderQty = it }, label = { Text("Order Qty (pcs)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(curveCsv, { curveCsv = it }, label = { Text("Learning Curve (%)") }, singleLine = true, modifier = Modifier.weight(1.4f))
                        OutlinedTextField(windowDays, { windowDays = it }, label = { Text("Window (wd)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(0.8f))
                    }
                    FormulaBox("Daily Target = floor(M × shiftMin × eff% × curve% ÷ SMV + 1e-9)\nTier Peak Eff: Basic 65% · Semi-Critical 55% · Critical 50%\nUtilization % = Required Min ÷ Available Net Capacity × 100")

                    Surface(shape = RoundedCornerShape(12.dp), color = NavyDeep, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Text("PROJECTED COMPLETION (SKIPPING FRIDAYS & HOLIDAYS)", style = MaterialTheme.typography.labelSmall, color = Color(0xFF9AC6CD))
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "${rampUp.workingDaysRequired} working days · Ends ${rampUp.projectedEndDateIso}",
                                style = MaterialTheme.typography.headlineSmall.copy(fontFeatureSettings = "tnum"),
                                color = Color.White,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                "Effective net capacity (with curve): ${FormatUtils.doubleComma(rampUp.effectiveNetCapacityMin)} min" +
                                    if (simFeedingMin > 0.0) " · Day-1 COT deducted: ${FormatUtils.intComma(rampUp.feedingTimeMinDeducted.toInt())} min" else "",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFFC2DBE0),
                            )
                        }
                    }
                }
            }
        }

        val rampPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "Day-by-Day Learning Curve Schedule",
                subtitle = "Ramp-up skips Friday weekly holidays and configured plant shutdowns",
                modifier = mod,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)) {
                        Text("Day", style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.weight(0.8f))
                        Text("Date", style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.weight(1.3f))
                        Text("Curve", style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.weight(0.9f))
                        Text("Target", style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.weight(1f))
                        Text("Cumul.", style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.weight(1.1f))
                    }
                    HorizontalDivider(color = BorderLine)
                    rampUp.schedule.take(18).forEach { day ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("D${day.dayNumber}", style = MaterialTheme.typography.labelMedium, color = TealPrimary, modifier = Modifier.weight(0.8f))
                            Text("${ErpDate.shortLabel(day.dateIso)} (${ErpDate.weekdayShort(day.dateIso)})", style = MaterialTheme.typography.bodySmall, color = InkSecondary, modifier = Modifier.weight(1.3f))
                            Text("${day.curvePct}%", style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"), color = if (day.curvePct < 100) StatusWarning else StatusSuccess, modifier = Modifier.weight(0.9f))
                            Text("${FormatUtils.intComma(day.plannedPcs)}", style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum", fontWeight = FontWeight.SemiBold), color = InkPrimary, modifier = Modifier.weight(1f))
                            Text("${FormatUtils.intComma(day.cumulativePcs)}", style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"), color = InkMuted, modifier = Modifier.weight(1.1f))
                        }
                        HorizontalDivider(color = BorderLine.copy(alpha = 0.5f))
                    }
                    if (rampUp.schedule.size > 18) {
                        Text(
                            "+ ${rampUp.schedule.size - 18} more working days until ${rampUp.projectedEndDateIso}",
                            style = MaterialTheme.typography.bodySmall,
                            color = InkMuted,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatusPill("<85% Open", PillTone.SUCCESS)
                        StatusPill("85–100% High Load", PillTone.WARNING)
                        StatusPill(">100% Overbooked", PillTone.DANGER)
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                calcPanel(Modifier.weight(1f))
                rampPanel(Modifier.weight(1.15f))
            }
        } else {
            calcPanel(Modifier)
            rampPanel(Modifier)
        }
        Spacer(Modifier.height(12.dp))
    }
}
