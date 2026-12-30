package com.example.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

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
    version = 3,
    exportSchema = false,
)
abstract class GarmentsDatabase : RoomDatabase() {
    abstract fun masterDao(): MasterDao
    abstract fun planningDao(): PlanningDao
    abstract fun floorDao(): FloorDao

    companion object {
        @Volatile
        private var INSTANCE: GarmentsDatabase? = null

        fun getInstance(context: Context): GarmentsDatabase =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    GarmentsDatabase::class.java,
                    "garments_mes_v1.db",
                ).fallbackToDestructiveMigration(true).build().also { INSTANCE = it }
            }
    }
}
