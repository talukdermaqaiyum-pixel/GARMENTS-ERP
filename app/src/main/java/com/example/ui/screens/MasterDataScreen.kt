package com.example.ui.screens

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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material3.AlertDialog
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.DefectTypeEntity
import com.example.data.HolidayEntity
import com.example.data.NptReasonEntity
import com.example.data.SewingLineEntity
import com.example.domain.RbacPolicy
import com.example.ui.ErpUiState
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.ErpPanel
import com.example.ui.components.PageHeader
import com.example.ui.components.PillTone
import com.example.ui.components.StatusPill
import com.example.ui.theme.BorderLine
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.StatusDanger

@Composable
fun MasterDataScreen(
    state: ErpUiState,
    isExpanded: Boolean,
    onAddLine: (code: String, floorId: String, machines: Int, ops: Int, helpers: Int) -> Unit,
    onDeleteLine: (SewingLineEntity) -> Unit,
    onAddShift: (name: String, start: String, end: String, breakMin: Int, netHours: Double, crossesMidnight: Boolean) -> Unit,
    onAddHoliday: (dateIso: String, name: String) -> Unit,
    onDeleteHoliday: (HolidayEntity) -> Unit,
    onAddDefect: (String) -> Unit,
    onToggleDefect: (DefectTypeEntity) -> Unit,
    onAddNptReason: (String) -> Unit,
    onToggleNptReason: (NptReasonEntity) -> Unit,
) {
    val isAdmin = RbacPolicy.canWriteMasters(state.currentRole)
    var showAddLine by remember { mutableStateOf(false) }
    var showAddShift by remember { mutableStateOf(false) }
    var showAddHoliday by remember { mutableStateOf(false) }
    var newDefectName by remember { mutableStateOf("") }
    var newNptName by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = if (isExpanded) 24.dp else 14.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        PageHeader(
            eyebrow = "Configuration",
            title = "Master Data Management",
            subtitle = "Lines, shifts (with break & OT warning), Friday-off holiday calendar, defect & NPT masters.",
        )

        if (!isAdmin) {
            ErpAlertBanner(
                title = "Read-Only Master Configuration",
                message = "Only Admin / DGM can add, modify, or deactivate master records.",
                tone = PillTone.INFO,
            )
        }

        // Sewing Lines
        ErpPanel(
            title = "Sewing Lines (${state.lines.size})",
            subtitle = "Scalable line master · Direct manpower = standard operators + helpers",
            headerAction = {
                if (isAdmin) OutlinedButton(onClick = { showAddLine = true }) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Line")
                }
            },
        ) {
            Column {
                state.lines.forEachIndexed { idx, line ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Line ${line.code} · ${line.floorName}", style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                            Text(
                                "${line.machines} machines · ${line.stdOperators} op + ${line.stdHelpers} hlp = ${line.totalManpower} M",
                                style = MaterialTheme.typography.bodySmall,
                                color = InkMuted,
                            )
                        }
                        StatusPill(if (line.active) "Active" else "Inactive", if (line.active) PillTone.SUCCESS else PillTone.NEUTRAL)
                        if (isAdmin && state.lines.size > 1) {
                            IconButton(onClick = { onDeleteLine(line) }) {
                                Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete line ${line.code}", tint = StatusDanger)
                            }
                        }
                    }
                    if (idx < state.lines.lastIndex) HorizontalDivider(color = BorderLine)
                }
            }
        }

        // Shifts
        ErpPanel(
            title = "Shifts & Working Hours",
            subtitle = "Base 8h (60m break) + configurable 2h OT = 10h/day",
            headerAction = {
                if (isAdmin) OutlinedButton(onClick = { showAddShift = true }) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Shift")
                }
            },
        ) {
            Column {
                state.shifts.forEachIndexed { idx, s ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(s.name, style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                                if (s.netHours > 10.0) StatusPill("OT Warning", PillTone.WARNING)
                            }
                            Text(
                                "${s.startTime}–${s.endTime} · Break ${s.breakMin}m · Net ${s.netHours}h${if (s.crossesMidnight) " · Overnight" else ""}",
                                style = MaterialTheme.typography.bodySmall,
                                color = InkMuted,
                            )
                        }
                        StatusPill(if (s.active) "Active" else "Configured", if (s.active) PillTone.SUCCESS else PillTone.WARNING)
                    }
                    if (idx < state.shifts.lastIndex) HorizontalDivider(color = BorderLine)
                }
            }
        }

        // Holidays
        ErpPanel(
            title = "Holiday Calendar",
            subtitle = "Every Friday is automatically treated as weekly holiday OFF",
            headerAction = {
                if (isAdmin) OutlinedButton(onClick = { showAddHoliday = true }) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Holiday")
                }
            },
        ) {
            Column {
                state.holidays.forEachIndexed { idx, h ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 7.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column {
                            Text(h.name, style = MaterialTheme.typography.titleSmall, color = InkPrimary)
                            Text(h.dateIso, style = MaterialTheme.typography.bodySmall, color = InkMuted)
                        }
                        if (isAdmin) {
                            IconButton(onClick = { onDeleteHoliday(h) }) {
                                Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete holiday", tint = StatusDanger)
                            }
                        }
                    }
                    if (idx < state.holidays.lastIndex) HorizontalDivider(color = BorderLine)
                }
            }
        }

        // Defect & NPT Reason Masters
        val defectPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(title = "Defect Type Master", subtitle = "Used in QC inspection chips & Pareto", modifier = mod) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (isAdmin) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(newDefectName, { newDefectName = it }, label = { Text("New defect type") }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedButton(onClick = { onAddDefect(newDefectName); newDefectName = "" }) { Text("Add") }
                        }
                    }
                    state.defectTypes.forEach { d ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(d.name, style = MaterialTheme.typography.bodyMedium, color = InkPrimary)
                            Switch(checked = d.active, enabled = isAdmin, onCheckedChange = { onToggleDefect(d) })
                        }
                    }
                }
            }
        }

        val nptPanel: @Composable (Modifier) -> Unit = { mod ->
            ErpPanel(title = "NPT Reason Master", subtitle = "Used in floor hourly stoppage logging", modifier = mod) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (isAdmin) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(newNptName, { newNptName = it }, label = { Text("New NPT reason") }, singleLine = true, modifier = Modifier.weight(1f))
                            OutlinedButton(onClick = { onAddNptReason(newNptName); newNptName = "" }) { Text("Add") }
                        }
                    }
                    state.nptReasons.forEach { r ->
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(r.name, style = MaterialTheme.typography.bodyMedium, color = InkPrimary)
                            Switch(checked = r.active, enabled = isAdmin, onCheckedChange = { onToggleNptReason(r) })
                        }
                    }
                }
            }
        }

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                defectPanel(Modifier.weight(1f))
                nptPanel(Modifier.weight(1f))
            }
        } else {
            defectPanel(Modifier)
            nptPanel(Modifier)
        }
        Spacer(Modifier.height(12.dp))
    }

    if (showAddLine) {
        var code by remember { mutableStateOf("E") }
        var machines by remember { mutableStateOf("40") }
        var ops by remember { mutableStateOf("32") }
        var hlps by remember { mutableStateOf("6") }
        AlertDialog(
            onDismissRequest = { showAddLine = false },
            title = { Text("Add Sewing Line") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(code, { code = it }, label = { Text("Line Code") }, singleLine = true)
                    OutlinedTextField(machines, { machines = it }, label = { Text("Machines") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(ops, { ops = it }, label = { Text("Std Operators") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                        OutlinedTextField(hlps, { hlps = it }, label = { Text("Std Helpers") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    onAddLine(code, state.floors.firstOrNull()?.id ?: "floor-1f", machines.toIntOrNull() ?: 40, ops.toIntOrNull() ?: 32, hlps.toIntOrNull() ?: 6)
                    showAddLine = false
                }) { Text("Save", fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { showAddLine = false }) { Text("Cancel") } },
        )
    }

    if (showAddShift) {
        var name by remember { mutableStateOf("Special Shift") }
        var start by remember { mutableStateOf("08:00") }
        var end by remember { mutableStateOf("20:00") }
        var brk by remember { mutableStateOf("60") }
        var netH by remember { mutableStateOf("11.0") }
        AlertDialog(
            onDismissRequest = { showAddShift = false },
            title = { Text("Add Shift") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("Shift Name") }, singleLine = true)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(start, { start = it }, label = { Text("Start") }, modifier = Modifier.weight(1f))
                        OutlinedTextField(end, { end = it }, label = { Text("End") }, modifier = Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(brk, { brk = it }, label = { Text("Break (min)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                        OutlinedTextField(netH, { netH = it }, label = { Text("Net Hours") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    onAddShift(name, start, end, brk.toIntOrNull() ?: 60, netH.toDoubleOrNull() ?: 8.0, false)
                    showAddShift = false
                }) { Text("Save", fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { showAddShift = false }) { Text("Cancel") } },
        )
    }

    if (showAddHoliday) {
        var date by remember { mutableStateOf(state.selectedDateIso) }
        var name by remember { mutableStateOf("Plant Holiday") }
        AlertDialog(
            onDismissRequest = { showAddHoliday = false },
            title = { Text("Add Holiday") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(date, { date = it }, label = { Text("Date (YYYY-MM-DD)") }, singleLine = true)
                    OutlinedTextField(name, { name = it }, label = { Text("Holiday Name") }, singleLine = true)
                }
            },
            confirmButton = {
                TextButton(onClick = { onAddHoliday(date, name); showAddHoliday = false }) {
                    Text("Save", fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = { TextButton(onClick = { showAddHoliday = false }) { Text("Cancel") } },
        )
    }
}
