package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.OrderStyleEntity
import com.example.data.RiskAnalysisItemEntity
import com.example.data.TaMilestoneEntity
import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpEmptyState
import com.example.ui.components.ErpPanel
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.PrimaryActionButton
import com.example.ui.components.StatusPill
import com.example.ui.components.syncStatusTone
import com.example.ui.theme.BorderLine
import com.example.ui.theme.CardSurface
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerBorder
import com.example.ui.theme.StatusDangerText
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusSuccessBorder
import com.example.ui.theme.StatusSuccessText
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningBorder
import com.example.ui.theme.StatusWarningText
import com.example.ui.theme.SurfaceSubtle

private data class GateSpec(
    val key: String,
    val label: String,
    val status: String,
)

/**
 * Offline-first Planning SOPs screen (Gap #6 parity with Web PlanningSopsPage.tsx):
 *  - Weekly Risk Analysis Matrix (`risk_analysis_items`) with 7 tappable readiness gates
 *  - T&A Calendar (`ta_milestones`) with order-wise CRUD and status cycling
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PlanningSopsScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onAddTa: (order: OrderStyleEntity, activity: String, deps: String, offsetDays: Int, dateIso: String, responsible: String) -> Unit,
    onCycleTaStatus: (TaMilestoneEntity) -> Unit,
    onDeleteTa: (TaMilestoneEntity) -> Unit,
    onCycleRiskGate: (RiskAnalysisItemEntity, String) -> Unit,
) {
    val canEdit = RbacPolicy.canWritePlanningSops(state.currentRole)
    var activeTab by remember { mutableStateOf("RISK") } // RISK | TA

    val totalRiskGates = remember(state.riskAnalysisItems) {
        state.riskAnalysisItems.sumOf { item ->
            IeFormulaEngine.countRiskGates(
                listOf(
                    item.patternStatus, item.sampleStatus, item.fabricsStatus,
                    item.accessoriesStatus, item.machinesFoldersStatus, item.specialOpsStatus, item.embPrintStatus,
                ),
            )
        }
    }
    val totalWatchGates = remember(state.riskAnalysisItems) {
        state.riskAnalysisItems.sumOf { item ->
            IeFormulaEngine.countWatchGates(
                listOf(
                    item.patternStatus, item.sampleStatus, item.fabricsStatus,
                    item.accessoriesStatus, item.machinesFoldersStatus, item.specialOpsStatus, item.embPrintStatus,
                ),
            )
        }
    }
    val delayedTaCount = remember(state.taMilestones) {
        state.taMilestones.count { it.status.equals("DELAYED", ignoreCase = true) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Factory Planning SOPs",
            title = "Risk Analysis & T&A Calendar",
            subtitle = "Offline-ready Weekly Risk Meeting (Running / Next 1 / Next 2) & Time & Action follow-up.",
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = activeTab == "RISK",
                onClick = { activeTab = "RISK" },
                label = { Text("Weekly Risk (${state.riskAnalysisItems.size})") },
                leadingIcon = {
                    Icon(Icons.Filled.Shield, contentDescription = null, modifier = Modifier.size(16.dp))
                },
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .testTag("sops_tab_risk"),
            )
            FilterChip(
                selected = activeTab == "TA",
                onClick = { activeTab = "TA" },
                label = { Text("T&A Calendar (${state.taMilestones.size})") },
                leadingIcon = {
                    Icon(Icons.Filled.CalendarMonth, contentDescription = null, modifier = Modifier.size(16.dp))
                },
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .testTag("sops_tab_ta"),
            )
        }

        if (activeTab == "RISK") {
            if (totalRiskGates > 0 || totalWatchGates > 0) {
                ErpAlertBanner(
                    title = if (totalRiskGates > 0) "$totalRiskGates RISK gate(s) open" else "$totalWatchGates WATCH gate(s) open",
                    message = if (canEdit) {
                        "Tap any readiness badge below to cycle: PENDING → OK → WATCH → RISK. Changes queue offline and sync automatically."
                    } else {
                        "Read-only view for ${state.currentRole.label}. Only Admin/Planner can update readiness gates."
                    },
                    tone = if (totalRiskGates > 0) PillTone.DANGER else PillTone.WARNING,
                )
            } else {
                ErpAlertBanner(
                    title = "Readiness Gates Clear",
                    message = if (canEdit) {
                        "Tap any gate badge to cycle PENDING → OK → WATCH → RISK."
                    } else {
                        "No open RISK or WATCH gates across tracked lines."
                    },
                    tone = PillTone.SUCCESS,
                )
            }

            if (state.riskAnalysisItems.isEmpty()) {
                ErpPanel(title = "Weekly Risk Analysis") {
                    ErpEmptyState(
                        icon = Icons.Filled.Shield,
                        title = "No risk analysis rows",
                        description = "Pull from cloud or seed workspace to view Running / Next 1 / Next 2 readiness.",
                    )
                }
            } else {
                state.riskAnalysisItems.forEach { item ->
                    val gates = listOf(
                        GateSpec("pattern", "Pattern", item.patternStatus),
                        GateSpec("sample", "Sample", item.sampleStatus),
                        GateSpec("fabrics", "Fabrics", item.fabricsStatus),
                        GateSpec("accessories", "Access.", item.accessoriesStatus),
                        GateSpec("machines", "M/C Fldr", item.machinesFoldersStatus),
                        GateSpec("specialOps", "Sp. Ops", item.specialOpsStatus),
                        GateSpec("embPrint", "Emb/Prt", item.embPrintStatus),
                    )
                    val rowRiskCount = IeFormulaEngine.countRiskGates(gates.map { it.status })
                    val slotTone = when (item.slotType) {
                        "RUNNING" -> PillTone.SUCCESS
                        "NEXT_1" -> PillTone.INFO
                        else -> PillTone.NEUTRAL
                    }
                    ErpPanel(
                        title = "Line ${item.lineCode} · ${item.styleCode.ifBlank { "Unassigned" }}",
                        subtitle = buildString {
                            append("BPCD: ${item.bpcdIso ?: "—"} · PCD: ${item.pcdIso ?: "—"}")
                            append(" | Sew: ${item.sewStartIso ?: "—"} → ${item.sewCompleteIso ?: "—"}")
                            if (!item.shipDateIso.isNullOrBlank()) append(" | Ship: ${item.shipDateIso}")
                        },
                        headerAction = {
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                if (rowRiskCount > 0) {
                                    StatusPill("$rowRiskCount RISK", PillTone.DANGER)
                                }
                                StatusPill(item.slotType.replace("_", " "), slotTone)
                                StatusPill(item.syncStatus, syncStatusTone(item.syncStatus))
                            }
                        },
                    ) {
                        FlowRow(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            gates.forEach { gate ->
                                RiskGateChip(
                                    label = gate.label,
                                    status = gate.status,
                                    enabled = canEdit,
                                    onClick = { onCycleRiskGate(item, gate.key) },
                                    modifier = Modifier.testTag("risk_gate_${item.lineCode}_${item.slotType}_${gate.key}"),
                                )
                            }
                        }
                        if (item.remarks.isNotBlank()) {
                            Spacer(Modifier.height(10.dp))
                            Text(
                                text = "Remarks: ${item.remarks}",
                                style = MaterialTheme.typography.bodySmall,
                                color = InkSecondary,
                            )
                        }
                    }
                }
            }
        } else {
            TaCalendarSection(
                state = state,
                canEdit = canEdit,
                delayedTaCount = delayedTaCount,
                isExpanded = isExpanded,
                onAddTa = onAddTa,
                onCycleTaStatus = onCycleTaStatus,
                onDeleteTa = onDeleteTa,
            )
        }
    }
}

@Composable
private fun RiskGateChip(
    label: String,
    status: String,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val norm = status.trim().uppercase()
    val (bg, border, fg) = when (norm) {
        "OK" -> Triple(StatusSuccessBg, StatusSuccessBorder, StatusSuccessText)
        "WATCH" -> Triple(StatusWarningBg, StatusWarningBorder, StatusWarningText)
        "RISK" -> Triple(StatusDangerBg, StatusDangerBorder, StatusDangerText)
        else -> Triple(SurfaceSubtle, BorderLine, InkSecondary)
    }
    Surface(
        modifier = modifier
            .heightIn(min = 48.dp)
            .widthIn(min = 96.dp)
            .clip(RoundedCornerShape(10.dp))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick),
        shape = RoundedCornerShape(10.dp),
        color = bg,
        border = BorderStroke(1.dp, border),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = InkMuted,
                maxLines = 1,
            )
            Text(
                text = norm,
                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
                color = fg,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun TaCalendarSection(
    state: ErpUiState,
    canEdit: Boolean,
    delayedTaCount: Int,
    isExpanded: Boolean,
    onAddTa: (order: OrderStyleEntity, activity: String, deps: String, offsetDays: Int, dateIso: String, responsible: String) -> Unit,
    onCycleTaStatus: (TaMilestoneEntity) -> Unit,
    onDeleteTa: (TaMilestoneEntity) -> Unit,
) {
    var selectedOrderId by remember(state.orders) { mutableStateOf(state.orders.firstOrNull()?.id.orEmpty()) }
    val selectedOrder = state.orders.firstOrNull { it.id == selectedOrderId } ?: state.orders.firstOrNull()

    var activity by remember { mutableStateOf("") }
    var deps by remember { mutableStateOf("") }
    var offsetText by remember { mutableStateOf("-10") }
    var dateIso by remember { mutableStateOf(ErpDate.today()) }
    var responsible by remember { mutableStateOf("Merchandising") }

    val milestones = remember(state.taMilestones, selectedOrder?.id) {
        val targetId = selectedOrder?.id
        if (targetId == null) emptyList()
        else state.taMilestones.filter { it.orderStyleId == targetId }.sortedBy { it.seq }
    }

    if (delayedTaCount > 0) {
        ErpAlertBanner(
            title = "$delayedTaCount delayed T&A milestone(s)",
            message = "Tap any milestone status pill to cycle: PENDING → IN_PROGRESS → DONE → DELAYED.",
            tone = PillTone.DANGER,
        )
    }

    // Order selector
    ErpPanel(title = "Select Style / Order") {
        if (state.orders.isEmpty()) {
            Text("No orders available.", style = MaterialTheme.typography.bodySmall, color = InkMuted)
        } else {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                state.orders.forEach { ord ->
                    val count = state.taMilestones.count { it.orderStyleId == ord.id }
                    FilterChip(
                        selected = ord.id == selectedOrder?.id,
                        onClick = { selectedOrderId = ord.id },
                        label = { Text("${ord.styleId} ($count)") },
                        modifier = Modifier.heightIn(min = 48.dp),
                    )
                }
            }
            if (selectedOrder != null) {
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "${selectedOrder.buyer} · PO ${selectedOrder.poNo} · Ex-Factory ${selectedOrder.exFactoryIso}",
                    style = MaterialTheme.typography.bodySmall,
                    color = InkMuted,
                )
            }
        }
    }

    if (canEdit && selectedOrder != null) {
        ErpPanel(
            title = "Add T&A Milestone",
            subtitle = "Saves offline immediately (PENDING sync).",
        ) {
            OutlinedTextField(
                value = activity,
                onValueChange = { activity = it },
                label = { Text("Activity *") },
                placeholder = { Text("e.g., PP Sample Buyer Approval") },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("ta_activity_input"),
            )
            Spacer(Modifier.height(8.dp))
            if (isExpanded) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = deps,
                        onValueChange = { deps = it },
                        label = { Text("Dependencies") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = responsible,
                        onValueChange = { responsible = it },
                        label = { Text("Responsible") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }
            } else {
                OutlinedTextField(
                    value = deps,
                    onValueChange = { deps = it },
                    label = { Text("Dependencies") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = responsible,
                    onValueChange = { responsible = it },
                    label = { Text("Responsible") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Spacer(Modifier.height(8.dp))
            if (isExpanded) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedTextField(
                        value = offsetText,
                        onValueChange = { offsetText = it },
                        label = { Text("Offset Days") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = dateIso,
                        onValueChange = { dateIso = it },
                        label = { Text("Target Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.weight(1.4f),
                    )
                    IconButton(
                        onClick = { dateIso = ErpDate.addDays(dateIso, -1) },
                        modifier = Modifier.testTag("ta_date_prev"),
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                            contentDescription = "Previous day",
                            tint = InkSecondary,
                        )
                    }
                    IconButton(
                        onClick = { dateIso = ErpDate.addDays(dateIso, 1) },
                        modifier = Modifier.testTag("ta_date_next"),
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.KeyboardArrowRight,
                            contentDescription = "Next day",
                            tint = InkSecondary,
                        )
                    }
                }
            } else {
                OutlinedTextField(
                    value = offsetText,
                    onValueChange = { offsetText = it },
                    label = { Text("Offset Days") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(
                        onClick = { dateIso = ErpDate.addDays(dateIso, -1) },
                        modifier = Modifier.testTag("ta_date_prev"),
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                            contentDescription = "Previous day",
                            tint = InkSecondary,
                        )
                    }
                    OutlinedTextField(
                        value = dateIso,
                        onValueChange = { dateIso = it },
                        label = { Text("Target Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(
                        onClick = { dateIso = ErpDate.addDays(dateIso, 1) },
                        modifier = Modifier.testTag("ta_date_next"),
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.KeyboardArrowRight,
                            contentDescription = "Next day",
                            tint = InkSecondary,
                        )
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            PrimaryActionButton(
                text = "Add Milestone",
                icon = Icons.Filled.Add,
                enabled = activity.isNotBlank(),
                onClick = {
                    onAddTa(
                        selectedOrder,
                        activity,
                        deps,
                        offsetText.toIntOrNull() ?: 0,
                        dateIso,
                        responsible,
                    )
                    activity = ""
                    deps = ""
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("ta_add_button"),
            )
        }
    }

    ErpPanel(
        title = "T&A Milestones · ${selectedOrder?.styleId ?: "—"}",
        subtitle = "${milestones.count { it.status == "DONE" }} of ${milestones.size} done",
    ) {
        if (milestones.isEmpty()) {
            ErpEmptyState(
                icon = Icons.Filled.CalendarMonth,
                title = "No milestones yet",
                description = "Add Time & Action checkpoints for this style to track readiness.",
            )
        } else {
            milestones.forEachIndexed { idx, ms ->
                if (idx > 0) {
                    HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp), color = BorderLine)
                }
                val tone = when (ms.status.uppercase()) {
                    "DONE" -> PillTone.SUCCESS
                    "IN_PROGRESS" -> PillTone.INFO
                    "DELAYED" -> PillTone.DANGER
                    else -> PillTone.NEUTRAL
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                        Text(
                            text = "#${ms.seq} · ${ms.activity}",
                            style = MaterialTheme.typography.titleSmall,
                            color = InkPrimary,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = "Date: ${ms.calendarDateIso}${ms.revisedDateIso?.let { " → Rev $it" }.orEmpty()} · Offset: ${ms.offsetDays}d",
                            style = MaterialTheme.typography.bodySmall,
                            color = InkMuted,
                        )
                        Text(
                            text = "Dep: ${ms.dependencies.ifBlank { "—" }} · Owner: ${ms.responsible.ifBlank { "—" }}",
                            style = MaterialTheme.typography.bodySmall,
                            color = InkSecondary,
                        )
                        if (ms.remarks.isNotBlank()) {
                            Text(
                                text = ms.remarks,
                                style = MaterialTheme.typography.bodySmall,
                                color = InkMuted,
                            )
                        }
                        Spacer(Modifier.height(4.dp))
                        StatusPill(ms.syncStatus, syncStatusTone(ms.syncStatus))
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Box(
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable(enabled = canEdit, role = Role.Button) { onCycleTaStatus(ms) }
                                .testTag("ta_status_${ms.id}"),
                            contentAlignment = Alignment.Center,
                        ) {
                            StatusPill(ms.status.replace("_", " "), tone)
                        }
                        if (canEdit) {
                            IconButton(
                                onClick = { onDeleteTa(ms) },
                                modifier = Modifier.testTag("ta_delete_${ms.id}"),
                            ) {
                                Icon(
                                    Icons.Filled.DeleteOutline,
                                    contentDescription = "Delete milestone ${ms.activity}",
                                    tint = StatusDanger,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
