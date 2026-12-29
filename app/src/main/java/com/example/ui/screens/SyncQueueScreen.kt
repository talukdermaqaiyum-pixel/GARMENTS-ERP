package com.example.ui.screens

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.HourlyProductionEntity
import com.example.data.SyncStatus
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
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.MonoFormulaStyle
import com.example.ui.theme.StatusDanger

/**
 * Offline Sync Queue & Conflict Resolution per TRD v1.1 Section 6.
 * Shows PENDING, SYNCED, FAILED, CONFLICT states with idempotent client_sync_id UUIDs.
 */
@Composable
fun SyncQueueScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onSyncNow: () -> Unit,
    onPullCloud: () -> Unit,
    onSimulateConflict: (HourlyProductionEntity) -> Unit,
    onResolveConflict: (HourlyProductionEntity, keepLocal: Boolean) -> Unit,
) {
    var statusFilter by remember { mutableStateOf("ALL") }
    var conflictTarget by remember { mutableStateOf<HourlyProductionEntity?>(null) }

    val prodRows = remember(state.production, statusFilter) {
        state.production
            .filter { it.hourSlot != "DAY-TOTAL" && (statusFilter == "ALL" || it.syncStatus == statusFilter) }
            .sortedByDescending { if (it.syncStatus == SyncStatus.CONFLICT) 3 else if (it.syncStatus == SyncStatus.PENDING) 2 else 1 }
    }
    val qcRows = remember(state.qcInspections, statusFilter) {
        state.qcInspections.filter { statusFilter == "ALL" || it.syncStatus == statusFilter }
    }
    val wipRows = remember(state.wipLogs, statusFilter) {
        state.wipLogs.filter { statusFilter == "ALL" || it.syncStatus == statusFilter }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = if (state.isSupabaseConnected) "Supabase Live · Bi-Directional Sync" else "Offline-First Sync Engine",
            title = "Sync Queue & Conflicts",
            subtitle = if (state.isSupabaseConnected) {
                "Connected to live Supabase PostgreSQL${state.lastSyncedAt?.let { " · Last sync $it" } ?: ""}."
            } else {
                "Local Room queue ready — add SUPABASE_URL & SUPABASE_ANON_KEY in Secrets for live sync."
            },
            actions = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (state.isSupabaseConnected) {
                        OutlinedButton(
                            onClick = onPullCloud,
                            enabled = state.isOnline && !state.isSyncing,
                            modifier = Modifier.testTag("pull_cloud_btn"),
                        ) {
                            Icon(Icons.Filled.CloudDownload, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Pull")
                        }
                    }
                    PrimaryActionButton(
                        text = if (state.isSyncing) "Syncing..." else "Sync Now",
                        icon = Icons.Filled.Sync,
                        enabled = state.isOnline && !state.isSyncing,
                        onClick = onSyncNow,
                        modifier = Modifier.testTag("sync_now_btn"),
                    )
                }
            },
        )

        ErpAlertBanner(
            title = when {
                !state.isOnline -> "Offline — Queued Locally (${state.pendingSyncCount} Pending)"
                state.isSupabaseConnected -> "Supabase Live Connected (${state.pendingSyncCount} Pending · ${state.conflictCount} Conflict)"
                else -> "Local Room Preview (${state.pendingSyncCount} Pending · ${state.conflictCount} Conflict)"
            },
            message = "Sign-out is automatically blocked while PENDING records remain unsynced so no floor data is lost.",
            tone = when {
                state.conflictCount > 0 -> PillTone.DANGER
                !state.isOnline || state.pendingSyncCount > 0 -> PillTone.WARNING
                else -> PillTone.SUCCESS
            },
        )

        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("ALL", SyncStatus.PENDING, SyncStatus.CONFLICT, SyncStatus.SYNCED, SyncStatus.FAILED).forEach { st ->
                FilterChip(
                    selected = statusFilter == st,
                    onClick = { statusFilter = st },
                    label = { Text(st) },
                )
            }
        }

        ErpPanel(title = "Hourly Production Queue (${prodRows.size})", subtitle = "Tap Resolve on conflicts or Test Conflict to preview merge UI") {
            if (prodRows.isEmpty()) {
                ErpEmptyState(Icons.Filled.CloudDone, "Queue is clear", "No production records match this filter.")
            } else {
                Column {
                    prodRows.take(15).forEachIndexed { idx, entry ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("Line ${entry.lineCode} · ${entry.styleCode} · ${entry.hourSlot}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                    StatusPill(entry.syncStatus, syncStatusTone(entry.syncStatus))
                                }
                                Text("Good ${entry.goodQty} pcs · NPT ${entry.nptMin}m · v${entry.version}", style = MaterialTheme.typography.bodySmall, color = InkSecondary)
                                Text("sync_id: ${entry.clientSyncId.take(18)}…", style = MonoFormulaStyle, color = InkMuted)
                            }
                            if (entry.syncStatus == SyncStatus.CONFLICT) {
                                OutlinedButton(onClick = { conflictTarget = entry }, modifier = Modifier.testTag("resolve_conflict_btn")) {
                                    Icon(Icons.Filled.WarningAmber, contentDescription = null, tint = StatusDanger, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Resolve", color = StatusDanger)
                                }
                            } else if (idx == 0 && entry.syncStatus == SyncStatus.SYNCED) {
                                OutlinedButton(onClick = { onSimulateConflict(entry) }) {
                                    Text("Test Conflict")
                                }
                            }
                        }
                        if (idx < prodRows.take(15).lastIndex) HorizontalDivider(color = BorderLine)
                    }
                }
            }
        }

        ErpPanel(title = "QC Inspection Queue (${qcRows.size})", subtitle = "Synchronized via upsert_offline_qc_inspection contract") {
            if (qcRows.isEmpty()) {
                ErpEmptyState(Icons.Filled.CloudDone, "No QC items", "No QC records match this filter.")
            } else {
                Column {
                    qcRows.forEachIndexed { idx, q ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Line ${q.lineCode} · ${q.styleCode} · ${q.hourSlot}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                Text("Chk ${q.checked} (P:${q.passQty} A:${q.alterQty} R:${q.rejectQty}) · v${q.version}", style = MaterialTheme.typography.bodySmall, color = InkSecondary)
                                Text("sync_id: ${q.clientSyncId.take(18)}…", style = MonoFormulaStyle, color = InkMuted)
                            }
                            StatusPill(q.syncStatus, syncStatusTone(q.syncStatus))
                        }
                        if (idx < qcRows.lastIndex) HorizontalDivider(color = BorderLine)
                    }
                }
            }
        }
        ErpPanel(title = "WIP Stage Queue (${wipRows.size})", subtitle = "Synchronized with web portal `wip_stage_logs` table") {
            if (wipRows.isEmpty()) {
                ErpEmptyState(Icons.Filled.CloudDone, "No WIP items", "No WIP stage logs match this filter.")
            } else {
                Column {
                    wipRows.take(12).forEachIndexed { idx, w ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("${w.styleCode} · ${w.stage} (${w.color})", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                Text("${w.dateIso} · ${w.qty} pcs", style = MaterialTheme.typography.bodySmall, color = InkSecondary)
                            }
                            StatusPill(w.syncStatus, syncStatusTone(w.syncStatus))
                        }
                        if (idx < wipRows.take(12).lastIndex) HorizontalDivider(color = BorderLine)
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }

    conflictTarget?.let { entry ->
        val serverQty = entry.serverSnapshot?.substringAfter("goodQty=")?.substringBefore("|") ?: "?"
        val serverNpt = entry.serverSnapshot?.substringAfter("nptMin=")?.substringBefore("|") ?: "?"
        AlertDialog(
            onDismissRequest = { conflictTarget = null },
            title = { Text("Resolve Sync Conflict", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Line ${entry.lineCode} · ${entry.styleCode} (${entry.hourSlot})", style = MaterialTheme.typography.titleSmall)
                    Text("Another user updated this slot on the server while your device was offline.", style = MaterialTheme.typography.bodySmall, color = InkMuted)
                    HorizontalDivider(color = BorderLine)
                    Text("Local (Device): Good = ${entry.goodQty} pcs, NPT = ${entry.nptMin} min", style = MaterialTheme.typography.labelLarge, color = InkPrimary)
                    Text("Server (Latest): Good = $serverQty pcs, NPT = $serverNpt min", style = MaterialTheme.typography.labelLarge, color = StatusDanger)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    onResolveConflict(entry, true)
                    conflictTarget = null
                }) { Text("Keep Local", fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = {
                    onResolveConflict(entry, false)
                    conflictTarget = null
                }) { Text("Accept Server", color = StatusDanger) }
            },
        )
    }
}
