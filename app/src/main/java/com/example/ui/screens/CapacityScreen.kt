package com.example.ui.screens

import androidx.compose.foundation.background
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
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import com.example.ui.theme.TealLight
import com.example.ui.theme.TealPrimary

@Composable
fun CapacityScreen(
    state: ErpUiState,
    isExpanded: Boolean,
) {
    // Default inputs aligned with Semi-Critical tier (SMV 18m -> Peak Plan Eff 55%)
    var operators by remember { mutableStateOf("30") }
    var helpers by remember { mutableStateOf("5") }
    var hours by remember { mutableStateOf("10") }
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

    val rampUp = remember(qty, m, hrs, eff, smvVal, curve, state.selectedDateIso, state.holidayDates) {
        IeFormulaEngine.calculateRampUp(qty, m, hrs, eff, smvVal, curve, state.selectedDateIso, state.holidayDates)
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
            subtitle = "Includes helper manpower (M = ops + helpers), learning curve ramp-up, and Friday holiday skipping.",
        )

        // Bangladesh Labour Act compliance warning (Audit Report Section D)
        if (hrs > 10.0) {
            ErpAlertBanner(
                title = "Labour Compliance Warning: ${FormatUtils.num(hrs, 1)}h/day exceeds 10h limit",
                message = "Standard Bangladesh Labour Act allows 8h regular + 2h OT (10h/day, 60h/week). Verify active RMG compliance approval before scheduling.",
                tone = PillTone.WARNING,
            )
        }

        // KPI Summary
        val kpiRow1: @Composable (Modifier) -> Unit = { mod ->
            KpiCard(
                label = "Net Daily Capacity",
                value = "${FormatUtils.doubleComma(netDailyCap)} min",
                footnote = "M=$m ($ops op + $hlps hlp) × ${hrs}h × ${eff.toInt()}%",
                icon = Icons.Filled.Tune,
                modifier = mod,
            )
        }
        val kpiRow2: @Composable (Modifier) -> Unit = { mod ->
            KpiCard(
                label = "Full-Curve Target",
                value = "${FormatUtils.intComma(dailyFullTarget)} pcs/day",
                footnote = "At 100% curve · SMV ${FormatUtils.num(smvVal)}m",
                icon = Icons.Filled.Speed,
                accent = StatusSuccess,
                tint = StatusSuccessBg,
                modifier = mod,
            )
        }
        val kpiRow3: @Composable (Modifier) -> Unit = { mod ->
            KpiCard(
                label = "Window Utilization",
                value = FormatUtils.pct(utilPct, 2),
                footnote = "${FormatUtils.doubleComma(requiredMin)} req / ${FormatUtils.doubleComma(windowCapMin)} cap",
                icon = Icons.Filled.Schedule,
                accent = when (capStatus) {
                    IeFormulaEngine.CapacityStatus.OVERBOOKED -> StatusDanger
                    IeFormulaEngine.CapacityStatus.HIGH_LOADING -> StatusWarning
                    else -> StatusSuccess
                },
                tint = when (capStatus) {
                    IeFormulaEngine.CapacityStatus.OVERBOOKED -> StatusDangerBg
                    IeFormulaEngine.CapacityStatus.HIGH_LOADING -> StatusWarningBg
                    else -> StatusSuccessBg
                },
                badgeText = when (capStatus) {
                    IeFormulaEngine.CapacityStatus.OVERBOOKED -> "Overbooked"
                    IeFormulaEngine.CapacityStatus.HIGH_LOADING -> "High Load"
                    else -> "Open"
                },
                badgeTone = when (capStatus) {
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
                                "Effective net capacity (with curve): ${FormatUtils.doubleComma(rampUp.effectiveNetCapacityMin)} min",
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
