package com.example.ui.screens

import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.IeStyleStandardEntity
import com.example.data.ObOperationEntity
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.ErpPanel
import com.example.ui.components.FormatUtils
import com.example.ui.components.FormulaBox
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.PrimaryActionButton
import com.example.ui.components.StatusPill
import com.example.ui.components.orderStatusTone
import com.example.ui.theme.BorderLine
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.NavyDeep
import com.example.ui.theme.OrangeAccent
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.TealPrimary

/**
 * IE Standards & Formula Engine (NO Stopwatch / Time Study screen per PRD Sec 5 & Audit Fix #6!).
 */
@Composable
fun IeStandardsScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onAddOperation: (IeStyleStandardEntity, String, String, Double, Int) -> Unit,
    onDeleteOperation: (ObOperationEntity, IeStyleStandardEntity) -> Unit,
    onUpdateParams: (IeStyleStandardEntity, Double, String, Int) -> Unit,
    onApprove: (IeStyleStandardEntity) -> Unit,
) {
    var selectedTab by remember { mutableIntStateOf(0) }
    val tabs = listOf("OB & SMV Approval", "Basic SMV & Takt", "Line Balance", "Eff. & Quality")

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Industrial Engineering",
            title = "IE Standards & OB Engine",
            subtitle = "Total SMV = sum of OB operations. Only APPROVED standards can be allocated to lines. No stopwatch module.",
        )

        PrimaryScrollableTabRow(selectedTabIndex = selectedTab, containerColor = Color.Transparent, edgePadding = 0.dp) {
            tabs.forEachIndexed { idx, label ->
                Tab(
                    selected = selectedTab == idx,
                    onClick = { selectedTab = idx },
                    text = { Text(label, fontWeight = FontWeight.SemiBold) },
                )
            }
        }

        when (selectedTab) {
            0 -> ObApprovalTab(state, onAddOperation, onDeleteOperation, onUpdateParams, onApprove)
            1 -> BasicSmvCalcTab()
            2 -> LineBalanceCalcTab()
            3 -> EffQualityCalcTab()
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun ObApprovalTab(
    state: ErpUiState,
    onAddOperation: (IeStyleStandardEntity, String, String, Double, Int) -> Unit,
    onDeleteOperation: (ObOperationEntity, IeStyleStandardEntity) -> Unit,
    onUpdateParams: (IeStyleStandardEntity, Double, String, Int) -> Unit,
    onApprove: (IeStyleStandardEntity) -> Unit,
) {
    var selectedOrderId by remember(state.orders) { mutableStateOf(state.orders.firstOrNull()?.id ?: "") }
    var showAddOp by remember { mutableStateOf(false) }

    val selectedOrder = state.orders.firstOrNull { it.id == selectedOrderId } ?: state.orders.firstOrNull()
    val std = selectedOrder?.let { state.latestStandardForOrder(it.id) }
    val ops = std?.let { s -> state.operations.filter { it.standardId == s.id } } ?: emptyList()
    val canEdit = RbacPolicy.canWriteAndApproveIe(state.currentRole)

    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        state.orders.forEach { order ->
            FilterChip(
                selected = selectedOrder?.id == order.id,
                onClick = { selectedOrderId = order.id },
                label = { Text("${order.styleId} (${order.buyer.take(9)})") },
            )
        }
    }

    if (selectedOrder != null && std != null) {
        val totalWorkers = ops.sumOf { it.workers }.coerceAtLeast(1)
        val totalSmv = if (ops.isNotEmpty()) ops.sumOf { it.smv } else std.smv
        val bct = if (ops.isNotEmpty()) {
            IeFormulaEngine.bottleneckCycleTime(ops.map { it.smv to it.workers })
        } else 0.0
        val pitch = IeFormulaEngine.pitchTime(totalSmv, totalWorkers)
        val lbe = if (bct > 0) IeFormulaEngine.lineBalancingEfficiency(totalSmv, totalWorkers, bct) else 0.0

        val tierPeakEff = IeFormulaEngine.peakPlanEffByTier(selectedOrder.complexity, totalSmv)

        ErpPanel(
            title = "${selectedOrder.styleId} · ${selectedOrder.buyer}",
            subtitle = "Version ${std.version} · Peak Eff ${tierPeakEff.toInt()}% (${selectedOrder.complexity.replace('_', ' ')}) · ${if (std.approvedBy != null) "Approved by ${std.approvedBy}" else "Awaiting IE approval"}",
            headerAction = { StatusPill(std.status, orderStatusTone(std.status)) },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MiniStat("Total SMV", "${FormatUtils.num(totalSmv)} min", Modifier.weight(1f))
                    MiniStat("Peak Eff", "${tierPeakEff.toInt()}%", Modifier.weight(1f))
                    MiniStat("Pitch Time", "${FormatUtils.num(pitch, 3)}m", Modifier.weight(1f))
                    MiniStat("LBE %", FormatUtils.pct(lbe), Modifier.weight(1f))
                }

                // Peak Eff% is tier-locked (Basic 65% / Semi-Critical 55% / Critical 50%); Curve & COT editable
                var curveInput by remember(std.id, std.learningCurveCsv) { mutableStateOf(std.learningCurveCsv) }
                var cotInput by remember(std.id, std.cotMin) { mutableStateOf(std.cotMin.toString()) }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = "${tierPeakEff.toInt()}%",
                        onValueChange = {},
                        enabled = false,
                        label = { Text("Peak Eff (Tier)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(curveInput, { curveInput = it }, enabled = canEdit, label = { Text("Curve %") }, singleLine = true, modifier = Modifier.weight(1.3f))
                    OutlinedTextField(cotInput, { cotInput = it }, enabled = canEdit, label = { Text("COT (min)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                }

                if (ops.isEmpty()) {
                    Text(
                        "Add at least one OB operation below to compute Total SMV and unlock approval.",
                        style = MaterialTheme.typography.bodySmall,
                        color = OrangeAccent,
                    )
                }

                if (canEdit) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                onUpdateParams(std, tierPeakEff, curveInput, cotInput.toIntOrNull() ?: std.cotMin)
                            },
                            modifier = Modifier.weight(1f),
                        ) { Text("Update Params") }
                        PrimaryActionButton(
                            text = if (std.status == "APPROVED") "Re-Approve" else "Approve SMV",
                            icon = Icons.Filled.CheckCircle,
                            enabled = ops.isNotEmpty(),
                            onClick = { onApprove(std) },
                            modifier = Modifier.weight(1f).testTag("approve_smv_btn"),
                        )
                    }
                }
            }
        }

        // Pitch Diagram (Canvas)
        if (ops.isNotEmpty()) {
            ErpPanel(
                title = "Operation Pitch Diagram",
                subtitle = "Operation cycle time (SMV ÷ workers) vs dashed Pitch line (${FormatUtils.num(pitch, 3)} min)",
            ) {
                PitchDiagram(ops = ops, pitchMin = pitch, modifier = Modifier.fillMaxWidth().height(170.dp))
            }
        }

        // Operation Bulletin Table
        ErpPanel(
            title = "Operation Bulletin (${ops.size} ops)",
            subtitle = "Sum of operation SMVs automatically updates style SMV (and resets status to DRAFT)",
            headerAction = {
                if (canEdit) {
                    OutlinedButton(onClick = { showAddOp = true }) {
                        Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Add Op")
                    }
                }
            },
        ) {
            if (ops.isEmpty()) {
                Text("No operations defined yet. Add OB operations to compute header SMV and enable approval.", style = MaterialTheme.typography.bodySmall, color = InkMuted)
            } else {
                Column {
                    ops.forEachIndexed { idx, op ->
                        val ct = IeFormulaEngine.operationCycleTime(op.smv, op.workers.toDouble())
                        val isBottleneck = kotlin.math.abs(ct - bct) < 1e-4
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 7.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("#${op.seq} ${op.name}", style = MaterialTheme.typography.labelLarge, color = InkPrimary)
                                    if (isBottleneck) StatusPill("BCT", PillTone.DANGER)
                                }
                                Text(
                                    "${op.machine} · SMV ${FormatUtils.num(op.smv)}m · ${op.workers} worker(s) · CT ${FormatUtils.num(ct, 3)}m",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                    color = InkMuted,
                                )
                            }
                            if (canEdit) {
                                IconButton(onClick = { onDeleteOperation(op, std) }) {
                                    Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete operation", tint = StatusDanger)
                                }
                            }
                        }
                        if (idx < ops.lastIndex) HorizontalDivider(color = BorderLine)
                    }
                }
            }
        }

        if (showAddOp) {
            AddObOperationDialog(
                onDismiss = { showAddOp = false },
                onAdd = { name, machine, smvVal, workers ->
                    onAddOperation(std, name, machine, smvVal, workers)
                    showAddOp = false
                },
            )
        }
    }
}

