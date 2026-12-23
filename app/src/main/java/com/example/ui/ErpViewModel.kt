package com.example.ui

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.AuditLogEntity
import com.example.data.DefectTypeEntity
import com.example.data.ErpRepository
import com.example.data.GarmentsDatabase
import com.example.data.HolidayEntity
import com.example.data.HourlyProductionEntity
import com.example.data.IeStyleStandardEntity
import com.example.data.LineLoadingPlanEntity
import com.example.data.NptReasonEntity
import com.example.data.ObOperationEntity
import com.example.data.OrderStyleEntity
import com.example.data.QcInspectionEntity
import com.example.data.SewingLineEntity
import com.example.data.ShiftEntity
import com.example.data.SyncStatus
import com.example.data.UnitFloorEntity
import com.example.data.UserProfileEntity
import com.example.domain.ErpDate
import com.example.domain.ErpModule
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.domain.UserRole
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

sealed class AuthState {
    data object Loading : AuthState()
    data object SignedOut : AuthState()
    data class PendingApproval(val profile: UserProfileEntity) : AuthState()
    data class Authenticated(val profile: UserProfileEntity, val role: UserRole) : AuthState()
}

data class ErpUiState(
    val auth: AuthState = AuthState.Loading,
    val activeModule: ErpModule = ErpModule.DASHBOARD,
    val selectedDateIso: String = ErpDate.today(),
    val selectedFloorFilter: String = "ALL",
    val selectedShiftId: String = "shift-ot",
    val simulatedOffline: Boolean = false,
    val deviceOnline: Boolean = true,
    val toastMessage: String? = null,
    val floors: List<UnitFloorEntity> = emptyList(),
    val lines: List<SewingLineEntity> = emptyList(),
    val shifts: List<ShiftEntity> = emptyList(),
    val holidays: List<HolidayEntity> = emptyList(),
    val profiles: List<UserProfileEntity> = emptyList(),
    val defectTypes: List<DefectTypeEntity> = emptyList(),
    val nptReasons: List<NptReasonEntity> = emptyList(),
    val orders: List<OrderStyleEntity> = emptyList(),
    val standards: List<IeStyleStandardEntity> = emptyList(),
    val operations: List<ObOperationEntity> = emptyList(),
    val plans: List<LineLoadingPlanEntity> = emptyList(),
    val production: List<HourlyProductionEntity> = emptyList(),
    val qcInspections: List<QcInspectionEntity> = emptyList(),
    val auditLogs: List<AuditLogEntity> = emptyList(),
) {
    val isOnline: Boolean get() = deviceOnline && !simulatedOffline
    val holidayDates: Set<String> get() = holidays.map { it.dateIso }.toSet()
    val pendingSyncCount: Int
        get() = production.count { it.syncStatus == SyncStatus.PENDING || it.syncStatus == SyncStatus.FAILED } +
            qcInspections.count { it.syncStatus == SyncStatus.PENDING || it.syncStatus == SyncStatus.FAILED }
    val conflictCount: Int
        get() = production.count { it.syncStatus == SyncStatus.CONFLICT } +
            qcInspections.count { it.syncStatus == SyncStatus.CONFLICT }
    val currentUser: UserProfileEntity? get() = (auth as? AuthState.Authenticated)?.profile
    val currentRole: UserRole get() = (auth as? AuthState.Authenticated)?.role ?: UserRole.VIEWER
    val activeShift: ShiftEntity?
        get() = shifts.firstOrNull { it.id == selectedShiftId } ?: shifts.firstOrNull { it.active } ?: shifts.firstOrNull()

    /** Lines visible to current user (Supervisor/QC are line-scoped per TRD Sec 5). */
    fun accessibleLines(): List<SewingLineEntity> {
        val user = currentUser ?: return emptyList()
        return if (RbacPolicy.isLineScoped(currentRole) && user.assignedLines.isNotEmpty()) {
            lines.filter { it.code in user.assignedLines }
        } else {
            lines
        }
    }

    fun approvedStandardForOrder(orderId: String): IeStyleStandardEntity? =
        standards.firstOrNull { it.orderStyleId == orderId && it.status == "APPROVED" }

    fun latestStandardForOrder(orderId: String): IeStyleStandardEntity? =
        standards.filter { it.orderStyleId == orderId }.maxByOrNull { it.version }
}

