package com.example.data

import com.example.BuildConfig
import com.example.domain.ErpDate
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class SupabaseSession(
    val accessToken: String,
    val userId: String,
    val email: String,
    val profile: UserProfileEntity,
)

data class SupabaseWorkspaceSnapshot(
    val floors: List<UnitFloorEntity>,
    val lines: List<SewingLineEntity>,
    val shifts: List<ShiftEntity>,
    val holidays: List<HolidayEntity>,
    val defectTypes: List<DefectTypeEntity>,
    val nptReasons: List<NptReasonEntity>,
    val orders: List<OrderStyleEntity>,
    val standards: List<IeStyleStandardEntity>,
    val operations: List<ObOperationEntity>,
    val plans: List<LineLoadingPlanEntity>,
    val production: List<HourlyProductionEntity>,
    val qcInspections: List<QcInspectionEntity>,
    val wipLogs: List<WipStageLogEntity>,
    val taMilestones: List<TaMilestoneEntity>,
    val riskAnalysisItems: List<RiskAnalysisItemEntity>,
    val profiles: List<UserProfileEntity>,
)

sealed class RemoteProdSyncResult {
    data class Synced(val serverId: String, val version: Int, val duplicate: Boolean) : RemoteProdSyncResult()
    data class Conflict(val serverGoodQty: Int, val serverNptMin: Int, val serverVersion: Int) : RemoteProdSyncResult()
    data class Failed(val reason: String) : RemoteProdSyncResult()
}

/**
 * Lightweight Supabase Auth + PostgREST + RPC client powered by OkHttp and BuildConfig secrets.
 * Falls back cleanly to offline Room mode when SUPABASE_URL / SUPABASE_ANON_KEY are not configured.
 */
