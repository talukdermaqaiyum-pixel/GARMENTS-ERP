package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.OrderStyleEntity
import com.example.data.SewingLineEntity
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
import com.example.ui.theme.NavyDeep
import com.example.ui.theme.OrangeAccent
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.SurfaceSubtle
import com.example.ui.theme.TealPrimary

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QualityScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onSaveQc: (
        line: SewingLineEntity, order: OrderStyleEntity, hourSlot: String,
        passQty: Int, alterQty: Int, rejectQty: Int, defects: Map<String, Int>,
    ) -> Unit,
) {
    val lines = state.accessibleLines()
    var selectedLineId by remember(lines) { mutableStateOf(lines.firstOrNull()?.id ?: "") }
    val selectedLine = lines.firstOrNull { it.id == selectedLineId } ?: lines.firstOrNull()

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

    var hourSlot by remember { mutableStateOf("14:00-15:00") }
    var passQty by remember { mutableIntStateOf(92) }
    var alterQty by remember { mutableIntStateOf(5) }
    var rejectQty by remember { mutableIntStateOf(3) }
    val defectCounts = remember { mutableStateMapOf<String, Int>() }

    val checked = passQty + alterQty + rejectQty
    val totalDefects = defectCounts.values.sum()
    val liveRft = IeFormulaEngine.rftPct(passQty, checked)
    val liveAlter = IeFormulaEngine.alterPct(alterQty, checked)
    val liveReject = IeFormulaEngine.rejectPct(rejectQty, checked)
    val liveDhu = IeFormulaEngine.dhuPct(totalDefects, checked)
    val canWrite = RbacPolicy.canWriteQuality(state.currentRole)

    val lineSewingOutput = remember(state.production, selectedLine?.id, selectedOrder?.id) {
        if (selectedLine == null || selectedOrder == null) 0
        else state.production
            .filter {
                it.lineId == selectedLine.id &&
                    it.orderStyleId == selectedOrder.id &&
                    it.hourSlot != "DAY-TOTAL"
            }
            .sumOf { it.goodQty }
    }
    val existingSlotQc = remember(state.qcInspections, selectedLine?.id, selectedOrder?.id, state.selectedDateIso, hourSlot) {
        if (selectedLine == null || selectedOrder == null) null
        else state.qcInspections.firstOrNull {
            it.lineId == selectedLine.id &&
                it.orderStyleId == selectedOrder.id &&
                it.dateIso == state.selectedDateIso &&
                it.hourSlot == hourSlot
        }
    }
    val alreadyCheckedExclSelf = remember(state.qcInspections, selectedLine?.id, selectedOrder?.id, existingSlotQc?.id) {
        if (selectedLine == null || selectedOrder == null) 0
        else state.qcInspections
            .filter {
                it.id != existingSlotQc?.id &&
                    it.lineId == selectedLine.id &&
                    it.orderStyleId == selectedOrder.id
            }
            .sumOf { it.checked }
    }
    val availableToInspect = (lineSewingOutput - alreadyCheckedExclSelf).coerceAtLeast(0)
    val qcBlockReason: String? = when {
        selectedLine == null -> "Select a sewing line."
        !isAllocatedToLine -> "No style is allocated to Line ${selectedLine.code}. Allocate a style in Line Loading first."
        lineSewingOutput <= 0 -> "No sewing output logged yet for ${selectedOrder?.styleId} on Line ${selectedLine.code}. Record Floor Entry output first."
        checked <= 0 -> "Enter at least 1 inspected piece."
        checked > availableToInspect -> "Checked ($checked pcs) exceeds uninspected sewing output ($availableToInspect pcs available; Sewing $lineSewingOutput − Checked $alreadyCheckedExclSelf)."
        else -> null
    }

    // Aggregate top 5 defects across saved QC records for Pareto chart
    val paretoData = remember(state.qcInspections) {
        val map = mutableMapOf<String, Int>()
        state.qcInspections.forEach { insp ->
            insp.defectBreakdownCsv.split(",").forEach { token ->
                val parts = token.split(":")
                if (parts.size == 2) {
                    val name = parts[0].trim()
                    val count = parts[1].trim().toIntOrNull() ?: 0
                    if (name.isNotEmpty() && count > 0) map[name] = (map[name] ?: 0) + count
                }
            }
        }
        map.entries.sortedByDescending { it.value }.take(5)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Quality Control",
            title = "QC Inspection & Defect Pareto",
            subtitle = "Strictly enforces pass + alter + reject = checked. Computes live RFT%, Alter%, Reject% & DHU%.",
        )

        if (!canWrite) {
            ErpAlertBanner(
                title = "Read-Only Access (${state.currentRole.label})",
                message = "Only QC Inspectors and Admins can log quality inspection entries.",
                tone = PillTone.INFO,
            )
        }

        val formPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(title = "Inspection Entry", subtitle = "Checked pcs auto-calculated: $checked pcs", modifier = mod) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        lines.forEach { l ->
                            FilterChip(selected = selectedLine?.id == l.id, onClick = { selectedLineId = l.id }, label = { Text("Line ${l.code}") })
                        }
                    }
                    if (allocatedOrders.isEmpty()) {
                        ErpAlertBanner(
                            title = "QC Blocked: No Style Allocated to Line ${selectedLine?.code ?: "-"}",
                            message = "Allocate a style to this sewing line in Line Loading and record sewing output before inspecting.",
                            tone = PillTone.DANGER,
                        )
                    } else {
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            allocatedOrders.forEach { o ->
                                FilterChip(selected = selectedOrder?.id == o.id, onClick = { selectedOrderId = o.id }, label = { Text(o.styleId) })
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = SurfaceSubtle,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = "Sewing: ${FormatUtils.intComma(lineSewingOutput)} pcs · Inspected: ${FormatUtils.intComma(alreadyCheckedExclSelf)} pcs · Available: ${FormatUtils.intComma(availableToInspect)} pcs",
                                style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                                color = if (availableToInspect <= 0) StatusDanger else InkSecondary,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            )
                        }
                    }
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("08:00-09:00", "09:00-10:00", "10:00-11:00", "11:00-12:00", "13:00-14:00", "14:00-15:00", "15:00-16:00").forEach { s ->
                            FilterChip(selected = hourSlot == s, onClick = { hourSlot = s }, label = { Text(s) })
                        }
                    }

                    FloorStepper("Pass without Rework", passQty, { passQty = it }, quickAdd = 10, testTagPrefix = "qc_pass")
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        FloorStepper("Alter", alterQty, { alterQty = it }, testTagPrefix = "qc_alter", modifier = Modifier.weight(1f))
                        FloorStepper("Reject", rejectQty, { rejectQty = it }, testTagPrefix = "qc_reject", modifier = Modifier.weight(1f))
                    }

                    Text("Defect Breakdown Chips (Total: $totalDefects)", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        state.defectTypes.filter { it.active }.forEach { d ->
                            val cnt = defectCounts[d.name] ?: 0
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (cnt > 0) Color(0xFFFFF4E5) else SurfaceSubtle,
                                border = androidx.compose.foundation.BorderStroke(1.dp, if (cnt > 0) OrangeAccent else BorderLine),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    IconButton(onClick = { if (cnt > 0) defectCounts[d.name] = cnt - 1 }) {
                                        Icon(Icons.Filled.Remove, contentDescription = "Remove ${d.name}", modifier = Modifier.size(16.dp))
                                    }
                                    Text("${d.name}: $cnt", style = MaterialTheme.typography.labelMedium, color = InkPrimary)
                                    IconButton(onClick = { defectCounts[d.name] = cnt + 1 }) {
                                        Icon(Icons.Filled.Add, contentDescription = "Add ${d.name}", modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                        }
                    }

                    // Live KPI readout bar
                    Surface(shape = RoundedCornerShape(12.dp), color = NavyDeep, modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            QcReadout(
                                "DHU",
                                if (checked > 0) FormatUtils.pct(liveDhu, 1) else "No data",
                                if (checked <= 0) InkMuted else if (liveDhu > 8.0) StatusDanger else StatusSuccess,
                            )
                            QcReadout(
                                "RFT",
                                if (checked > 0) FormatUtils.pct(liveRft, 1) else "No data",
                                if (checked <= 0) InkMuted else StatusSuccess,
                            )
                            QcReadout(
                                "Alter",
                                if (checked > 0) FormatUtils.pct(liveAlter, 1) else "No data",
                                if (checked <= 0) InkMuted else OrangeAccent,
                            )
                            QcReadout(
                                "Reject",
                                if (checked > 0) FormatUtils.pct(liveReject, 1) else "No data",
                                if (checked <= 0) InkMuted else StatusDanger,
                            )
                        }
                    }

                    if (qcBlockReason != null && allocatedOrders.isNotEmpty()) {
                        ErpAlertBanner(
                            title = "QC Inspection Blocked",
                            message = qcBlockReason,
                            tone = PillTone.DANGER,
                        )
                    }

                    PrimaryActionButton(
                        text = "Save QC Inspection",
                        icon = Icons.Filled.CheckCircle,
                        enabled = canWrite && qcBlockReason == null,
                        onClick = {
                            val l = selectedLine ?: return@PrimaryActionButton
                            val o = selectedOrder ?: return@PrimaryActionButton
                            onSaveQc(l, o, hourSlot, passQty, alterQty, rejectQty, defectCounts.toMap())
                            defectCounts.clear()
                        },
                        modifier = Modifier.fillMaxWidth().testTag("save_qc_btn"),
                    )
                }
            }
        }

        val paretoAndLogPanel: @Composable (Modifier) -> Unit = { mod ->
            Column(modifier = mod, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                ErpPanel(title = "Top 5 Defect Pareto", subtitle = "Cumulative frequency across logged inspections") {
                    if (paretoData.isEmpty()) {
                        Text("No defect counts logged yet.", style = MaterialTheme.typography.bodySmall, color = InkMuted)
                    } else {
                        val maxCount = paretoData.maxOf { it.value }.coerceAtLeast(1)
                        val total = paretoData.sumOf { it.value }.coerceAtLeast(1)
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            paretoData.forEach { (name, count) ->
                                val share = count.toDouble() / total * 100.0
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(name, style = MaterialTheme.typography.labelLarge, color = InkPrimary)
                                        Text("$count (${FormatUtils.pct(share, 1)})", style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"), color = InkSecondary)
                                    }
                                    Box(modifier = Modifier.fillMaxWidth().height(9.dp).clip(RoundedCornerShape(6.dp)).background(SurfaceSubtle)) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth((count.toFloat() / maxCount).coerceIn(0.05f, 1f))
                                                .height(9.dp)
                                                .clip(RoundedCornerShape(6.dp))
                                                .background(Brush.horizontalGradient(listOf(OrangeAccent, StatusDanger))),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                ErpPanel(title = "Recent QC Inspections", subtitle = "${state.qcInspections.size} records stored") {
                    Column {
                        state.qcInspections.take(8).forEachIndexed { idx, q ->
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("Line ${q.lineCode} · ${q.styleCode} (${q.hourSlot})", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                    Text(
                                        if (q.checked > 0) {
                                            "Chk ${q.checked} · RFT ${FormatUtils.pct(IeFormulaEngine.rftPct(q.passQty, q.checked))} · DHU ${FormatUtils.pct(IeFormulaEngine.dhuPct(q.totalDefects, q.checked), 2)}"
                                        } else {
                                            "Chk 0 · RFT No data · DHU No data"
                                        },
                                        style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                        color = InkMuted,
                                    )
                                }
                                StatusPill(q.syncStatus, syncStatusTone(q.syncStatus))
                            }
                            if (idx < state.qcInspections.take(8).lastIndex) HorizontalDivider(color = BorderLine)
                        }
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                formPanel(Modifier.weight(1.1f))
                paretoAndLogPanel(Modifier.weight(1f))
            }
        } else {
            formPanel(Modifier)
            paretoAndLogPanel(Modifier)
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun QcReadout(label: String, value: String, color: Color) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFFB4D0D7))
        Spacer(Modifier.height(2.dp))
        Text(value, style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum", fontWeight = FontWeight.ExtraBold), color = color)
    }
}
