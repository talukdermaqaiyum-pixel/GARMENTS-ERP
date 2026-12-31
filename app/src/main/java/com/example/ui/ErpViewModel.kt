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
import com.example.data.RiskAnalysisItemEntity
import com.example.data.SewingLineEntity
import com.example.data.ShiftEntity
import com.example.data.SupabaseRemoteClient
import com.example.data.SyncStatus
import com.example.data.TaMilestoneEntity
import com.example.data.UnitFloorEntity
import com.example.data.UserProfileEntity
import com.example.data.WipStageLogEntity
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
    val isSupabaseConfigured: Boolean = SupabaseRemoteClient.isConfigured,
    val isSupabaseConnected: Boolean = false,
    val isSyncing: Boolean = false,
    val lastSyncedAt: String? = null,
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
    val wipLogs: List<WipStageLogEntity> = emptyList(),
    val taMilestones: List<TaMilestoneEntity> = emptyList(),
    val riskAnalysisItems: List<RiskAnalysisItemEntity> = emptyList(),
    val auditLogs: List<AuditLogEntity> = emptyList(),
) {
    val isOnline: Boolean get() = deviceOnline && !simulatedOffline
    val holidayDates: Set<String> get() = holidays.map { it.dateIso }.toSet()
    val pendingSyncCount: Int
        get() = production.count { it.syncStatus == SyncStatus.PENDING || it.syncStatus == SyncStatus.FAILED } +
            qcInspections.count { it.syncStatus == SyncStatus.PENDING || it.syncStatus == SyncStatus.FAILED } +
            wipLogs.count { it.syncStatus == SyncStatus.PENDING || it.syncStatus == SyncStatus.FAILED } +
            taMilestones.count { it.syncStatus == SyncStatus.PENDING || it.syncStatus == SyncStatus.FAILED } +
            riskAnalysisItems.count { it.syncStatus == SyncStatus.PENDING || it.syncStatus == SyncStatus.FAILED }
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
    val isSupabaseConnected: Boolean = false,
    val isSyncing: Boolean = false,
    val lastSyncedAt: String? = null,
    val toastMessage: String? = null,
)

