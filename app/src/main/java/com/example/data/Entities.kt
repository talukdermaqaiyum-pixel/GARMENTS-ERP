package com.example.data

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import java.util.UUID

/** Sync statuses per TRD v1.1 Section 6. */
object SyncStatus {
    const val PENDING = "PENDING"
    const val SYNCED = "SYNCED"
    const val FAILED = "FAILED"
    const val CONFLICT = "CONFLICT"
}

@Entity(tableName = "units_floors")
data class UnitFloorEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val name: String,
    val createdAt: String,
)

@Entity(
    tableName = "sewing_lines",
    indices = [Index(value = ["code"], unique = true)],
)
data class SewingLineEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val code: String,
    val floorId: String,
    val floorName: String,
    val machines: Int,
    val stdOperators: Int,
    val stdHelpers: Int,
    val active: Boolean = true,
) {
    val totalManpower: Int get() = stdOperators + stdHelpers
}

@Entity(tableName = "shifts")
data class ShiftEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val name: String,
    val startTime: String,
    val endTime: String,
    val breakMin: Int,
    val netHours: Double,
    val crossesMidnight: Boolean = false,
    val active: Boolean = true,
)

@Entity(
    tableName = "holidays",
    indices = [Index(value = ["dateIso"], unique = true)],
)
data class HolidayEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val dateIso: String,
    val name: String,
)

@Entity(
    tableName = "profiles",
    indices = [Index(value = ["email"], unique = true)],
)
data class UserProfileEntity(
    @PrimaryKey val userId: String = UUID.randomUUID().toString(),
    val email: String,
    val fullName: String,
    val roleCode: String,
    val active: Boolean,
    val assignedLineCodesCsv: String = "",
    val authProvider: String = "email",
) {
    val assignedLines: List<String>
        get() = assignedLineCodesCsv.split(",").map { it.trim() }.filter { it.isNotEmpty() }
}

@Entity(
    tableName = "orders_styles",
    indices = [Index(value = ["poNo", "styleId"], unique = true)],
)
data class OrderStyleEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val buyer: String,
    val styleId: String,
    val poNo: String,
    val itemCategory: String,
    val commodity: String = "WOVEN", // WOVEN or KNIT
    val complexity: String = "SEMI_CRITICAL", // BASIC, SEMI_CRITICAL, CRITICAL
    val qty: Int,
    val exFactoryIso: String,
    val gsm: Double = 0.0,
    val diaInch: Double = 0.0,
    val lossPct: Double = 0.0,
    val bodyAreaM2: Double = 0.85,
    val status: String = "Open", // Open, In Planning, Planned, Running, Completed
    val createdAt: String,
)

@Entity(tableName = "ie_style_standards")
data class IeStyleStandardEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val orderStyleId: String,
    val version: Int = 1,
    val smv: Double,
    val targetEffPct: Double = 55.0,
    val learningCurveCsv: String = "50,70,80,100",
    val cotMin: Int = 120,
    val status: String = "DRAFT", // DRAFT or APPROVED
    val approvedBy: String? = null,
    val approvedAt: String? = null,
)

@Entity(tableName = "ob_operations")
data class ObOperationEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val standardId: String,
    val seq: Int,
    val name: String,
    val machine: String,
    val smv: Double,
    val workers: Int,
)

@Entity(tableName = "line_loading_plans")
data class LineLoadingPlanEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val lineId: String,
    val lineCode: String,
    val orderStyleId: String,
    val styleCode: String,
    val standardId: String,
    val shiftId: String,
    val startDateIso: String,
    val qty: Int,
    val projectedEndIso: String,
    val cotMin: Int,
    val utilizationPct: Double,
)

@Entity(
    tableName = "hourly_production",
    indices = [
        Index(value = ["clientSyncId"], unique = true),
        Index(value = ["lineId", "orderStyleId", "dateIso", "hourSlot"], unique = true),
    ],
)
data class HourlyProductionEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val clientSyncId: String = UUID.randomUUID().toString(),
    val lineId: String,
    val lineCode: String,
    val orderStyleId: String,
    val styleCode: String,
    val dateIso: String,
    val hourSlot: String,
    val goodQty: Int,
    val operators: Int,
    val helpers: Int,
    val nptMin: Int,
    val nptReasonName: String? = null,
    val remarks: String = "",
    val actualHours: Double? = null,
    val version: Int = 1,
    val syncStatus: String = SyncStatus.PENDING,
    val serverSnapshot: String? = null,
    val enteredBy: String = "",
    val updatedAt: String,
)

