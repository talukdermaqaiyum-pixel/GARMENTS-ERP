package com.example.domain

/** Roles matching TRD v1.1 Section 5. Role always comes from server/profile, never client dropdown. */
enum class UserRole(val code: String, val label: String) {
    ADMIN("admin", "Admin / DGM"),
    PLANNER("planner", "Planner"),
    IE("ie", "IE Engineer"),
    SUPERVISOR("supervisor", "Line Supervisor"),
    QC("qc", "QC Inspector"),
    VIEWER("viewer", "Viewer");

    companion object {
        fun fromCode(code: String): UserRole =
            entries.firstOrNull { it.code.equals(code, ignoreCase = true) } ?: VIEWER
    }
}

enum class ErpModule(val title: String) {
    DASHBOARD("Dashboard"),
    ORDERS("Orders & Styles"),
    CAPACITY("Capacity & Booking"),
    LINE_LOADING("Line Loading"),
    PLANNING_SOPS("Planning SOPs"),
    IE_STANDARDS("IE Standards"),
    FLOOR_ENTRY("Floor Entry"),
    WIP_PIPELINE("WIP Pipeline"),
    QUALITY("Quality Control"),
    SYNC_QUEUE("Sync Queue"),
    REPORTS("Reports & Export"),
    MASTER_DATA("Master Data"),
    USERS_AUDIT("Users & Audit"),
}

/** Exact RBAC matrix from TRD v1.1 Section 5. */
object RbacPolicy {
    fun canWriteMasters(role: UserRole): Boolean = role == UserRole.ADMIN
    fun canWriteOrders(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.PLANNER
    fun canWritePlans(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.PLANNER
    fun canWritePlanningSops(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.PLANNER
    fun canWriteAndApproveIe(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.IE
    fun canWriteProduction(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.SUPERVISOR
    fun canWriteWip(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.PLANNER || role == UserRole.SUPERVISOR
    fun canDeleteWip(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.PLANNER
    fun canWriteQuality(role: UserRole): Boolean = role == UserRole.ADMIN || role == UserRole.QC
    fun canViewAudit(role: UserRole): Boolean = role == UserRole.ADMIN
    fun isLineScoped(role: UserRole): Boolean = role == UserRole.SUPERVISOR || role == UserRole.QC

    fun visibleModules(role: UserRole): List<ErpModule> = when (role) {
        UserRole.ADMIN -> ErpModule.entries
        UserRole.PLANNER -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.ORDERS,
            ErpModule.CAPACITY,
            ErpModule.LINE_LOADING,
            ErpModule.PLANNING_SOPS,
            ErpModule.WIP_PIPELINE,
            ErpModule.IE_STANDARDS,
            ErpModule.QUALITY,
            ErpModule.REPORTS,
            ErpModule.MASTER_DATA,
        )
        UserRole.IE -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.ORDERS,
            ErpModule.CAPACITY,
            ErpModule.LINE_LOADING,
            ErpModule.PLANNING_SOPS,
            ErpModule.WIP_PIPELINE,
            ErpModule.IE_STANDARDS,
            ErpModule.QUALITY,
            ErpModule.REPORTS,
            ErpModule.MASTER_DATA,
        )
        UserRole.SUPERVISOR -> listOf(
            ErpModule.FLOOR_ENTRY,
            ErpModule.WIP_PIPELINE,
            ErpModule.SYNC_QUEUE,
            ErpModule.DASHBOARD,
            ErpModule.LINE_LOADING,
            ErpModule.QUALITY,
            ErpModule.REPORTS,
        )
        UserRole.QC -> listOf(
            ErpModule.QUALITY,
            ErpModule.SYNC_QUEUE,
            ErpModule.DASHBOARD,
            ErpModule.FLOOR_ENTRY,
            ErpModule.REPORTS,
        )
        UserRole.VIEWER -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.ORDERS,
            ErpModule.CAPACITY,
            ErpModule.LINE_LOADING,
            ErpModule.PLANNING_SOPS,
            ErpModule.WIP_PIPELINE,
            ErpModule.IE_STANDARDS,
            ErpModule.QUALITY,
            ErpModule.REPORTS,
        )
    }

    fun defaultStartModule(role: UserRole): ErpModule = when (role) {
        UserRole.SUPERVISOR -> ErpModule.FLOOR_ENTRY
        UserRole.QC -> ErpModule.QUALITY
        else -> ErpModule.DASHBOARD
    }
}
