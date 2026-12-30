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
    ],
    version = 4,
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

        fun getInstance(context: Context): GarmentsDatabase =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    GarmentsDatabase::class.java,
                    "garments_mes_v1.db",
                )
                    .addMigrations(MIGRATION_3_4)
                    .fallbackToDestructiveMigration(true)
                    .build()
                    .also { INSTANCE = it }
            }
    }
}
