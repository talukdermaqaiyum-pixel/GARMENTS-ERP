package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.OrderStyleEntity
import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.CsvExporter
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpEmptyState
import com.example.ui.components.ErpPanel
import com.example.ui.components.FormatUtils
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.PrimaryActionButton
import com.example.ui.components.StatusPill
import com.example.ui.components.orderStatusTone
import com.example.ui.theme.BorderLine
import com.example.ui.theme.CardSurface
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.MonoFormulaStyle
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerBorder
import com.example.ui.theme.SurfaceSubtle
import com.example.ui.theme.TealLight
import com.example.ui.theme.TealPrimary

@Composable
fun OrdersScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onCreateOrder: (
        buyer: String, styleId: String, poNo: String, item: String, commodity: String,
        qty: Int, exFactoryIso: String, gsm: Double, dia: Double, lossPct: Double, bodyAreaM2: Double,
    ) -> Unit,
    onDeleteOrder: (OrderStyleEntity) -> Unit = {},
) {
    val context = LocalContext.current
    var searchQuery by remember { mutableStateOf("") }
    var statusFilter by remember { mutableStateOf("ALL") }
    var showCreateDialog by remember { mutableStateOf(false) }
    var pendingDeleteOrder by remember { mutableStateOf<OrderStyleEntity?>(null) }

    val canWrite = RbacPolicy.canWriteOrders(state.currentRole)
    val filtered = remember(state.orders, searchQuery, statusFilter) {
        state.orders.filter { o ->
            val q = searchQuery.trim().lowercase()
            val matchText = q.isEmpty() || o.buyer.lowercase().contains(q) || o.styleId.lowercase().contains(q) || o.poNo.lowercase().contains(q)
            val matchStatus = statusFilter == "ALL" || o.status.equals(statusFilter, ignoreCase = true)
            matchText && matchStatus
        }
    }
    val orderRisks = remember(state.orders, state.plans, state.production, state.wipLogs, state.selectedDateIso, state.holidayDates) {
        state.orders.associate { o ->
            val ordPlans = state.plans.filter { it.orderStyleId == o.id }
            val allocatedQty = ordPlans.sumOf { it.qty }
            val maxProjectedEnd = ordPlans.maxOfOrNull { it.projectedEndIso }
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
                maxProjectedEndIso = maxProjectedEnd,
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

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Planning Core",
            title = "Orders & Style Master",
            subtitle = "Unique PO + Style constraint. Supports Woven and Knit (GSM, Dia, Loss%).",
            actions = {
                OutlinedButton(
                    onClick = {
                        val header = listOf("Buyer", "Style", "PO", "Commodity", "Tier", "Qty", "SMV", "Peak Eff%", "Ex-Factory", "Status", "Knit Kg")
                        val rows = state.orders.map { o ->
                            val smv = state.latestStandardForOrder(o.id)?.smv ?: 0.0
                            val tierEff = IeFormulaEngine.peakPlanEffByTier(o.complexity, smv)
                            val knitKg = if (o.commodity == "KNIT") IeFormulaEngine.knitFabricKg(o.bodyAreaM2, o.gsm, o.qty, o.lossPct) else 0.0
                            listOf(o.buyer, o.styleId, o.poNo, o.commodity, o.complexity, "${o.qty}", FormatUtils.num(smv), "${tierEff.toInt()}%", o.exFactoryIso, o.status, FormatUtils.num(knitKg, 1))
                        }
                        CsvExporter.shareCsv(context, "orders_styles.csv", listOf(header) + rows)
                    },
                    modifier = Modifier.heightIn(min = 48.dp),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("CSV")
                }
                if (canWrite) {
                    PrimaryActionButton(
                        text = "New Order",
                        icon = Icons.Filled.Add,
                        onClick = { showCreateDialog = true },
                        modifier = Modifier.testTag("new_order_btn"),
                    )
                }
            },
        )

        OutlinedTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            placeholder = { Text("Search buyer, style ID or PO number...") },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth().testTag("order_search_input"),
        )

        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            listOf("ALL", "Open", "In Planning", "Planned", "Running").forEach { s ->
                FilterChip(
                    selected = statusFilter == s,
                    onClick = { statusFilter = s },
                    label = { Text(if (s == "ALL") "All (${state.orders.size})" else s) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = TealLight,
                        selectedLabelColor = TealPrimary,
                    ),
                )
            }
        }

        if (redRiskOrders.isNotEmpty()) {
            val summaryText = redRiskOrders.take(4).joinToString(" · ") { (ord, r) ->
                "${ord.styleId} (${r.label})"
            }
            ErpAlertBanner(
                title = "${redRiskOrders.size} Ex-Factory Red Alert(s)",
                message = "$summaryText. Allocate sewing lines or add capacity before ex-factory.",
                tone = PillTone.DANGER,
            )
        }

        ErpPanel(
            title = "Order Register",
            subtitle = "${filtered.size} matching order records · PO + Style unique",
        ) {
            if (filtered.isEmpty()) {
                ErpEmptyState(
                    Icons.Filled.ReceiptLong,
                    "No orders found",
                    "Try clearing filters or add a new buyer PO.",
                )
            } else {
                val renderOrderCard: @Composable (OrderStyleEntity, Modifier) -> Unit = { o, cardModifier ->
                    val std = state.latestStandardForOrder(o.id)
                    val risk = orderRisks[o.id]
                    val requiredMin = IeFormulaEngine.requiredMinutes(o.qty, std?.smv ?: 0.0)
                    val knitKg = if (o.commodity == "KNIT") {
                        IeFormulaEngine.knitFabricKg(o.bodyAreaM2, o.gsm, o.qty, o.lossPct)
                    } else 0.0
                    val daysLeft = risk?.workingDaysLeft ?: ErpDate.workingDaysBetween(state.selectedDateIso, o.exFactoryIso, state.holidayDates)
                    val tierEff = IeFormulaEngine.peakPlanEffByTier(o.complexity, std?.smv)

                    Surface(
                        modifier = cardModifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp),
                        color = if (risk?.isRedAlert == true) StatusDangerBg.copy(alpha = 0.55f) else SurfaceSubtle.copy(alpha = 0.7f),
                        border = BorderStroke(
                            1.dp,
                            if (risk?.isRedAlert == true) StatusDangerBorder else BorderLine,
                        ),
                    ) {
                        Column(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 6.dp)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text(o.styleId, style = MaterialTheme.typography.titleMedium, color = InkPrimary)
                                        Text(o.poNo, style = MonoFormulaStyle, color = TealPrimary)
                                    }
                                    Spacer(Modifier.height(2.dp))
                                    Text("${o.buyer} · ${o.itemCategory}", style = MaterialTheme.typography.bodySmall, color = InkSecondary)
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    StatusPill(o.status, orderStatusTone(o.status))
                                    if (canWrite) {
                                        IconButton(
                                            onClick = { pendingDeleteOrder = o },
                                            modifier = Modifier.testTag("delete_order_${o.styleId}"),
                                        ) {
                                            Icon(
                                                Icons.Filled.DeleteOutline,
                                                contentDescription = "Delete order ${o.styleId}",
                                                tint = StatusDanger,
                                            )
                                        }
                                    }
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    "Qty: ${FormatUtils.intComma(o.qty)} pcs · ${FormatUtils.doubleComma(requiredMin)} min",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                                    color = InkMuted,
                                    modifier = Modifier.weight(1f).padding(end = 6.dp),
                                )
                                Text(
                                    "Ex: ${o.exFactoryIso} (${daysLeft}wd)",
                                    style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
                                    color = if (risk?.isRedAlert == true) StatusDanger else InkSecondary,
                                )
                            }
                            Spacer(Modifier.height(8.dp))
                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                StatusPill(o.commodity, if (o.commodity == "KNIT") PillTone.INFO else PillTone.NEUTRAL)
                                if (risk != null && risk.isRedAlert) {
                                    StatusPill(label = risk.label, tone = PillTone.DANGER)
                                }
                                StatusPill(
                                    label = "SMV ${FormatUtils.num(std?.smv ?: 0.0)}m · ${tierEff.toInt()}% · ${std?.status ?: "DRAFT"}",
                                    tone = orderStatusTone(std?.status ?: "DRAFT"),
                                )
                                if (o.commodity == "KNIT") {
                                    StatusPill(
                                        label = "Fabric ${FormatUtils.doubleComma(knitKg, 1)} kg (${o.gsm.toInt()} GSM)",
                                        tone = PillTone.INFO,
                                    )
                                }
                            }
                        }
                    }
                }

                if (isExpanded) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        filtered.chunked(2).forEach { pair ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                renderOrderCard(pair[0], Modifier.weight(1f))
                                if (pair.size > 1) {
                                    renderOrderCard(pair[1], Modifier.weight(1f))
                                } else {
                                    Box(modifier = Modifier.weight(1f))
                                }
                            }
                        }
                    }
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        filtered.forEach { o ->
                            renderOrderCard(o, Modifier)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }

    if (showCreateDialog) {
        CreateOrderDialog(
            onDismiss = { showCreateDialog = false },
            onSave = { b, st, po, item, comm, qty, ex, gsm, dia, loss, area ->
                onCreateOrder(b, st, po, item, comm, qty, ex, gsm, dia, loss, area)
                showCreateDialog = false
            },
        )
    }

    pendingDeleteOrder?.let { target ->
        val planCount = state.plans.count { it.orderStyleId == target.id }
        val prodCount = state.production.count { it.orderStyleId == target.id }
        val qcCount = state.qcInspections.count { it.orderStyleId == target.id }
        AlertDialog(
            onDismissRequest = { pendingDeleteOrder = null },
            title = { Text("Delete ${target.styleId}?") },
            text = {
                Text(
                    "Delete ${target.buyer} / ${target.styleId} (${target.poNo})? " +
                        "Linked IE standard, $planCount line plan(s), $prodCount production log(s), and $qcCount QC log(s) will also be removed.",
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDeleteOrder(target)
                        pendingDeleteOrder = null
                    },
                ) {
                    Text("Delete", color = StatusDanger, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteOrder = null }) {
                    Text("Cancel")
                }
            },
        )
    }
}