class ErpViewModel(application: Application) : AndroidViewModel(application) {
    private val repo = ErpRepository(GarmentsDatabase.getInstance(application))
    private val session = MutableStateFlow(SessionMeta(deviceOnline = checkNetwork(application)))
    private var supabaseAccessToken: String? = null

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
        repo.wipLogs,
        repo.auditLogs,
    ) { plans, prod, qc, wip, logs ->
        FloorBundle(plans, prod, qc, wip, logs)
    }

    private val sopCombined = combine(
        repo.taMilestones,
        repo.riskAnalysisItems,
    ) { ta, risk ->
        SopBundle(ta, risk)
    }

    val uiState: StateFlow<ErpUiState> = combine(
        session,
        masterCombined,
        planningCombined,
        floorCombined,
        sopCombined,
    ) { meta, m, p, f, s ->
        ErpUiState(
            auth = meta.auth,
            activeModule = meta.activeModule,
            selectedDateIso = meta.selectedDateIso,
            selectedFloorFilter = meta.selectedFloorFilter,
            selectedShiftId = meta.selectedShiftId,
            simulatedOffline = meta.simulatedOffline,
            deviceOnline = meta.deviceOnline,
            isSupabaseConfigured = SupabaseRemoteClient.isConfigured,
            isSupabaseConnected = meta.isSupabaseConnected,
            isSyncing = meta.isSyncing,
            lastSyncedAt = meta.lastSyncedAt,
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
            wipLogs = f.wip,
            taMilestones = s.ta,
            riskAnalysisItems = s.risk,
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
        if (password.trim().length < 6) {
            _authError.value = "Enter your password (at least 6 characters)."
            return
        }
        if (!SupabaseRemoteClient.isConfigured) {
            _authError.value = "Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to sign in."
            return
        }
        if (!uiState.value.isOnline) {
            _authError.value = "An internet connection is required to verify credentials with Supabase."
            return
        }
        viewModelScope.launch {
            session.update { it.copy(isSyncing = true) }
            val remote = SupabaseRemoteClient.signInWithPassword(clean, password)
            if (remote.isSuccess) {
                val supa = remote.getOrThrow()
                supabaseAccessToken = supa.accessToken
                if (!supa.profile.active) {
                    _authError.value = null
                    session.update {
                        it.copy(
                            auth = AuthState.PendingApproval(supa.profile),
                            isSyncing = false,
                            isSupabaseConnected = false,
                        )
                    }
                    return@launch
                }
                val role = UserRole.fromCode(supa.profile.roleCode)
                val pulled = repo.pullFromSupabase(supa.accessToken, RbacPolicy.isAdmin(role), supa.profile.fullName)
                _authError.value = null
                session.update {
                    it.copy(
                        auth = AuthState.Authenticated(supa.profile, role),
                        activeModule = RbacPolicy.defaultStartModule(role),
                        isSupabaseConnected = true,
                        isSyncing = false,
                        lastSyncedAt = if (pulled.isSuccess) ErpDate.timestampNow() else it.lastSyncedAt,
                        toastMessage = if (pulled.isSuccess) {
                            "Supabase Live · Signed in as ${supa.profile.fullName} (${role.label})"
                        } else {
                            "Signed in as ${supa.profile.fullName} (sync retry available)"
                        },
                    )
                }
            } else {
                session.update { it.copy(isSyncing = false) }
                _authError.value = remote.exceptionOrNull()?.message ?: "Supabase sign-in failed."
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
            supabaseAccessToken = null
            session.update { it.copy(auth = AuthState.SignedOut, isSupabaseConnected = false, toastMessage = "Signed out safely.") }
        }
    }

    fun backToSignIn() {
        supabaseAccessToken = null
        session.update { it.copy(auth = AuthState.SignedOut, isSupabaseConnected = false) }
    }

    private fun guardLocalOnlyInLiveMode(area: String): Boolean {
        if (uiState.value.isSupabaseConnected) {
            showToast("Live Supabase mode: edit $area from the Web Portal so changes aren't overwritten on next sync.")
            return true
        }
        return false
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
        if (guardLocalOnlyInLiveMode("Orders")) return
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

    fun deleteOrder(order: OrderStyleEntity) {
        val state = uiState.value
        if (!RbacPolicy.canWriteOrders(state.currentRole)) {
            showToast("Only Admin or Planner can delete orders.")
            return
        }
        val actor = state.currentUser?.fullName ?: "Planner"
        viewModelScope.launch {
            val result = repo.deleteOrder(order, actor, supabaseAccessToken)
            if (result.isSuccess) {
                showToast("Deleted order ${order.styleId} (${order.poNo}) and linked records.")
            } else {
                showToast("Delete failed: ${result.exceptionOrNull()?.message ?: "Unable to delete order."}")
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
        val hasRisk = state.riskAnalysisItems.any { rk ->
            rk.orderStyleId == order.id && IeFormulaEngine.countRiskGates(
                listOf(
                    rk.patternStatus, rk.sampleStatus, rk.fabricsStatus,
                    rk.accessoriesStatus, rk.machinesFoldersStatus, rk.specialOpsStatus, rk.embPrintStatus,
                ),
            ) > 0
        }
        val hasDelayedTa = state.taMilestones.any { it.orderStyleId == order.id && it.status == "DELAYED" }
        if (hasRisk || hasDelayedTa) {
            val reasons = buildList {
                if (hasRisk) add("open RISK gate(s)")
                if (hasDelayedTa) add("DELAYED T&A milestone(s)")
            }.joinToString(" & ")
            showToast("Line loading blocked for ${order.styleId}: resolve $reasons in Planning SOPs first.")
            return
        }
        if (guardLocalOnlyInLiveMode("Line Loading Plans")) return
        val actor = state.currentUser?.fullName ?: "Planner"
        val peakEff = IeFormulaEngine.peakPlanEffByTier(order.complexity, std.smv)
        val ramp = IeFormulaEngine.calculateRampUp(
            orderQty = qty,
            manpower = line.totalManpower,
            workingHours = shift.netHours,
            targetEffPct = peakEff,
            smvMin = std.smv,
            learningCurve = IeFormulaEngine.parseLearningCurve(std.learningCurveCsv),
            startDateIso = startDateIso,
            holidays = state.holidayDates,
            feedingTimeMin = std.cotMin.toDouble(),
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
            val totalGood = state.production
                .filter { it.orderStyleId == order.id && it.hourSlot != "DAY-TOTAL" }
                .sumOf { it.goodQty }
            val totalShipped = state.wipLogs
                .filter { it.orderStyleId == order.id && it.stage == "SHIPMENT" }
                .sumOf { it.qty }
            val nextStatus = IeFormulaEngine.deriveOrderStatus(
                orderQty = order.qty,
                totalGoodQty = totalGood,
                plansCount = state.plans.count { it.orderStyleId == order.id } + 1,
                hasOperations = state.operations.any { it.standardId == std.id },
                hasApprovedStandard = true,
                totalShippedQty = totalShipped,
            )
            if (order.status != nextStatus) {
                repo.updateOrderStatus(order, nextStatus, actor)
            }
            showToast("Planned ${order.styleId} on Line ${line.code} · Ends ${ramp.projectedEndDateIso}")
        }
    }

    fun deletePlan(plan: LineLoadingPlanEntity) {
        if (guardLocalOnlyInLiveMode("Line Loading Plans")) return
        val state = uiState.value
        val actor = state.currentUser?.fullName ?: "Planner"
        viewModelScope.launch {
            repo.deleteLinePlan(plan, actor)
            val order = state.orders.firstOrNull { it.id == plan.orderStyleId }
            if (order != null) {
                val remainingPlans = state.plans.count { it.orderStyleId == order.id && it.id != plan.id }
                val totalGood = state.production
                    .filter { it.orderStyleId == order.id && it.hourSlot != "DAY-TOTAL" }
                    .sumOf { it.goodQty }
                val totalShipped = state.wipLogs
                    .filter { it.orderStyleId == order.id && it.stage == "SHIPMENT" }
                    .sumOf { it.qty }
                val orderStds = state.standards.filter { it.orderStyleId == order.id }
                val nextStatus = IeFormulaEngine.deriveOrderStatus(
                    orderQty = order.qty,
                    totalGoodQty = totalGood,
                    plansCount = remainingPlans,
                    hasOperations = orderStds.any { s -> state.operations.any { it.standardId == s.id } },
                    hasApprovedStandard = orderStds.any { it.status == "APPROVED" },
                    totalShippedQty = totalShipped,
                )
                if (order.status != nextStatus) {
                    repo.updateOrderStatus(order, nextStatus, actor)
                }
            }
            showToast("Removed ${plan.styleCode} allocation from Line ${plan.lineCode}.")
        }
    }

    fun addObOperation(standard: IeStyleStandardEntity, name: String, machine: String, smv: Double, workers: Int) {
        if (guardLocalOnlyInLiveMode("IE Standards / OB")) return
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
        if (guardLocalOnlyInLiveMode("IE Standards / OB")) return
        val existingOps = uiState.value.operations.filter { it.standardId == standard.id }
        val actor = uiState.value.currentUser?.fullName ?: "IE"
        viewModelScope.launch {
            repo.deleteObOperation(op, standard, existingOps, actor)
            showToast("Deleted operation ${op.name}.")
        }
    }

    fun updateStandardParams(standard: IeStyleStandardEntity, targetEffPct: Double, curveCsv: String, cotMin: Int) {
        if (guardLocalOnlyInLiveMode("IE Standards")) return
        val state = uiState.value
        val actor = state.currentUser?.fullName ?: "IE"
        val linkedOrder = state.orders.firstOrNull { it.id == standard.orderStyleId }
        val tierEff = IeFormulaEngine.peakPlanEffByTier(linkedOrder?.complexity, standard.smv)
            .takeIf { it > 0.0 } ?: targetEffPct
        viewModelScope.launch {
            repo.updateStandardParams(standard, tierEff, curveCsv, cotMin, actor)
            showToast("Updated learning curve / COT (Peak Plan Eff locked to tier: ${tierEff.toInt()}%).")
        }
    }

    fun approveStandard(standard: IeStyleStandardEntity) {
        val state = uiState.value
        val actor = state.currentUser?.fullName ?: "IE"
        if (!RbacPolicy.canWriteAndApproveIe(state.currentRole)) {
            showToast("Only IE or Admin can approve SMV standards.")
            return
        }
        if (guardLocalOnlyInLiveMode("IE Approvals")) return
        val opsForStd = state.operations.filter { it.standardId == standard.id }
        if (!IeFormulaEngine.canApproveStandard(opsForStd.map { it.smv })) {
            showToast("SMV cannot be approved without operations. Add OB operations first.")
            return
        }
        val opSum = IeFormulaEngine.sumOperationSmv(opsForStd.map { it.smv })
        val linkedOrder = state.orders.firstOrNull { it.id == standard.orderStyleId }
        val tierEff = IeFormulaEngine.peakPlanEffByTier(linkedOrder?.complexity, opSum)
        viewModelScope.launch {
            repo.approveStandard(standard, opsForStd, tierEff, actor)
                .onSuccess { approvedSmv ->
                    if (linkedOrder != null && linkedOrder.status == "Open") {
                        repo.updateOrderStatus(linkedOrder, "In Planning", actor)
                    }
                    showToast("SMV $approvedSmv min APPROVED (${tierEff.toInt()}% Eff) — style unlocked for planning.")
                }
                .onFailure { err ->
                    showToast(err.message ?: "SMV approval failed.")
                }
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
        actualHours: Double? = null,
    ) {
        val state = uiState.value
        val isAllocatedToLine = state.plans.any { it.lineId == line.id && it.orderStyleId == order.id }
        if (!isAllocatedToLine) {
            showToast("Blocked: ${order.styleId} is not allocated to Line ${line.code}. Allocate in Line Loading first.")
            return
        }
        val actor = state.currentUser?.email ?: "supervisor"
        val existing = state.production.firstOrNull {
            it.lineId == line.id && it.orderStyleId == order.id &&
                it.dateIso == state.selectedDateIso && it.hourSlot == hourSlot
        }
        val incomingFullDay = hourSlot == IeFormulaEngine.FULL_DAY_SLOT
        val hasMixedModeConflict = state.production.any { p ->
            p.id != existing?.id &&
                p.lineId == line.id &&
                p.orderStyleId == order.id &&
                p.dateIso == state.selectedDateIso &&
                p.hourSlot != "DAY-TOTAL" &&
                ((p.hourSlot == IeFormulaEngine.FULL_DAY_SLOT) != incomingFullDay)
        }
        if (hasMixedModeConflict) {
            showToast(
                if (incomingFullDay) {
                    "Blocked: hourly rows already exist on ${state.selectedDateIso}. Delete them before logging FULL_DAY."
                } else {
                    "Blocked: FULL_DAY row already exists on ${state.selectedDateIso}. Delete it before logging hourly slots."
                },
            )
            return
        }
        val clampedQty = goodQty.coerceAtLeast(0)
        val priorOrderSewing = state.production
            .filter { it.orderStyleId == order.id && it.id != existing?.id && it.hourSlot != "DAY-TOTAL" }
            .sumOf { it.goodQty }
        val orderInputTotal = state.wipLogs
            .filter { it.orderStyleId == order.id && it.stage == "INPUT" }
            .sumOf { it.qty }
        val orderFinishingTotal = state.wipLogs
            .filter { it.orderStyleId == order.id && it.stage == "FINISHING" }
            .sumOf { it.qty }
        val lineInputCheck = IeFormulaEngine.validateProductionLineInput(
            goodQty = clampedQty,
            inputTotal = orderInputTotal,
            otherSewingTotal = priorOrderSewing,
            finishingTotal = orderFinishingTotal,
            isUpdate = existing != null,
        )
        if (!lineInputCheck.valid) {
            showToast(lineInputCheck.error ?: "Sewing output exceeds available Line Input.")
            return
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
            goodQty = clampedQty,
            operators = operators.coerceAtLeast(0),
            helpers = helpers.coerceAtLeast(0),
            nptMin = nptMin.coerceAtLeast(0),
            nptReasonName = if (nptMin > 0) nptReason else null,
            remarks = remarks.trim(),
            actualHours = actualHours?.takeIf { it.isFinite() && it > 0.0 && it <= 24.0 },
            version = (existing?.version ?: 0) + 1,
            syncStatus = SyncStatus.PENDING,
            enteredBy = actor,
            updatedAt = ErpDate.timestampNow(),
        )
        viewModelScope.launch {
            repo.saveHourlyProduction(entry, actor)
            val priorQty = state.production
                .filter { it.orderStyleId == order.id && it.id != existing?.id && it.hourSlot != "DAY-TOTAL" }
                .sumOf { it.goodQty }
            val totalShipped = state.wipLogs
                .filter { it.orderStyleId == order.id && it.stage == "SHIPMENT" }
                .sumOf { it.qty }
            val orderStds = state.standards.filter { it.orderStyleId == order.id }
            val nextStatus = IeFormulaEngine.deriveOrderStatus(
                orderQty = order.qty,
                totalGoodQty = priorQty + clampedQty,
                plansCount = state.plans.count { it.orderStyleId == order.id },
                hasOperations = orderStds.any { s -> state.operations.any { it.standardId == s.id } },
                hasApprovedStandard = orderStds.any { it.status == "APPROVED" },
                totalShippedQty = totalShipped,
            )
            if (order.status != nextStatus) {
                repo.updateOrderStatus(order, nextStatus, actor)
            }
            showToast("Saved ${line.code} · $hourSlot ($clampedQty pcs) — PENDING sync.")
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
        val isAllocatedToLine = state.plans.any { it.lineId == line.id && it.orderStyleId == order.id }
        if (!isAllocatedToLine) {
            showToast("QC blocked: ${order.styleId} is not allocated to Line ${line.code}.")
            return
        }
        val lineSewingOutput = state.production
            .filter { it.lineId == line.id && it.orderStyleId == order.id && it.hourSlot != "DAY-TOTAL" }
            .sumOf { it.goodQty }
        if (lineSewingOutput <= 0) {
            showToast("QC blocked: no sewing output logged for ${order.styleId} on Line ${line.code} yet.")
            return
        }
        val actor = state.currentUser?.email ?: "qc"
        val existing = state.qcInspections.firstOrNull {
            it.lineId == line.id && it.orderStyleId == order.id &&
                it.dateIso == state.selectedDateIso && it.hourSlot == hourSlot
        }
        val otherChecked = state.qcInspections
            .filter { it.id != existing?.id && it.lineId == line.id && it.orderStyleId == order.id }
            .sumOf { it.checked }
        if (otherChecked + checked > lineSewingOutput) {
            val avail = (lineSewingOutput - otherChecked).coerceAtLeast(0)
            showToast("QC blocked: Checked (${otherChecked + checked}) exceeds sewing output ($lineSewingOutput). Max available: $avail pcs.")
            return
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

    fun deleteHourlyEntry(entry: HourlyProductionEntity) {
        val state = uiState.value
        if (!RbacPolicy.canWriteProduction(state.currentRole)) {
            showToast("Only Supervisors and Admins can delete production entries.")
            return
        }
        val remainingOrderSewing = state.production
            .filter { it.orderStyleId == entry.orderStyleId && it.id != entry.id && it.hourSlot != "DAY-TOTAL" }
            .sumOf { it.goodQty }
        val finishingTotal = state.wipLogs
            .filter { it.orderStyleId == entry.orderStyleId && it.stage == "FINISHING" }
            .sumOf { it.qty }
        if (finishingTotal > 0 && remainingOrderSewing < finishingTotal) {
            showToast("Cannot delete sewing entry: remaining Sewing ($remainingOrderSewing pcs) < Finishing ($finishingTotal pcs).")
            return
        }
        val actor = state.currentUser?.email ?: "supervisor"
        viewModelScope.launch {
            repo.deleteHourlyProduction(entry, actor, supabaseAccessToken)
            val order = state.orders.firstOrNull { it.id == entry.orderStyleId }
            if (order != null) {
                val remainingQty = state.production
                    .filter { it.orderStyleId == order.id && it.id != entry.id && it.hourSlot != "DAY-TOTAL" }
                    .sumOf { it.goodQty }
                val totalShipped = state.wipLogs
                    .filter { it.orderStyleId == order.id && it.stage == "SHIPMENT" }
                    .sumOf { it.qty }
                val orderStds = state.standards.filter { it.orderStyleId == order.id }
                val nextStatus = IeFormulaEngine.deriveOrderStatus(
                    orderQty = order.qty,
                    totalGoodQty = remainingQty,
                    plansCount = state.plans.count { it.orderStyleId == order.id },
                    hasOperations = orderStds.any { s -> state.operations.any { it.standardId == s.id } },
                    hasApprovedStandard = orderStds.any { it.status == "APPROVED" },
                    totalShippedQty = totalShipped,
                )
                if (order.status != nextStatus) {
                    repo.updateOrderStatus(order, nextStatus, actor)
                }
            }
            showToast("Deleted Line ${entry.lineCode} · ${entry.hourSlot}.")
        }
    }

    fun saveWipLog(
        order: OrderStyleEntity,
        stage: String,
        color: String,
        dateIso: String,
        qty: Int,
        remarks: String,
    ) {
        val state = uiState.value
        if (!RbacPolicy.canWriteWip(state.currentRole)) {
            showToast("Only Admin, Planner, or Supervisor can log WIP stages.")
            return
        }
        if (qty <= 0) {
            showToast("Enter quantity greater than 0.")
            return
        }
        val orderLogs = state.wipLogs.filter { it.orderStyleId == order.id }
        val cutTotal = orderLogs.filter { it.stage == "CUTTING" }.sumOf { it.qty }
        val inputTotal = orderLogs.filter { it.stage == "INPUT" }.sumOf { it.qty }
        val sewingTotal = state.production
            .filter { it.orderStyleId == order.id && it.hourSlot != "DAY-TOTAL" }
            .sumOf { it.goodQty }
        val finishingTotal = orderLogs.filter { it.stage == "FINISHING" }.sumOf { it.qty }
        val packingTotal = orderLogs.filter { it.stage == "PACKING" }.sumOf { it.qty }
        val shipmentTotal = orderLogs.filter { it.stage == "SHIPMENT" }.sumOf { it.qty }
        val qcRejectQty = state.qcInspections
            .filter { it.orderStyleId == order.id }
            .sumOf { it.rejectQty }
        val validation = IeFormulaEngine.validateWipStageSave(
            stage = stage,
            qty = qty,
            cutTotal = cutTotal,
            inputTotal = inputTotal,
            sewingTotal = sewingTotal,
            finishingTotal = finishingTotal,
            packingTotal = packingTotal,
            shipmentTotal = shipmentTotal,
            qcRejectQty = qcRejectQty,
            prevFinishingTotal = finishingTotal,
        )
        if (!validation.valid) {
            showToast(validation.error ?: "WIP sequence violation.")
            return
        }
        val actor = state.currentUser?.email ?: "supervisor"
        val entry = WipStageLogEntity(
            orderStyleId = order.id,
            styleCode = order.styleId,
            stage = stage,
            color = color.trim().ifEmpty { "ALL" },
            dateIso = dateIso,
            qty = qty,
            remarks = remarks.trim(),
            syncStatus = SyncStatus.PENDING,
            updatedAt = ErpDate.timestampNow(),
        )
        viewModelScope.launch {
            repo.saveWipLog(entry, actor)
            if (stage == "SHIPMENT") {
                val orderStds = state.standards.filter { it.orderStyleId == order.id }
                val nextStatus = IeFormulaEngine.deriveOrderStatus(
                    orderQty = order.qty,
                    totalGoodQty = sewingTotal,
                    plansCount = state.plans.count { it.orderStyleId == order.id },
                    hasOperations = orderStds.any { s -> state.operations.any { it.standardId == s.id } },
                    hasApprovedStandard = orderStds.any { it.status == "APPROVED" },
                    totalShippedQty = shipmentTotal + qty,
                )
                if (order.status != nextStatus) {
                    repo.updateOrderStatus(order, nextStatus, actor)
                }
            }
            showToast("Saved ${order.styleId} $stage ($qty pcs) — PENDING sync.")
        }
    }

    fun deleteWipLog(entry: WipStageLogEntity) {
        val state = uiState.value
        if (!RbacPolicy.canDeleteWip(state.currentRole)) {
            showToast("Only Admin or Planner can delete WIP entries.")
            return
        }
        val remainingLogs = state.wipLogs.filter { it.id != entry.id && it.orderStyleId == entry.orderStyleId }
        val sewingTotal = state.production
            .filter { it.orderStyleId == entry.orderStyleId && it.hourSlot != "DAY-TOTAL" }
            .sumOf { it.goodQty }
        val delError = IeFormulaEngine.validateWipStageDelete(
            cutAfter = remainingLogs.filter { it.stage == "CUTTING" }.sumOf { it.qty },
            inputAfter = remainingLogs.filter { it.stage == "INPUT" }.sumOf { it.qty },
            sewingTotal = sewingTotal,
            finishingAfter = remainingLogs.filter { it.stage == "FINISHING" }.sumOf { it.qty },
            packingAfter = remainingLogs.filter { it.stage == "PACKING" }.sumOf { it.qty },
            shipmentAfter = remainingLogs.filter { it.stage == "SHIPMENT" }.sumOf { it.qty },
            deletedStage = entry.stage,
        )
        if (delError != null) {
            showToast(delError)
            return
        }
        val actor = state.currentUser?.email ?: "planner"
        viewModelScope.launch {
            val result = repo.deleteWipLog(entry, actor, supabaseAccessToken)
            if (result.isFailure) {
                showToast("Delete failed: ${result.exceptionOrNull()?.message ?: "Blocked by server RLS policy."}")
                return@launch
            }
            if (entry.stage == "SHIPMENT") {
                val order = state.orders.firstOrNull { it.id == entry.orderStyleId }
                if (order != null) {
                    val orderStds = state.standards.filter { it.orderStyleId == order.id }
                    val nextStatus = IeFormulaEngine.deriveOrderStatus(
                        orderQty = order.qty,
                        totalGoodQty = sewingTotal,
                        plansCount = state.plans.count { it.orderStyleId == order.id },
                        hasOperations = orderStds.any { s -> state.operations.any { it.standardId == s.id } },
                        hasApprovedStandard = orderStds.any { it.status == "APPROVED" },
                        totalShippedQty = remainingLogs.filter { it.stage == "SHIPMENT" }.sumOf { it.qty },
                    )
                    if (order.status != nextStatus) {
                        repo.updateOrderStatus(order, nextStatus, actor)
                    }
                }
            }
            showToast("Removed ${entry.styleCode} ${entry.stage} log.")
        }
    }

    fun addTaMilestone(
        order: OrderStyleEntity,
        activity: String,
        dependencies: String,
        offsetDays: Int,
        calendarDateIso: String,
        responsible: String,
    ) {
        val state = uiState.value
        if (!RbacPolicy.canWritePlanningSops(state.currentRole)) {
            showToast("Only Admin or Planner can edit T&A milestones.")
            return
        }
        val cleanAct = activity.trim()
        if (cleanAct.isEmpty()) {
            showToast("Enter a T&A activity name.")
            return
        }
        val nextSeq = (state.taMilestones.filter { it.orderStyleId == order.id }.maxOfOrNull { it.seq } ?: 0) + 1
        val actor = state.currentUser?.fullName ?: "Planner"
        val entry = TaMilestoneEntity(
            orderStyleId = order.id,
            styleCode = order.styleId,
            seq = nextSeq,
            activity = cleanAct,
            dependencies = dependencies.trim().ifEmpty { "—" },
            offsetDays = offsetDays,
            calendarDateIso = calendarDateIso.trim().ifEmpty { ErpDate.today() },
            revisedDateIso = null,
            status = "PENDING",
            remarks = "",
            responsible = responsible.trim().ifEmpty { "Planner" },
            syncStatus = SyncStatus.PENDING,
            updatedAt = ErpDate.timestampNow(),
        )
        viewModelScope.launch {
            repo.saveTaMilestone(entry, actor)
            showToast("Added T&A #$nextSeq for ${order.styleId} — PENDING sync.")
        }
    }

    fun cycleTaStatus(entry: TaMilestoneEntity) {
        val state = uiState.value
        if (!RbacPolicy.canWritePlanningSops(state.currentRole)) {
            showToast("Only Admin or Planner can update T&A status.")
            return
        }
        val next = IeFormulaEngine.nextTaStatus(entry.status)
        val actor = state.currentUser?.fullName ?: "Planner"
        viewModelScope.launch {
            repo.saveTaMilestone(
                entry.copy(status = next, syncStatus = SyncStatus.PENDING, updatedAt = ErpDate.timestampNow()),
                actor,
            )
            showToast("${entry.styleCode} #${entry.seq} → $next (PENDING sync).")
        }
    }

    fun deleteTaMilestone(entry: TaMilestoneEntity) {
        val state = uiState.value
        if (!RbacPolicy.canWritePlanningSops(state.currentRole)) return
        val actor = state.currentUser?.fullName ?: "Planner"
        viewModelScope.launch {
            repo.deleteTaMilestone(entry, actor, supabaseAccessToken)
            showToast("Deleted T&A #${entry.seq} (${entry.styleCode}).")
        }
    }

    fun cycleRiskGate(item: RiskAnalysisItemEntity, gateKey: String) {
        val state = uiState.value
        if (!RbacPolicy.canWritePlanningSops(state.currentRole)) {
            showToast("Only Admin or Planner can update readiness gates.")
            return
        }
        val updated = when (gateKey) {
            "pattern" -> item.copy(patternStatus = IeFormulaEngine.nextGateStatus(item.patternStatus))
            "sample" -> item.copy(sampleStatus = IeFormulaEngine.nextGateStatus(item.sampleStatus))
            "fabrics" -> item.copy(fabricsStatus = IeFormulaEngine.nextGateStatus(item.fabricsStatus))
            "accessories" -> item.copy(accessoriesStatus = IeFormulaEngine.nextGateStatus(item.accessoriesStatus))
            "machines" -> item.copy(machinesFoldersStatus = IeFormulaEngine.nextGateStatus(item.machinesFoldersStatus))
            "specialOps" -> item.copy(specialOpsStatus = IeFormulaEngine.nextGateStatus(item.specialOpsStatus))
            "embPrint" -> item.copy(embPrintStatus = IeFormulaEngine.nextGateStatus(item.embPrintStatus))
            else -> return
        }.copy(
            syncStatus = SyncStatus.PENDING,
            updatedAt = ErpDate.timestampNow(),
        )
        val actor = state.currentUser?.fullName ?: "Planner"
        viewModelScope.launch {
            repo.saveRiskAnalysisItem(updated, actor)
        }
    }

    fun pullFromCloud() {
        val state = uiState.value
        val token = supabaseAccessToken
        if (!state.isOnline) {
            showToast("Device is offline — reconnect to pull latest data.")
            return
        }
        if (!SupabaseRemoteClient.isConfigured || token.isNullOrBlank()) {
            showToast("Configure SUPABASE_URL & SUPABASE_ANON_KEY in Secrets to pull live cloud data.")
            return
        }
        val actor = state.currentUser?.fullName ?: "User"
        viewModelScope.launch {
            session.update { it.copy(isSyncing = true) }
            val result = repo.pullFromSupabase(token, RbacPolicy.isAdmin(state.currentRole), actor)
            session.update {
                it.copy(
                    isSyncing = false,
                    lastSyncedAt = if (result.isSuccess) ErpDate.timestampNow() else it.lastSyncedAt,
                    toastMessage = if (result.isSuccess) {
                        "Pulled latest live factory data from Supabase."
                    } else {
                        "Cloud pull failed: ${result.exceptionOrNull()?.message ?: "network error"}"
                    },
                )
            }
        }
    }

    fun syncNow() {
        val state = uiState.value
        if (!state.isOnline) {
            showToast("Device is offline. Queue will retry automatically when online.")
            return
        }
        val actor = state.currentUser?.fullName ?: "User"
        val token = supabaseAccessToken
        viewModelScope.launch {
            session.update { it.copy(isSyncing = true) }
            val summary = repo.syncPendingQueue(true, actor, token)
            var pulledOk = false
            if (SupabaseRemoteClient.isConfigured && !token.isNullOrBlank()) {
                pulledOk = repo.pullFromSupabase(token, RbacPolicy.isAdmin(state.currentRole), actor).isSuccess
            }
            val msg = when {
                summary.failed > 0 -> "Synced ${summary.synced}; ${summary.failed} failed (check connection/RLS)."
                summary.conflicts > 0 -> "Synced ${summary.synced}; ${summary.conflicts} conflict(s) need review."
                summary.synced == 0 && pulledOk -> "Cloud refreshed — all records are up to date."
                summary.synced == 0 -> "All records are already synced."
                SupabaseRemoteClient.isConfigured && !token.isNullOrBlank() -> "Synced ${summary.synced} record(s) to Supabase Live!"
                else -> "Synced ${summary.synced} record(s) locally (zero duplicates)."
            }
            session.update {
                it.copy(
                    isSyncing = false,
                    lastSyncedAt = ErpDate.timestampNow(),
                    toastMessage = msg,
                )
            }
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
        if (guardLocalOnlyInLiveMode("Master Data")) return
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
        if (guardLocalOnlyInLiveMode("Master Data")) return
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.deleteLine(line, actor)
            showToast("Removed Line ${line.code}.")
        }
    }

    fun addShift(name: String, start: String, end: String, breakMin: Int, netHours: Double, crossesMidnight: Boolean) {
        if (guardLocalOnlyInLiveMode("Master Data")) return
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
        if (guardLocalOnlyInLiveMode("Master Data")) return
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.saveHoliday(HolidayEntity(dateIso = dateIso.trim(), name = name.trim()), actor)
            showToast("Added holiday $dateIso.")
        }
    }

    fun deleteHoliday(holiday: HolidayEntity) {
        if (guardLocalOnlyInLiveMode("Master Data")) return
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch {
            repo.deleteHoliday(holiday, actor)
            showToast("Removed holiday ${holiday.name}.")
        }
    }

    fun addDefectType(name: String) {
        if (guardLocalOnlyInLiveMode("Master Data")) return
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        if (name.isBlank()) return
        viewModelScope.launch { repo.addDefectType(name, actor) }
    }

    fun toggleDefectType(d: DefectTypeEntity) {
        if (guardLocalOnlyInLiveMode("Master Data")) return
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch { repo.toggleDefectType(d, actor) }
    }

    fun addNptReason(name: String) {
        if (guardLocalOnlyInLiveMode("Master Data")) return
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        if (name.isBlank()) return
        viewModelScope.launch { repo.addNptReason(name, actor) }
    }

    fun toggleNptReason(r: NptReasonEntity) {
        if (guardLocalOnlyInLiveMode("Master Data")) return
        val actor = uiState.value.currentUser?.fullName ?: "Admin"
        viewModelScope.launch { repo.toggleNptReason(r, actor) }
    }

    fun updateUserProfile(old: UserProfileEntity, roleCode: String, active: Boolean, linesCsv: String) {
        if (guardLocalOnlyInLiveMode("Users & Roles")) return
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
        val wip: List<WipStageLogEntity>,
        val logs: List<AuditLogEntity>,
    )

    private data class SopBundle(
        val ta: List<TaMilestoneEntity>,
        val risk: List<RiskAnalysisItemEntity>,
    )
}