private data class SessionMeta(
    val auth: AuthState = AuthState.Loading,
    val activeModule: ErpModule = ErpModule.DASHBOARD,
    val selectedDateIso: String = ErpDate.today(),
    val selectedFloorFilter: String = "ALL",
    val selectedShiftId: String = "shift-ot",
    val simulatedOffline: Boolean = false,
    val deviceOnline: Boolean = true,
    val toastMessage: String? = null,
)

class ErpViewModel(application: Application) : AndroidViewModel(application) {
    private val repo = ErpRepository(GarmentsDatabase.getInstance(application))
    private val session = MutableStateFlow(SessionMeta(deviceOnline = checkNetwork(application)))

    private val _authError = MutableStateFlow<String?>(null)
    val authError: StateFlow<String?> = _authError.asStateFlow()

    private val masterCombined = combine(
        repo.floors,
        repo.lines,
        repo.shifts,
        repo.holidays,
        repo.profiles,
    ) { floors, lines, shifts, holidays, profiles ->
        MasterBundle(floors, lines, shifts, holidays, profiles)
    }

    private val planningCombined = combine(
        repo.defectTypes,
        repo.nptReasons,
        repo.orders,
        repo.standards,
        repo.operations,
    ) { defects, npt, orders, stds, ops ->
        PlanningBundle(defects, npt, orders, stds, ops)
    }

    private val floorCombined = combine(
        repo.plans,
        repo.production,
        repo.qcInspections,
        repo.auditLogs,
    ) { plans, prod, qc, logs ->
        FloorBundle(plans, prod, qc, logs)
    }

    val uiState: StateFlow<ErpUiState> = combine(
        session,
        masterCombined,
        planningCombined,
        floorCombined,
    ) { meta, m, p, f ->
        ErpUiState(
            auth = meta.auth,
            activeModule = meta.activeModule,
            selectedDateIso = meta.selectedDateIso,
            selectedFloorFilter = meta.selectedFloorFilter,
            selectedShiftId = meta.selectedShiftId,
            simulatedOffline = meta.simulatedOffline,
            deviceOnline = meta.deviceOnline,
            toastMessage = meta.toastMessage,
            floors = m.floors,
            lines = m.lines,
            shifts = m.shifts,
            holidays = m.holidays,
            profiles = m.profiles,
            defectTypes = p.defects,
            nptReasons = p.npt,
            orders = p.orders,
            standards = p.stds,
            operations = p.ops,
            plans = f.plans,
            production = f.prod,
            qcInspections = f.qc,
            auditLogs = f.logs,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), ErpUiState())

    init {
        viewModelScope.launch {
            repo.seedIfEmpty()
            // Start at Sign-In screen (or restore last session if desired; starting at Sign-In lets user verify auth rules)
            session.update { it.copy(auth = AuthState.SignedOut) }
        }
    }

    private fun checkNetwork(context: Context): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    fun clearToast() = session.update { it.copy(toastMessage = null) }
    private fun showToast(msg: String) = session.update { it.copy(toastMessage = msg) }
    fun clearAuthError() { _authError.value = null }

    fun navigateTo(module: ErpModule) {
        val role = uiState.value.currentRole
        if (module !in RbacPolicy.visibleModules(role)) {
            showToast("Access restricted for ${role.label}")
            return
        }
        session.update { it.copy(activeModule = module) }
    }

    fun setDateFilter(dateIso: String) = session.update { it.copy(selectedDateIso = dateIso) }
    fun setFloorFilter(floorId: String) = session.update { it.copy(selectedFloorFilter = floorId) }
    fun setShiftFilter(shiftId: String) = session.update { it.copy(selectedShiftId = shiftId) }

    fun toggleNetworkSimulation() {
        val nextOffline = !session.value.simulatedOffline
        session.update { it.copy(simulatedOffline = nextOffline) }
        showToast(if (nextOffline) "Offline mode ON — entries queued locally." else "Online mode ON — ready to sync.")
    }

