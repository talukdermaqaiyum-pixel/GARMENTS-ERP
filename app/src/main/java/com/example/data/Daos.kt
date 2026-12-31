package com.example.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface MasterDao {
    @Query("SELECT * FROM units_floors ORDER BY name")
    fun observeFloors(): Flow<List<UnitFloorEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertFloor(floor: UnitFloorEntity)

    @Query("SELECT * FROM sewing_lines ORDER BY code")
    fun observeLines(): Flow<List<SewingLineEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertLine(line: SewingLineEntity)

    @Update
    suspend fun updateLine(line: SewingLineEntity)

    @Query("DELETE FROM sewing_lines WHERE id = :id")
    suspend fun deleteLine(id: String)

    @Query("SELECT * FROM shifts ORDER BY startTime")
    fun observeShifts(): Flow<List<ShiftEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertShift(shift: ShiftEntity)

    @Query("DELETE FROM shifts WHERE id = :id")
    suspend fun deleteShift(id: String)

    @Query("SELECT * FROM holidays ORDER BY dateIso")
    fun observeHolidays(): Flow<List<HolidayEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertHoliday(holiday: HolidayEntity)

    @Query("DELETE FROM holidays WHERE id = :id")
    suspend fun deleteHoliday(id: String)

    @Query("SELECT * FROM defect_types ORDER BY name")
    fun observeDefectTypes(): Flow<List<DefectTypeEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertDefectType(defect: DefectTypeEntity)

    @Query("SELECT * FROM npt_reasons ORDER BY name")
    fun observeNptReasons(): Flow<List<NptReasonEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertNptReason(reason: NptReasonEntity)

    @Query("SELECT * FROM profiles ORDER BY fullName")
    fun observeProfiles(): Flow<List<UserProfileEntity>>

    @Query("SELECT * FROM profiles WHERE lower(email) = lower(:email) LIMIT 1")
    suspend fun findProfileByEmail(email: String): UserProfileEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertProfile(profile: UserProfileEntity)

    @Update
    suspend fun updateProfile(profile: UserProfileEntity)

    @Query("SELECT COUNT(*) FROM sewing_lines")
    suspend fun countLines(): Int

    @Query("SELECT * FROM defect_types")
    suspend fun getAllDefectTypes(): List<DefectTypeEntity>

    @Query("SELECT * FROM npt_reasons")
    suspend fun getAllNptReasons(): List<NptReasonEntity>

    @Query("DELETE FROM units_floors")
    suspend fun clearFloors()

    @Query("DELETE FROM sewing_lines")
    suspend fun clearLines()

    @Query("DELETE FROM shifts")
    suspend fun clearShifts()

    @Query("DELETE FROM holidays")
    suspend fun clearHolidays()

    @Query("DELETE FROM defect_types")
    suspend fun clearDefectTypes()

    @Query("DELETE FROM npt_reasons")
    suspend fun clearNptReasons()
}