object SupabaseRemoteClient {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .build()
    }

    val baseUrl: String
        get() = BuildConfig.SUPABASE_URL.trim().trimEnd('/')

    val anonKey: String
        get() = BuildConfig.SUPABASE_ANON_KEY.trim()

    val isConfigured: Boolean
        get() = baseUrl.startsWith("https://") &&
            !baseUrl.contains("YOUR_", ignoreCase = true) &&
            anonKey.length > 20 &&
            !anonKey.contains("YOUR_", ignoreCase = true)

    suspend fun signInWithPassword(email: String, password: String): Result<SupabaseSession> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(isConfigured) { "Supabase secrets are not configured." }
                val payload = JSONObject()
                    .put("email", email.trim())
                    .put("password", password)
                val req = Request.Builder()
                    .url("$baseUrl/auth/v1/token?grant_type=password")
                    .addHeader("apikey", anonKey)
                    .addHeader("Content-Type", "application/json")
                    .post(payload.toString().toRequestBody(jsonMedia))
                    .build()

                val (code, body) = execute(req)
                val json = runCatching { JSONObject(body) }.getOrNull()
                if (code !in 200..299 || json == null) {
                    val msg = json?.optString("error_description")
                        ?.ifBlank { json.optString("msg") }
                        ?.ifBlank { json.optString("message") }
                        ?: "Invalid email or password (HTTP $code)."
                    error(msg)
                }

                val token = json.optString("access_token")
                val userObj = json.optJSONObject("user")
                val userId = userObj?.optString("id").orEmpty()
                val userEmail = userObj?.optString("email").orEmpty().ifBlank { email.trim().lowercase() }
                if (token.isBlank() || userId.isBlank()) {
                    error("Supabase login returned an incomplete session.")
                }

                // Fetch user profile + assigned line codes
                val profileRows = getJsonArray(
                    "$baseUrl/rest/v1/profiles?user_id=eq.${enc(userId)}&select=user_id,email,full_name,role,active",
                    token,
                )
                val pObj = if (profileRows.length() > 0) profileRows.getJSONObject(0) else null
                val roleCode = pObj?.optString("role").orEmpty().ifBlank { "viewer" }
                val active = pObj?.optBoolean("active", false) ?: false
                val fullName = pObj?.optString("full_name").orEmpty().ifBlank { userEmail.substringBefore("@") }

                // Enforce Owner-controlled factory license pause on Android (migration 021)
                if (!roleCode.equals("super_admin", ignoreCase = true)) {
                    val fsArr = runCatching {
                        getJsonArray("$baseUrl/rest/v1/factory_settings?id=eq.default&select=factory_active,suspended_reason", token)
                    }.getOrNull()
                    if (fsArr != null && fsArr.length() > 0) {
                        val fs = fsArr.getJSONObject(0)
                        val factoryActive = fs.optBoolean("factory_active", true)
                        if (!factoryActive) {
                            val reason = fs.optString("suspended_reason").ifBlank {
                                "Factory access is currently paused by the system owner."
                            }
                            error(reason)
                        }
                    }
                }

                val assignedCsv = if (active) {
                    val ulRows = runCatching {
                        getJsonArray("$baseUrl/rest/v1/user_lines?user_id=eq.${enc(userId)}&select=line_id", token)
                    }.getOrElse { JSONArray() }
                    val lineRows = runCatching {
                        getJsonArray("$baseUrl/rest/v1/sewing_lines?select=id,code", token)
                    }.getOrElse { JSONArray() }
                    val codeById = mutableMapOf<String, String>()
                    for (i in 0 until lineRows.length()) {
                        val r = lineRows.getJSONObject(i)
                        codeById[r.optString("id")] = r.optString("code")
                    }
                    buildList {
                        for (i in 0 until ulRows.length()) {
                            val lid = ulRows.getJSONObject(i).optString("line_id")
                            codeById[lid]?.takeIf { it.isNotBlank() }?.let { add(it) }
                        }
                    }.distinct().sorted().joinToString(",")
                } else {
                    ""
                }

                val profile = UserProfileEntity(
                    userId = userId,
                    email = userEmail.lowercase(),
                    fullName = fullName,
                    roleCode = roleCode,
                    active = active,
                    assignedLineCodesCsv = assignedCsv,
                    authProvider = "supabase",
                )
                SupabaseSession(
                    accessToken = token,
                    userId = userId,
                    email = userEmail.lowercase(),
                    profile = profile,
                )
            }
        }

    suspend fun pullWorkspaceSnapshot(accessToken: String, isAdmin: Boolean): Result<SupabaseWorkspaceSnapshot> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(isConfigured) { "Supabase secrets are not configured." }
                val floorArr = getJsonArray("$baseUrl/rest/v1/units_floors?select=*&order=name.asc", accessToken)
                val lineArr = getJsonArray("$baseUrl/rest/v1/sewing_lines?select=*&order=code.asc", accessToken)
                val shiftArr = getJsonArray("$baseUrl/rest/v1/shifts?select=*&order=start_time.asc", accessToken)
                val holidayArr = getJsonArray("$baseUrl/rest/v1/holidays?select=*&order=date.asc", accessToken)
                val defectArr = getJsonArray("$baseUrl/rest/v1/defect_types?select=*&order=name.asc", accessToken)
                val nptArr = getJsonArray("$baseUrl/rest/v1/npt_reasons?select=*&order=name.asc", accessToken)
                val orderArr = getJsonArrayPaginated("orders_styles", "ex_factory.asc,id.asc", accessToken)
                val stdArr = getJsonArrayPaginated("ie_style_standards", "version.desc,id.asc", accessToken)
                val opArr = getJsonArrayPaginated("ob_operations", "seq.asc,id.asc", accessToken)
                val planArr = getJsonArrayPaginated("line_loading_plans", "start_date.asc,id.asc", accessToken)
                val prodArr = getJsonArrayPaginated("hourly_production", "date.desc,hour_slot.desc,id.asc", accessToken)
                val qcArr = getJsonArrayPaginated("qc_inspections", "date.desc,hour_slot.desc,id.asc", accessToken)
                val qcDefArr = runCatching {
                    getJsonArrayPaginated("qc_defects", "inspection_id.asc,defect_type_id.asc", accessToken)
                }.getOrElse { JSONArray() }
                val wipArr = runCatching {
                    getJsonArrayPaginated("wip_stage_logs", "date.desc,created_at.desc,id.asc", accessToken)
                }.getOrElse { JSONArray() }
                val taArr = runCatching {
                    getJsonArrayPaginated("ta_milestones", "seq.asc,calendar_date.asc,id.asc", accessToken)
                }.getOrElse { JSONArray() }
                val riskArr = runCatching {
                    getJsonArrayPaginated("risk_analysis_items", "id.asc", accessToken)
                }.getOrElse { JSONArray() }

                val floors = floorArr.mapObjects { o ->
                    UnitFloorEntity(
                        id = o.optString("id"),
                        name = o.optString("name"),
                        createdAt = o.optString("created_at", ErpDate.timestampNow()),
                    )
                }
                val floorNameById = floors.associate { it.id to it.name }

                val lines = lineArr.mapObjects { o ->
                    val fid = o.optString("floor_id")
                    SewingLineEntity(
                        id = o.optString("id"),
                        code = o.optString("code"),
                        floorId = fid,
                        floorName = floorNameById[fid] ?: "Main Floor",
                        machines = o.optInt("machines", 30),
                        stdOperators = o.optInt("std_operators", 24),
                        stdHelpers = o.optInt("std_helpers", 4),
                        active = o.optBoolean("active", true),
                    )
                }
                val lineCodeById = lines.associate { it.id to it.code }

                val shifts = shiftArr.mapObjects { o ->
                    ShiftEntity(
                        id = o.optString("id"),
                        name = o.optString("name"),
                        startTime = o.optString("start_time").take(5),
                        endTime = o.optString("end_time").take(5),
                        breakMin = o.optInt("break_min", 60),
                        netHours = o.optDouble("net_hours", 8.0),
                        crossesMidnight = o.optBoolean("crosses_midnight", false),
                        active = o.optBoolean("active", true),
                    )
                }

                val holidays = holidayArr.mapObjects { o ->
                    HolidayEntity(
                        id = o.optString("id"),
                        dateIso = o.optString("date"),
                        name = o.optString("name"),
                    )
                }

                val defectTypes = defectArr.mapObjects { o ->
                    DefectTypeEntity(
                        id = o.optString("id"),
                        name = o.optString("name"),
                        active = o.optBoolean("active", true),
                    )
                }
                val defectNameById = defectTypes.associate { it.id to it.name }

                val nptReasons = nptArr.mapObjects { o ->
                    NptReasonEntity(
                        id = o.optString("id"),
                        name = o.optString("name"),
                        active = o.optBoolean("active", true),
                    )
                }
                val nptNameById = nptReasons.associate { it.id to it.name }

                val orders = orderArr.mapObjects { o ->
                    OrderStyleEntity(
                        id = o.optString("id"),
                        buyer = o.optString("buyer"),
                        styleId = o.optString("style_id"),
                        poNo = o.optString("po_no"),
                        itemCategory = o.optString("item_category", "Shirt"),
                        commodity = o.optString("commodity", "WOVEN"),
                        complexity = o.optString("complexity", "SEMI_CRITICAL").ifBlank { "SEMI_CRITICAL" },
                        qty = o.optInt("qty", 0),
                        exFactoryIso = o.optString("ex_factory"),
                        gsm = o.optDouble("gsm", 0.0),
                        diaInch = o.optDouble("dia", 0.0),
                        lossPct = o.optDouble("loss_pct", 0.0),
                        bodyAreaM2 = o.optDouble("body_area_m2", 0.85),
                        status = o.optString("status", "Open"),
                        createdAt = o.optString("created_at", ErpDate.timestampNow()),
                    )
                }
                val styleById = orders.associate { it.id to it.styleId }
                val complexityByOrderId = orders.associate { it.id to it.complexity }

                val standards = stdArr.mapObjects { o ->
                    val curveJson = o.optJSONArray("learning_curve")
                    val curveCsv = if (curveJson != null && curveJson.length() > 0) {
                        (0 until curveJson.length()).joinToString(",") { curveJson.optInt(it, 100).toString() }
                    } else {
                        "50,70,80,100"
                    }
                    val orderId = o.optString("order_style_id")
                    val smvVal = o.optDouble("smv", 15.0)
                    val tierEff = com.example.domain.IeFormulaEngine.peakPlanEffByTier(
                        complexity = complexityByOrderId[orderId],
                        fallbackSmvMin = smvVal,
                    )
                    IeStyleStandardEntity(
                        id = o.optString("id"),
                        orderStyleId = orderId,
                        version = o.optInt("version", 1),
                        smv = smvVal,
                        targetEffPct = tierEff,
                        learningCurveCsv = curveCsv,
                        cotMin = o.optInt("cot_min", 120),
                        status = o.optString("status", "DRAFT"),
                        approvedBy = o.optString("approved_by").takeIf { it.isNotBlank() && it != "null" },
                        approvedAt = o.optString("approved_at").takeIf { it.isNotBlank() && it != "null" },
                    )
                }
                val cotByStdId = standards.associate { it.id to it.cotMin }

                val operations = opArr.mapObjects { o ->
                    ObOperationEntity(
                        id = o.optString("id"),
                        standardId = o.optString("standard_id"),
                        seq = o.optInt("seq", 1),
                        name = o.optString("name"),
                        machine = o.optString("machine", "SNLS"),
                        smv = o.optDouble("smv", 1.0),
                        workers = o.optInt("workers", 1),
                    )
                }

                val plans = planArr.mapObjects { o ->
                    val lid = o.optString("line_id")
                    val oid = o.optString("order_style_id")
                    val sid = o.optString("standard_id")
                    LineLoadingPlanEntity(
                        id = o.optString("id"),
                        lineId = lid,
                        lineCode = lineCodeById[lid] ?: "?",
                        orderStyleId = oid,
                        styleCode = styleById[oid] ?: "?",
                        standardId = sid,
                        shiftId = o.optString("shift_id"),
                        startDateIso = o.optString("start_date"),
                        qty = o.optInt("qty", 0),
                        projectedEndIso = o.optString("projected_end"),
                        cotMin = cotByStdId[sid] ?: 120,
                        utilizationPct = o.optDouble("utilization_pct", 0.0),
                    )
                }

                val production = prodArr.mapObjects { o ->
                    val lid = o.optString("line_id")
                    val oid = o.optString("order_style_id")
                    val nptId = o.optString("npt_reason_id").takeIf { it.isNotBlank() && it != "null" }
                    HourlyProductionEntity(
                        id = o.optString("id"),
                        clientSyncId = o.optString("client_sync_id", o.optString("id")),
                        lineId = lid,
                        lineCode = lineCodeById[lid] ?: "?",
                        orderStyleId = oid,
                        styleCode = styleById[oid] ?: "?",
                        dateIso = o.optString("date"),
                        hourSlot = o.optString("hour_slot"),
                        goodQty = o.optInt("good_qty", 0),
                        operators = o.optInt("operators", 0),
                        helpers = o.optInt("helpers", 0),
                        nptMin = o.optInt("npt_min", 0),
                        nptReasonName = nptId?.let { nptNameById[it] },
                        remarks = o.optString("remarks", ""),
                        actualHours = if (o.isNull("actual_hours")) {
                            null
                        } else {
                            o.optDouble("actual_hours", Double.NaN).takeIf { it.isFinite() && it > 0.0 }
                        },
                        version = o.optInt("version", 1),
                        syncStatus = SyncStatus.SYNCED,
                        serverSnapshot = null,
                        enteredBy = "cloud",
                        updatedAt = o.optString("updated_at", ErpDate.timestampNow()),
                    )
                }

                // Group qc_defects by inspection_id
                val defectsByInspection = mutableMapOf<String, MutableList<Pair<String, Int>>>()
                for (i in 0 until qcDefArr.length()) {
                    val d = qcDefArr.getJSONObject(i)
                    val inspId = d.optString("inspection_id")
                    val defName = defectNameById[d.optString("defect_type_id")] ?: "Defect"
                    val qty = d.optInt("qty", 0)
                    if (inspId.isNotBlank() && qty > 0) {
                        defectsByInspection.getOrPut(inspId) { mutableListOf() }.add(defName to qty)
                    }
                }

                val qcInspections = qcArr.mapObjects { o ->
                    val id = o.optString("id")
                    val lid = o.optString("line_id")
                    val oid = o.optString("order_style_id")
                    val defs = defectsByInspection[id].orEmpty()
                    val totalDefs = defs.sumOf { it.second }
                    val breakdown = defs.joinToString(",") { "${it.first}:${it.second}" }
                    QcInspectionEntity(
                        id = id,
                        clientSyncId = o.optString("client_sync_id", id),
                        lineId = lid,
                        lineCode = lineCodeById[lid] ?: "?",
                        orderStyleId = oid,
                        styleCode = styleById[oid] ?: "?",
                        dateIso = o.optString("date"),
                        hourSlot = o.optString("hour_slot"),
                        checked = o.optInt("checked", 0),
                        passQty = o.optInt("pass_qty", 0),
                        alterQty = o.optInt("alter_qty", 0),
                        rejectQty = o.optInt("reject_qty", 0),
                        totalDefects = totalDefs,
                        defectBreakdownCsv = breakdown,
                        version = o.optInt("version", 1),
                        syncStatus = SyncStatus.SYNCED,
                        serverSnapshot = null,
                        enteredBy = "cloud",
                        updatedAt = o.optString("updated_at", ErpDate.timestampNow()),
                    )
                }

                val wipLogs = wipArr.mapObjects { o ->
                    val oid = o.optString("order_style_id")
                    WipStageLogEntity(
                        id = o.optString("id"),
                        orderStyleId = oid,
                        styleCode = styleById[oid] ?: "?",
                        stage = o.optString("stage", "CUTTING"),
                        color = o.optString("color", "ALL").ifBlank { "ALL" },
                        dateIso = o.optString("date"),
                        qty = o.optInt("qty", 0),
                        remarks = o.optString("remarks", ""),
                        syncStatus = SyncStatus.SYNCED,
                        updatedAt = o.optString("created_at", ErpDate.timestampNow()),
                    )
                }

                val taMilestones = taArr.mapObjects { o ->
                    val oid = o.optString("order_style_id")
                    TaMilestoneEntity(
                        id = o.optString("id"),
                        orderStyleId = oid,
                        styleCode = styleById[oid] ?: "?",
                        seq = o.optInt("seq", 1),
                        activity = o.optString("activity"),
                        dependencies = o.optString("dependencies", ""),
                        offsetDays = o.optInt("offset_days", 0),
                        calendarDateIso = o.optString("calendar_date"),
                        revisedDateIso = o.optString("revised_date").takeIf { it.isNotBlank() && it != "null" },
                        status = o.optString("status", "PENDING").ifBlank { "PENDING" },
                        remarks = o.optString("remarks", ""),
                        responsible = o.optString("responsible", ""),
                        syncStatus = SyncStatus.SYNCED,
                        updatedAt = o.optString("updated_at", ErpDate.timestampNow()),
                    )
                }

                val riskAnalysisItems = riskArr.mapObjects { o ->
                    val lid = o.optString("line_id")
                    val oid = o.optString("order_style_id").takeIf { it.isNotBlank() && it != "null" }
                    RiskAnalysisItemEntity(
                        id = o.optString("id"),
                        lineId = lid,
                        lineCode = lineCodeById[lid] ?: "?",
                        slotType = o.optString("slot_type", "RUNNING").ifBlank { "RUNNING" },
                        orderStyleId = oid,
                        styleCode = oid?.let { styleById[it] } ?: "",
                        bpcdIso = o.optString("bpcd").takeIf { it.isNotBlank() && it != "null" },
                        pcdIso = o.optString("pcd").takeIf { it.isNotBlank() && it != "null" },
                        sewStartIso = o.optString("sew_start").takeIf { it.isNotBlank() && it != "null" },
                        sewCompleteIso = o.optString("sew_complete").takeIf { it.isNotBlank() && it != "null" },
                        shipDateIso = o.optString("ship_date").takeIf { it.isNotBlank() && it != "null" },
                        patternStatus = o.optString("pattern_status", "PENDING").ifBlank { "PENDING" },
                        sampleStatus = o.optString("sample_status", "PENDING").ifBlank { "PENDING" },
                        fabricsStatus = o.optString("fabrics_status", "PENDING").ifBlank { "PENDING" },
                        accessoriesStatus = o.optString("accessories_status", "PENDING").ifBlank { "PENDING" },
                        machinesFoldersStatus = o.optString("machines_folders_status", "PENDING").ifBlank { "PENDING" },
                        specialOpsStatus = o.optString("special_ops_status", "PENDING").ifBlank { "PENDING" },
                        embPrintStatus = o.optString("emb_print_status", "PENDING").ifBlank { "PENDING" },
                        remarks = o.optString("remarks", ""),
                        syncStatus = SyncStatus.SYNCED,
                        updatedAt = o.optString("updated_at", ErpDate.timestampNow()),
                    )
                }

                val profiles = if (isAdmin) {
                    runCatching {
                        val pArr = getJsonArray("$baseUrl/rest/v1/profiles?select=user_id,email,full_name,role,active&order=full_name.asc", accessToken)
                        val ulArr = getJsonArray("$baseUrl/rest/v1/user_lines?select=user_id,line_id", accessToken)
                        val linesByUser = mutableMapOf<String, MutableList<String>>()
                        for (i in 0 until ulArr.length()) {
                            val u = ulArr.getJSONObject(i)
                            val uid = u.optString("user_id")
                            val code = lineCodeById[u.optString("line_id")]
                            if (uid.isNotBlank() && !code.isNullOrBlank()) {
                                linesByUser.getOrPut(uid) { mutableListOf() }.add(code)
                            }
                        }
                        pArr.mapObjects { o ->
                            val uid = o.optString("user_id")
                            UserProfileEntity(
                                userId = uid,
                                email = o.optString("email"),
                                fullName = o.optString("full_name"),
                                roleCode = o.optString("role", "viewer"),
                                active = o.optBoolean("active", false),
                                assignedLineCodesCsv = linesByUser[uid].orEmpty().distinct().sorted().joinToString(","),
                                authProvider = "supabase",
                            )
                        }
                    }.getOrElse { emptyList() }
                } else {
                    emptyList()
                }

                SupabaseWorkspaceSnapshot(
                    floors = floors,
                    lines = lines,
                    shifts = shifts,
                    holidays = holidays,
                    defectTypes = defectTypes,
                    nptReasons = nptReasons,
                    orders = orders,
                    standards = standards,
                    operations = operations,
                    plans = plans,
                    production = production,
                    qcInspections = qcInspections,
                    wipLogs = wipLogs,
                    taMilestones = taMilestones,
                    riskAnalysisItems = riskAnalysisItems,
                    profiles = profiles,
                )
            }
        }

    /** Calls TRD Section 6 idempotent RPC `upsert_offline_production_log`. */
    suspend fun pushHourlyProduction(
        accessToken: String,
        entry: HourlyProductionEntity,
        nptReasonId: String?,
        baseVersion: Int,
    ): RemoteProdSyncResult = withContext(Dispatchers.IO) {
        runCatching {
            val validActualHours = entry.actualHours?.takeIf { it.isFinite() && it > 0.0 && it <= 24.0 }
            val basePayload = JSONObject()
                .put("p_client_sync_id", entry.clientSyncId)
                .put("p_line_id", entry.lineId)
                .put("p_order_style_id", entry.orderStyleId)
                .put("p_date", entry.dateIso)
                .put("p_hour_slot", entry.hourSlot)
                .put("p_good_qty", entry.goodQty)
                .put("p_operators", entry.operators)
                .put("p_helpers", entry.helpers)
                .put("p_npt_min", entry.nptMin)
                .put("p_npt_reason_id", nptReasonId ?: JSONObject.NULL)
                .put("p_remarks", entry.remarks)
                .put("p_base_version", baseVersion)

            val atomicPayload = JSONObject(basePayload.toString())
                .put("p_actual_hours", validActualHours ?: JSONObject.NULL)

            fun buildRpcRequest(payload: JSONObject): Request = Request.Builder()
                .url("$baseUrl/rest/v1/rpc/upsert_offline_production_log")
                .addHeader("apikey", anonKey)
                .addHeader("Authorization", "Bearer $accessToken")
                .addHeader("Content-Type", "application/json")
                .post(payload.toString().toRequestBody(jsonMedia))
                .build()

            var (code, body) = execute(buildRpcRequest(atomicPayload))
            var usedLegacyRpc = false
            if (code in 400..404 && (body.contains("PGRST202") || body.contains("p_actual_hours", ignoreCase = true))) {
                usedLegacyRpc = true
                val fallback = execute(buildRpcRequest(basePayload))
                code = fallback.first
                body = fallback.second
            }
            if (code !in 200..299) {
                return@withContext RemoteProdSyncResult.Failed("HTTP $code: ${body.take(140)}")
            }
            val res = JSONObject(body)
            when (res.optString("status").uppercase()) {
                "INSERTED" -> {
                    val serverId = res.optString("id", entry.id)
                    if (usedLegacyRpc) patchActualHoursBestEffort(accessToken, serverId, validActualHours)
                    RemoteProdSyncResult.Synced(
                        serverId = serverId,
                        version = res.optInt("version", entry.version),
                        duplicate = false,
                    )
                }
                "DUPLICATE" -> {
                    val serverId = res.optString("id", entry.id)
                    if (usedLegacyRpc) patchActualHoursBestEffort(accessToken, serverId, validActualHours)
                    RemoteProdSyncResult.Synced(
                        serverId = serverId,
                        version = res.optInt("version", entry.version),
                        duplicate = true,
                    )
                }
                "CONFLICT" -> {
                    val srv = res.optJSONObject("server_row")
                    RemoteProdSyncResult.Conflict(
                        serverGoodQty = srv?.optInt("good_qty", entry.goodQty) ?: entry.goodQty,
                        serverNptMin = srv?.optInt("npt_min", entry.nptMin) ?: entry.nptMin,
                        serverVersion = srv?.optInt("version", entry.version + 1) ?: (entry.version + 1),
                    )
                }
                else -> RemoteProdSyncResult.Failed("Unexpected RPC response: ${body.take(100)}")
            }
        }.getOrElse { RemoteProdSyncResult.Failed(it.message ?: "Network error") }
    }

    private fun patchActualHoursBestEffort(accessToken: String, serverId: String, actualHours: Double?) {
        val validHours = actualHours?.takeIf { it.isFinite() && it > 0.0 && it <= 24.0 } ?: return
        runCatching {
            val patchPayload = JSONObject().put("actual_hours", validHours)
            val patchReq = Request.Builder()
                .url("$baseUrl/rest/v1/hourly_production?id=eq.${enc(serverId)}")
                .addHeader("apikey", anonKey)
                .addHeader("Authorization", "Bearer $accessToken")
                .addHeader("Content-Type", "application/json")
                .patch(patchPayload.toString().toRequestBody(jsonMedia))
                .build()
            execute(patchReq) // Ignore HTTP 400/404 if migration 013 isn't applied yet
        }
    }

    suspend fun deleteHourlyProduction(accessToken: String, entryId: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/rest/v1/hourly_production?id=eq.${enc(entryId)}")
                    .addHeader("apikey", anonKey)
                    .addHeader("Authorization", "Bearer $accessToken")
                    .delete()
                    .build()
                val (code, body) = execute(req)
                if (code !in 200..299) error("Delete failed (HTTP $code): ${body.take(120)}")
            }
        }

    suspend fun pushQcInspection(
        accessToken: String,
        entry: QcInspectionEntity,
        defectIdByName: Map<String, String>,
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val payload = JSONObject()
                .put("client_sync_id", entry.clientSyncId)
                .put("line_id", entry.lineId)
                .put("order_style_id", entry.orderStyleId)
                .put("date", entry.dateIso)
                .put("hour_slot", entry.hourSlot)
                .put("checked", entry.checked)
                .put("pass_qty", entry.passQty)
                .put("alter_qty", entry.alterQty)
                .put("reject_qty", entry.rejectQty)
                .put("version", entry.version)

            val req = Request.Builder()
                .url("$baseUrl/rest/v1/qc_inspections?on_conflict=line_id,order_style_id,date,hour_slot")
                .addHeader("apikey", anonKey)
                .addHeader("Authorization", "Bearer $accessToken")
                .addHeader("Content-Type", "application/json")
                .addHeader("Prefer", "resolution=merge-duplicates,return=representation")
                .post(payload.toString().toRequestBody(jsonMedia))
                .build()

            val (code, body) = execute(req)
            if (code !in 200..299) error("QC sync failed (HTTP $code): ${body.take(140)}")
            val arr = JSONArray(body)
            val savedId = if (arr.length() > 0) arr.getJSONObject(0).optString("id", entry.id) else entry.id

            // Replace qc_defects rows cleanly for this inspection
            val delReq = Request.Builder()
                .url("$baseUrl/rest/v1/qc_defects?inspection_id=eq.${enc(savedId)}")
                .addHeader("apikey", anonKey)
                .addHeader("Authorization", "Bearer $accessToken")
                .delete()
                .build()
            execute(delReq)

            val defectRows = JSONArray()
            entry.defectBreakdownCsv.split(",").forEach { token ->
                val parts = token.split(":")
                if (parts.size == 2) {
                    val name = parts[0].trim()
                    val qty = parts[1].trim().toIntOrNull() ?: 0
                    val defId = defectIdByName[name]
                    if (defId != null && qty > 0) {
                        defectRows.put(
                            JSONObject()
                                .put("inspection_id", savedId)
                                .put("defect_type_id", defId)
                                .put("qty", qty)
                        )
                    }
                }
            }
            if (defectRows.length() > 0) {
                val insReq = Request.Builder()
                    .url("$baseUrl/rest/v1/qc_defects")
                    .addHeader("apikey", anonKey)
                    .addHeader("Authorization", "Bearer $accessToken")
                    .addHeader("Content-Type", "application/json")
                    .post(defectRows.toString().toRequestBody(jsonMedia))
                    .build()
                execute(insReq)
            }
            savedId
        }
    }

    suspend fun pushWipStageLog(accessToken: String, entry: WipStageLogEntity): Result<String> =
        withContext(Dispatchers.IO) {
            runCatching {
                val payload = JSONObject()
                    .put("id", entry.id)
                    .put("order_style_id", entry.orderStyleId)
                    .put("stage", entry.stage)
                    .put("color", entry.color.ifBlank { "ALL" })
                    .put("date", entry.dateIso)
                    .put("qty", entry.qty)
                    .put("remarks", entry.remarks)

                val req = Request.Builder()
                    .url("$baseUrl/rest/v1/wip_stage_logs?on_conflict=id")
                    .addHeader("apikey", anonKey)
                    .addHeader("Authorization", "Bearer $accessToken")
                    .addHeader("Content-Type", "application/json")
                    .addHeader("Prefer", "resolution=merge-duplicates,return=representation")
                    .post(payload.toString().toRequestBody(jsonMedia))
                    .build()

                val (code, body) = execute(req)
                if (code !in 200..299) error("WIP sync failed (HTTP $code): ${body.take(140)}")
                val arr = JSONArray(body)
                if (arr.length() > 0) arr.getJSONObject(0).optString("id", entry.id) else entry.id
            }
        }

    suspend fun deleteWipStageLog(accessToken: String, id: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/rest/v1/wip_stage_logs?id=eq.${enc(id)}")
                    .addHeader("apikey", anonKey)
                    .addHeader("Authorization", "Bearer $accessToken")
                    .delete()
                    .build()
                val (code, body) = execute(req)
                if (code !in 200..299) error("WIP delete failed (HTTP $code): ${body.take(120)}")
            }
        }

    suspend fun pushTaMilestone(accessToken: String, entry: TaMilestoneEntity): Result<String> =
        withContext(Dispatchers.IO) {
            runCatching {
                val payload = JSONObject()
                    .put("id", entry.id)
                    .put("order_style_id", entry.orderStyleId)
                    .put("seq", entry.seq.coerceAtLeast(1))
                    .put("activity", entry.activity)
                    .put("dependencies", entry.dependencies)
                    .put("offset_days", entry.offsetDays)
                    .put("calendar_date", entry.calendarDateIso)
                    .put("revised_date", entry.revisedDateIso ?: JSONObject.NULL)
                    .put("status", entry.status)
                    .put("remarks", entry.remarks)
                    .put("responsible", entry.responsible)

                val req = Request.Builder()
                    .url("$baseUrl/rest/v1/ta_milestones?on_conflict=id")
                    .addHeader("apikey", anonKey)
                    .addHeader("Authorization", "Bearer $accessToken")
                    .addHeader("Content-Type", "application/json")
                    .addHeader("Prefer", "resolution=merge-duplicates,return=representation")
                    .post(payload.toString().toRequestBody(jsonMedia))
                    .build()

                val (code, body) = execute(req)
                if (code !in 200..299) error("T&A sync failed (HTTP $code): ${body.take(140)}")
                val arr = JSONArray(body)
                if (arr.length() > 0) arr.getJSONObject(0).optString("id", entry.id) else entry.id
            }
        }

    suspend fun deleteTaMilestone(accessToken: String, id: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/rest/v1/ta_milestones?id=eq.${enc(id)}")
                    .addHeader("apikey", anonKey)
                    .addHeader("Authorization", "Bearer $accessToken")
                    .delete()
                    .build()
                val (code, body) = execute(req)
                if (code !in 200..299) error("T&A delete failed (HTTP $code): ${body.take(120)}")
            }
        }

    suspend fun pushRiskAnalysisItem(accessToken: String, item: RiskAnalysisItemEntity): Result<String> =
        withContext(Dispatchers.IO) {
            runCatching {
                val payload = JSONObject()
                    .put("line_id", item.lineId)
                    .put("slot_type", item.slotType)
                    .put("order_style_id", item.orderStyleId ?: JSONObject.NULL)
                    .put("bpcd", item.bpcdIso ?: JSONObject.NULL)
                    .put("pcd", item.pcdIso ?: JSONObject.NULL)
                    .put("sew_start", item.sewStartIso ?: JSONObject.NULL)
                    .put("sew_complete", item.sewCompleteIso ?: JSONObject.NULL)
                    .put("ship_date", item.shipDateIso ?: JSONObject.NULL)
                    .put("pattern_status", item.patternStatus)
                    .put("sample_status", item.sampleStatus)
                    .put("fabrics_status", item.fabricsStatus)
                    .put("accessories_status", item.accessoriesStatus)
                    .put("machines_folders_status", item.machinesFoldersStatus)
                    .put("special_ops_status", item.specialOpsStatus)
                    .put("emb_print_status", item.embPrintStatus)
                    .put("remarks", item.remarks)

                val req = Request.Builder()
                    .url("$baseUrl/rest/v1/risk_analysis_items?on_conflict=line_id,slot_type")
                    .addHeader("apikey", anonKey)
                    .addHeader("Authorization", "Bearer $accessToken")
                    .addHeader("Content-Type", "application/json")
                    .addHeader("Prefer", "resolution=merge-duplicates,return=representation")
                    .post(payload.toString().toRequestBody(jsonMedia))
                    .build()

                val (code, body) = execute(req)
                if (code !in 200..299) error("Risk sync failed (HTTP $code): ${body.take(140)}")
                val arr = JSONArray(body)
                if (arr.length() > 0) arr.getJSONObject(0).optString("id", item.id) else item.id
            }
        }

    suspend fun deleteOrderCascade(accessToken: String, orderId: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val steps = listOf(
                    "qc_inspections" to "order_style_id",
                    "hourly_production" to "order_style_id",
                    "line_loading_plans" to "order_style_id",
                    "ie_style_standards" to "order_style_id",
                    "orders_styles" to "id",
                )
                for ((table, col) in steps) {
                    val req = Request.Builder()
                        .url("$baseUrl/rest/v1/$table?$col=eq.${enc(orderId)}")
                        .addHeader("apikey", anonKey)
                        .addHeader("Authorization", "Bearer $accessToken")
                        .delete()
                        .build()
                    val (code, body) = execute(req)
                    if (code !in 200..299) {
                        error("Delete failed on $table (HTTP $code): ${body.take(160)}")
                    }
                }
            }
        }

    private fun getJsonArrayPaginated(
        table: String,
        orderQuery: String,
        accessToken: String,
        pageSize: Int = 1000,
    ): JSONArray {
        val combined = JSONArray()
        var offset = 0
        while (true) {
            val url = "$baseUrl/rest/v1/$table?select=*&order=$orderQuery&limit=$pageSize&offset=$offset"
            val page = getJsonArray(url, accessToken)
            for (i in 0 until page.length()) {
                combined.put(page.get(i))
            }
            if (page.length() < pageSize) break
            offset += pageSize
        }
        return combined
    }

    private fun getJsonArray(url: String, accessToken: String): JSONArray {
        val req = Request.Builder()
            .url(url)
            .addHeader("apikey", anonKey)
            .addHeader("Authorization", "Bearer $accessToken")
            .get()
            .build()
        val (code, body) = execute(req)
        if (code !in 200..299) {
            error("Supabase query failed (HTTP $code): ${body.take(140)}")
        }
        return JSONArray(body)
    }

    private fun execute(request: Request): Pair<Int, String> {
        client.newCall(request).execute().use { resp ->
            return resp.code to (resp.body?.string().orEmpty())
        }
    }

    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    private inline fun <T> JSONArray.mapObjects(transform: (JSONObject) -> T): List<T> = buildList {
        for (i in 0 until length()) {
            val obj = optJSONObject(i) ?: continue
            add(transform(obj))
        }
    }
}
