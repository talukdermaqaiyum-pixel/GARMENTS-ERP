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
}

@Dao
interface PlanningDao {
    @Query("SELECT * FROM orders_styles ORDER BY exFactoryIso ASC")
    fun observeOrders(): Flow<List<OrderStyleEntity>>

    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertOrder(order: OrderStyleEntity)

    @Update
    suspend fun updateOrder(order: OrderStyleEntity)

    @Query("SELECT * FROM ie_style_standards ORDER BY version DESC")
    fun observeStandards(): Flow<List<IeStyleStandardEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertStandard(standard: IeStyleStandardEntity)

    @Update
    suspend fun updateStandard(standard: IeStyleStandardEntity)

    @Query("SELECT * FROM ob_operations ORDER BY seq ASC")
    fun observeOperations(): Flow<List<ObOperationEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertOperation(op: ObOperationEntity)

    @Query("DELETE FROM ob_operations WHERE id = :id")
    suspend fun deleteOperation(id: String)

    @Query("SELECT * FROM line_loading_plans ORDER BY lineCode, startDateIso")
    fun observePlans(): Flow<List<LineLoadingPlanEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertPlan(plan: LineLoadingPlanEntity)

    @Query("DELETE FROM line_loading_plans WHERE id = :id")
    suspend fun deletePlan(id: String)
}

@Dao
interface FloorDao {
    @Query("SELECT * FROM hourly_production ORDER BY dateIso DESC, hourSlot DESC, lineCode ASC")
    fun observeProduction(): Flow<List<HourlyProductionEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProduction(entry: HourlyProductionEntity)

    @Query("SELECT * FROM hourly_production WHERE syncStatus = :status")
    suspend fun getProductionBySyncStatus(status: String): List<HourlyProductionEntity>

    @Query("SELECT * FROM qc_inspections ORDER BY dateIso DESC, hourSlot DESC, lineCode ASC")
    fun observeQcInspections(): Flow<List<QcInspectionEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertQcInspection(entry: QcInspectionEntity)

    @Query("SELECT * FROM qc_inspections WHERE syncStatus = :status")
    suspend fun getQcBySyncStatus(status: String): List<QcInspectionEntity>

    @Query("SELECT * FROM audit_logs ORDER BY occurredAt DESC")
    fun observeAuditLogs(): Flow<List<AuditLogEntity>>

    /** Append-only: NO update or delete DAO methods exist for audit_logs per TRD Sec 7. */
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun appendAuditLog(log: AuditLogEntity)
}