    fun signInWithEmail(email: String, password: String) {
        val clean = email.trim().lowercase()
        if (clean.isEmpty() || !clean.contains("@")) {
            _authError.value = "Enter a valid email address."
            return
        }
        if (password.trim().length < 3) {
            _authError.value = "Enter your password (use 'demo' for seeded accounts)."
            return
        }
        viewModelScope.launch {
            val profile = repo.findProfileByEmail(clean)
            if (profile == null) {
                // New account defaults to inactive pending admin approval (PRD A0)
                val created = repo.registerPendingAccount(clean, clean.substringBefore("@"), "email")
                _authError.value = null
                session.update { it.copy(auth = AuthState.PendingApproval(created)) }
                return@launch
            }
            if (!profile.active) {
                _authError.value = null
                session.update { it.copy(auth = AuthState.PendingApproval(profile)) }
                return@launch
            }
            val role = UserRole.fromCode(profile.roleCode)
            _authError.value = null
            repo.audit("auth", profile.userId, "LOGIN_EMAIL", null, "${profile.email} (${role.code})", profile.fullName)
            session.update {
                it.copy(
                    auth = AuthState.Authenticated(profile, role),
                    activeModule = RbacPolicy.defaultStartModule(role),
                    toastMessage = "Signed in as ${profile.fullName} · ${role.label}",
                )
            }
        }
    }

    fun signInWithGoogle(email: String = "admin@factory.com") {
        viewModelScope.launch {
            val profile = repo.findProfileByEmail(email)
                ?: repo.registerPendingAccount(email, email.substringBefore("@"), "google")
            if (!profile.active) {
                session.update { it.copy(auth = AuthState.PendingApproval(profile)) }
                return@launch
            }
            val role = UserRole.fromCode(profile.roleCode)
            repo.audit("auth", profile.userId, "LOGIN_GOOGLE", null, "${profile.email} (${role.code})", profile.fullName)
            session.update {
                it.copy(
                    auth = AuthState.Authenticated(profile, role),
                    activeModule = RbacPolicy.defaultStartModule(role),
                    toastMessage = "Google Sign-In · ${profile.fullName} (${role.label})",
                )
            }
        }
    }

    fun signOut() {
        val state = uiState.value
        if (state.pendingSyncCount > 0) {
            showToast("Cannot sign out while ${state.pendingSyncCount} local entries are PENDING sync.")
            return
        }
        val actor = state.currentUser?.fullName ?: "User"
        viewModelScope.launch {
            repo.audit("auth", state.currentUser?.userId ?: "", "LOGOUT", null, "Session ended", actor)
            session.update { it.copy(auth = AuthState.SignedOut, toastMessage = "Signed out safely.") }
        }
    }

    fun backToSignIn() {
        session.update { it.copy(auth = AuthState.SignedOut) }
    }

    fun createOrder(
        buyer: String,
        styleId: String,
        poNo: String,
        itemCategory: String,
        commodity: String,
        qty: Int,
        exFactoryIso: String,
        gsm: Double,
        diaInch: Double,
        lossPct: Double,
        bodyAreaM2: Double,
    ) {
        val actor = uiState.value.currentUser?.fullName ?: "Planner"
        viewModelScope.launch {
            val order = OrderStyleEntity(
                buyer = buyer.trim(),
                styleId = styleId.trim().uppercase(),
                poNo = poNo.trim().uppercase(),
                itemCategory = itemCategory.trim().ifEmpty { "Shirt" },
                commodity = commodity,
                qty = qty,
                exFactoryIso = exFactoryIso.trim(),
                gsm = gsm,
                diaInch = diaInch,
                lossPct = lossPct,
                bodyAreaM2 = bodyAreaM2,
                status = "Open",
                createdAt = ErpDate.timestampNow(),
            )
            val result = repo.createOrder(order, actor)
            if (result.isSuccess) {
                showToast("Order ${order.styleId} (${order.poNo}) saved with draft IE standard.")
            } else {
                showToast("PO + Style combination must be unique.")
            }
        }
    }