@Composable
private fun PitchDiagram(ops: List<ObOperationEntity>, pitchMin: Double, modifier: Modifier = Modifier) {
    val cycleTimes = ops.map { IeFormulaEngine.operationCycleTime(it.smv, it.workers.toDouble()) }
    val maxCt = (cycleTimes.maxOrNull() ?: 1.0).coerceAtLeast(pitchMin).toFloat() * 1.15f
    val bct = cycleTimes.maxOrNull() ?: 0.0

    Canvas(modifier = modifier) {
        val barSpace = size.width / ops.size.coerceAtLeast(1)
        val barWidth = (barSpace * 0.62f).coerceAtLeast(8f)
        val bottomY = size.height - 10f

        cycleTimes.forEachIndexed { idx, ct ->
            val h = ((ct.toFloat() / maxCt) * (bottomY - 12f)).coerceAtLeast(4f)
            val x = idx * barSpace + (barSpace - barWidth) / 2f
            val color = if (kotlin.math.abs(ct - bct) < 1e-4) StatusDanger else if (ct > pitchMin) OrangeAccent else TealPrimary
            drawRoundRect(
                color = color,
                topLeft = Offset(x, bottomY - h),
                size = Size(barWidth, h),
                cornerRadius = CornerRadius(6f, 6f),
            )
        }

        val pitchY = bottomY - ((pitchMin.toFloat() / maxCt) * (bottomY - 12f))
        drawLine(
            color = StatusSuccess,
            start = Offset(0f, pitchY),
            end = Offset(size.width, pitchY),
            strokeWidth = 2.5.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 8f)),
        )
    }
}

