package com.example.domain

/** Roles matching TRD v1.1 Section 5. Role always comes from server/profile, never client dropdown. */
enum class UserRole(val code: String, val label: String) {
    SUPER_ADMIN("super_admin", "Owner / Super Admin"),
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

enum class ErpNavSection(val title: String) {
    OVERVIEW("OVERVIEW"),
    PRE_PRODUCTION("PRE-PRODUCTION & PLANNING"),
    FLOOR_EXECUTION("FLOOR & EXECUTION"),
    MONITORING("MONITORING & ANALYTICS"),
    ADMINISTRATION("ADMINISTRATION"),
}

enum class ErpModule(val title: String, val section: ErpNavSection) {
    DASHBOARD("Dashboard", ErpNavSection.OVERVIEW),

    // Pre-Production & Planning sequence (Steps 1–4)
    ORDERS("Orders & Styles", ErpNavSection.PRE_PRODUCTION),
    IE_STANDARDS("IE Standards", ErpNavSection.PRE_PRODUCTION),
    PLANNING_SOPS("Planning SOPs", ErpNavSection.PRE_PRODUCTION),
    CAPACITY("Capacity & Booking", ErpNavSection.PRE_PRODUCTION),
    LINE_LOADING("Line Loading", ErpNavSection.PRE_PRODUCTION),

    // Floor Execution (Line Input -> Sewing -> QC -> Finishing/Packing/Shipment)
    WIP_PIPELINE("WIP Pipeline", ErpNavSection.FLOOR_EXECUTION),
    FLOOR_ENTRY("Floor Entry", ErpNavSection.FLOOR_EXECUTION),
    QUALITY("Quality Control", ErpNavSection.FLOOR_EXECUTION),

    // Monitoring & Analytics
    SYNC_QUEUE("Sync Queue", ErpNavSection.MONITORING),
    REPORTS("Reports & Export", ErpNavSection.MONITORING),

    // Administration (one-time factory setup & audit)
    MASTER_DATA("Master Data", ErpNavSection.ADMINISTRATION),
    USERS_AUDIT("Users & Audit", ErpNavSection.ADMINISTRATION),
}

/** Exact RBAC matrix from TRD v1.1 Section 5 + Owner (Super Admin) hierarchy. */
object RbacPolicy {
    fun isSuperAdmin(role: UserRole): Boolean = role == UserRole.SUPER_ADMIN
    fun isAdmin(role: UserRole): Boolean = role == UserRole.SUPER_ADMIN || role == UserRole.ADMIN
    fun canWriteMasters(role: UserRole): Boolean = isAdmin(role)
    fun canWriteOrders(role: UserRole): Boolean = isAdmin(role) || role == UserRole.PLANNER
    fun canWritePlans(role: UserRole): Boolean = isAdmin(role) || role == UserRole.PLANNER
    fun canWritePlanningSops(role: UserRole): Boolean = isAdmin(role) || role == UserRole.PLANNER
    fun canWriteAndApproveIe(role: UserRole): Boolean = isAdmin(role) || role == UserRole.IE
    fun canWriteProduction(role: UserRole): Boolean = isAdmin(role) || role == UserRole.SUPERVISOR
    fun canWriteWip(role: UserRole): Boolean = isAdmin(role) || role == UserRole.PLANNER || role == UserRole.SUPERVISOR
    fun canDeleteWip(role: UserRole): Boolean = isAdmin(role) || role == UserRole.PLANNER
    fun canWriteQuality(role: UserRole): Boolean = isAdmin(role) || role == UserRole.QC
    fun canViewAudit(role: UserRole): Boolean = isAdmin(role)
    fun isLineScoped(role: UserRole): Boolean = role == UserRole.SUPERVISOR || role == UserRole.QC

    fun visibleModules(role: UserRole): List<ErpModule> = when (role) {
        UserRole.SUPER_ADMIN, UserRole.ADMIN -> ErpModule.entries
        UserRole.PLANNER -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.ORDERS,
            ErpModule.IE_STANDARDS,
            ErpModule.PLANNING_SOPS,
            ErpModule.CAPACITY,
            ErpModule.LINE_LOADING,
            ErpModule.WIP_PIPELINE,
            ErpModule.QUALITY,
            ErpModule.SYNC_QUEUE,
            ErpModule.REPORTS,
            ErpModule.MASTER_DATA,
        )
        UserRole.IE -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.ORDERS,
            ErpModule.IE_STANDARDS,
            ErpModule.PLANNING_SOPS,
            ErpModule.CAPACITY,
            ErpModule.LINE_LOADING,
            ErpModule.WIP_PIPELINE,
            ErpModule.QUALITY,
            ErpModule.REPORTS,
            ErpModule.MASTER_DATA,
        )
        UserRole.SUPERVISOR -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.LINE_LOADING,
            ErpModule.WIP_PIPELINE,
            ErpModule.FLOOR_ENTRY,
            ErpModule.QUALITY,
            ErpModule.SYNC_QUEUE,
            ErpModule.REPORTS,
        )
        UserRole.QC -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.FLOOR_ENTRY,
            ErpModule.QUALITY,
            ErpModule.SYNC_QUEUE,
            ErpModule.REPORTS,
        )
        UserRole.VIEWER -> listOf(
            ErpModule.DASHBOARD,
            ErpModule.ORDERS,
            ErpModule.IE_STANDARDS,
            ErpModule.PLANNING_SOPS,
            ErpModule.CAPACITY,
            ErpModule.LINE_LOADING,
            ErpModule.WIP_PIPELINE,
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