    fun saveLinePlan(line: SewingLineEntity, order: OrderStyleEntity, shift: ShiftEntity, startDateIso: String, qty: Int) {
        val state = uiState.value
        val std = state.approvedStandardForOrder(order.id)
        if (std == null) {
            showToast("Cannot plan: ${order.styleId} requires an APPROVED SMV standard first.")
            return
        }
        val actor = state.currentUser?.fullName ?: "Planner"
        val ramp = IeFormulaEngine.calculateRampUp(
            orderQty = qty,
            manpower = line.totalManpower,
            workingHours = shift.netHours,
            targetEffPct = std.targetEffPct,
            smvMin = std.smv,
            learningCurve = IeFormulaEngine.parseLearningCurve(std.learningCurveCsv),
            startDateIso = startDateIso,
            holidays = state.holidayDates,
        )
        val requiredMin = IeFormulaEngine.requiredMinutes(qty, std.smv)
        val utilPct = IeFormulaEngine.capacityUtilizationPct(requiredMin, ramp.effectiveNetCapacityMin)
        viewModelScope.launch {
            val plan = LineLoadingPlanEntity(
                lineId = line.id,
                lineCode = line.code,
                orderStyleId = order.id,
                styleCode = order.styleId,
                standardId = std.id,
                shiftId = shift.id,
                startDateIso = startDateIso,
                qty = qty,
                projectedEndIso = ramp.projectedEndDateIso,
                cotMin = std.cotMin,
                utilizationPct = utilPct,
            )
            repo.createLinePlan(plan, actor)
            repo.updateOrderStatus(order, "Planned", actor)
            showToast("Planned ${order.styleId} on Line ${line.code} · Ends ${ramp.projectedEndDateIso}")
        }
    }

    fun deletePlan(plan: LineLoadingPlanEntity) {
        val actor = uiState.value.currentUser?.fullName ?: "Planner"
        viewModelScope.launch {
            repo.deleteLinePlan(plan, actor)
            showToast("Removed ${plan.styleCode} allocation from Line ${plan.lineCode}.")
        }
    }

    fun addObOperation(standard: IeStyleStandardEntity, name: String, machine: String, smv: Double, workers: Int) {
        val state = uiState.value
        val existingOps = state.operations.filter { it.standardId == standard.id }
        val nextSeq = (existingOps.maxOfOrNull { it.seq } ?: 0) + 1
        val op = ObOperationEntity(
            standardId = standard.id,
            seq = nextSeq,
            name = name.trim(),
            machine = machine.trim().ifEmpty { "SNLS" },
            smv = smv,
            workers = workers.coerceAtLeast(1),
        )
        val actor = state.currentUser?.fullName ?: "IE"
        viewModelScope.launch {
            repo.saveObOperation(op, standard, existingOps, actor)
            showToast("Added operation #${nextSeq} · Total SMV updated (approval reset to DRAFT).")
        }
    }

    fun deleteObOperation(op: ObOperationEntity, standard: IeStyleStandardEntity) {
        val existingOps = uiState.value.operations.filter { it.standardId == standard.id }
        val actor = uiState.value.currentUser?.fullName ?: "IE"
        viewModelScope.launch {
            repo.deleteObOperation(op, standard, existingOps, actor)
            showToast("Deleted operation ${op.name}.")
        }
    }

    fun updateStandardParams(standard: IeStyleStandardEntity, targetEffPct: Double, curveCsv: String, cotMin: Int) {
        val actor = uiState.value.currentUser?.fullName ?: "IE"
        viewModelScope.launch {
            repo.updateStandardParams(standard, targetEffPct, curveCsv, cotMin, actor)
            showToast("Updated learning curve / target efficiency / COT.")
        }
    }

    fun approveStandard(standard: IeStyleStandardEntity) {
        val actor = uiState.value.currentUser?.fullName ?: "IE"
        if (!RbacPolicy.canWriteAndApproveIe(uiState.value.currentRole)) {
            showToast("Only IE or Admin can approve SMV standards.")
            return
        }
        viewModelScope.launch {
            repo.approveStandard(standard, actor)
            showToast("SMV ${standard.smv} min APPROVED — style unlocked for planning.")
        }
    }

