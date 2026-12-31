package com.example.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Factory
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.domain.ErpDate
import com.example.domain.ErpModule
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.CsvExporter
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpPanel
import com.example.ui.components.FormatUtils
import com.example.ui.components.KpiCard
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.PrimaryActionButton
import com.example.ui.components.StatusPill
import com.example.ui.components.orderStatusTone
import com.example.ui.theme.BorderLine
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.OrangeAccent
import com.example.ui.theme.OrangeContainer
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusInfo
import com.example.ui.theme.StatusInfoBg
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusWarning
import com.example.ui.theme.SurfaceSubtle
import com.example.ui.theme.TealLight
import com.example.ui.theme.TealPrimary

@Composable
fun DashboardScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onFloorChange: (String) -> Unit,
    onNavigate: (ErpModule) -> Unit,
) {
    val context = LocalContext.current
    val filteredLines = remember(state.lines, state.selectedFloorFilter) {
        state.accessibleLines().filter { state.selectedFloorFilter == "ALL" || it.floorId == state.selectedFloorFilter }
    }
    val lineIds = remember(filteredLines) { filteredLines.map { it.id }.toSet() }
    val todayProd = remember(state.production, state.selectedDateIso, lineIds) {
        state.production.filter { it.dateIso == state.selectedDateIso && it.lineId in lineIds && it.hourSlot != "DAY-TOTAL" }
    }
    val todayQc = remember(state.qcInspections, state.selectedDateIso, lineIds) {
        state.qcInspections.filter { it.dateIso == state.selectedDateIso && it.lineId in lineIds }
    }

    val shiftHours = state.activeShift?.netHours ?: 10.0
    // Exact formula engine aggregations (NO hardcoded numbers!)
    val totalGoodOutput = todayProd.sumOf { it.goodQty }
    val totalEarnedMin = todayProd.sumOf { entry ->
        val smv = state.latestStandardForOrder(entry.orderStyleId)?.smv ?: 18.0
        IeFormulaEngine.earnedMinutes(entry.goodQty, smv)
    }
    val totalGrossMin = todayProd.sumOf { entry ->
        IeFormulaEngine.grossAvailableMinutes(
            IeFormulaEngine.directManpower(entry.operators, entry.helpers),
            IeFormulaEngine.entryWorkingHours(entry.hourSlot, shiftHours, entry.actualHours),
        )
    }
    val totalNptMin = todayProd.sumOf { it.nptMin.toDouble() }
    val totalNetMin = IeFormulaEngine.netAvailableMinutes(totalGrossMin, totalNptMin)
    val grossEff = IeFormulaEngine.grossEfficiencyPct(totalEarnedMin, totalGrossMin)
    val netEff = IeFormulaEngine.netEfficiencyPct(totalEarnedMin, totalNetMin)

    val totalChecked = todayQc.sumOf { it.checked }
    val totalDefects = todayQc.sumOf { it.totalDefects }
    val dhu = IeFormulaEngine.dhuPct(totalDefects, totalChecked)

    val activePlans = state.plans.filter { it.lineId in lineIds }
    val avgUtil = if (activePlans.isEmpty()) 0.0 else activePlans.map { it.utilizationPct }.average()
    val overbookedPlans = activePlans.filter { it.utilizationPct > 100.0 }

    val orderRisks = remember(state.orders, state.plans, state.lines, state.shifts, state.standards, state.production, state.wipLogs, state.selectedDateIso, state.holidayDates) {
        state.orders.associate { o ->
            val ordPlans = state.plans.filter { it.orderStyleId == o.id }
            val allocatedQty = ordPlans.sumOf { it.qty }
            val maxForecastEnd = ordPlans.maxOfOrNull { p ->
                val line = state.lines.firstOrNull { it.id == p.lineId }
                val shift = state.shifts.firstOrNull { it.id == p.shiftId }
                val std = state.standards.firstOrNull { it.id == p.standardId }
                    ?: state.latestStandardForOrder(o.id)
                val smv = std?.smv ?: 18.0
                if (line != null && shift != null && smv > 0.0) {
                    val planProd = state.production.filter {
                        it.lineId == p.lineId && it.orderStyleId == p.orderStyleId && it.hourSlot != "DAY-TOTAL"
                    }
                    val pQty = planProd.sumOf { it.goodQty }
                    val lastLog = planProd.maxOfOrNull { it.dateIso }
                    val hasToday = planProd.any { it.dateIso == state.selectedDateIso && it.goodQty > 0 }
                    val byDate = planProd.groupBy { it.dateIso }
                    var completedQty = 0
                    var completedDays = 0
                    byDate.forEach { (dIso, rows) ->
                        val sum = rows.sumOf { it.goodQty }
                        val hasFull = rows.any { it.hourSlot == IeFormulaEngine.FULL_DAY_SLOT }
                        if (sum > 0 && (dIso < state.selectedDateIso || hasFull)) {
                            completedQty += sum
                            completedDays++
                        }
                    }
                    val parsedCurve = std?.learningCurveCsv?.let { IeFormulaEngine.parseLearningCurve(it) }.orEmpty()
                    val curve = if (parsedCurve.isNotEmpty()) parsedCurve else IeFormulaEngine.newStylePlanningLadder(smv)
                    IeFormulaEngine.computePlanLiveForecast(
                        planQty = p.qty,
                        producedQty = pQty,
                        baselineProjectedEndIso = p.projectedEndIso,
                        startDateIso = p.startDateIso,
                        asOfIso = state.selectedDateIso,
                        exFactoryIso = o.exFactoryIso,
                        manpower = IeFormulaEngine.directManpower(line.stdOperators, line.stdHelpers),
                        workingHours = shift.netHours,
                        targetEffPct = IeFormulaEngine.peakPlanEffByTier(o.complexity, smv),
                        smvMin = smv,
                        learningCurve = curve,
                        feedingTimeMin = p.cotMin.toDouble(),
                        holidays = state.holidayDates,
                        completedDaysQty = completedQty,
                        completedDaysCount = completedDays,
                        hasLogOnAsOfDate = hasToday,
                        lastLogDateIso = lastLog,
                    ).forecastEndIso
                } else {
                    p.projectedEndIso
                }
            }
            val producedQty = state.production
                .filter { it.orderStyleId == o.id && it.hourSlot != "DAY-TOTAL" }
                .sumOf { it.goodQty }
            val shippedQty = state.wipLogs
                .filter { it.orderStyleId == o.id && it.stage == "SHIPMENT" }
                .sumOf { it.qty }
            o.id to IeFormulaEngine.evaluateOrderExFactoryRisk(
                orderQty = o.qty,
                allocatedQty = allocatedQty,
                producedQty = producedQty,
                status = o.status,
                exFactoryIso = o.exFactoryIso,
                asOfIso = state.selectedDateIso,
                maxProjectedEndIso = maxForecastEnd,
                holidays = state.holidayDates,
                shippedQty = shippedQty,
            )
        }
    }
    val redRiskOrders = remember(state.orders, orderRisks) {
        state.orders.mapNotNull { o ->
            val r = orderRisks[o.id]
            if (r != null && r.isRedAlert) o to r else null
        }
    }

    val hasTodayProd = todayProd.isNotEmpty()
    val hasTodayQc = totalChecked > 0
    val hasActivePlans = activePlans.isNotEmpty()

    // Real last 6 working days Actual vs Target (no hardcoded dummy points!)
    val trendSeries = remember(state.selectedDateIso, state.holidayDates, state.production, activePlans, state.lines, state.orders, state.standards, state.shifts, lineIds) {
        val workingDates = mutableListOf<String>()
        var cursor = state.selectedDateIso
        var guard = 0
        while (workingDates.size < 6 && guard < 45) {
            if (ErpDate.isWorkingDay(cursor, state.holidayDates)) {
                workingDates.add(0, cursor)
            }
            cursor = ErpDate.addDays(cursor, -1)
            guard++
        }
        val targetByDate = mutableMapOf<String, Int>()
        activePlans.forEach { plan ->
            val line = state.lines.firstOrNull { it.id == plan.lineId }
            val ord = state.orders.firstOrNull { it.id == plan.orderStyleId }
            val std = state.standards.firstOrNull { it.id == plan.standardId }
                ?: state.latestStandardForOrder(plan.orderStyleId)
            val smv = std?.smv ?: return@forEach
            val manpower = IeFormulaEngine.directManpower(line?.stdOperators ?: 30, line?.stdHelpers ?: 5)
            val planShiftHrs = state.shifts.firstOrNull { it.id == plan.shiftId }?.netHours ?: shiftHours
            val peakEff = IeFormulaEngine.peakPlanEffByTier(ord?.complexity, smv)
            val curve = IeFormulaEngine.newStylePlanningLadder(smv)
            val ramp = IeFormulaEngine.calculateRampUp(
                orderQty = plan.qty,
                manpower = manpower,
                workingHours = planShiftHrs,
                targetEffPct = peakEff,
                smvMin = smv,
                learningCurve = curve,
                startDateIso = plan.startDateIso,
                holidays = state.holidayDates,
                feedingTimeMin = plan.cotMin.toDouble(),
            )
            ramp.schedule.forEach { day ->
                if (day.dateIso in workingDates) {
                    targetByDate[day.dateIso] = (targetByDate[day.dateIso] ?: 0) + day.plannedPcs
                }
            }
        }
        val labels = workingDates.map { d ->
            if (d == state.selectedDateIso) "Today" else "${ErpDate.weekdayShort(d)} ${d.takeLast(2)}"
        }
        val actuals = workingDates.map { d ->
            state.production
                .filter { it.dateIso == d && it.lineId in lineIds && it.hourSlot != "DAY-TOTAL" }
                .sumOf { it.goodQty }
                .toFloat()
        }
        val targets = workingDates.map { d -> (targetByDate[d] ?: 0).toFloat() }
        Triple(labels, actuals, targets)
    }

    val lineEffStats = filteredLines.map { line ->
        val lp = todayProd.filter { it.lineId == line.id }
        val hasPlan = activePlans.any { it.lineId == line.id }
        val earned = lp.sumOf { e ->
            IeFormulaEngine.earnedMinutes(e.goodQty, state.latestStandardForOrder(e.orderStyleId)?.smv ?: 18.0)
        }
        val gross = lp.sumOf { e ->
            IeFormulaEngine.grossAvailableMinutes(
                IeFormulaEngine.directManpower(e.operators, e.helpers),
                IeFormulaEngine.entryWorkingHours(e.hourSlot, shiftHours, e.actualHours),
            )
        }
        val net = IeFormulaEngine.netAvailableMinutes(gross, lp.sumOf { it.nptMin.toDouble() })
        Triple(line, if (lp.isNotEmpty()) IeFormulaEngine.netEfficiencyPct(earned, net) else null, Triple(lp.sumOf { it.goodQty }, lp.isNotEmpty(), hasPlan))
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Management Overview",
            title = "Factory Performance",
            subtitle = "Live Room SQLite metrics computed via IeFormulaEngine (manpower = operators + helpers).",
            actions = {
                OutlinedButton(
                    onClick = {
                        CsvExporter.shareCsv(
                            context,
                            "garments_mes_dashboard.csv",
                            listOf(
                                listOf("Metric", "Value"),
                                listOf("Date", state.selectedDateIso),
                                listOf("Good Output Today", "$totalGoodOutput pcs"),
                                listOf("Gross Efficiency", FormatUtils.pct(grossEff)),
                                listOf("Net Efficiency", FormatUtils.pct(netEff)),
                                listOf("DHU", FormatUtils.pct(dhu, 2)),
                                listOf("Avg Capacity Utilization", FormatUtils.pct(avgUtil)),
                                listOf("Pending Sync Entries", "${state.pendingSyncCount}"),
                            ),
                        )
                    },
                    modifier = Modifier.heightIn(min = 48.dp),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Export CSV")
                }
                if (RbacPolicy.canWriteOrders(state.currentRole)) {
                    PrimaryActionButton(
                        text = "Orders",
                        icon = Icons.Filled.Add,
                        onClick = { onNavigate(ErpModule.ORDERS) },
                    )
                }
            },
        )

        // Floor filters (always >=48dp accessible chips)
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FilterChip(
                selected = state.selectedFloorFilter == "ALL",
                onClick = { onFloorChange("ALL") },
                label = { Text("All Floors") },
                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = TealLight, selectedLabelColor = TealPrimary),
            )
            state.floors.forEach { floor ->
                FilterChip(
                    selected = state.selectedFloorFilter == floor.id,
                    onClick = { onFloorChange(floor.id) },
                    label = { Text(floor.name) },
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = TealLight, selectedLabelColor = TealPrimary),
                )
            }
            StatusPill(
                label = "Shift: ${state.activeShift?.netHours ?: 8.0}h net",
                tone = PillTone.INFO,
            )
        }

        // KPI Grid (4 across on expanded, 2x2 on phone)
        val kpiCards: List<@Composable (Modifier) -> Unit> = listOf(
            { mod ->
                KpiCard(
                    label = "Good Output Today",
                    value = if (hasTodayProd) "${FormatUtils.intComma(totalGoodOutput)} pcs" else "No data",
                    footnote = if (hasTodayProd) "${todayProd.size} hourly slots logged" else "No floor logs on ${state.selectedDateIso}",
                    icon = Icons.Filled.Factory,
                    accent = TealPrimary,
                    tint = TealLight,
                    modifier = mod,
                )
            },
            { mod ->
                KpiCard(
                    label = "Net / Gross Efficiency",
                    value = if (hasTodayProd) FormatUtils.pct(netEff) else "No data",
                    footnote = if (hasTodayProd) {
                        "Gross ${FormatUtils.pct(grossEff)} · NPT ${FormatUtils.pct(IeFormulaEngine.nptPct(totalNptMin, totalGrossMin))}"
                    } else {
                        "No production logs"
                    },
                    icon = Icons.Filled.Speed,
                    accent = if (!hasTodayProd) InkMuted else OrangeAccent,
                    tint = if (!hasTodayProd) SurfaceSubtle else OrangeContainer,
                    badgeText = if (!hasTodayProd) "No data" else if (netEff >= 70.0) "On Target" else "Watch",
                    badgeTone = if (!hasTodayProd) PillTone.NEUTRAL else if (netEff >= 70.0) PillTone.SUCCESS else PillTone.WARNING,
                    modifier = mod,
                )
            },
            { mod ->
                KpiCard(
                    label = "Quality (DHU %)",
                    value = if (hasTodayQc) FormatUtils.pct(dhu, 2) else "No data",
                    footnote = if (hasTodayQc) "$totalDefects defects / $totalChecked pcs" else "No inspections logged",
                    icon = Icons.Filled.CheckCircle,
                    accent = if (!hasTodayQc) InkMuted else if (dhu <= 8.0) StatusSuccess else StatusDanger,
                    tint = if (!hasTodayQc) SurfaceSubtle else if (dhu <= 8.0) StatusSuccessBg else StatusDangerBg,
                    badgeText = if (!hasTodayQc) "No data" else if (dhu <= 8.0) "Good" else "Review",
                    badgeTone = if (!hasTodayQc) PillTone.NEUTRAL else if (dhu <= 8.0) PillTone.SUCCESS else PillTone.DANGER,
                    modifier = mod,
                )
            },
            { mod ->
                val capStatus = IeFormulaEngine.capacityStatus(avgUtil)
                KpiCard(
                    label = "Capacity Utilization",
                    value = if (hasActivePlans) FormatUtils.pct(avgUtil) else "No data",
                    footnote = "${activePlans.size} active line plans",
                    icon = Icons.Filled.Tune,
                    accent = if (!hasActivePlans) InkMuted else if (capStatus == IeFormulaEngine.CapacityStatus.OVERBOOKED) StatusDanger else StatusInfo,
                    tint = if (!hasActivePlans) SurfaceSubtle else if (capStatus == IeFormulaEngine.CapacityStatus.OVERBOOKED) StatusDangerBg else StatusInfoBg,
                    badgeText = if (!hasActivePlans) {
                        "No data"
                    } else {
                        when (capStatus) {
                            IeFormulaEngine.CapacityStatus.OVERBOOKED -> "Overbooked"
                            IeFormulaEngine.CapacityStatus.HIGH_LOADING -> "High Load"
                            else -> "Open"
                        }
                    },
                    badgeTone = if (!hasActivePlans) {
                        PillTone.NEUTRAL
                    } else {
                        when (capStatus) {
                            IeFormulaEngine.CapacityStatus.OVERBOOKED -> PillTone.DANGER
                            IeFormulaEngine.CapacityStatus.HIGH_LOADING -> PillTone.WARNING
                            else -> PillTone.SUCCESS
                        }
                    },
                    modifier = mod,
                )
            },
        )

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                kpiCards.forEach { card -> card(Modifier.weight(1f)) }
            }
        } else {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                kpiCards[0](Modifier.weight(1f))
                kpiCards[1](Modifier.weight(1f))
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                kpiCards[2](Modifier.weight(1f))
                kpiCards[3](Modifier.weight(1f))
            }
        }

        // Chart + Alerts section
        val chartPanel: @Composable (Modifier) -> Unit = { mod ->
            val (trendDays, trendActuals, trendTargets) = trendSeries
            val hasTrendData = trendActuals.any { it > 0f } || trendTargets.any { it > 0f }
            ErpPanel(
                title = "Output vs Target (Last 6 Working Days)",
                subtitle = "Live from active plans & floor logs (Fridays & holidays excluded)",
                modifier = mod,
                headerAction = {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        LegendDot(TealPrimary, "Actual")
                        LegendDot(OrangeAccent, "Target")
                    }
                },
            ) {
                if (hasTrendData) {
                    OutputTrendChart(
                        days = trendDays,
                        actuals = trendActuals,
                        targets = trendTargets,
                        modifier = Modifier.fillMaxWidth().height(190.dp),
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(140.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(SurfaceSubtle),
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("No data", style = MaterialTheme.typography.titleSmall, color = InkSecondary)
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "Allocate sewing lines or log floor output to view trend.",
                                style = MaterialTheme.typography.bodySmall,
                                color = InkMuted,
                            )
                        }
                    }
                }
            }
        }

        val alertsPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "Operational Alerts & Shipment Risk",
                subtitle = "Computed live from ex-factory dates, line plans, SMV approvals & sync queue",
                modifier = mod,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (redRiskOrders.isNotEmpty()) {
                        redRiskOrders.forEach { (ord, risk) ->
                            ErpAlertBanner(
                                title = "${risk.label} · ${ord.styleId} (${ord.buyer})",
                                message = risk.reason,
                                tone = PillTone.DANGER,
                            )
                        }
                    }
                    if (overbookedPlans.isNotEmpty()) {
                        overbookedPlans.forEach { p ->
                            ErpAlertBanner(
                                title = "Overbooked Line ${p.lineCode} · ${FormatUtils.pct(p.utilizationPct)}",
                                message = "${p.styleCode} exceeds net available capacity minutes (>100% threshold).",
                                tone = PillTone.DANGER,
                            )
                        }
                    }
                    val draftCount = state.standards.count { it.status == "DRAFT" }
                    if (draftCount > 0) {
                        ErpAlertBanner(
                            title = "$draftCount Draft SMV Standard(s) Awaiting Approval",
                            message = "Styles cannot be allocated to Line Loading Gantt until IE approves the OB & SMV.",
                            tone = PillTone.WARNING,
                        )
                    }
                    if (state.pendingSyncCount > 0 || state.conflictCount > 0) {
                        ErpAlertBanner(
                            title = "Sync Queue Attention (${state.pendingSyncCount} Pending · ${state.conflictCount} Conflict)",
                            message = "Open Sync Queue to upload offline floor entries or resolve version conflicts.",
                            tone = if (state.conflictCount > 0) PillTone.DANGER else PillTone.WARNING,
                        )
                    }
                    if (redRiskOrders.isEmpty() && overbookedPlans.isEmpty() && draftCount == 0 && state.pendingSyncCount == 0) {
                        ErpAlertBanner(
                            title = if (hasActivePlans || hasTodayProd) "No Critical Alerts" else "No data",
                            message = if (hasActivePlans || hasTodayProd) {
                                "No unallocated near-ex-factory orders, late schedules, or pending conflicts."
                            } else {
                                "No active line plans or floor logs recorded yet."
                            },
                            tone = if (hasActivePlans || hasTodayProd) PillTone.SUCCESS else PillTone.NEUTRAL,
                        )
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                chartPanel(Modifier.weight(1.45f))
                alertsPanel(Modifier.weight(1f))
            }
        } else {
            chartPanel(Modifier)
            alertsPanel(Modifier)
        }

        // Line efficiency bars + Order snapshot
        val linePerfPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "Line Net Efficiency",
                subtitle = "Earned minutes ÷ Net available minutes (after NPT man-minutes)",
                modifier = mod,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    lineEffStats.forEach { (line, effOrNull, meta) ->
                        val (qty, hasLogs, hasPlan) = meta
                        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    "Line ${line.code} · ${line.stdOperators}op + ${line.stdHelpers}hlp",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = InkPrimary,
                                )
                                Text(
                                    text = if (hasLogs && effOrNull != null) {
                                        "${FormatUtils.intComma(qty)} pcs · ${FormatUtils.pct(effOrNull)}"
                                    } else if (hasPlan) {
                                        "No data"
                                    } else {
                                        "Idle · No target"
                                    },
                                    style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
                                    color = if (hasLogs) InkSecondary else InkMuted,
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(9.dp)
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(SurfaceSubtle),
                            ) {
                                if (hasLogs && effOrNull != null && effOrNull > 0.0) {
                                    val level = IeFormulaEngine.achievementLevel(effOrNull / 0.75)
                                    val barColor = when (level) {
                                        IeFormulaEngine.AchievementLevel.GREEN -> StatusSuccess
                                        IeFormulaEngine.AchievementLevel.AMBER -> OrangeAccent
                                        IeFormulaEngine.AchievementLevel.RED -> StatusDanger
                                    }
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth((effOrNull / 100.0).toFloat().coerceIn(0.02f, 1f))
                                            .height(9.dp)
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(Brush.horizontalGradient(listOf(TealPrimary, barColor))),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        val ordersPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "Critical Order Snapshot",
                subtitle = "Ex-factory readiness & IE SMV status",
                modifier = mod,
                headerAction = {
                    TextButton(onClick = { onNavigate(ErpModule.ORDERS) }) {
                        Text(
                            "View all →",
                            style = MaterialTheme.typography.labelLarge,
                            color = TealPrimary,
                        )
                    }
                },
            ) {
                Column {
                    state.orders.take(5).forEachIndexed { idx, order ->
                        val std = state.latestStandardForOrder(order.id)
                        val risk = orderRisks[order.id]
                        val daysLeft = risk?.workingDaysLeft ?: ErpDate.workingDaysBetween(state.selectedDateIso, order.exFactoryIso, state.holidayDates)
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 9.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(order.styleId, style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                    StatusPill(order.commodity, if (order.commodity == "KNIT") PillTone.INFO else PillTone.NEUTRAL)
                                }
                                Text(
                                    "${order.buyer} · ${FormatUtils.intComma(order.qty)} pcs · SMV ${FormatUtils.num(std?.smv ?: 0.0)}m",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = InkMuted,
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                if (risk != null && risk.isRedAlert) {
                                    StatusPill(risk.label, PillTone.DANGER)
                                } else {
                                    StatusPill(std?.status ?: "DRAFT", orderStatusTone(std?.status ?: "DRAFT"))
                                }
                                Spacer(Modifier.height(3.dp))
                                Text(
                                    "${order.exFactoryIso} (${daysLeft}wd)",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                    color = if (risk?.isRedAlert == true) StatusDanger else InkMuted,
                                )
                            }
                        }
                        if (idx < state.orders.take(5).lastIndex) HorizontalDivider(color = BorderLine.copy(alpha = 0.7f))
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                linePerfPanel(Modifier.weight(1f))
                ordersPanel(Modifier.weight(1.35f))
            }
        } else {
            linePerfPanel(Modifier)
            ordersPanel(Modifier)
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun LegendDot(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(color))
        Text(label, style = MaterialTheme.typography.labelSmall, color = InkMuted)
    }
}

