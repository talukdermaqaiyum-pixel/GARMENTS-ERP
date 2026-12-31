package com.example.data

import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.domain.UserRole
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import java.util.UUID

/**
 * Offline-first repository backed by Room SQLite.
 * Enforces idempotent client_sync_id sync state transitions (INSERTED / DUPLICATE / CONFLICT),
 * append-only audit logs, and realistic TRD v1.1 seed data.
 */
class ErpRepository(private val db: GarmentsDatabase) {
    private val master = db.masterDao()
    private val planning = db.planningDao()
    private val floor = db.floorDao()

    val floors: Flow<List<UnitFloorEntity>> = master.observeFloors()
    val lines: Flow<List<SewingLineEntity>> = master.observeLines()
    val shifts: Flow<List<ShiftEntity>> = master.observeShifts()
    val holidays: Flow<List<HolidayEntity>> = master.observeHolidays()
    val profiles: Flow<List<UserProfileEntity>> = master.observeProfiles()
    val defectTypes: Flow<List<DefectTypeEntity>> = master.observeDefectTypes()
    val nptReasons: Flow<List<NptReasonEntity>> = master.observeNptReasons()

    val orders: Flow<List<OrderStyleEntity>> = planning.observeOrders()
    val standards: Flow<List<IeStyleStandardEntity>> = planning.observeStandards()
    val operations: Flow<List<ObOperationEntity>> = planning.observeOperations()
    val plans: Flow<List<LineLoadingPlanEntity>> = planning.observePlans()
    val taMilestones: Flow<List<TaMilestoneEntity>> = planning.observeTaMilestones()
    val riskAnalysisItems: Flow<List<RiskAnalysisItemEntity>> = planning.observeRiskAnalysis()

    val production: Flow<List<HourlyProductionEntity>> = floor.observeProduction()
    val qcInspections: Flow<List<QcInspectionEntity>> = floor.observeQcInspections()
    val wipLogs: Flow<List<WipStageLogEntity>> = floor.observeWipLogs()
    val auditLogs: Flow<List<AuditLogEntity>> = floor.observeAuditLogs()

    suspend fun findProfileByEmail(email: String): UserProfileEntity? =
        master.findProfileByEmail(email.trim())

    suspend fun registerPendingAccount(email: String, fullName: String, provider: String): UserProfileEntity =
        withContext(Dispatchers.IO) {
            val existing = master.findProfileByEmail(email.trim())
            if (existing != null) return@withContext existing
            val created = UserProfileEntity(
                email = email.trim().lowercase(),
                fullName = fullName.trim().ifEmpty { email.substringBefore("@") },
                roleCode = UserRole.VIEWER.code,
                active = false, // Pending admin approval per PRD A0 / TRD Sec 1
                assignedLineCodesCsv = "",
                authProvider = provider,
            )
            master.insertProfile(created)
            audit("profiles", created.userId, "SIGNUP_PENDING", null, "${created.email} ($provider)", created.email)
            created
        }

    suspend fun updateProfile(old: UserProfileEntity, updated: UserProfileEntity, actor: String) =
        withContext(Dispatchers.IO) {
            master.updateProfile(updated)
            audit(
                "profiles",
                updated.userId,
                "UPDATE",
                "role=${old.roleCode},active=${old.active},lines=${old.assignedLineCodesCsv}",
                "role=${updated.roleCode},active=${updated.active},lines=${updated.assignedLineCodesCsv}",
                actor,
            )
        }

    suspend fun saveLine(line: SewingLineEntity, isNew: Boolean, actor: String) = withContext(Dispatchers.IO) {
        master.insertLine(line)
        audit("sewing_lines", line.id, if (isNew) "INSERT" else "UPDATE", null, "Line ${line.code} (${line.stdOperators} op + ${line.stdHelpers} hlp)", actor)
    }

    suspend fun deleteLine(line: SewingLineEntity, actor: String) = withContext(Dispatchers.IO) {
        master.deleteLine(line.id)
        audit("sewing_lines", line.id, "DELETE", "Line ${line.code}", null, actor)
    }

    suspend fun saveShift(shift: ShiftEntity, actor: String) = withContext(Dispatchers.IO) {
        master.insertShift(shift)
        audit("shifts", shift.id, "INSERT", null, "${shift.name} ${shift.startTime}-${shift.endTime} (${shift.netHours}h net)", actor)
    }

    suspend fun deleteShift(shift: ShiftEntity, actor: String) = withContext(Dispatchers.IO) {
        master.deleteShift(shift.id)
        audit("shifts", shift.id, "DELETE", shift.name, null, actor)
    }

    suspend fun saveHoliday(holiday: HolidayEntity, actor: String) = withContext(Dispatchers.IO) {
        master.insertHoliday(holiday)
        audit("holidays", holiday.id, "INSERT", null, "${holiday.dateIso} ${holiday.name}", actor)
    }

    suspend fun deleteHoliday(holiday: HolidayEntity, actor: String) = withContext(Dispatchers.IO) {
        master.deleteHoliday(holiday.id)
        audit("holidays", holiday.id, "DELETE", "${holiday.dateIso} ${holiday.name}", null, actor)
    }

    suspend fun addDefectType(name: String, actor: String) = withContext(Dispatchers.IO) {
        val d = DefectTypeEntity(name = name.trim(), active = true)
        master.insertDefectType(d)
        audit("defect_types", d.id, "INSERT", null, d.name, actor)
    }

    suspend fun toggleDefectType(d: DefectTypeEntity, actor: String) = withContext(Dispatchers.IO) {
        val updated = d.copy(active = !d.active)
        master.insertDefectType(updated)
        audit("defect_types", d.id, "UPDATE", "active=${d.active}", "active=${updated.active}", actor)
    }

    suspend fun addNptReason(name: String, actor: String) = withContext(Dispatchers.IO) {
        val r = NptReasonEntity(name = name.trim(), active = true)
        master.insertNptReason(r)
        audit("npt_reasons", r.id, "INSERT", null, r.name, actor)
    }

    suspend fun toggleNptReason(r: NptReasonEntity, actor: String) = withContext(Dispatchers.IO) {
        val updated = r.copy(active = !r.active)
        master.insertNptReason(updated)
        audit("npt_reasons", r.id, "UPDATE", "active=${r.active}", "active=${updated.active}", actor)
    }

