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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.ui.ErpUiState
import com.example.ui.components.CsvExporter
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
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerText
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusSuccessText
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningText
import com.example.ui.theme.SurfaceSubtle
import com.example.ui.theme.TealPrimary

@Composable
fun ReportsScreen(
    state: ErpUiState,
    isExpanded: Boolean,
) {
    val context = LocalContext.current
    val lines = state.accessibleLines()
    val slots = IeFormulaEngine.STANDARD_HOUR_SLOTS
    val todayProd = remember(state.production, state.selectedDateIso) {
        state.production.filter { it.dateIso == state.selectedDateIso && it.hourSlot != "DAY-TOTAL" }
    }

    // NPT by reason breakdown
    val nptByReason = remember(todayProd) {
        todayProd
            .filter { it.nptMin > 0 }
            .groupBy { it.nptReasonName ?: "Other / Unassigned" }
            .mapValues { (_, list) -> list.sumOf { it.nptMin } }
            .entries.sortedByDescending { it.value }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Management Reporting",
            title = "Reports & Critical KPIs",
            subtitle = "Hourly traffic-light matrix (≥95% green, 85–94.9% amber, <85% red), NPT breakdown, and CSV export.",
            actions = {
                PrimaryActionButton(
                    text = "Export CSV",
                    icon = Icons.Filled.Download,
                    onClick = {
                        val header = listOf("Date", "Line", "Style", "Hour", "Hours", "Good Qty", "Ops", "Helpers", "Gross Eff%", "Net Eff%", "NPT Min", "NPT Reason")
                        val rows = todayProd.map { e ->
                            val smv = state.latestStandardForOrder(e.orderStyleId)?.smv ?: 18.0
                            val m = IeFormulaEngine.directManpower(e.operators, e.helpers)
                            val hrs = IeFormulaEngine.entryWorkingHours(e.hourSlot, state.activeShift?.netHours ?: 10.0, e.actualHours)
                            val gross = IeFormulaEngine.grossAvailableMinutes(m, hrs)
                            val net = IeFormulaEngine.netAvailableMinutes(gross, e.nptMin.toDouble())
                            val earned = IeFormulaEngine.earnedMinutes(e.goodQty, smv)
                            listOf(
                                e.dateIso, e.lineCode, e.styleCode, e.hourSlot, FormatUtils.num(hrs), "${e.goodQty}",
                                "${e.operators}", "${e.helpers}",
                                FormatUtils.num(IeFormulaEngine.grossEfficiencyPct(earned, gross)),
                                FormatUtils.num(IeFormulaEngine.netEfficiencyPct(earned, net)),
                                "${e.nptMin}", e.nptReasonName ?: "",
                            )
                        }
                        CsvExporter.shareCsv(context, "production_report_${state.selectedDateIso}.csv", listOf(header) + rows)
                    },
                )
            },
        )

        // Hourly Traffic-Light Matrix (Cumulative Variance)
        ErpPanel(
            title = "Hourly Output Matrix (Cumulative Variance)",
            subtitle = "Each cell shows slot qty & cumulative variance vs cumulative target up to that hour",
        ) {
            Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                Column {
                    // Header
                    Row(modifier = Modifier.padding(bottom = 8.dp)) {
                        Text("LINE", style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.width(68.dp))
                        slots.forEach { slot ->
                            Text(slot.take(5), style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.width(72.dp))
                        }
                    }
                    lines.forEach { line ->
                        HorizontalDivider(color = BorderLine)
                        var runningCumActual = 0
                        val shiftHrs = state.activeShift?.netHours ?: 10.0
                        val shiftMin = IeFormulaEngine.shiftMinutesFromHours(shiftHrs)
                        Row(
                            modifier = Modifier.padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Line ${line.code}", style = MaterialTheme.typography.labelLarge, color = InkPrimary, modifier = Modifier.width(68.dp))
                            slots.forEach { slot ->
                                val entry = todayProd.firstOrNull { it.lineId == line.id && it.hourSlot == slot }
                                if (entry == null) {
                                    Box(modifier = Modifier.width(72.dp).padding(end = 4.dp), contentAlignment = Alignment.Center) {
                                        Text("—", color = InkMuted, fontSize = 11.sp)
                                    }
                                } else {
                                    runningCumActual += entry.goodQty
                                    val std = state.latestStandardForOrder(entry.orderStyleId)
                                    val ord = state.orders.firstOrNull { it.id == entry.orderStyleId }
                                    val plan = state.plans.firstOrNull { it.lineId == line.id && it.orderStyleId == entry.orderStyleId }
                                    val smvMin = std?.smv ?: 0.0
                                    val peakEff = IeFormulaEngine.peakPlanEffByTier(ord?.complexity, smvMin)
                                    val directM = IeFormulaEngine.directManpower(entry.operators, entry.helpers)
                                    val fullDayTgt = IeFormulaEngine.activeLineDailyTarget(
                                        hasAllocation = plan != null && smvMin > 0.0,
                                        manpower = directM,
                                        shiftMinutes = shiftMin,
                                        targetEffPct = peakEff,
                                        smvMin = smvMin,
                                    )
                                    if (fullDayTgt <= 0) {
                                        Box(
                                            modifier = Modifier
                                                .width(68.dp)
                                                .padding(end = 4.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                                .background(SurfaceSubtle)
                                                .padding(vertical = 6.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                                Text("${entry.goodQty}", fontWeight = FontWeight.Bold, fontSize = 11.sp, color = InkSecondary)
                                                Text("No tgt", fontSize = 9.sp, color = InkMuted)
                                            }
                                        }
                                    } else {
                                        val perHrTgt = IeFormulaEngine.hourlyTarget(
                                            manpower = directM,
                                            workingHours = shiftHrs,
                                            targetEffPct = peakEff,
                                            learningCurvePct = 100.0,
                                            smvMin = smvMin,
                                        )
                                        val cumRes = IeFormulaEngine.hourlyCumulativeVariance(
                                            cumActualUpToHour = runningCumActual,
                                            perHourTarget = perHrTgt,
                                            hourSlot = slot,
                                            dailyCap = fullDayTgt,
                                        )
                                        val pct = cumRes.achievementPct ?: 0.0
                                        val (bg, fg) = when (IeFormulaEngine.achievementLevel(pct)) {
                                            IeFormulaEngine.AchievementLevel.GREEN -> StatusSuccessBg to StatusSuccessText
                                            IeFormulaEngine.AchievementLevel.AMBER -> StatusWarningBg to StatusWarningText
                                            IeFormulaEngine.AchievementLevel.RED -> StatusDangerBg to StatusDangerText
                                        }
                                        val varLabel = if (cumRes.variance >= 0) "+${cumRes.variance}" else "${cumRes.variance}"
                                        Box(
                                            modifier = Modifier
                                                .width(68.dp)
                                                .padding(end = 4.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                                .background(bg)
                                                .padding(vertical = 6.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                                Text("${entry.goodQty}", fontWeight = FontWeight.Bold, fontSize = 11.sp, color = fg)
                                                Text(varLabel, fontSize = 9.sp, color = fg)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        val nptPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(title = "NPT Man-Minutes by Reason", subtitle = "Non-productive time breakdown across active lines", modifier = mod) {
                if (nptByReason.isEmpty()) {
                    Text("Zero NPT recorded today.", style = MaterialTheme.typography.bodySmall, color = InkMuted)
                } else {
                    val maxNpt = nptByReason.maxOf { it.value }.coerceAtLeast(1)
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        nptByReason.forEach { (reason, mins) ->
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(reason, style = MaterialTheme.typography.labelLarge, color = InkPrimary)
                                    Text("$mins man-min", style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"), color = InkSecondary)
                                }
                                Box(modifier = Modifier.fillMaxWidth().height(9.dp).clip(RoundedCornerShape(6.dp)).background(SurfaceSubtle)) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth((mins.toFloat() / maxNpt).coerceIn(0.05f, 1f))
                                            .height(9.dp)
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(Brush.horizontalGradient(listOf(TealPrimary, OrangeAccent))),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        val riskPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(title = "Shipment Risk & Catch-Up Targets", subtitle = "Catch-up = ceil(remaining qty ÷ remaining working days)", modifier = mod) {
                Column {
                    state.orders.forEachIndexed { idx, o ->
                        val logged = state.production.filter { it.orderStyleId == o.id && it.hourSlot != "DAY-TOTAL" }.sumOf { it.goodQty }
                        val remaining = (o.qty - logged).coerceAtLeast(0)
                        val ordPlans = state.plans.filter { it.orderStyleId == o.id }
                        val allocatedQty = ordPlans.sumOf { it.qty }
                        val maxProjectedEnd = ordPlans.maxOfOrNull { it.projectedEndIso }
                        val shippedQty = state.wipLogs.filter { it.orderStyleId == o.id && it.stage == "SHIPMENT" }.sumOf { it.qty }
                        val risk = IeFormulaEngine.evaluateOrderExFactoryRisk(
                            orderQty = o.qty,
                            allocatedQty = allocatedQty,
                            producedQty = logged,
                            status = o.status,
                            exFactoryIso = o.exFactoryIso,
                            asOfIso = state.selectedDateIso,
                            maxProjectedEndIso = maxProjectedEnd,
                            holidays = state.holidayDates,
                            shippedQty = shippedQty,
                        )
                        val remDays = risk.workingDaysLeft
                        val catchUp = IeFormulaEngine.catchUpTarget(remaining, remDays.coerceAtLeast(0))
                        val (pillLabel, pillTone) = when {
                            risk.isRedAlert -> risk.label to PillTone.DANGER
                            risk.code == IeFormulaEngine.OrderDeliveryRiskCode.UNALLOCATED -> "No data" to PillTone.NEUTRAL
                            risk.code == IeFormulaEngine.OrderDeliveryRiskCode.COMPLETED -> "Completed" to PillTone.SUCCESS
                            risk.label == "On Track" -> "On Track" to PillTone.SUCCESS
                            else -> risk.label to PillTone.INFO
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${o.styleId} · ${o.buyer}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                Text(
                                    "Rem: ${FormatUtils.intComma(remaining)} pcs · ${remDays}wd · ${if (allocatedQty > 0) "Alloc ${FormatUtils.intComma(allocatedQty)}" else "Unallocated"}",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                    color = InkMuted,
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    if (catchUp > 0) "${FormatUtils.intComma(catchUp)} pcs/day" else "No data",
                                    style = MaterialTheme.typography.labelLarge.copy(fontFeatureSettings = "tnum"),
                                    color = InkPrimary,
                                )
                                StatusPill(pillLabel, pillTone)
                            }
                        }
                        if (idx < state.orders.lastIndex) HorizontalDivider(color = BorderLine)
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                nptPanel(Modifier.weight(1f))
                riskPanel(Modifier.weight(1.1f))
            }
        } else {
            nptPanel(Modifier)
            riskPanel(Modifier)
        }
        Spacer(Modifier.height(12.dp))
    }
}