@Composable
private fun CreateOrderDialog(
    onDismiss: () -> Unit,
    onSave: (String, String, String, String, String, Int, String, Double, Double, Double, Double) -> Unit,
) {
    var buyer by remember { mutableStateOf("") }
    var styleId by remember { mutableStateOf("") }
    var poNo by remember { mutableStateOf("") }
    var item by remember { mutableStateOf("Woven Shirt") }
    var commodity by remember { mutableStateOf("WOVEN") }
    var qty by remember { mutableStateOf("10000") }
    var exFactory by remember { mutableStateOf(ErpDate.addDays(ErpDate.today(), 21)) }
    var gsm by remember { mutableStateOf("200") }
    var dia by remember { mutableStateOf("36") }
    var loss by remember { mutableStateOf("6") }
    var area by remember { mutableStateOf("0.85") }
    var err by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Create Order / Style", fontWeight = FontWeight.Bold) },
        text = {
            Column(
                modifier = Modifier
                    .imePadding()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (err != null) {
                    Text(err!!, color = StatusDanger, style = MaterialTheme.typography.bodySmall)
                }
                OutlinedTextField(buyer, { buyer = it }, label = { Text("Buyer *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(styleId, { styleId = it }, label = { Text("Style ID *") }, placeholder = { Text("ST-1050") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(poNo, { poNo = it }, label = { Text("PO No *") }, placeholder = { Text("PO-7793") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = commodity == "WOVEN", onClick = { commodity = "WOVEN" }, label = { Text("Woven") })
                    FilterChip(selected = commodity == "KNIT", onClick = { commodity = "KNIT" }, label = { Text("Knit") })
                }
                OutlinedTextField(item, { item = it }, label = { Text("Item Category") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(qty, { qty = it }, label = { Text("Order Qty *") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(exFactory, { exFactory = it }, label = { Text("Ex-Factory *") }, placeholder = { Text("YYYY-MM-DD") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                if (commodity == "KNIT") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(gsm, { gsm = it }, label = { Text("GSM") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(dia, { dia = it }, label = { Text("Dia (in)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(loss, { loss = it }, label = { Text("Loss %") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(area, { area = it }, label = { Text("Area (m²)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                    }
                    val previewKg = IeFormulaEngine.knitFabricKg(area.toDoubleOrNull() ?: 0.0, gsm.toDoubleOrNull() ?: 0.0, qty.toIntOrNull() ?: 0, loss.toDoubleOrNull() ?: 0.0)
                    Text("Est. Knit Fabric: ${FormatUtils.doubleComma(previewKg, 1)} kg (Dia excluded from weight)", style = MaterialTheme.typography.bodySmall, color = TealPrimary)
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val parsedQty = qty.toIntOrNull() ?: 0
                if (buyer.isBlank() || styleId.isBlank() || poNo.isBlank() || parsedQty <= 0) {
                    err = "Buyer, Style ID, PO No and Qty > 0 are required."
                } else {
                    onSave(
                        buyer, styleId, poNo, item, commodity, parsedQty, exFactory,
                        gsm.toDoubleOrNull() ?: 0.0, dia.toDoubleOrNull() ?: 0.0,
                        loss.toDoubleOrNull() ?: 0.0, area.toDoubleOrNull() ?: 0.85,
                    )
                }
            }) { Text("Save Order", fontWeight = FontWeight.Bold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