@Dao
interface PlanningDao {
    @Query("SELECT * FROM orders_styles ORDER BY exFactoryIso ASC")
    fun observeOrders(): Flow<List<OrderStyleEntity>>

    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertOrder(order: OrderStyleEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertOrder(order: OrderStyleEntity)

    @Update
    suspend fun updateOrder(order: OrderStyleEntity)

    @Query("DELETE FROM orders_styles WHERE id = :id")
    suspend fun deleteOrder(id: String)

    @Query("DELETE FROM orders_styles")
    suspend fun clearOrders()

    @Query("SELECT * FROM ie_style_standards ORDER BY version DESC")
    fun observeStandards(): Flow<List<IeStyleStandardEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertStandard(standard: IeStyleStandardEntity)

    @Update
    suspend fun updateStandard(standard: IeStyleStandardEntity)

    @Query("DELETE FROM ie_style_standards WHERE orderStyleId = :orderId")
    suspend fun deleteStandardsForOrder(orderId: String)

    @Query("DELETE FROM ie_style_standards")
    suspend fun clearStandards()

    @Query("SELECT * FROM ob_operations ORDER BY seq ASC")
    fun observeOperations(): Flow<List<ObOperationEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertOperation(op: ObOperationEntity)

    @Query("DELETE FROM ob_operations WHERE id = :id")
    suspend fun deleteOperation(id: String)

    @Query("DELETE FROM ob_operations WHERE standardId IN (SELECT id FROM ie_style_standards WHERE orderStyleId = :orderId)")
    suspend fun deleteOperationsForOrder(orderId: String)

    @Query("DELETE FROM ob_operations")
    suspend fun clearOperations()

    @Query("SELECT * FROM line_loading_plans ORDER BY lineCode, startDateIso")
    fun observePlans(): Flow<List<LineLoadingPlanEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertPlan(plan: LineLoadingPlanEntity)

    @Query("DELETE FROM line_loading_plans WHERE id = :id")
    suspend fun deletePlan(id: String)

    @Query("DELETE FROM line_loading_plans WHERE orderStyleId = :orderId")
    suspend fun deletePlansForOrder(orderId: String)

    @Query("DELETE FROM line_loading_plans")
    suspend fun clearPlans()

    @Query("SELECT * FROM ta_milestones ORDER BY seq ASC, calendarDateIso ASC")
    fun observeTaMilestones(): Flow<List<TaMilestoneEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTaMilestone(entry: TaMilestoneEntity)

    @Query("DELETE FROM ta_milestones WHERE id = :id")
    suspend fun deleteTaMilestone(id: String)

    @Query("DELETE FROM ta_milestones WHERE orderStyleId = :orderId")
    suspend fun deleteTaForOrder(orderId: String)

    @Query("DELETE FROM ta_milestones WHERE syncStatus = 'SYNCED'")
    suspend fun clearSyncedTaMilestones()

    @Query("SELECT * FROM ta_milestones WHERE syncStatus = :status")
    suspend fun getTaBySyncStatus(status: String): List<TaMilestoneEntity>

    @Query("SELECT * FROM risk_analysis_items ORDER BY lineCode ASC, slotType ASC")
    fun observeRiskAnalysis(): Flow<List<RiskAnalysisItemEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRiskAnalysisItem(item: RiskAnalysisItemEntity)

    @Query("DELETE FROM risk_analysis_items WHERE syncStatus = 'SYNCED'")
    suspend fun clearSyncedRiskAnalysis()

    @Query("SELECT * FROM risk_analysis_items WHERE syncStatus = :status")
    suspend fun getRiskBySyncStatus(status: String): List<RiskAnalysisItemEntity>
}

@Dao
interface FloorDao {
    @Query("SELECT * FROM hourly_production ORDER BY dateIso DESC, hourSlot DESC, lineCode ASC")
    fun observeProduction(): Flow<List<HourlyProductionEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProduction(entry: HourlyProductionEntity)

    @Query("DELETE FROM hourly_production WHERE id = :id")
    suspend fun deleteProduction(id: String)

    @Query("DELETE FROM hourly_production WHERE orderStyleId = :orderId")
    suspend fun deleteProductionForOrder(orderId: String)

    @Query("DELETE FROM hourly_production WHERE syncStatus = 'SYNCED'")
    suspend fun clearSyncedProduction()

    @Query("SELECT * FROM hourly_production WHERE syncStatus = :status")
    suspend fun getProductionBySyncStatus(status: String): List<HourlyProductionEntity>

    @Query("SELECT * FROM qc_inspections ORDER BY dateIso DESC, hourSlot DESC, lineCode ASC")
    fun observeQcInspections(): Flow<List<QcInspectionEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertQcInspection(entry: QcInspectionEntity)

    @Query("DELETE FROM qc_inspections WHERE id = :id")
    suspend fun deleteQc(id: String)

    @Query("DELETE FROM qc_inspections WHERE orderStyleId = :orderId")
    suspend fun deleteQcForOrder(orderId: String)

    @Query("DELETE FROM qc_inspections WHERE syncStatus = 'SYNCED'")
    suspend fun clearSyncedQc()

    @Query("SELECT * FROM qc_inspections WHERE syncStatus = :status")
    suspend fun getQcBySyncStatus(status: String): List<QcInspectionEntity>

    @Query("SELECT * FROM wip_stage_logs ORDER BY dateIso DESC, updatedAt DESC")
    fun observeWipLogs(): Flow<List<WipStageLogEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertWipLog(entry: WipStageLogEntity)

    @Query("DELETE FROM wip_stage_logs WHERE id = :id")
    suspend fun deleteWipLog(id: String)

    @Query("DELETE FROM wip_stage_logs WHERE orderStyleId = :orderId")
    suspend fun deleteWipForOrder(orderId: String)

    @Query("DELETE FROM wip_stage_logs WHERE syncStatus = 'SYNCED'")
    suspend fun clearSyncedWipLogs()

    @Query("SELECT * FROM wip_stage_logs WHERE syncStatus = :status")
    suspend fun getWipBySyncStatus(status: String): List<WipStageLogEntity>

    @Query("SELECT * FROM audit_logs ORDER BY occurredAt DESC")
    fun observeAuditLogs(): Flow<List<AuditLogEntity>>

    /** Append-only: NO update or delete DAO methods exist for audit_logs per TRD Sec 7. */
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun appendAuditLog(log: AuditLogEntity)
}
