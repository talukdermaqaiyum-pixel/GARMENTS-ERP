package com.example.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [
        UnitFloorEntity::class,
        SewingLineEntity::class,
        ShiftEntity::class,
        HolidayEntity::class,
        UserProfileEntity::class,
        OrderStyleEntity::class,
        IeStyleStandardEntity::class,
        ObOperationEntity::class,
        LineLoadingPlanEntity::class,
        HourlyProductionEntity::class,
        QcInspectionEntity::class,
        DefectTypeEntity::class,
        NptReasonEntity::class,
        AuditLogEntity::class,
        WipStageLogEntity::class,
        TaMilestoneEntity::class,
        RiskAnalysisItemEntity::class,
    ],
    version = 5,
    exportSchema = false,
)
abstract class GarmentsDatabase : RoomDatabase() {
    abstract fun masterDao(): MasterDao
    abstract fun planningDao(): PlanningDao
    abstract fun floorDao(): FloorDao

    companion object {
        @Volatile
        private var INSTANCE: GarmentsDatabase? = null

        private val MIGRATION_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE hourly_production ADD COLUMN actualHours REAL")
            }
        }

        private val MIGRATION_4_5 = object : Migration(4, 5) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `ta_milestones` (
                        `id` TEXT NOT NULL,
                        `orderStyleId` TEXT NOT NULL,
                        `styleCode` TEXT NOT NULL,
                        `seq` INTEGER NOT NULL,
                        `activity` TEXT NOT NULL,
                        `dependencies` TEXT NOT NULL,
                        `offsetDays` INTEGER NOT NULL,
                        `calendarDateIso` TEXT NOT NULL,
                        `revisedDateIso` TEXT,
                        `status` TEXT NOT NULL,
                        `remarks` TEXT NOT NULL,
                        `responsible` TEXT NOT NULL,
                        `syncStatus` TEXT NOT NULL,
                        `updatedAt` TEXT NOT NULL,
                        PRIMARY KEY(`id`)
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `risk_analysis_items` (
                        `id` TEXT NOT NULL,
                        `lineId` TEXT NOT NULL,
                        `lineCode` TEXT NOT NULL,
                        `slotType` TEXT NOT NULL,
                        `orderStyleId` TEXT,
                        `styleCode` TEXT NOT NULL,
                        `bpcdIso` TEXT,
                        `pcdIso` TEXT,
                        `sewStartIso` TEXT,
                        `sewCompleteIso` TEXT,
                        `shipDateIso` TEXT,
                        `patternStatus` TEXT NOT NULL,
                        `sampleStatus` TEXT NOT NULL,
                        `fabricsStatus` TEXT NOT NULL,
                        `accessoriesStatus` TEXT NOT NULL,
                        `machinesFoldersStatus` TEXT NOT NULL,
                        `specialOpsStatus` TEXT NOT NULL,
                        `embPrintStatus` TEXT NOT NULL,
                        `remarks` TEXT NOT NULL,
                        `syncStatus` TEXT NOT NULL,
                        `updatedAt` TEXT NOT NULL,
                        PRIMARY KEY(`id`)
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    "CREATE UNIQUE INDEX IF NOT EXISTS `index_risk_analysis_items_lineId_slotType` ON `risk_analysis_items` (`lineId`, `slotType`)"
                )
            }
        }

        fun getInstance(context: Context): GarmentsDatabase =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    GarmentsDatabase::class.java,
                    "garments_mes_v1.db",
                )
                    .addMigrations(MIGRATION_3_4, MIGRATION_4_5)
                    .fallbackToDestructiveMigration(true)
                    .build()
                    .also { INSTANCE = it }
            }
    }
}