    suspend fun createOrder(order: OrderStyleEntity, actor: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            planning.insertOrder(order)
            val initialSmv = 18.0
            val std = IeStyleStandardEntity(
                orderStyleId = order.id,
                version = 1,
                smv = initialSmv,
                targetEffPct = IeFormulaEngine.peakPlanEffByTier(order.complexity, initialSmv),
                learningCurveCsv = IeFormulaEngine.newStylePlanningLadder(initialSmv).joinToString(","),
                cotMin = IeFormulaEngine.lineFeedingTimeMinutes(initialSmv, order.complexity == "CRITICAL").toInt(),
                status = "DRAFT",
            )
            planning.insertStandard(std)
            audit("orders_styles", order.id, "INSERT", null, "${order.styleId}/${order.poNo} qty=${order.qty} ex=${order.exFactoryIso}", actor)
        }
    }

    suspend fun updateOrderStatus(order: OrderStyleEntity, newStatus: String, actor: String) =
        withContext(Dispatchers.IO) {
            val updated = order.copy(status = newStatus)
            planning.updateOrder(updated)
            audit("orders_styles", order.id, "UPDATE", "status=${order.status}", "status=$newStatus", actor)
        }

    suspend fun deleteOrder(order: OrderStyleEntity, actor: String, accessToken: String?): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                if (accessToken != null && SupabaseRemoteClient.isConfigured) {
                    SupabaseRemoteClient.deleteOrderCascade(accessToken, order.id).getOrThrow()
                }
                floor.deleteQcForOrder(order.id)
                floor.deleteProductionForOrder(order.id)
                floor.deleteWipForOrder(order.id)
                planning.deletePlansForOrder(order.id)
                planning.deleteTaForOrder(order.id)
                planning.deleteOperationsForOrder(order.id)
                planning.deleteStandardsForOrder(order.id)
                planning.deleteOrder(order.id)
                audit("orders_styles", order.id, "DELETE", "${order.styleId}/${order.poNo}", null, actor)
            }
        }

    suspend fun saveObOperation(op: ObOperationEntity, standard: IeStyleStandardEntity, allOpsForStd: List<ObOperationEntity>, actor: String) =
        withContext(Dispatchers.IO) {
            planning.insertOperation(op)
            val newList = allOpsForStd.filter { it.id != op.id } + op
            val totalSmv = newList.sumOf { it.smv }
            val updatedStd = standard.copy(smv = totalSmv, status = "DRAFT", approvedBy = null, approvedAt = null)
            planning.updateStandard(updatedStd)
            audit("ie_style_standards", standard.id, "UPDATE_OB", "smv=${standard.smv}", "smv=${"%.2f".format(totalSmv)} (op=${op.name})", actor)
        }

    suspend fun deleteObOperation(op: ObOperationEntity, standard: IeStyleStandardEntity, allOpsForStd: List<ObOperationEntity>, actor: String) =
        withContext(Dispatchers.IO) {
            planning.deleteOperation(op.id)
            val remaining = allOpsForStd.filter { it.id != op.id }
            val totalSmv = if (remaining.isNotEmpty()) {
                IeFormulaEngine.sumOperationSmv(remaining.map { it.smv })
            } else {
                standard.smv.coerceAtLeast(0.5)
            }
            planning.updateStandard(standard.copy(smv = totalSmv, status = "DRAFT", approvedBy = null, approvedAt = null))
            audit("ob_operations", op.id, "DELETE", op.name, null, actor)
        }

    suspend fun updateStandardParams(
        standard: IeStyleStandardEntity,
        targetEffPct: Double,
        learningCurveCsv: String,
        cotMin: Int,
        actor: String,
    ) = withContext(Dispatchers.IO) {
        val updated = standard.copy(
            targetEffPct = targetEffPct,
            learningCurveCsv = learningCurveCsv,
            cotMin = cotMin,
        )
        planning.updateStandard(updated)
        audit(
            "ie_style_standards",
            standard.id,
            "UPDATE",
            "eff=${standard.targetEffPct},curve=${standard.learningCurveCsv},cot=${standard.cotMin}",
            "eff=$targetEffPct,curve=$learningCurveCsv,cot=$cotMin",
            actor,
        )
    }

    suspend fun approveStandard(
        standard: IeStyleStandardEntity,
        opsForStd: List<ObOperationEntity>,
        tierEffPct: Double,
        approver: String,
    ): Result<Double> = withContext(Dispatchers.IO) {
        val smvs = opsForStd.map { it.smv }
        if (!IeFormulaEngine.canApproveStandard(smvs)) {
            return@withContext Result.failure(
                IllegalStateException("SMV cannot be approved without operations. Add OB operations first."),
            )
        }
        val opSum = IeFormulaEngine.sumOperationSmv(smvs)
        val updated = standard.copy(
            smv = opSum,
            targetEffPct = tierEffPct,
            status = "APPROVED",
            approvedBy = approver,
            approvedAt = ErpDate.timestampNow(),
        )
        planning.updateStandard(updated)
        audit("ie_style_standards", standard.id, "APPROVE", "status=${standard.status}", "status=APPROVED smv=$opSum eff=$tierEffPct", approver)
        Result.success(opSum)
    }

    suspend fun createLinePlan(plan: LineLoadingPlanEntity, actor: String) = withContext(Dispatchers.IO) {
        planning.insertPlan(plan)
        audit("line_loading_plans", plan.id, "INSERT", null, "Line ${plan.lineCode} ${plan.styleCode} start=${plan.startDateIso} end=${plan.projectedEndIso}", actor)
    }

    suspend fun deleteLinePlan(plan: LineLoadingPlanEntity, actor: String) = withContext(Dispatchers.IO) {
        planning.deletePlan(plan.id)
        audit("line_loading_plans", plan.id, "DELETE", "Line ${plan.lineCode} ${plan.styleCode}", null, actor)
    }

    suspend fun saveHourlyProduction(entry: HourlyProductionEntity, actor: String) = withContext(Dispatchers.IO) {
        floor.upsertProduction(entry)
        audit(
            "hourly_production",
            entry.id,
            "UPSERT_OFFLINE",
            null,
            "L${entry.lineCode} ${entry.styleCode} ${entry.hourSlot} good=${entry.goodQty} M=${entry.operators + entry.helpers} npt=${entry.nptMin} sync=${entry.syncStatus}",
            actor,
        )
    }

    suspend fun deleteHourlyProduction(entry: HourlyProductionEntity, actor: String, accessToken: String?) =
        withContext(Dispatchers.IO) {
            if (accessToken != null && SupabaseRemoteClient.isConfigured && entry.syncStatus == SyncStatus.SYNCED) {
                SupabaseRemoteClient.deleteHourlyProduction(accessToken, entry.id)
            }
            floor.deleteProduction(entry.id)
            audit(
                "hourly_production",
                entry.id,
                "DELETE",
                "L${entry.lineCode} ${entry.styleCode} ${entry.hourSlot} good=${entry.goodQty}",
                null,
                actor,
            )
        }

    suspend fun saveQcInspection(entry: QcInspectionEntity, actor: String) = withContext(Dispatchers.IO) {
        floor.upsertQcInspection(entry)
        audit(
            "qc_inspections",
            entry.id,
            "UPSERT_OFFLINE",
            null,
            "L${entry.lineCode} ${entry.styleCode} ${entry.hourSlot} chk=${entry.checked} pass=${entry.passQty} alt=${entry.alterQty} rej=${entry.rejectQty} def=${entry.totalDefects}",
            actor,
        )
    }

    suspend fun saveWipLog(entry: WipStageLogEntity, actor: String) = withContext(Dispatchers.IO) {
        floor.upsertWipLog(entry)
        audit(
            "wip_stage_logs",
            entry.id,
            "UPSERT_OFFLINE",
            null,
            "${entry.styleCode} ${entry.stage} color=${entry.color} qty=${entry.qty} date=${entry.dateIso}",
            actor,
        )
    }

    suspend fun deleteWipLog(entry: WipStageLogEntity, actor: String, accessToken: String?): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                if (accessToken != null && SupabaseRemoteClient.isConfigured && entry.syncStatus == SyncStatus.SYNCED) {
                    SupabaseRemoteClient.deleteWipStageLog(accessToken, entry.id).getOrThrow()
                }
                floor.deleteWipLog(entry.id)
                audit("wip_stage_logs", entry.id, "DELETE", "${entry.styleCode} ${entry.stage} qty=${entry.qty}", null, actor)
            }
        }

    suspend fun saveTaMilestone(entry: TaMilestoneEntity, actor: String) = withContext(Dispatchers.IO) {
        planning.upsertTaMilestone(entry)
        audit("ta_milestones", entry.id, "UPSERT_OFFLINE", null, "${entry.styleCode} #${entry.seq} ${entry.activity} (${entry.status})", actor)
    }

    suspend fun deleteTaMilestone(entry: TaMilestoneEntity, actor: String, accessToken: String?) =
        withContext(Dispatchers.IO) {
            if (accessToken != null && SupabaseRemoteClient.isConfigured && entry.syncStatus == SyncStatus.SYNCED) {
                SupabaseRemoteClient.deleteTaMilestone(accessToken, entry.id)
            }
            planning.deleteTaMilestone(entry.id)
            audit("ta_milestones", entry.id, "DELETE", "${entry.styleCode} #${entry.seq} ${entry.activity}", null, actor)
        }

    suspend fun saveRiskAnalysisItem(item: RiskAnalysisItemEntity, actor: String) = withContext(Dispatchers.IO) {
        planning.upsertRiskAnalysisItem(item)
        audit("risk_analysis_items", item.id, "UPSERT_OFFLINE", null, "L${item.lineCode} ${item.slotType} (${item.styleCode})", actor)
    }

    /**
     * Pulls latest live workspace from Supabase and merges into Room while preserving any
     * unsynced local PENDING / FAILED / CONFLICT entries so floor data is never lost.
     */
    suspend fun pullFromSupabase(accessToken: String, isAdmin: Boolean, actor: String): Result<Int> =
        withContext(Dispatchers.IO) {
            SupabaseRemoteClient.pullWorkspaceSnapshot(accessToken, isAdmin).map { snap ->
                // Clean up leftover demo seed rows stuck in PENDING/FAILED from older builds
                // (never touches real offline user entries created on live Supabase IDs).
                (floor.getProductionBySyncStatus(SyncStatus.PENDING) +
                    floor.getProductionBySyncStatus(SyncStatus.FAILED))
                    .filter { it.enteredBy.endsWith("@factory.com") || it.orderStyleId.startsWith("ord-") }
                    .forEach { floor.deleteProduction(it.id) }
                (floor.getQcBySyncStatus(SyncStatus.PENDING) +
                    floor.getQcBySyncStatus(SyncStatus.FAILED))
                    .filter { it.enteredBy.endsWith("@factory.com") || it.orderStyleId.startsWith("ord-") }
                    .forEach { floor.deleteQc(it.id) }
                (floor.getWipBySyncStatus(SyncStatus.PENDING) +
                    floor.getWipBySyncStatus(SyncStatus.FAILED))
                    .filter { it.id.startsWith("wip-") || it.orderStyleId.startsWith("ord-") }
                    .forEach { floor.deleteWipLog(it.id) }

                val unsyncedProdKeys = (floor.getProductionBySyncStatus(SyncStatus.PENDING) +
                    floor.getProductionBySyncStatus(SyncStatus.FAILED) +
                    floor.getProductionBySyncStatus(SyncStatus.CONFLICT))
                    .map { "${it.lineId}|${it.orderStyleId}|${it.dateIso}|${it.hourSlot}" }
                    .toSet()
                val unsyncedQcKeys = (floor.getQcBySyncStatus(SyncStatus.PENDING) +
                    floor.getQcBySyncStatus(SyncStatus.FAILED) +
                    floor.getQcBySyncStatus(SyncStatus.CONFLICT))
                    .map { "${it.lineId}|${it.orderStyleId}|${it.dateIso}|${it.hourSlot}" }
                    .toSet()
                val unsyncedWipIds = (floor.getWipBySyncStatus(SyncStatus.PENDING) +
                    floor.getWipBySyncStatus(SyncStatus.FAILED))
                    .map { it.id }
                    .toSet()
                val unsyncedTaIds = (planning.getTaBySyncStatus(SyncStatus.PENDING) +
                    planning.getTaBySyncStatus(SyncStatus.FAILED))
                    .map { it.id }
                    .toSet()
                val unsyncedRiskKeys = (planning.getRiskBySyncStatus(SyncStatus.PENDING) +
                    planning.getRiskBySyncStatus(SyncStatus.FAILED))
                    .map { "${it.lineId}|${it.slotType}" }
                    .toSet()

                master.clearFloors()
                snap.floors.forEach { master.insertFloor(it) }
                master.clearLines()
                snap.lines.forEach { master.insertLine(it) }
                master.clearShifts()
                snap.shifts.forEach { master.insertShift(it) }
                master.clearHolidays()
                snap.holidays.forEach { master.insertHoliday(it) }
                master.clearDefectTypes()
                snap.defectTypes.forEach { master.insertDefectType(it) }
                master.clearNptReasons()
                snap.nptReasons.forEach { master.insertNptReason(it) }
                snap.profiles.forEach { master.insertProfile(it) }

                planning.clearPlans()
                planning.clearOperations()
                planning.clearStandards()
                planning.clearOrders()
                snap.orders.forEach { planning.upsertOrder(it) }
                snap.standards.forEach { planning.insertStandard(it) }
                snap.operations.forEach { planning.insertOperation(it) }
                snap.plans.forEach { planning.insertPlan(it) }

                planning.clearSyncedTaMilestones()
                snap.taMilestones.forEach { row ->
                    if (row.id !in unsyncedTaIds) {
                        planning.upsertTaMilestone(row)
                    }
                }

                planning.clearSyncedRiskAnalysis()
                snap.riskAnalysisItems.forEach { row ->
                    val key = "${row.lineId}|${row.slotType}"
                    if (key !in unsyncedRiskKeys) {
                        planning.upsertRiskAnalysisItem(row)
                    }
                }

                floor.clearSyncedProduction()
                snap.production.forEach { row ->
                    val key = "${row.lineId}|${row.orderStyleId}|${row.dateIso}|${row.hourSlot}"
                    if (key !in unsyncedProdKeys) {
                        floor.upsertProduction(row)
                    }
                }

                floor.clearSyncedQc()
                snap.qcInspections.forEach { row ->
                    val key = "${row.lineId}|${row.orderStyleId}|${row.dateIso}|${row.hourSlot}"
                    if (key !in unsyncedQcKeys) {
                        floor.upsertQcInspection(row)
                    }
                }

                floor.clearSyncedWipLogs()
                snap.wipLogs.forEach { row ->
                    if (row.id !in unsyncedWipIds) {
                        floor.upsertWipLog(row)
                    }
                }

                val totalPulled = snap.orders.size + snap.production.size + snap.qcInspections.size +
                    snap.wipLogs.size + snap.taMilestones.size + snap.riskAnalysisItems.size
                audit("supabase_sync", UUID.randomUUID().toString(), "PULL_SNAPSHOT", null, "orders=${snap.orders.size},prod=${snap.production.size},qc=${snap.qcInspections.size},wip=${snap.wipLogs.size},ta=${snap.taMilestones.size},risk=${snap.riskAnalysisItems.size}", actor)
                totalPulled
            }
        }

    /**
     * Executes idempotent sync queue processing per TRD v1.1 Section 6.
     * When Supabase secrets are configured and user has a live session token, pushes directly
     * to Supabase (`upsert_offline_production_log` RPC, `qc_inspections`, and `wip_stage_logs`).
     * Otherwise marks entries locally in preview mode.
     */
    suspend fun syncPendingQueue(isOnline: Boolean, actor: String, accessToken: String? = null): SyncSummary =
        withContext(Dispatchers.IO) {
            if (!isOnline) return@withContext SyncSummary(0, 0, 0)
            var syncedCount = 0
            var conflictCount = 0
            var failedCount = 0

            val liveCloud = SupabaseRemoteClient.isConfigured && !accessToken.isNullOrBlank()
            val nptIdByName = if (liveCloud) master.getAllNptReasons().associate { it.name to it.id } else emptyMap()
            val defectIdByName = if (liveCloud) master.getAllDefectTypes().associate { it.name to it.id } else emptyMap()

            val pendingProd = floor.getProductionBySyncStatus(SyncStatus.PENDING) +
                floor.getProductionBySyncStatus(SyncStatus.FAILED)
            pendingProd.forEach { entry ->
                if (liveCloud && accessToken != null) {
                    val baseVer = (entry.version - 1).coerceAtLeast(0)
                    when (val res = SupabaseRemoteClient.pushHourlyProduction(accessToken, entry, entry.nptReasonName?.let { nptIdByName[it] }, baseVer)) {
                        is RemoteProdSyncResult.Synced -> {
                            floor.upsertProduction(
                                entry.copy(
                                    syncStatus = SyncStatus.SYNCED,
                                    version = res.version,
                                    serverSnapshot = null,
                                    updatedAt = ErpDate.timestampNow(),
                                )
                            )
                            syncedCount++
                        }
                        is RemoteProdSyncResult.Conflict -> {
                            floor.upsertProduction(
                                entry.copy(
                                    syncStatus = SyncStatus.CONFLICT,
                                    serverSnapshot = "goodQty=${res.serverGoodQty}|nptMin=${res.serverNptMin}|version=${res.serverVersion}",
                                    updatedAt = ErpDate.timestampNow(),
                                )
                            )
                            conflictCount++
                        }
                        is RemoteProdSyncResult.Failed -> {
                            floor.upsertProduction(entry.copy(syncStatus = SyncStatus.FAILED, updatedAt = ErpDate.timestampNow()))
                            failedCount++
                        }
                    }
                } else {
                    if (entry.serverSnapshot != null && entry.syncStatus != SyncStatus.SYNCED) {
                        floor.upsertProduction(entry.copy(syncStatus = SyncStatus.CONFLICT, updatedAt = ErpDate.timestampNow()))
                        conflictCount++
                    } else {
                        floor.upsertProduction(
                            entry.copy(
                                syncStatus = SyncStatus.SYNCED,
                                version = entry.version + 1,
                                updatedAt = ErpDate.timestampNow(),
                            )
                        )
                        syncedCount++
                    }
                }
            }

            val pendingQc = floor.getQcBySyncStatus(SyncStatus.PENDING) +
                floor.getQcBySyncStatus(SyncStatus.FAILED)
            pendingQc.forEach { entry ->
                if (liveCloud && accessToken != null) {
                    val res = SupabaseRemoteClient.pushQcInspection(accessToken, entry, defectIdByName)
                    if (res.isSuccess) {
                        floor.upsertQcInspection(
                            entry.copy(
                                syncStatus = SyncStatus.SYNCED,
                                version = entry.version + 1,
                                serverSnapshot = null,
                                updatedAt = ErpDate.timestampNow(),
                            )
                        )
                        syncedCount++
                    } else {
                        floor.upsertQcInspection(entry.copy(syncStatus = SyncStatus.FAILED, updatedAt = ErpDate.timestampNow()))
                        failedCount++
                    }
                } else {
                    if (entry.serverSnapshot != null && entry.syncStatus != SyncStatus.SYNCED) {
                        floor.upsertQcInspection(entry.copy(syncStatus = SyncStatus.CONFLICT, updatedAt = ErpDate.timestampNow()))
                        conflictCount++
                    } else {
                        floor.upsertQcInspection(
                            entry.copy(
                                syncStatus = SyncStatus.SYNCED,
                                version = entry.version + 1,
                                updatedAt = ErpDate.timestampNow(),
                            )
                        )
                        syncedCount++
                    }
                }
            }

            val pendingWip = floor.getWipBySyncStatus(SyncStatus.PENDING) +
                floor.getWipBySyncStatus(SyncStatus.FAILED)
            pendingWip.forEach { entry ->
                if (liveCloud && accessToken != null) {
                    val res = SupabaseRemoteClient.pushWipStageLog(accessToken, entry)
                    if (res.isSuccess) {
                        floor.upsertWipLog(entry.copy(syncStatus = SyncStatus.SYNCED, updatedAt = ErpDate.timestampNow()))
                        syncedCount++
                    } else {
                        floor.upsertWipLog(entry.copy(syncStatus = SyncStatus.FAILED, updatedAt = ErpDate.timestampNow()))
                        failedCount++
                    }
                } else {
                    floor.upsertWipLog(entry.copy(syncStatus = SyncStatus.SYNCED, updatedAt = ErpDate.timestampNow()))
                    syncedCount++
                }
            }

            val pendingTa = planning.getTaBySyncStatus(SyncStatus.PENDING) +
                planning.getTaBySyncStatus(SyncStatus.FAILED)
            pendingTa.forEach { entry ->
                if (liveCloud && accessToken != null) {
                    val res = SupabaseRemoteClient.pushTaMilestone(accessToken, entry)
                    if (res.isSuccess) {
                        planning.upsertTaMilestone(entry.copy(syncStatus = SyncStatus.SYNCED, updatedAt = ErpDate.timestampNow()))
                        syncedCount++
                    } else {
                        planning.upsertTaMilestone(entry.copy(syncStatus = SyncStatus.FAILED, updatedAt = ErpDate.timestampNow()))
                        failedCount++
                    }
                } else {
                    planning.upsertTaMilestone(entry.copy(syncStatus = SyncStatus.SYNCED, updatedAt = ErpDate.timestampNow()))
                    syncedCount++
                }
            }

            val pendingRisk = planning.getRiskBySyncStatus(SyncStatus.PENDING) +
                planning.getRiskBySyncStatus(SyncStatus.FAILED)
            pendingRisk.forEach { item ->
                if (liveCloud && accessToken != null) {
                    val res = SupabaseRemoteClient.pushRiskAnalysisItem(accessToken, item)
                    if (res.isSuccess) {
                        planning.upsertRiskAnalysisItem(item.copy(syncStatus = SyncStatus.SYNCED, updatedAt = ErpDate.timestampNow()))
                        syncedCount++
                    } else {
                        planning.upsertRiskAnalysisItem(item.copy(syncStatus = SyncStatus.FAILED, updatedAt = ErpDate.timestampNow()))
                        failedCount++
                    }
                } else {
                    planning.upsertRiskAnalysisItem(item.copy(syncStatus = SyncStatus.SYNCED, updatedAt = ErpDate.timestampNow()))
                    syncedCount++
                }
            }

            if (syncedCount > 0 || conflictCount > 0 || failedCount > 0) {
                audit(
                    "sync_queue",
                    UUID.randomUUID().toString(),
                    if (liveCloud) "SYNC_SUPABASE" else "SYNC_BATCH",
                    null,
                    "synced=$syncedCount,conflicts=$conflictCount,failed=$failedCount",
                    actor,
                )
            }
            SyncSummary(syncedCount, conflictCount, failedCount)
        }

    /** Creates a controlled conflict scenario so managers/QA can verify conflict resolution UI. */
    suspend fun simulateProductionConflict(entry: HourlyProductionEntity, actor: String) = withContext(Dispatchers.IO) {
        val serverQty = (entry.goodQty - 12).coerceAtLeast(0)
        val serverNpt = entry.nptMin + 15
        val conflict = entry.copy(
            syncStatus = SyncStatus.CONFLICT,
            serverSnapshot = "goodQty=$serverQty|nptMin=$serverNpt|version=${entry.version + 1}",
            updatedAt = ErpDate.timestampNow(),
        )
        floor.upsertProduction(conflict)
        audit("hourly_production", entry.id, "CONFLICT_DETECTED", "local good=${entry.goodQty}", "server good=$serverQty", actor)
    }

    suspend fun resolveProductionConflict(entry: HourlyProductionEntity, keepLocal: Boolean, actor: String) =
        withContext(Dispatchers.IO) {
            val resolved = if (keepLocal) {
                entry.copy(
                    syncStatus = SyncStatus.SYNCED,
                    serverSnapshot = null,
                    version = entry.version + 2,
                    updatedAt = ErpDate.timestampNow(),
                )
            } else {
                val parsedQty = entry.serverSnapshot?.substringAfter("goodQty=")?.substringBefore("|")?.toIntOrNull() ?: entry.goodQty
                val parsedNpt = entry.serverSnapshot?.substringAfter("nptMin=")?.substringBefore("|")?.toIntOrNull() ?: entry.nptMin
                entry.copy(
                    goodQty = parsedQty,
                    nptMin = parsedNpt,
                    syncStatus = SyncStatus.SYNCED,
                    serverSnapshot = null,
                    version = entry.version + 2,
                    updatedAt = ErpDate.timestampNow(),
                )
            }
            floor.upsertProduction(resolved)
            audit(
                "hourly_production",
                entry.id,
                if (keepLocal) "CONFLICT_KEEP_LOCAL" else "CONFLICT_KEEP_SERVER",
                "good=${entry.goodQty},npt=${entry.nptMin}",
                "good=${resolved.goodQty},npt=${resolved.nptMin}",
                actor,
            )
        }

    suspend fun audit(
        tableName: String,
        recordId: String,
        action: String,
        oldValue: String?,
        newValue: String?,
        changedBy: String,
    ) = withContext(Dispatchers.IO) {
        floor.appendAuditLog(
            AuditLogEntity(
                tableName = tableName,
                recordId = recordId,
                action = action,
                oldValue = oldValue,
                newValue = newValue,
                changedBy = changedBy,
                occurredAt = ErpDate.timestampNow(),
            )
        )
    }

    /** Seeds realistic factory data once when DB is empty (aligned with Audit Report math & TRD v1.1). */
    suspend fun seedIfEmpty() = withContext(Dispatchers.IO) {
        if (master.countLines() > 0) return@withContext
        val now = ErpDate.timestampNow()
        val today = ErpDate.today()

        // Floors
        val f1 = UnitFloorEntity(id = "floor-1f", name = "Floor 1 (Woven)", createdAt = now)
        val f2 = UnitFloorEntity(id = "floor-2f", name = "Floor 2 (Woven & Knit)", createdAt = now)
        master.insertFloor(f1)
        master.insertFloor(f2)

        // Sewing lines A–D (machines >= operators so layout is physically realistic per Audit Report!)
        val lineA = SewingLineEntity("line-a", "A", f1.id, f1.name, machines = 38, stdOperators = 30, stdHelpers = 5, active = true)
        val lineB = SewingLineEntity("line-b", "B", f1.id, f1.name, machines = 42, stdOperators = 34, stdHelpers = 6, active = true)
        val lineC = SewingLineEntity("line-c", "C", f2.id, f2.name, machines = 44, stdOperators = 36, stdHelpers = 6, active = true)
        val lineD = SewingLineEntity("line-d", "D", f2.id, f2.name, machines = 40, stdOperators = 32, stdHelpers = 6, active = true)
        listOf(lineA, lineB, lineC, lineD).forEach { master.insertLine(it) }

        // Shifts (08:00–17:00 with 60 min break = 8.0h net; +2h OT = 10.0h planned per Audit Report)
        val dayShift = ShiftEntity("shift-day", "Day Shift (Base 8h)", "08:00", "17:00", breakMin = 60, netHours = 8.0, crossesMidnight = false, active = true)
        val dayOtShift = ShiftEntity("shift-ot", "Day + 2h OT (10h)", "08:00", "19:00", breakMin = 60, netHours = 10.0, crossesMidnight = false, active = true)
        val eveningShift = ShiftEntity("shift-eve", "Evening Shift", "19:00", "22:30", breakMin = 30, netHours = 3.0, crossesMidnight = false, active = true)
        val nightShift = ShiftEntity("shift-night", "Night Shift (Config)", "22:30", "03:00", breakMin = 30, netHours = 4.0, crossesMidnight = true, active = false)
        listOf(dayShift, dayOtShift, eveningShift, nightShift).forEach { master.insertShift(it) }

        // Holidays (Friday weekly off is automatic in ErpDate; add national/factory holidays)
        listOf(
            HolidayEntity("hol-1", ErpDate.addDays(today, 9), "Victory Day"),
            HolidayEntity("hol-2", ErpDate.addDays(today, 22), "Maintenance Shutdown"),
        ).forEach { master.insertHoliday(it) }

        // Defect types & NPT reasons
        listOf(
            "Broken Stitch", "Skip Stitch", "Open Seam", "Puckering", "Oil Stain",
            "Uneven Hem", "Needle Cut", "Shade Variation",
        ).forEachIndexed { idx, name ->
            master.insertDefectType(DefectTypeEntity("def-${idx + 1}", name, true))
        }
        listOf(
            "Machine Breakdown", "Thread Breakage", "Bundle Waiting",
            "Power Interruption", "Quality Rework", "Style Changeover",
        ).forEachIndexed { idx, name ->
            master.insertNptReason(NptReasonEntity("npt-${idx + 1}", name, true))
        }

        // Seeded user profiles (NO role dropdown on login — role comes from profile!)
        listOf(
            UserProfileEntity("usr-admin", "admin@factory.com", "Rahim Uddin", UserRole.ADMIN.code, true, "A,B,C,D", "email"),
            UserProfileEntity("usr-planner", "planner@factory.com", "Nusrat Jahan", UserRole.PLANNER.code, true, "", "email"),
            UserProfileEntity("usr-ie", "ie@factory.com", "Tanvir Ahmed", UserRole.IE.code, true, "", "email"),
            UserProfileEntity("usr-supa", "sup.a@factory.com", "Kamrul Hasan", UserRole.SUPERVISOR.code, true, "A", "email"),
            UserProfileEntity("usr-qca", "qc.a@factory.com", "Farhana Akter", UserRole.QC.code, true, "A", "google"),
            UserProfileEntity("usr-viewer", "viewer@factory.com", "Board Viewer", UserRole.VIEWER.code, true, "", "email"),
            UserProfileEntity("usr-pending", "new.user@factory.com", "Sadia Islam", UserRole.VIEWER.code, false, "", "google"),
        ).forEach { master.insertProfile(it) }

        // Orders & Styles (Woven + Knit)
        val o1 = OrderStyleEntity("ord-1", "Northstar Apparel", "ST-1045", "PO-7788", "Woven Shirt", "WOVEN", "SEMI_CRITICAL", 10_000, ErpDate.addDays(today, 14), status = "Running", createdAt = now)
        val o2 = OrderStyleEntity("ord-2", "Zara Ltd", "ST-1046", "PO-7789", "Chino Trousers", "WOVEN", "CRITICAL", 12_500, ErpDate.addDays(today, 18), status = "Planned", createdAt = now)
        val o3 = OrderStyleEntity("ord-3", "H&M Studio", "ST-1047", "PO-7790", "Oxford Shirt", "WOVEN", "SEMI_CRITICAL", 14_000, ErpDate.addDays(today, 12), status = "In Planning", createdAt = now)
        val o4 = OrderStyleEntity("ord-4", "Next Wear", "ST-1048", "PO-7791", "Pique Polo", "KNIT", "BASIC", 8_500, ErpDate.addDays(today, 25), gsm = 220.0, diaInch = 36.0, lossPct = 6.0, bodyAreaM2 = 0.88, status = "Planned", createdAt = now)
        val o5 = OrderStyleEntity("ord-5", "Uniqlo Basic", "ST-1049", "PO-7792", "Poplin Shirt", "WOVEN", "SEMI_CRITICAL", 9_000, ErpDate.addDays(today, 30), status = "Open", createdAt = now)
        listOf(o1, o2, o3, o4, o5).forEach { planning.insertOrder(it) }

        // IE Style Standards aligned with tier Peak Plan Eff (Basic 65% / Semi-Critical 55% / Critical 50%)
        val s1 = IeStyleStandardEntity("std-1", o1.id, 1, smv = 18.0, targetEffPct = IeFormulaEngine.peakPlanEffByTier(o1.complexity, 18.0), learningCurveCsv = "50,70,80,100", cotMin = 360, status = "APPROVED", approvedBy = "Tanvir Ahmed", approvedAt = now)
        val s2 = IeStyleStandardEntity("std-2", o2.id, 1, smv = 22.0, targetEffPct = IeFormulaEngine.peakPlanEffByTier(o2.complexity, 22.0), learningCurveCsv = "40,60,80,100", cotMin = 440, status = "APPROVED", approvedBy = "Tanvir Ahmed", approvedAt = now)
        val s3 = IeStyleStandardEntity("std-3", o3.id, 1, smv = 16.5, targetEffPct = IeFormulaEngine.peakPlanEffByTier(o3.complexity, 16.5), learningCurveCsv = "50,70,80,100", cotMin = 330, status = "APPROVED", approvedBy = "Tanvir Ahmed", approvedAt = now)
        val s4 = IeStyleStandardEntity("std-4", o4.id, 1, smv = 12.0, targetEffPct = IeFormulaEngine.peakPlanEffByTier(o4.complexity, 12.0), learningCurveCsv = "50,70,80,100", cotMin = 240, status = "APPROVED", approvedBy = "Tanvir Ahmed", approvedAt = now)
        val s5 = IeStyleStandardEntity("std-5", o5.id, 1, smv = 17.5, targetEffPct = IeFormulaEngine.peakPlanEffByTier(o5.complexity, 17.5), learningCurveCsv = "50,70,80,100", cotMin = 350, status = "DRAFT")
        listOf(s1, s2, s3, s4, s5).forEach { planning.insertStandard(it) }

        // Operation Bulletin for ST-1045 (sums EXACTLY to 18.00 min across 35 direct manpower!)
        val obOps = listOf(
            ObOperationEntity("ob-1", s1.id, 1, "Collar Join & Topstitch", "SNLS", 2.15, 4),
            ObOperationEntity("ob-2", s1.id, 2, "Cuff Making & Hem", "SNLS", 1.85, 4),
            ObOperationEntity("ob-3", s1.id, 3, "Front Placket Attach", "DNLS", 1.95, 3),
            ObOperationEntity("ob-4", s1.id, 4, "Pocket Set & Bartack", "SNLS", 1.60, 3),
            ObOperationEntity("ob-5", s1.id, 5, "Shoulder Join & Topstitch", "4T OL", 1.45, 3),
            ObOperationEntity("ob-6", s1.id, 6, "Sleeve Attach", "5T OL", 2.20, 4),
            ObOperationEntity("ob-7", s1.id, 7, "Side Seam Close", "FOFA", 2.10, 4),
            ObOperationEntity("ob-8", s1.id, 8, "Bottom Hem", "SNLS", 1.35, 3),
            ObOperationEntity("ob-9", s1.id, 9, "Buttonhole & Attach", "BH/BA", 1.85, 3),
            ObOperationEntity("ob-10", s1.id, 10, "Thread Trim & Check (Helper)", "Manual", 1.50, 4),
            // s2 (Chino Trousers, sum = 22.00 min)
            ObOperationEntity("ob-11", s2.id, 1, "Front Fly & Zipper Set", "SNLS", 4.50, 8),
            ObOperationEntity("ob-12", s2.id, 2, "Pocket & Welt Set", "DNLS", 5.50, 10),
            ObOperationEntity("ob-13", s2.id, 3, "Inseam & Outseam Join", "5T OL", 4.50, 8),
            ObOperationEntity("ob-14", s2.id, 4, "Waistband & Belt Loops", "Kansas", 4.50, 8),
            ObOperationEntity("ob-15", s2.id, 5, "Bottom Hem & Trim", "Bartack", 3.00, 6),
            // s3 (Oxford Shirt, sum = 16.50 min)
            ObOperationEntity("ob-16", s3.id, 1, "Collar & Placket Set", "SNLS", 4.50, 11),
            ObOperationEntity("ob-17", s3.id, 2, "Yoke, Shoulder & Sleeve", "5T OL", 4.50, 11),
            ObOperationEntity("ob-18", s3.id, 3, "Side Seam & Cuff Attach", "FOFA", 4.50, 11),
            ObOperationEntity("ob-19", s3.id, 4, "Hem, Button & Helper Trim", "BH/BA", 3.00, 9),
            // s4 (Pique Polo, sum = 12.00 min)
            ObOperationEntity("ob-20", s4.id, 1, "Polo Placket & Collar", "SNLS", 4.00, 13),
            ObOperationEntity("ob-21", s4.id, 2, "Shoulder & Sleeve Attach", "4T OL", 4.00, 13),
            ObOperationEntity("ob-22", s4.id, 3, "Side Seam, Hem & Trim", "Flatlock", 4.00, 12),
        )
        obOps.forEach { planning.insertOperation(it) }

        // Line Loading Plans (computed through IeFormulaEngine!)
        val holidaySet = setOf(ErpDate.addDays(today, 9), ErpDate.addDays(today, 22))
        val p1Ramp = IeFormulaEngine.calculateRampUp(o1.qty, lineA.totalManpower, dayOtShift.netHours, s1.targetEffPct, s1.smv, IeFormulaEngine.parseLearningCurve(s1.learningCurveCsv), ErpDate.addDays(today, -3), holidaySet, s1.cotMin.toDouble())
        val p2Ramp = IeFormulaEngine.calculateRampUp(o2.qty, lineB.totalManpower, dayOtShift.netHours, s2.targetEffPct, s2.smv, IeFormulaEngine.parseLearningCurve(s2.learningCurveCsv), today, holidaySet, s2.cotMin.toDouble())
        val p3Ramp = IeFormulaEngine.calculateRampUp(o3.qty, lineC.totalManpower, dayOtShift.netHours, s3.targetEffPct, s3.smv, IeFormulaEngine.parseLearningCurve(s3.learningCurveCsv), ErpDate.addDays(today, -2), holidaySet, s3.cotMin.toDouble())
        val p4Ramp = IeFormulaEngine.calculateRampUp(o4.qty, lineD.totalManpower, dayShift.netHours, s4.targetEffPct, s4.smv, IeFormulaEngine.parseLearningCurve(s4.learningCurveCsv), ErpDate.addDays(today, 2), holidaySet, s4.cotMin.toDouble())

        planning.insertPlan(LineLoadingPlanEntity("plan-1", lineA.id, "A", o1.id, o1.styleId, s1.id, dayOtShift.id, ErpDate.addDays(today, -3), o1.qty, p1Ramp.projectedEndDateIso, s1.cotMin, 87.5))
        planning.insertPlan(LineLoadingPlanEntity("plan-2", lineB.id, "B", o2.id, o2.styleId, s2.id, dayOtShift.id, today, o2.qty, p2Ramp.projectedEndDateIso, s2.cotMin, 102.0))
        planning.insertPlan(LineLoadingPlanEntity("plan-3", lineC.id, "C", o3.id, o3.styleId, s3.id, dayOtShift.id, ErpDate.addDays(today, -2), o3.qty, p3Ramp.projectedEndDateIso, s3.cotMin, 91.4))
        planning.insertPlan(LineLoadingPlanEntity("plan-4", lineD.id, "D", o4.id, o4.styleId, s4.id, dayShift.id, ErpDate.addDays(today, 2), o4.qty, p4Ramp.projectedEndDateIso, s4.cotMin, 78.2))

        // Realistic Hourly Production for today across Lines A-D (scaled properly for 4 lines!)
        val slots = listOf("08:00-09:00", "09:00-10:00", "10:00-11:00", "11:00-12:00", "13:00-14:00", "14:00-15:00")
        val prodSeed = listOf(
            // Line A: M=35 (30+5), target ~81/hr at 100% curve
            Triple(lineA to o1, listOf(78, 82, 80, 74, 84, 79), listOf(0, 0, 35, 120, 0, 40)),
            // Line B: M=40 (34+6)
            Triple(lineB to o2, listOf(66, 70, 68, 72, 65, 69), listOf(60, 0, 50, 0, 80, 20)),
            // Line C: M=42 (36+6)
            Triple(lineC to o3, listOf(102, 108, 104, 110, 106, 98), listOf(0, 0, 25, 0, 0, 70)),
            // Line D: M=38 (32+6)
            Triple(lineD to o4, listOf(115, 122, 118, 124, 120, 116), listOf(30, 0, 0, 0, 20, 0)),
        )
        val reasons = listOf("Machine Breakdown", "Bundle Waiting", "Thread Breakage", "Quality Rework")
        prodSeed.forEachIndexed { lineIdx, (lineOrder, qtys, npts) ->
            val (line, ord) = lineOrder
            slots.forEachIndexed { sIdx, slot ->
                val status = SyncStatus.SYNCED
                floor.upsertProduction(
                    HourlyProductionEntity(
                        lineId = line.id,
                        lineCode = line.code,
                        orderStyleId = ord.id,
                        styleCode = ord.styleId,
                        dateIso = today,
                        hourSlot = slot,
                        goodQty = qtys[sIdx],
                        operators = line.stdOperators,
                        helpers = line.stdHelpers,
                        nptMin = npts[sIdx],
                        nptReasonName = if (npts[sIdx] > 0) reasons[(lineIdx + sIdx) % reasons.size] else null,
                        remarks = if (npts[sIdx] >= 80) "Resolved with mechanic support" else "",
                        version = 1,
                        syncStatus = status,
                        enteredBy = "sup.${line.code.lowercase()}@factory.com",
                        updatedAt = now,
                    )
                )
            }
        }

        // Historical 5 working days (so Dashboard output-vs-target chart Mon..Sat is rich & real)
        val historyOffsets = listOf(-6, -5, -4, -3, -2, -1)
        val historyOutputs = listOf(2890, 3040, 2970, 3160, 3120, 3210)
        historyOffsets.forEachIndexed { idx, offset ->
            val d = ErpDate.addDays(today, offset)
            if (ErpDate.isWorkingDay(d, holidaySet)) {
                floor.upsertProduction(
                    HourlyProductionEntity(
                        lineId = lineA.id,
                        lineCode = "A",
                        orderStyleId = o1.id,
                        styleCode = o1.styleId,
                        dateIso = d,
                        hourSlot = "DAY-TOTAL",
                        goodQty = historyOutputs[idx] / 4,
                        operators = lineA.stdOperators,
                        helpers = lineA.stdHelpers,
                        nptMin = 420,
                        nptReasonName = "Bundle Waiting",
                        version = 1,
                        syncStatus = SyncStatus.SYNCED,
                        enteredBy = "admin@factory.com",
                        updatedAt = now,
                    )
                )
            }
        }

        // Realistic QC Inspections (pass + alter + reject == checked always!)
        val qcSeed = listOf(
            QcInspectionEntity(
                lineId = lineA.id, lineCode = "A", orderStyleId = o1.id, styleCode = o1.styleId,
                dateIso = today, hourSlot = "09:00-10:00",
                checked = 400, passQty = 372, alterQty = 20, rejectQty = 8, totalDefects = 36,
                defectBreakdownCsv = "Broken Stitch:14,Skip Stitch:9,Open Seam:7,Oil Stain:4,Puckering:2",
                syncStatus = SyncStatus.SYNCED, enteredBy = "qc.a@factory.com", updatedAt = now,
            ),
            QcInspectionEntity(
                lineId = lineB.id, lineCode = "B", orderStyleId = o2.id, styleCode = o2.styleId,
                dateIso = today, hourSlot = "10:00-11:00",
                checked = 250, passQty = 236, alterQty = 11, rejectQty = 3, totalDefects = 18,
                defectBreakdownCsv = "Open Seam:7,Broken Stitch:6,Uneven Hem:3,Puckering:2",
                syncStatus = SyncStatus.SYNCED, enteredBy = "qc.b@factory.com", updatedAt = now,
            ),
            QcInspectionEntity(
                lineId = lineC.id, lineCode = "C", orderStyleId = o3.id, styleCode = o3.styleId,
                dateIso = today, hourSlot = "11:00-12:00",
                checked = 320, passQty = 306, alterQty = 10, rejectQty = 4, totalDefects = 15,
                defectBreakdownCsv = "Skip Stitch:6,Broken Stitch:5,Oil Stain:4",
                syncStatus = SyncStatus.SYNCED, enteredBy = "qc.c@factory.com", updatedAt = now,
            ),
        )
        qcSeed.forEach { floor.upsertQcInspection(it) }

        // Seed realistic WIP Stage Logs (Sewing is auto-derived from hourly_production!)
        val wipSeed = listOf(
            WipStageLogEntity("wip-1", o1.id, o1.styleId, "CUTTING", "Navy", ErpDate.addDays(today, -3), 4200, "Initial cut panel batch", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-2", o1.id, o1.styleId, "INPUT", "Navy", ErpDate.addDays(today, -2), 3600, "Fed to Line A", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-3", o1.id, o1.styleId, "FINISHING", "Navy", ErpDate.addDays(today, -1), 1950, "Wash + Ironing", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-4", o1.id, o1.styleId, "PACKING", "Navy", today, 1400, "Carton packing", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-5", o1.id, o1.styleId, "SHIPMENT", "Navy", today, 850, "Partial 1st dispatch", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-6", o2.id, o2.styleId, "CUTTING", "Khaki", ErpDate.addDays(today, -1), 2400, "Cut batch #1", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-7", o2.id, o2.styleId, "INPUT", "Khaki", today, 1500, "Line B input", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-8", o3.id, o3.styleId, "CUTTING", "White", ErpDate.addDays(today, -2), 3100, "Oxford cutting", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-9", o3.id, o3.styleId, "INPUT", "White", ErpDate.addDays(today, -1), 2100, "Line C input", SyncStatus.SYNCED, now),
            WipStageLogEntity("wip-10", o3.id, o3.styleId, "FINISHING", "White", today, 520, "Finishing check", SyncStatus.SYNCED, now),
        )
        wipSeed.forEach { floor.upsertWipLog(it) }

        // Seed Planning SOPs (T&A Calendar + Weekly Risk Analysis) for offline parity
        val taSeed = listOf(
            TaMilestoneEntity("ta-1", o1.id, o1.styleId, 1, "Fabric In-House & Shade Check", "Order Confirmation", -20, ErpDate.addDays(today, -12), null, "DONE", "Approved 100%", "Store / Merch", SyncStatus.SYNCED, now),
            TaMilestoneEntity("ta-2", o1.id, o1.styleId, 2, "PP Sample & Bulk Pattern Release", "Fit Approval", -14, ErpDate.addDays(today, -8), null, "DONE", "Signed by buyer QA", "Sample Room", SyncStatus.SYNCED, now),
            TaMilestoneEntity("ta-3", o1.id, o1.styleId, 3, "Trims & Accessories Complete", "PO Placement", -7, ErpDate.addDays(today, -4), null, "DONE", "All cartons received", "Store", SyncStatus.SYNCED, now),
            TaMilestoneEntity("ta-4", o2.id, o2.styleId, 1, "Bulk Fabric Relaxation & Cutting Start", "PP Approval", -12, ErpDate.addDays(today, -3), null, "IN_PROGRESS", "First batch relaxed", "Cutting", SyncStatus.SYNCED, now),
            TaMilestoneEntity("ta-5", o2.id, o2.styleId, 2, "Special Folder & Attachment Setup", "OB Finalization", -5, ErpDate.addDays(today, -1), ErpDate.addDays(today, 1), "DELAYED", "Belt-loop folder pending", "IE / Maint", SyncStatus.SYNCED, now),
            TaMilestoneEntity("ta-6", o3.id, o3.styleId, 1, "Trims Inspection & Color Matching", "Fabric Receipt", -10, ErpDate.addDays(today, -1), null, "PENDING", "Waiting button lot", "Merchandising", SyncStatus.SYNCED, now),
        )
        taSeed.forEach { planning.upsertTaMilestone(it) }

        val riskSeed = listOf(
            RiskAnalysisItemEntity(
                id = "risk-a-run", lineId = lineA.id, lineCode = "A", slotType = "RUNNING",
                orderStyleId = o1.id, styleCode = o1.styleId,
                bpcdIso = ErpDate.addDays(today, -8), pcdIso = ErpDate.addDays(today, -6),
                sewStartIso = ErpDate.addDays(today, -3), sewCompleteIso = p1Ramp.projectedEndDateIso, shipDateIso = o1.exFactoryIso,
                patternStatus = "OK", sampleStatus = "OK", fabricsStatus = "OK", accessoriesStatus = "OK",
                machinesFoldersStatus = "OK", specialOpsStatus = "OK", embPrintStatus = "OK",
                remarks = "Running smooth on Line A", syncStatus = SyncStatus.SYNCED, updatedAt = now,
            ),
            RiskAnalysisItemEntity(
                id = "risk-b-run", lineId = lineB.id, lineCode = "B", slotType = "RUNNING",
                orderStyleId = o2.id, styleCode = o2.styleId,
                bpcdIso = ErpDate.addDays(today, -6), pcdIso = ErpDate.addDays(today, -4),
                sewStartIso = today, sewCompleteIso = p2Ramp.projectedEndDateIso, shipDateIso = o2.exFactoryIso,
                patternStatus = "OK", sampleStatus = "OK", fabricsStatus = "OK", accessoriesStatus = "WATCH",
                machinesFoldersStatus = "RISK", specialOpsStatus = "WATCH", embPrintStatus = "PENDING",
                remarks = "Belt-loop folder pending from maintenance", syncStatus = SyncStatus.SYNCED, updatedAt = now,
            ),
            RiskAnalysisItemEntity(
                id = "risk-c-n1", lineId = lineC.id, lineCode = "C", slotType = "NEXT_1",
                orderStyleId = o3.id, styleCode = o3.styleId,
                bpcdIso = ErpDate.addDays(today, -5), pcdIso = ErpDate.addDays(today, -3),
                sewStartIso = ErpDate.addDays(today, -2), sewCompleteIso = p3Ramp.projectedEndDateIso, shipDateIso = o3.exFactoryIso,
                patternStatus = "OK", sampleStatus = "OK", fabricsStatus = "WATCH", accessoriesStatus = "RISK",
                machinesFoldersStatus = "OK", specialOpsStatus = "OK", embPrintStatus = "OK",
                remarks = "Button lot confirmation awaited", syncStatus = SyncStatus.SYNCED, updatedAt = now,
            ),
            RiskAnalysisItemEntity(
                id = "risk-d-n1", lineId = lineD.id, lineCode = "D", slotType = "NEXT_1",
                orderStyleId = o4.id, styleCode = o4.styleId,
                bpcdIso = ErpDate.addDays(today, -3), pcdIso = ErpDate.addDays(today, -1),
                sewStartIso = ErpDate.addDays(today, 2), sewCompleteIso = p4Ramp.projectedEndDateIso, shipDateIso = o4.exFactoryIso,
                patternStatus = "OK", sampleStatus = "OK", fabricsStatus = "OK", accessoriesStatus = "OK",
                machinesFoldersStatus = "OK", specialOpsStatus = "PENDING", embPrintStatus = "WATCH",
                remarks = "Embroidery strike-off review due", syncStatus = SyncStatus.SYNCED, updatedAt = now,
            ),
        )
        riskSeed.forEach { planning.upsertRiskAnalysisItem(it) }

        // Initial audit trail entries
        audit("system", "seed-v1", "INITIALIZE", null, "Seeded Lines A-D, 4 shifts, 5 orders, OB for ST-1045 (18.00 min)", "system")
        audit("ie_style_standards", s1.id, "APPROVE", "status=DRAFT", "status=APPROVED smv=18.00 (M=35)", "Tanvir Ahmed")
        audit("line_loading_plans", "plan-2", "FLAG_OVERBOOKED", "util=89.0%", "util=102.0% (>100% alert)", "Nusrat Jahan")
    }
}

data class SyncSummary(
    val synced: Int,
    val conflicts: Int,
    val failed: Int,
)