    fun saveHourlyEntry(
        line: SewingLineEntity,
        order: OrderStyleEntity,
        hourSlot: String,
        goodQty: Int,
        operators: Int,
        helpers: Int,
        nptMin: Int,
        nptReason: String?,
        remarks: String,
    ) {
        val state = uiState.value
        val actor = state.currentUser?.email ?: "supervisor"
        val existing = state.production.firstOrNull {
            it.lineId == line.id && it.orderStyleId == order.id &&
                it.dateIso == state.selectedDateIso && it.hourSlot == hourSlot
        }
        val entry = HourlyProductionEntity(
            id = existing?.id ?: UUID.randomUUID().toString(),
            clientSyncId = UUID.randomUUID().toString(),
            lineId = line.id,
            lineCode = line.code,
            orderStyleId = order.id,
            styleCode = order.styleId,
            dateIso = state.selectedDateIso,
            hourSlot = hourSlot,
            goodQty = goodQty.coerceAtLeast(0),
            operators = operators.coerceAtLeast(0),
            helpers = helpers.coerceAtLeast(0),
            nptMin = nptMin.coerceAtLeast(0),
            nptReasonName = if (nptMin > 0) nptReason else null,
            remarks = remarks.trim(),
            version = (existing?.version ?: 0) + 1,
            syncStatus = SyncStatus.PENDING,
            enteredBy = actor,
            updatedAt = ErpDate.timestampNow(),
        )
        viewModelScope.launch {
            repo.saveHourlyProduction(entry, actor)
            showToast("Saved ${line.code} · $hourSlot ($goodQty pcs) — PENDING sync.")
        }
    }

    fun saveQcEntry(
        line: SewingLineEntity,
        order: OrderStyleEntity,
        hourSlot: String,
        passQty: Int,
        alterQty: Int,
        rejectQty: Int,
        defectMap: Map<String, Int>,
    ) {
        val checked = passQty + alterQty + rejectQty
        if (checked <= 0) {
            showToast("Enter at least 1 inspected piece.")
            return
        }
        val totalDefects = defectMap.values.sum()
        val breakdown = defectMap.entries.filter { it.value > 0 }.joinToString(",") { "${it.key}:${it.value}" }
        val state = uiState.value
        val actor = state.currentUser?.email ?: "qc"
        val existing = state.qcInspections.firstOrNull {
            it.lineId == line.id && it.orderStyleId == order.id &&
                it.dateIso == state.selectedDateIso && it.hourSlot == hourSlot
        }
        val entry = QcInspectionEntity(
            id = existing?.id ?: UUID.randomUUID().toString(),
            clientSyncId = UUID.randomUUID().toString(),
            lineId = line.id,
            lineCode = line.code,
            orderStyleId = order.id,
            styleCode = order.styleId,
            dateIso = state.selectedDateIso,
            hourSlot = hourSlot,
            checked = checked,
            passQty = passQty,
            alterQty = alterQty,
            rejectQty = rejectQty,
            totalDefects = totalDefects,
            defectBreakdownCsv = breakdown,
            version = (existing?.version ?: 0) + 1,
            syncStatus = SyncStatus.PENDING,
            enteredBy = actor,
            updatedAt = ErpDate.timestampNow(),
        )
        viewModelScope.launch {
            repo.saveQcInspection(entry, actor)
            showToast("Saved QC ${line.code} · $hourSlot (DHU ${"%.1f".format(IeFormulaEngine.dhuPct(totalDefects, checked))}%)")
        }
    }

    fun syncNow() {
        val state = uiState.value
        if (!state.isOnline) {
            showToast("Device is offline. Queue will retry automatically when online.")
            return
        }
        val actor = state.currentUser?.fullName ?: "User"
        viewModelScope.launch {
            val summary = repo.syncPendingQueue(true, actor)
            showToast(
                when {
                    summary.synced == 0 && summary.conflicts == 0 -> "All records are already synced."
                    summary.conflicts > 0 -> "Synced ${summary.synced}; ${summary.conflicts} conflict(s) need review."
                    else -> "Synced ${summary.synced} record(s) idempotently (zero duplicates)."
                }
            )
        }
    }