@Entity(
    tableName = "qc_inspections",
    indices = [
        Index(value = ["clientSyncId"], unique = true),
        Index(value = ["lineId", "orderStyleId", "dateIso", "hourSlot"], unique = true),
    ],
)
data class QcInspectionEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val clientSyncId: String = UUID.randomUUID().toString(),
    val lineId: String,
    val lineCode: String,
    val orderStyleId: String,
    val styleCode: String,
    val dateIso: String,
    val hourSlot: String,
    val checked: Int,
    val passQty: Int,
    val alterQty: Int,
    val rejectQty: Int,
    val totalDefects: Int,
    val defectBreakdownCsv: String = "", // e.g., "Broken Stitch:3,Skip Stitch:2"
    val version: Int = 1,
    val syncStatus: String = SyncStatus.PENDING,
    val serverSnapshot: String? = null,
    val enteredBy: String = "",
    val updatedAt: String,
)

@Entity(tableName = "defect_types")
data class DefectTypeEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val name: String,
    val active: Boolean = true,
)

@Entity(tableName = "npt_reasons")
data class NptReasonEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val name: String,
    val active: Boolean = true,
)

/** Append-only immutable audit log per TRD v1.1 Section 7. */
@Entity(tableName = "audit_logs")
data class AuditLogEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val tableName: String,
    val recordId: String,
    val action: String,
    val oldValue: String?,
    val newValue: String?,
    val changedBy: String,
    val occurredAt: String,
)

/** End-to-End WIP Stage Log matching Supabase `wip_stage_logs` (SEWING is auto-derived from hourly_production). */
@Entity(tableName = "wip_stage_logs")
data class WipStageLogEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val orderStyleId: String,
    val styleCode: String,
    val stage: String, // CUTTING, INPUT, FINISHING, PACKING, SHIPMENT
    val color: String = "ALL",
    val dateIso: String,
    val qty: Int,
    val remarks: String = "",
    val syncStatus: String = SyncStatus.PENDING,
    val updatedAt: String,
)

/** Time & Action (T&A) milestone matching Supabase `ta_milestones`. */
@Entity(tableName = "ta_milestones")
data class TaMilestoneEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val orderStyleId: String,
    val styleCode: String = "",
    val seq: Int = 1,
    val activity: String,
    val dependencies: String = "",
    val offsetDays: Int = 0,
    val calendarDateIso: String,
    val revisedDateIso: String? = null,
    val status: String = "PENDING", // PENDING, IN_PROGRESS, DONE, DELAYED
    val remarks: String = "",
    val responsible: String = "",
    val syncStatus: String = SyncStatus.PENDING,
    val updatedAt: String,
)

/** Weekly Planning Risk Analysis item matching Supabase `risk_analysis_items`. */
@Entity(
    tableName = "risk_analysis_items",
    indices = [Index(value = ["lineId", "slotType"], unique = true)],
)
data class RiskAnalysisItemEntity(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val lineId: String,
    val lineCode: String = "",
    val slotType: String, // RUNNING, NEXT_1, NEXT_2
    val orderStyleId: String? = null,
    val styleCode: String = "",
    val bpcdIso: String? = null,
    val pcdIso: String? = null,
    val sewStartIso: String? = null,
    val sewCompleteIso: String? = null,
    val shipDateIso: String? = null,
    val patternStatus: String = "PENDING", // OK, WATCH, RISK, PENDING
    val sampleStatus: String = "PENDING",
    val fabricsStatus: String = "PENDING",
    val accessoriesStatus: String = "PENDING",
    val machinesFoldersStatus: String = "PENDING",
    val specialOpsStatus: String = "PENDING",
    val embPrintStatus: String = "PENDING",
    val remarks: String = "",
    val syncStatus: String = SyncStatus.PENDING,
    val updatedAt: String,
)
