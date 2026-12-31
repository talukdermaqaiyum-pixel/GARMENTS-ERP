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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.OrderStyleEntity
import com.example.data.WipStageLogEntity
import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpEmptyState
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
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.StatusWarning
import com.example.ui.theme.SurfaceSubtle
import com.example.ui.theme.TealPrimary

private val MANUAL_WIP_STAGES = listOf("CUTTING", "INPUT", "FINISHING", "PACKING", "SHIPMENT")

/**
 * End-to-End Garments WIP Pipeline (Cutting -> Input -> Sewing [Auto] -> Finishing -> Packing -> Shipment).
 * Syncs offline-first to Room and pushes to Supabase `wip_stage_logs`.
 */
@Composable
fun WipPipelineScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onSaveWip: (order: OrderStyleEntity, stage: String, color: String, dateIso: String, qty: Int, remarks: String) -> Unit,
    onDeleteWip: (WipStageLogEntity) -> Unit,
) {
    val canWrite = RbacPolicy.canWriteWip(state.currentRole)
    val canDelete = RbacPolicy.canDeleteWip(state.currentRole)
    var selectedOrderId by remember(state.orders) { mutableStateOf(state.orders.firstOrNull()?.id ?: "") }
    val selectedOrder = state.orders.firstOrNull { it.id == selectedOrderId } ?: state.orders.firstOrNull()

    var selectedStage by remember { mutableStateOf("CUTTING") }
    var dateIso by remember { mutableStateOf(state.selectedDateIso) }
    var colorText by remember { mutableStateOf("ALL") }
    var qty by remember { mutableIntStateOf(200) }
    var remarks by remember { mutableStateOf("") }

    // Precompute order-wise WIP balances matching web portal ieFormulas.ts
    val orderSummaries = remember(state.orders, state.wipLogs, state.production, state.qcInspections) {
        state.orders.map { ord ->
            val logs = state.wipLogs.filter { it.orderStyleId == ord.id }
            val cut = logs.filter { it.stage == "CUTTING" }.sumOf { it.qty }
            val input = logs.filter { it.stage == "INPUT" }.sumOf { it.qty }
            val sew = state.production.filter { it.orderStyleId == ord.id }.sumOf { it.goodQty }
            val finish = logs.filter { it.stage == "FINISHING" }.sumOf { it.qty }
            val pack = logs.filter { it.stage == "PACKING" }.sumOf { it.qty }
            val ship = logs.filter { it.stage == "SHIPMENT" }.sumOf { it.qty }
            val rejects = state.qcInspections.filter { it.orderStyleId == ord.id }.sumOf { it.rejectQty }
            ord to IeFormulaEngine.computeWipBalances(ord.qty, cut, input, sew, finish, pack, ship, rejects)
        }
    }

    val totalFloorWip = orderSummaries.sumOf { it.second.totalFloorWip }
    val totalCut = orderSummaries.sumOf { it.second.cutQty }
    val totalShipped = orderSummaries.sumOf { it.second.shipQty }
    val totalRejects = orderSummaries.sumOf { it.second.rejectQty }
    val totalCutToShipPct = if (totalCut > 0) (totalShipped * 100.0) / totalCut else 0.0
    val excessCutCount = orderSummaries.count { it.second.isExcessCut }
    val shortfallRiskCount = orderSummaries.count { it.second.effectiveShortfallRisk }
    val totalOrdered = orderSummaries.sumOf { it.first.qty }.coerceAtLeast(1)

    val selectedSummary = remember(orderSummaries, selectedOrder?.id) {
        orderSummaries.firstOrNull { it.first.id == selectedOrder?.id }?.second
    }
    val wipValidation = remember(selectedSummary, selectedStage, qty) {
        val w = selectedSummary
        if (w == null) {
            IeFormulaEngine.WipStageValidation(false, "Select an order first.", null, 0, 0, null)
        } else {
            IeFormulaEngine.validateWipStageSave(
                stage = selectedStage,
                qty = qty,
                cutTotal = w.cutQty,
                inputTotal = w.inputQty,
                sewingTotal = w.sewQty,
                finishingTotal = w.finishQty,
                packingTotal = w.packQty,
                shipmentTotal = w.shipQty,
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
            eyebrow = "End-to-End Factory Pipeline",
            title = "WIP & Shipment Tracker",
            subtitle = "Cutting → Input → Sewing (auto from Floor) → Finishing → Packing → Shipment.",
        )

        // Compact Summary Row
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            WipStatCard(
                label = "Total Floor WIP",
                value = "${FormatUtils.intComma(totalFloorWip)} pcs",
                icon = Icons.Filled.Inventory2,
                accent = TealPrimary,
                modifier = Modifier.weight(1f),
            )
            WipStatCard(
                label = "Shipped · C2S ${FormatUtils.pct(totalCutToShipPct, 1)}",
                value = "${FormatUtils.intComma(totalShipped)} (${FormatUtils.pct((totalShipped * 100.0) / totalOrdered, 1)})",
                icon = Icons.Filled.LocalShipping,
                accent = StatusSuccess,
                modifier = Modifier.weight(1f),
            )
        }

        if (excessCutCount > 0 || shortfallRiskCount > 0 || totalRejects > 0) {
            val parts = buildList {
                if (excessCutCount > 0) add("$excessCutCount order(s) >105% excess cut")
                if (shortfallRiskCount > 0) add("$shortfallRiskCount shortfall risk (Cut − Rej < PO)")
                if (totalRejects > 0) add("${FormatUtils.intComma(totalRejects)} total QC rejects")
            }
            ErpAlertBanner(
                title = if (shortfallRiskCount > 0 || excessCutCount > 0) "Cut-to-Ship & Reject Alert" else "QC Reject Impact",
                message = parts.joinToString(" · "),
                tone = if (shortfallRiskCount > 0) PillTone.DANGER else PillTone.WARNING,
            )
        }

        val entryPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "Log WIP Stage",
                subtitle = "Sewing output auto-syncs from Floor Entry; log manual stages here.",
                modifier = mod,
            ) {
                if (!canWrite) {
                    ErpAlertBanner(
                        title = "Read-Only Access (${state.currentRole.label})",
                        message = "Only Admin, Planner, or Supervisor can add WIP stage logs.",
                        tone = PillTone.INFO,
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Style / Order", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            state.orders.forEach { o ->
                                FilterChip(
                                    selected = selectedOrder?.id == o.id,
                                    onClick = { selectedOrderId = o.id },
                                    label = { Text("${o.styleId} (${o.poNo})") },
                                )
                            }
                        }

                        Text("Stage", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MANUAL_WIP_STAGES.forEach { st ->
                                FilterChip(
                                    selected = selectedStage == st,
                                    onClick = { selectedStage = st },
                                    label = { Text(st) },
                                )
                            }
                        }

                        // Date selector
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(
                                    onClick = { dateIso = ErpDate.addDays(dateIso, -1) },
                                    modifier = Modifier.testTag("wip_prev_day_btn"),
                                ) {
                                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "Previous day")
                                }
                                Text(
                                    "$dateIso (${ErpDate.weekdayShort(dateIso)})",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = InkPrimary,
                                )
                                IconButton(
                                    onClick = { dateIso = ErpDate.addDays(dateIso, 1) },
                                    modifier = Modifier.testTag("wip_next_day_btn"),
                                ) {
                                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "Next day")
                                }
                            }
                            OutlinedButton(onClick = { dateIso = ErpDate.today() }) {
                                Text("Today")
                            }
                        }

                        FloorStepper(
                            label = "Stage Quantity (pcs)",
                            value = qty,
                            onValueChange = { qty = it },
                            step = 10,
                            quickAdd = 100,
                            testTagPrefix = "wip_qty",
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OutlinedTextField(
                                value = colorText,
                                onValueChange = { colorText = it },
                                label = { Text("Colorway") },
                                singleLine = true,
                                modifier = Modifier.weight(0.9f),
                            )
                            OutlinedTextField(
                                value = remarks,
                                onValueChange = { remarks = it },
                                label = { Text("Remarks") },
                                singleLine = true,
                                modifier = Modifier.weight(1.3f),
                            )
                        }

                        if (wipValidation.upstreamLabel != null) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = SurfaceSubtle,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(
                                    text = "${wipValidation.upstreamLabel}: ${FormatUtils.intComma(wipValidation.upstreamTotal)} pcs · Logged $selectedStage: ${FormatUtils.intComma(wipValidation.currentStageTotal)} pcs · Max Allowed: ${FormatUtils.intComma(wipValidation.maxAllowedQty ?: 0)} pcs",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                                    color = if (!wipValidation.valid) StatusDanger else InkSecondary,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                )
                            }
                        }

                        if (!wipValidation.valid && wipValidation.error != null) {
                            ErpAlertBanner(
                                title = "WIP Sequence Blocked",
                                message = wipValidation.error,
                                tone = PillTone.DANGER,
                            )
                        }

                        if (selectedStage == "CUTTING" && selectedOrder != null && selectedSummary != null && selectedOrder.qty > 0 && wipValidation.valid) {
                            val projectedCut = selectedSummary.cutQty + qty.coerceAtLeast(0)
                            val projectedPct = (projectedCut * 100.0) / selectedOrder.qty.toDouble()
                            if (projectedPct > IeFormulaEngine.EXCESS_CUT_WARNING_PCT) {
                                ErpAlertBanner(
                                    title = "Excess Cut Warning (>105%)",
                                    message = "Total Cut will reach ${FormatUtils.intComma(projectedCut)} pcs (${FormatUtils.pct(projectedPct, 1)} of PO ${FormatUtils.intComma(selectedOrder.qty)}, +${FormatUtils.intComma(projectedCut - selectedOrder.qty)} pcs). Confirm fabric allowance before saving.",
                                    tone = PillTone.WARNING,
                                )
                            }
                        }

                        PrimaryActionButton(
                            text = if (state.isOnline) "Save $selectedStage Log (Queue Sync)" else "Save Offline to Room",
                            icon = Icons.Filled.Save,
                            enabled = selectedOrder != null && qty > 0 && wipValidation.valid,
                            onClick = {
                                val ord = selectedOrder ?: return@PrimaryActionButton
                                onSaveWip(ord, selectedStage, colorText, dateIso, qty, remarks)
                                remarks = ""
                            },
                            modifier = Modifier.fillMaxWidth().testTag("save_wip_log_btn"),
                        )
                    }
                }
            }
        }

        val pipelinePanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(
                title = "Order-Wise WIP Pipeline (${orderSummaries.size})",
                subtitle = "Live balance per stage across active factory POs",
                modifier = mod,
            ) {
                if (orderSummaries.isEmpty()) {
                    ErpEmptyState(Icons.Filled.Inventory2, "No orders yet", "Create an order or pull from Supabase to track WIP.")
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        orderSummaries.forEachIndexed { idx, (ord, wip) ->
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${ord.styleId} · ${ord.buyer}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                        Text("PO ${ord.poNo} · Order ${FormatUtils.intComma(ord.qty)} pcs · Ex ${ord.exFactoryIso}", style = MaterialTheme.typography.bodySmall, color = InkMuted)
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        if (wip.hasOverflow) {
                                            Icon(Icons.Filled.WarningAmber, contentDescription = "Stage overflow warning", tint = StatusDanger, modifier = Modifier.size(18.dp))
                                        }
                                        if (wip.isExcessCut) {
                                            StatusPill("Cut ${FormatUtils.pct(wip.cutPct, 0)}", PillTone.WARNING)
                                        }
                                        if (wip.effectiveShortfallRisk) {
                                            StatusPill("Short -${FormatUtils.intComma(wip.shortfallRiskQty)}", PillTone.DANGER)
                                        }
                                        StatusPill("WIP ${FormatUtils.intComma(wip.totalFloorWip)}", if (wip.hasOverflow) PillTone.DANGER else PillTone.INFO)
                                    }
                                }

                                // 6-stage chips
                                Row(
                                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    WipStagePill("Cut", wip.cutQty)
                                    WipStagePill("Input", wip.inputQty)
                                    WipStagePill("Sew (Auto)", wip.sewQty)
                                    WipStagePill("Finish", wip.finishQty)
                                    WipStagePill("Pack", wip.packQty)
                                    WipStagePill("Ship", wip.shipQty)
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        "Sew WIP ${wip.sewingWip} · Fin WIP ${wip.finishingWip} · Pack WIP ${wip.packingWip}${if (wip.rejectQty > 0) " · Rej ${wip.rejectQty}" else ""}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (wip.hasOverflow || wip.effectiveShortfallRisk) StatusDanger else InkSecondary,
                                    )
                                    Text(
                                        "C2S ${FormatUtils.pct(wip.cutToShipPct, 1)} · Ship ${FormatUtils.pct(wip.shipPct, 0)}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = StatusSuccess,
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                                LinearProgressIndicator(
                                    progress = { (wip.shipPct / 100.0).toFloat().coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(4.dp)),
                                    color = TealPrimary,
                                    trackColor = SurfaceSubtle,
                                )
                            }
                            if (idx < orderSummaries.lastIndex) HorizontalDivider(color = BorderLine)
                        }
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                entryPanel(Modifier.weight(1f))
                pipelinePanel(Modifier.weight(1.25f))
            }
        } else {
            pipelinePanel(Modifier)
            entryPanel(Modifier)
        }

        // Recent WIP logs list
        ErpPanel(title = "Recent WIP Logs (${state.wipLogs.size})", subtitle = "Synced automatically with web portal wip_stage_logs") {
            if (state.wipLogs.isEmpty()) {
                Text("No WIP stage logs recorded yet.", style = MaterialTheme.typography.bodySmall, color = InkMuted)
            } else {
                Column {
                    state.wipLogs.take(20).forEachIndexed { idx, log ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("${log.styleCode} · ${log.stage}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                    StatusPill(log.syncStatus, syncStatusTone(log.syncStatus))
                                }
                                Text(
                                    "${log.dateIso} · ${FormatUtils.intComma(log.qty)} pcs · Color: ${log.color}${log.remarks.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = InkMuted,
                                )
                            }
                            if (canDelete) {
                                IconButton(
                                    onClick = { onDeleteWip(log) },
                                    modifier = Modifier.testTag("delete_wip_${log.id.take(8)}"),
                                ) {
                                    Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete WIP log", tint = StatusWarning)
                                }
                            }
                        }
                        if (idx < state.wipLogs.take(20).lastIndex) HorizontalDivider(color = BorderLine)
                    }
                }
            }
        }

        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun WipStatCard(
    label: String,
    value: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    accent: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 1.dp,
        shadowElevation = 1.dp,
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(38.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(accent.copy(alpha = 0.14f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = label, tint = accent, modifier = Modifier.size(20.dp))
            }
            Column {
                Text(label, style = MaterialTheme.typography.labelSmall, color = InkMuted)
                Text(value, style = MaterialTheme.typography.titleSmall, color = InkPrimary, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun WipStagePill(label: String, qty: Int) {
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(SurfaceSubtle)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = InkMuted)
        Text(FormatUtils.intComma(qty), style = MaterialTheme.typography.labelLarge, color = InkPrimary, fontWeight = FontWeight.Bold)
    }
}