@Composable
private fun BasicSmvCalcTab() {
    var observed by remember { mutableStateOf("0.50") }
    var rating by remember { mutableStateOf("90") }
    var allowance by remember { mutableStateOf("15") }
    var availMin by remember { mutableStateOf("600") }
    var dailyTarget by remember { mutableStateOf("816") }
    var totalSmv by remember { mutableStateOf("18") }
    var manpower by remember { mutableStateOf("35") }

    val basic = IeFormulaEngine.basicTime(observed.toDoubleOrNull() ?: 0.0, rating.toDoubleOrNull() ?: 0.0)
    val smv = IeFormulaEngine.smvFromBasic(basic, allowance.toDoubleOrNull() ?: 0.0)
    val takt = IeFormulaEngine.taktTime(availMin.toDoubleOrNull() ?: 0.0, dailyTarget.toDoubleOrNull() ?: 0.0)
    val pitch = IeFormulaEngine.pitchTime(totalSmv.toDoubleOrNull() ?: 0.0, manpower.toIntOrNull() ?: 0)

    ErpPanel(title = "Basic Time, SMV, Takt & Pitch", subtitle = "Pre-loaded with TRD v1.1 Test Vector #1 (expected SMV = 0.5175 min)") {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(observed, { observed = it }, label = { Text("Observed (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(rating, { rating = it }, label = { Text("Rating (%)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(allowance, { allowance = it }, label = { Text("Allowance (%)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(availMin, { availMin = it }, label = { Text("Avail Min") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(dailyTarget, { dailyTarget = it }, label = { Text("Daily Target") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(totalSmv, { totalSmv = it }, label = { Text("Style SMV (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(manpower, { manpower = it }, label = { Text("Manpower (M)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
            }
            ResultHero(
                label = "CALCULATED OPERATION SMV",
                main = "${FormatUtils.num(smv, 4)} min",
                sub = "Basic: ${FormatUtils.num(basic, 4)} min · Takt: ${FormatUtils.num(takt, 3)} min/pc · Pitch: ${FormatUtils.num(pitch, 3)} min/worker",
            )
            FormulaBox("Basic = Observed × Rating/100\nSMV (min) = Basic × (1 + Allowance%/100)\nTakt = Avail Min ÷ Daily Target · Pitch = Total SMV ÷ M")
        }
    }
}

@Composable
private fun LineBalanceCalcTab() {
    var totalSmv by remember { mutableStateOf("18") }
    var manpower by remember { mutableStateOf("35") }
    var bct by remember { mutableStateOf("0.65") }

    val smvVal = totalSmv.toDoubleOrNull() ?: 0.0
    val m = manpower.toIntOrNull() ?: 0
    val bctVal = bct.toDoubleOrNull() ?: 0.0
    val lbe = IeFormulaEngine.lineBalancingEfficiency(smvVal, m, bctVal)
    val loss = IeFormulaEngine.balanceLossPct(lbe)

    ErpPanel(title = "Line Balancing Efficiency (LBE)", subtitle = "Pre-loaded with TRD v1.1 Test Vector #3 (79.12% LBE, 20.88% loss)") {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(totalSmv, { totalSmv = it }, label = { Text("Total SMV (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(manpower, { manpower = it }, label = { Text("Manpower (M)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                OutlinedTextField(bct, { bct = it }, label = { Text("BCT (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
            }
            ResultHero(
                label = "LINE BALANCING EFFICIENCY",
                main = FormatUtils.pct(lbe, 2),
                sub = "Balance Loss: ${FormatUtils.pct(loss, 2)}",
            )
            FormulaBox("LBE (%) = Total SMV ÷ (M × BCT) × 100\nBalance Loss (%) = 100 − LBE (%)")
        }
    }
}

@Composable
private fun EffQualityCalcTab() {
    var mStr by remember { mutableStateOf("35") }
    var hrsStr by remember { mutableStateOf("10") }
    var smvStr by remember { mutableStateOf("18") }
    var outStr by remember { mutableStateOf("700") }
    var nptStr by remember { mutableStateOf("1050") }

    val m = mStr.toIntOrNull() ?: 0
    val hrs = hrsStr.toDoubleOrNull() ?: 0.0
    val smv = smvStr.toDoubleOrNull() ?: 0.0
    val out = outStr.toIntOrNull() ?: 0
    val npt = nptStr.toDoubleOrNull() ?: 0.0
    val gross = IeFormulaEngine.grossAvailableMinutes(m, hrs)
    val net = IeFormulaEngine.netAvailableMinutes(gross, npt)
    val earned = IeFormulaEngine.earnedMinutes(out, smv)
    val gEff = IeFormulaEngine.grossEfficiencyPct(earned, gross)
    val nEff = IeFormulaEngine.netEfficiencyPct(earned, net)
    val nptP = IeFormulaEngine.nptPct(npt, gross)
    val prod = IeFormulaEngine.labourProductivity(out, m, hrs)

    ErpPanel(title = "Efficiency, NPT & Productivity", subtitle = "TRD Test Vector #4: Gross 60.00%, Net 63.16%, NPT 5.00%, Prod 2.00") {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(mStr, { mStr = it }, label = { Text("M (Op+Hlp)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                OutlinedTextField(hrsStr, { hrsStr = it }, label = { Text("Hours") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(smvStr, { smvStr = it }, label = { Text("SMV (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(outStr, { outStr = it }, label = { Text("Good Qty") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                OutlinedTextField(nptStr, { nptStr = it }, label = { Text("NPT (man-min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
            }
            ResultHero(
                label = "NET EFFICIENCY (ALWAYS ≥ GROSS WHEN NPT > 0)",
                main = "${FormatUtils.pct(nEff, 2)} net · ${FormatUtils.pct(gEff, 2)} gross",
                sub = "NPT: ${FormatUtils.pct(nptP, 2)} · Labour Productivity: ${FormatUtils.num(prod, 2)} pcs/man-hr",
            )
            FormulaBox("Earned = Qty × SMV · Gross = M × hrs × 60 · Net = Gross − NPT\nNet Eff = Earned ÷ Net × 100 · Productivity = Qty ÷ (M × hrs)")
        }
    }
}

@Composable
private fun ResultHero(label: String, main: String, sub: String) {
    Surface(shape = RoundedCornerShape(12.dp), color = NavyDeep, modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFF9AC6CD))
            Spacer(Modifier.height(4.dp))
            Text(main, style = MaterialTheme.typography.headlineSmall.copy(fontFeatureSettings = "tnum"), color = Color.White)
            Spacer(Modifier.height(3.dp))
            Text(sub, style = MaterialTheme.typography.bodySmall, color = Color(0xFFC2DBE0))
        }
    }
}

@Composable
private fun MiniStat(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(modifier = modifier, shape = RoundedCornerShape(10.dp), color = Color(0xFFF4F8FA), border = androidx.compose.foundation.BorderStroke(1.dp, BorderLine)) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = InkMuted, maxLines = 1)
            Spacer(Modifier.height(2.dp))
            Text(value, style = MaterialTheme.typography.titleSmall.copy(fontFeatureSettings = "tnum", fontWeight = FontWeight.Bold), color = InkPrimary, maxLines = 1)
        }
    }
}

@Composable
private fun AddObOperationDialog(
    onDismiss: () -> Unit,
    onAdd: (String, String, Double, Int) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var machine by remember { mutableStateOf("SNLS") }
    var smv by remember { mutableStateOf("1.25") }
    var workers by remember { mutableStateOf("2") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add OB Operation", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Operation Name *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(machine, { machine = it }, label = { Text("Machine Type") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(smv, { smv = it }, label = { Text("SMV (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                    OutlinedTextField(workers, { workers = it }, label = { Text("Workers") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                }
            }
        },
        confirmButton = {
            TextButton(enabled = name.isNotBlank(), onClick = {
                onAdd(name, machine, smv.toDoubleOrNull() ?: 0.5, workers.toIntOrNull() ?: 1)
            }) { Text("Add", fontWeight = FontWeight.Bold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