@Composable
private fun OutputTrendChart(
    days: List<String>,
    actuals: List<Float>,
    targets: List<Float>,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier) {
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            Canvas(modifier = Modifier.fillMaxSize().padding(top = 8.dp, bottom = 4.dp)) {
                val w = size.width
                val h = size.height
                val maxVal = ((actuals + targets).maxOrNull() ?: 3500f) * 1.15f
                val stepX = if (days.size > 1) w / (days.size - 1) else w

                // Grid lines
                for (i in 0..4) {
                    val y = h * (i / 4f)
                    drawLine(
                        color = Color(0xFFE8EEF2),
                        start = Offset(0f, y),
                        end = Offset(w, y),
                        strokeWidth = 1.dp.toPx(),
                    )
                }

                // Target line (dashed orange)
                val targetPath = Path()
                targets.forEachIndexed { i, v ->
                    val x = i * stepX
                    val y = h - (v / maxVal) * h
                    if (i == 0) targetPath.moveTo(x, y) else targetPath.lineTo(x, y)
                }
                drawPath(
                    targetPath,
                    color = OrangeAccent,
                    style = Stroke(
                        width = 2.5.dp.toPx(),
                        cap = StrokeCap.Round,
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f, 10f)),
                    ),
                )

                // Actual line (solid teal) + dots
                val actualPath = Path()
                actuals.forEachIndexed { i, v ->
                    val x = i * stepX
                    val y = h - (v / maxVal) * h
                    if (i == 0) actualPath.moveTo(x, y) else actualPath.lineTo(x, y)
                }
                drawPath(
                    actualPath,
                    color = TealPrimary,
                    style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round),
                )
                actuals.forEachIndexed { i, v ->
                    val x = i * stepX
                    val y = h - (v / maxVal) * h
                    drawCircle(color = Color.White, radius = 6.dp.toPx(), center = Offset(x, y))
                    drawCircle(color = TealPrimary, radius = 4.dp.toPx(), center = Offset(x, y))
                }
            }
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            days.forEach { d ->
                Text(
                    d,
                    style = MaterialTheme.typography.labelSmall,
                    color = InkMuted,
                    fontWeight = if (d == "Today") FontWeight.Bold else FontWeight.Medium,
                )
            }
        }
    }
}
