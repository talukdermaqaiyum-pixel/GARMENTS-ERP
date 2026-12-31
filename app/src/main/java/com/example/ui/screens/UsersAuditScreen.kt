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
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.UserProfileEntity
import com.example.domain.ErpDate
import com.example.domain.RbacPolicy
import com.example.domain.UserRole
import com.example.ui.ErpUiState
import com.example.ui.components.CsvExporter
import com.example.ui.components.ErpPanel
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.StatusPill
import com.example.ui.theme.BorderLine
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.MonoFormulaStyle
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.TealPrimary

@Composable
fun UsersAuditScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onUpdateUser: (UserProfileEntity, roleCode: String, active: Boolean, linesCsv: String) -> Unit,
) {
    val context = LocalContext.current
    var editingUser by remember { mutableStateOf<UserProfileEntity?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Security & Governance",
            title = "Users, RBAC & Audit Log",
            subtitle = "Admin-only approval & role assignment. Audit log is strictly append-only (no update/delete).",
            actions = {
                OutlinedButton(onClick = {
                    val header = listOf("Time", "Table", "Action", "Changed By", "Old Value", "New Value")
                    val rows = state.auditLogs.map {
                        listOf(it.occurredAt, it.tableName, it.action, it.changedBy, it.oldValue ?: "", it.newValue ?: "")
                    }
                    CsvExporter.shareCsv(context, "audit_log.csv", listOf(header) + rows)
                }) {
                    Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Export Audit")
                }
            },
        )

        // Users List
        val callerIsOwner = RbacPolicy.isSuperAdmin(state.currentRole)
        val visibleProfiles = if (callerIsOwner) state.profiles else state.profiles.filter { !it.roleCode.equals("super_admin", true) }
        ErpPanel(title = "User Profiles (${visibleProfiles.size})", subtitle = if (callerIsOwner) "Owner mode: manage Admins, staff roles & sewing lines" else "Factory Admin mode: manage staff roles (Admin & Owner protected)") {
            Column {
                visibleProfiles.forEachIndexed { idx, u ->
                    val targetRole = UserRole.fromCode(u.roleCode)
                    val isProtected = !callerIsOwner && RbacPolicy.isAdmin(targetRole)
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(u.fullName, style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                StatusPill(if (u.active) "Active" else "Pending", if (u.active) PillTone.SUCCESS else PillTone.WARNING)
                                if (targetRole == UserRole.SUPER_ADMIN) {
                                    StatusPill("Owner", PillTone.INFO)
                                }
                            }
                            Text("${u.email} · ${u.authProvider}", style = MaterialTheme.typography.bodySmall, color = InkMuted)
                            Text(
                                "Role: ${targetRole.label}${if (u.assignedLineCodesCsv.isNotBlank()) " · Lines: ${u.assignedLineCodesCsv}" else ""}",
                                style = MaterialTheme.typography.labelMedium,
                                color = InkSecondary,
                            )
                        }
                        if (!isProtected) {
                            IconButton(onClick = { editingUser = u }) {
                                Icon(Icons.Filled.Edit, contentDescription = "Edit ${u.fullName}", tint = TealPrimary)
                            }
                        } else {
                            Text("Protected", style = MaterialTheme.typography.labelSmall, color = InkMuted)
                        }
                    }
                    if (idx < visibleProfiles.lastIndex) HorizontalDivider(color = BorderLine)
                }
            }
        }

        // TRD v1.1 RBAC Matrix
        ErpPanel(title = "RBAC Permission Matrix (TRD v1.1)", subtitle = "Enforced in application layer & target Supabase PostgreSQL RLS") {
            Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                Column {
                    Row(modifier = Modifier.padding(bottom = 6.dp)) {
                        listOf("ROLE" to 96.dp, "MASTERS" to 72.dp, "ORDERS" to 72.dp, "OB/SMV" to 72.dp, "PROD" to 72.dp, "QC" to 72.dp, "AUDIT" to 64.dp).forEach { (h, w) ->
                            Text(h, style = MaterialTheme.typography.labelSmall, color = InkMuted, modifier = Modifier.width(w))
                        }
                    }
                    listOf(
                        listOf("super_admin", "W+L", "W", "W+A", "W", "W", "R"),
                        listOf("admin", "W", "W", "W+A", "W", "W", "R"),
                        listOf("planner", "R", "W", "R", "R", "R", "—"),
                        listOf("ie", "R", "R", "W+A", "R", "R", "—"),
                        listOf("supervisor", "R", "R own", "R own", "W own", "R own", "—"),
                        listOf("qc", "R", "R own", "R own", "R own", "W own", "—"),
                        listOf("viewer", "R", "R", "R", "R", "R", "—"),
                    ).forEach { row ->
                        HorizontalDivider(color = BorderLine)
                        Row(modifier = Modifier.padding(vertical = 8.dp)) {
                            val widths = listOf(96.dp, 72.dp, 72.dp, 72.dp, 72.dp, 72.dp, 64.dp)
                            row.forEachIndexed { i, cell ->
                                Text(
                                    cell,
                                    style = if (i == 0) MaterialTheme.typography.labelLarge else MaterialTheme.typography.bodySmall,
                                    color = if (cell.startsWith("W")) StatusSuccess else InkSecondary,
                                    modifier = Modifier.width(widths[i]),
                                )
                            }
                        }
                    }
                }
            }
        }

        // Append-only Immutable Audit Log
        ErpPanel(title = "Immutable Audit Log (${state.auditLogs.size})", subtitle = "Tracks who changed what and when with old_value → new_value") {
            Column {
                state.auditLogs.take(25).forEachIndexed { idx, log ->
                    Column(modifier = Modifier.fillMaxWidth().padding(vertical = 7.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                StatusPill(log.action, if (log.action.contains("CONFLICT") || log.action.contains("DELETE")) PillTone.DANGER else PillTone.INFO)
                                Text(log.tableName, style = MonoFormulaStyle, color = TealPrimary)
                            }
                            Text(ErpDate.timeShort(log.occurredAt), style = MonoFormulaStyle, color = InkMuted)
                        }
                        Spacer(Modifier.height(3.dp))
                        Text("By ${log.changedBy}: ${log.oldValue?.let { "$it → " } ?: ""}${log.newValue ?: "(removed)"}", style = MaterialTheme.typography.bodySmall, color = InkSecondary)
                    }
                    if (idx < state.auditLogs.take(25).lastIndex) HorizontalDivider(color = BorderLine)
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }

    editingUser?.let { u ->
        var roleCode by remember(u.userId) { mutableStateOf(u.roleCode) }
        var active by remember(u.userId) { mutableStateOf(u.active) }
        var linesCsv by remember(u.userId) { mutableStateOf(u.assignedLineCodesCsv) }

        AlertDialog(
            onDismissRequest = { editingUser = null },
            title = { Text("Manage ${u.fullName}", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(u.email, style = MaterialTheme.typography.bodySmall, color = InkMuted)
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Account Active (Approved)", style = MaterialTheme.typography.labelLarge)
                        Switch(checked = active, onCheckedChange = { active = it })
                    }
                    Text("Assigned Role", style = MaterialTheme.typography.labelMedium, color = InkSecondary)
                    val selectableRoles = if (RbacPolicy.isSuperAdmin(state.currentRole)) {
                        UserRole.entries
                    } else {
                        UserRole.entries.filter { !RbacPolicy.isAdmin(it) }
                    }
                    Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        selectableRoles.forEach { r ->
                            FilterChip(selected = roleCode == r.code, onClick = { roleCode = r.code }, label = { Text(r.code) })
                        }
                    }
                    OutlinedTextField(
                        linesCsv,
                        { linesCsv = it },
                        label = { Text("Assigned Lines (e.g. A,B)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    onUpdateUser(u, roleCode, active, linesCsv)
                    editingUser = null
                }) { Text("Save", fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { editingUser = null }) { Text("Cancel") } },
        )
    }
}