    fun triggerTestConflict(entry: HourlyProductionEntity) {
        val actor = uiState.value.currentUser?.fullName ?: "QA"
        viewModelScope.launch {
            repo.simulateProductionConflict(entry, actor)
            showToast("Simulated server conflict on Line ${entry.lineCode} · ${entry.hourSlot}.")
        }
    }

    fun resolveConflict(entry: HourlyProductionEntity, keepLocal: Boolean) {
        val actor = uiState.value.currentUser?.fullName ?: "User"
        viewModelScope.launch {
            repo.resolveProductionConflict(entry, keepLocal, actor)
            showToast(if (keepLocal) "Resolved: kept local entry." else "Resolved: accepted server value.")
        }
    }

    fun addLine(code: String, floorId: String, machines: Int, ops: Int, helpers: Int) {
        val clean = code.trim().uppercase()
        if (clean.isEmpty()) return
        val floorName = uiState.value.floors.firstOrNull { it.id == floorId }?.name ?: "Floor 1"
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.saveLine(
                SewingLineEntity(code = clean, floorId = floorId, floorName = floorName, machines = machines, stdOperators = ops, stdHelpers = helpers),
                isNew = true,
                actor = actor,
            )
            showToast("Added Line $clean ($ops op + $helpers hlp).")
        }
    }

    fun deleteLine(line: SewingLineEntity) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.deleteLine(line, actor)
            showToast("Removed Line ${line.code}.")
        }
    }

    fun addShift(name: String, start: String, end: String, breakMin: Int, netHours: Double, crossesMidnight: Boolean) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.saveShift(
                ShiftEntity(name = name.trim(), startTime = start, endTime = end, breakMin = breakMin, netHours = netHours, crossesMidnight = crossesMidnight),
                actor,
            )
            showToast("Added shift $name (${netHours}h net).")
        }
    }

    fun addHoliday(dateIso: String, name: String) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.saveHoliday(HolidayEntity(dateIso = dateIso.trim(), name = name.trim()), actor)
            showToast("Added holiday $dateIso.")
        }
    }

    fun deleteHoliday(holiday: HolidayEntity) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.deleteHoliday(holiday, actor)
            showToast("Removed holiday ${holiday.name}.")
        }
    }

    fun addDefectType(name: String) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        if (name.isBlank()) return
        viewModelScope.launch { repo.addDefectType(name, actor) }
    }

    fun toggleDefectType(d: DefectTypeEntity) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch { repo.toggleDefectType(d, actor) }
    }

    fun addNptReason(name: String) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        if (name.isBlank()) return
        viewModelScope.launch { repo.addNptReason(name, actor) }
    }

    fun toggleNptReason(r: NptReasonEntity) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch { repo.toggleNptReason(r, actor) }
    }

    fun updateUserProfile(old: UserProfileEntity, roleCode: String, active: Boolean, linesCsv: String) {
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.updateProfile(old, old.copy(roleCode = roleCode, active = active, assignedLineCodesCsv = linesCsv.uppercase()), actor)
            showToast("Updated ${old.fullName} (${roleCode.uppercase()}, ${if (active) "Active" else "Inactive"}).")
        }
    }

    private data class MasterBundle(
        val floors: List<UnitFloorEntity>,
        val lines: List<SewingLineEntity>,
        val shifts: List<ShiftEntity>,
        val holidays: List<HolidayEntity>,
        val profiles: List<UserProfileEntity>,
    )

    private data class PlanningBundle(
        val defects: List<DefectTypeEntity>,
        val npt: List<NptReasonEntity>,
        val orders: List<OrderStyleEntity>,
        val stds: List<IeStyleStandardEntity>,
        val ops: List<ObOperationEntity>,
    )

    private data class FloorBundle(
        val plans: List<LineLoadingPlanEntity>,
        val prod: List<HourlyProductionEntity>,
        val qc: List<QcInspectionEntity>,
        val logs: List<AuditLogEntity>,
    )
}
