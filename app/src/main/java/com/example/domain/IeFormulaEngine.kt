package com.example.domain

import kotlin.math.ceil
import kotlin.math.floor

/**
 * Pure, single-source-of-truth Industrial Engineering & Planning Formula Engine.
 * Strictly implements TRD v1.1 Section 3 & passes all Section 4 test vectors.
 * Returns 0.0 whenever a denominator is 0; uses 1e-9 tolerance before floor()
 * so floating-point precision never drops exact integers (e.g., 490.0 -> 489).
 */
object IeFormulaEngine {
    private const val EPSILON = 1e-9

    val DEFAULT_LEARNING_CURVE: List<Int> = listOf(40, 60, 80, 100)

    /** Basic Time = Observed * Rating / 100 */
    fun basicTime(observed: Double, ratingPct: Double): Double =
        if (observed < 0 || ratingPct < 0) 0.0 else observed * (ratingPct / 100.0)

    /** SMV = Basic Time * (1 + Allowance% / 100) */
    fun smvFromBasic(basicTime: Double, allowancePct: Double): Double =
        if (basicTime < 0) 0.0 else basicTime * (1.0 + allowancePct / 100.0)

    /** SMV directly from observed time, rating%, allowance% */
    fun smv(observed: Double, ratingPct: Double, allowancePct: Double): Double =
        smvFromBasic(basicTime(observed, ratingPct), allowancePct)

    /** Direct Manpower M = operators + helpers included in SMV */
    fun directManpower(operators: Int, helpers: Int): Int =
        (operators.coerceAtLeast(0)) + (helpers.coerceAtLeast(0))

    /** Shift working minutes = workingHours * 60 (hours exclude breaks) */
    fun shiftMinutesFromHours(workingHours: Double): Double =
        if (workingHours <= 0.0) 0.0 else workingHours * 60.0

    /** Gross Available Minutes = M * shiftMinutes */
    fun grossAvailableMinutes(manpower: Int, workingHours: Double): Double =
        if (manpower <= 0 || workingHours <= 0.0) 0.0 else manpower * shiftMinutesFromHours(workingHours)

    /** Net Available Minutes = Gross - NPT man-minutes */
    fun netAvailableMinutes(grossMinutes: Double, nptManMinutes: Double): Double =
        (grossMinutes - nptManMinutes.coerceAtLeast(0.0)).coerceAtLeast(0.0)

    /** Net Daily Capacity (min) = M * shiftMinutes * (eff% / 100) */
    fun netDailyCapacityFromMinutes(manpower: Int, shiftMinutes: Double, targetEffPct: Double): Double =
        if (manpower <= 0 || shiftMinutes <= 0.0 || targetEffPct <= 0.0) 0.0
        else manpower * shiftMinutes * (targetEffPct / 100.0)

    /** Net Daily Capacity = M * hours * 60 * (eff% / 100) */
    fun netDailyCapacity(manpower: Int, workingHours: Double, targetEffPct: Double): Double =
        netDailyCapacityFromMinutes(manpower, shiftMinutesFromHours(workingHours), targetEffPct)

    /**
     * Canonical Daily Target Formula:
     *   Daily Target = floor(manpower * shiftMinutes * (efficiencyPct / 100) * (curvePct / 100) / SMV)
     * At steady state (curvePct = 100): manpower * shiftMinutes * efficiency / SMV.
     */
    fun dailyTargetFromMinutes(
        manpower: Int,
        shiftMinutes: Double,
        targetEffPct: Double,
        smvMin: Double,
        learningCurvePct: Double = 100.0,
    ): Int {
        if (smvMin <= 0.0 || manpower <= 0 || shiftMinutes <= 0.0 || targetEffPct <= 0.0 || learningCurvePct <= 0.0) {
            return 0
        }
        val raw = netDailyCapacityFromMinutes(manpower, shiftMinutes, targetEffPct) * (learningCurvePct / 100.0) / smvMin
        return floor(raw + EPSILON).toInt().coerceAtLeast(0)
    }

    /** Daily Planned Target (pcs) = floor(M * shiftMinutes * eff% * curve% / SMV + 1e-9) */
    fun dailyTarget(
        manpower: Int,
        workingHours: Double,
        targetEffPct: Double,
        learningCurvePct: Double,
        smvMin: Double,
    ): Int = dailyTargetFromMinutes(
        manpower = manpower,
        shiftMinutes = shiftMinutesFromHours(workingHours),
        targetEffPct = targetEffPct,
        smvMin = smvMin,
        learningCurvePct = learningCurvePct,
    )

    /** Hourly target = dailyTarget / workingHours */
    fun hourlyTarget(
        manpower: Int,
        workingHours: Double,
        targetEffPct: Double,
        learningCurvePct: Double,
        smvMin: Double,
    ): Int {
        if (workingHours <= 0.0) return 0
        val daily = dailyTarget(manpower, workingHours, targetEffPct, learningCurvePct, smvMin)
        return floor(daily / workingHours + EPSILON).toInt().coerceAtLeast(0)
    }

    /** Takt Time = available minutes / daily target */
    fun taktTime(availableMinutes: Double, dailyTargetPcs: Double): Double =
        if (dailyTargetPcs <= 0.0) 0.0 else availableMinutes / dailyTargetPcs

    /** Pitch Time = Total SMV / M */
    fun pitchTime(totalSmvMin: Double, manpower: Int): Double =
        if (manpower <= 0) 0.0 else totalSmvMin / manpower.toDouble()

    /** Operation Cycle Time = operation SMV / assigned workers */
    fun operationCycleTime(operationSmvMin: Double, assignedWorkers: Double): Double =
        if (assignedWorkers <= 0.0) 0.0 else operationSmvMin / assignedWorkers

    /** Bottleneck Cycle Time (BCT) = max(operation SMV / assigned workers) */
    fun bottleneckCycleTime(operations: List<Pair<Double, Int>>): Double {
        if (operations.isEmpty()) return 0.0
        return operations.maxOfOrNull { (opSmv, workers) ->
            if (workers <= 0) 0.0 else opSmv / workers.toDouble()
        } ?: 0.0
    }

    /** Line Balancing Efficiency (%) = total SMV / (M * BCT) * 100 */
    fun lineBalancingEfficiency(totalSmvMin: Double, manpower: Int, bctMin: Double): Double {
        val denom = manpower * bctMin
        if (denom <= 0.0) return 0.0
        return (totalSmvMin / denom) * 100.0
    }

    /** Balance Loss (%) = 100 - LBE% */
    fun balanceLossPct(lbePct: Double): Double =
        (100.0 - lbePct).coerceAtLeast(0.0)

    /** Earned Minutes = good qty * SMV */
    fun earnedMinutes(goodQty: Int, smvMin: Double): Double =
        if (goodQty <= 0 || smvMin <= 0.0) 0.0 else goodQty * smvMin

    /** Gross Efficiency (%) = earned / gross * 100 */
    fun grossEfficiencyPct(earnedMin: Double, grossMin: Double): Double =
        if (grossMin <= 0.0) 0.0 else (earnedMin / grossMin) * 100.0

    /** Net Efficiency (%) = earned / net * 100 */
    fun netEfficiencyPct(earnedMin: Double, netMin: Double): Double =
        if (netMin <= 0.0) 0.0 else (earnedMin / netMin) * 100.0

    /** NPT (%) = NPT man-minutes / gross * 100 */
    fun nptPct(nptManMinutes: Double, grossMin: Double): Double =
        if (grossMin <= 0.0) 0.0 else (nptManMinutes.coerceAtLeast(0.0) / grossMin) * 100.0

    /** Labour Productivity = good qty / (M * workingHours) */
    fun labourProductivity(goodQty: Int, manpower: Int, workingHours: Double): Double {
        val denom = manpower * workingHours
        if (denom <= 0.0) return 0.0
        return goodQty / denom
    }

    /** Required Earned Minutes = order qty * SMV */
    fun requiredMinutes(orderQty: Int, smvMin: Double): Double =
        if (orderQty <= 0 || smvMin <= 0.0) 0.0 else orderQty * smvMin

    /** Utilization (%) = booked required min / available net capacity min * 100 */
    fun capacityUtilizationPct(bookedRequiredMin: Double, availableNetCapacityMin: Double): Double =
        if (availableNetCapacityMin <= 0.0) 0.0 else (bookedRequiredMin / availableNetCapacityMin) * 100.0

    /** Catch-up Target = ceil(remaining qty / remaining working days) */
    fun catchUpTarget(remainingQty: Int, remainingWorkingDays: Int): Int {
        if (remainingQty <= 0 || remainingWorkingDays <= 0) return 0
        return ceil(remainingQty.toDouble() / remainingWorkingDays.toDouble() - EPSILON).toInt()
    }

    /** DHU (%) = total defects / checked * 100 */
    fun dhuPct(totalDefects: Int, checkedPcs: Int): Double =
        if (checkedPcs <= 0) 0.0 else (totalDefects.toDouble() / checkedPcs.toDouble()) * 100.0

    /** Alter (%) = alter pcs / checked * 100 */
    fun alterPct(alterPcs: Int, checkedPcs: Int): Double =
        if (checkedPcs <= 0) 0.0 else (alterPcs.toDouble() / checkedPcs.toDouble()) * 100.0

    /** Reject (%) = reject pcs / checked * 100 */
    fun rejectPct(rejectPcs: Int, checkedPcs: Int): Double =
        if (checkedPcs <= 0) 0.0 else (rejectPcs.toDouble() / checkedPcs.toDouble()) * 100.0

    /** RFT (%) = pass without rework / checked * 100 */
    fun rftPct(passPcs: Int, checkedPcs: Int): Double =
        if (checkedPcs <= 0) 0.0 else (passPcs.toDouble() / checkedPcs.toDouble()) * 100.0

    /**
     * Knit Fabric Weight (kg) = body area per pc (m2) * GSM/1000 * qty * (1 + loss%/100).
     * Note: Dia is used for fabric width/marker planning, NOT in the weight formula (TRD Sec 3).
     */
    fun knitFabricKg(bodyAreaM2: Double, gsm: Double, qty: Int, lossPct: Double): Double {
        if (bodyAreaM2 <= 0.0 || gsm <= 0.0 || qty <= 0) return 0.0
        return bodyAreaM2 * (gsm / 1000.0) * qty * (1.0 + lossPct.coerceAtLeast(0.0) / 100.0)
    }

    data class RampUpDay(
        val dayNumber: Int,
        val dateIso: String,
        val curvePct: Int,
        val plannedPcs: Int,
        val cumulativePcs: Int,
        val netCapacityMin: Double,
        val feedingUsedMin: Double = 0.0,
        val availableMin: Double = 0.0,
    )

    data class RampUpResult(
        val workingDaysRequired: Int,
        val projectedEndDateIso: String,
        val effectiveNetCapacityMin: Double,
        val schedule: List<RampUpDay>,
        val feedingTimeMinDeducted: Double = 0.0,
    )

    /** Parses CSV learning curve like "40,60,80,100". Defaults to [40, 60, 80, 100]. */
    fun parseLearningCurve(csv: String): List<Int> {
        val parsed = csv.split(",")
            .mapNotNull { it.trim().toIntOrNull() }
            .filter { it in 1..150 }
        return if (parsed.isNotEmpty()) parsed else DEFAULT_LEARNING_CURVE
    }

    /**
     * Projects daily production with learning-curve ramp-up, skipping Fridays & holidays.
     * Supports full TRD vector: order 10,000, M=35, 10h, 70% eff, SMV 18, [40,60,80,100]
     * -> 326, 490, 653, then 816/day -> 14 working days.
     * Optionally deducts Day-1 line feeding / COT time (spilling over cleanly if > 1 shift).
     */
    fun calculateRampUp(
        orderQty: Int,
        manpower: Int,
        workingHours: Double,
        targetEffPct: Double,
        smvMin: Double,
        learningCurve: List<Int> = DEFAULT_LEARNING_CURVE,
        startDateIso: String = ErpDate.today(),
        holidays: Set<String> = emptySet(),
        feedingTimeMin: Double = 0.0,
    ): RampUpResult {
        if (orderQty <= 0 || manpower <= 0 || workingHours <= 0.0 || targetEffPct <= 0.0 || smvMin <= 0.0) {
            return RampUpResult(0, startDateIso, 0.0, emptyList(), 0.0)
        }
        val curve = if (learningCurve.isNotEmpty()) learningCurve else DEFAULT_LEARNING_CURVE
        val dayShiftMin = shiftMinutesFromHours(workingHours)
        var pendingFeedingMin = feedingTimeMin.coerceAtLeast(0.0)
        var totalFeedingDeducted = 0.0

        val days = mutableListOf<RampUpDay>()
        var cumulative = 0
        var workDay = 0
        var totalCapMin = 0.0
        var currentDate = startDateIso
        var guard = 0

        while (cumulative < orderQty && guard < 1500) {
            if (ErpDate.isWorkingDay(currentDate, holidays)) {
                workDay++
                val curvePct = curve.getOrElse(workDay - 1) { curve.last() }
                val feedingUsedMin = dayShiftMin.coerceAtMost(pendingFeedingMin)
                pendingFeedingMin -= feedingUsedMin
                totalFeedingDeducted += feedingUsedMin
                val availableMin = (dayShiftMin - feedingUsedMin).coerceAtLeast(0.0)
                val target = if (availableMin > 0.0) {
                    dailyTargetFromMinutes(manpower, availableMin, targetEffPct, smvMin, curvePct.toDouble())
                } else {
                    0
                }
                if (target <= 0 && pendingFeedingMin <= 0.0 && feedingUsedMin <= 0.0) break
                val dayOutput = target.coerceAtMost(orderQty - cumulative)
                cumulative += dayOutput
                val effCap = netDailyCapacityFromMinutes(manpower, availableMin, targetEffPct) * (curvePct / 100.0)
                totalCapMin += effCap
                days.add(
                    RampUpDay(
                        dayNumber = workDay,
                        dateIso = currentDate,
                        curvePct = curvePct,
                        plannedPcs = target,
                        cumulativePcs = cumulative,
                        netCapacityMin = effCap,
                        feedingUsedMin = feedingUsedMin,
                        availableMin = availableMin,
                    )
                )
            }
            if (cumulative < orderQty) {
                currentDate = ErpDate.addDays(currentDate, 1)
            }
            guard++
        }

        val endDate = days.lastOrNull()?.dateIso ?: startDateIso
        return RampUpResult(
            workingDaysRequired = workDay,
            projectedEndDateIso = endDate,
            effectiveNetCapacityMin = totalCapMin,
            schedule = days,
            feedingTimeMinDeducted = totalFeedingDeducted,
        )
    }

    /** Achievement traffic-light level per UI/UX Spec: >=95% green, 85..<95% amber, <85% red */
    enum class AchievementLevel { GREEN, AMBER, RED }

    fun achievementLevel(pct: Double): AchievementLevel = when {
        pct >= 95.0 -> AchievementLevel.GREEN
        pct >= 85.0 -> AchievementLevel.AMBER
        else -> AchievementLevel.RED
    }

    /** Capacity utilization level per PRD PL1: >100% OVERBOOKED, 85..100% NORMAL, <85% OPEN */
    enum class CapacityStatus { OPEN, HIGH_LOADING, OVERBOOKED }

    fun capacityStatus(utilizationPct: Double): CapacityStatus = when {
        utilizationPct > 100.0 -> CapacityStatus.OVERBOOKED
        utilizationPct >= 85.0 -> CapacityStatus.HIGH_LOADING
        else -> CapacityStatus.OPEN
    }

    // -------------------------------------------------------------------------
    // Production & Planning Department Standards
    // -------------------------------------------------------------------------

    const val REPEAT_STYLE_WINDOW_DAYS = 42 // 6 weeks

    const val PEAK_EFF_BASIC = 65.0
    const val PEAK_EFF_SEMI_CRITICAL = 55.0
    const val PEAK_EFF_CRITICAL = 50.0

    /** Infers complexity tier from SMV when an explicit tier is not set. */
    fun tierFromSmv(smvMin: Double): String = when {
        smvMin <= 14.0 -> "BASIC"
        smvMin <= 20.0 -> "SEMI_CRITICAL"
        else -> "CRITICAL"
    }

    /**
     * Canonical Peak Plan Efficiency (%) by Complexity Tier (shared across Web & Android):
     *  - BASIC -> 65%
     *  - SEMI_CRITICAL -> 55%
     *  - CRITICAL -> 50%
     */
    fun peakPlanEffByTier(complexity: String?, fallbackSmvMin: Double? = null): Double {
        val norm = complexity?.trim()?.uppercase()?.replace(Regex("[\\s-]+"), "_") ?: ""
        return when (norm) {
            "BASIC" -> PEAK_EFF_BASIC
            "SEMI_CRITICAL", "SEMICRITICAL" -> PEAK_EFF_SEMI_CRITICAL
            "CRITICAL" -> PEAK_EFF_CRITICAL
            else -> if (fallbackSmvMin != null && fallbackSmvMin > 0.0) {
                when (tierFromSmv(fallbackSmvMin)) {
                    "BASIC" -> PEAK_EFF_BASIC
                    "SEMI_CRITICAL" -> PEAK_EFF_SEMI_CRITICAL
                    else -> PEAK_EFF_CRITICAL
                }
            } else {
                0.0
            }
        }
    }

    /** Peak Production Plan Efficiency (%): prefers explicit complexity tier, falls back to SMV range. */
    fun standardPeakPlanEffPct(smvMin: Double, complexity: String? = null): Double =
        peakPlanEffByTier(complexity, smvMin)

    /** New Style Planning Ladder (% of Peak Plan Target) by SMV range */
    fun newStylePlanningLadder(smvMin: Double): List<Int> = when {
        smvMin < 7.0 -> listOf(60, 80, 100)
        smvMin < 11.0 -> listOf(50, 80, 100)
        smvMin <= 20.0 -> listOf(50, 70, 80, 100)
        else -> listOf(40, 60, 80, 100)
    }

    /** Repeat Style Planning Ladder (same line within 6 weeks / 42 days) by SMV range */
    fun repeatStylePlanningLadder(smvMin: Double): List<Int> = when {
        smvMin < 7.0 -> listOf(80, 100)
        smvMin < 11.0 -> listOf(70, 100)
        smvMin <= 20.0 -> listOf(70, 80, 100)
        else -> listOf(60, 80, 100)
    }

    const val DEFAULT_COT_CAP_MIN: Double = 90.0

    /** Line Feeding Time (min) = Total SMV * 20 (optionally capped at [capMin]); +20% setup for Easy -> Critical changeover */
    fun lineFeedingTimeMinutes(
        totalSmvMin: Double,
        isEasyToCriticalChangeover: Boolean = false,
        capMin: Double? = null,
    ): Double {
        if (totalSmvMin <= 0.0) return 0.0
        val rawBase = totalSmvMin * 20.0
        val base = if (capMin != null && capMin > 0.0) minOf(rawBase, capMin) else rawBase
        return if (isEasyToCriticalChangeover) base * 1.2 else base
    }

    /** 75% WIP Rule: if previous order balance > 75% of daily output, shift new style Day 1 to next working day */
    fun resolveNewStyleFirstDay(
        plannedStartIso: String,
        previousOrderBalanceQty: Int,
        previousOrderDailyOutput: Int,
        holidays: Set<String> = emptySet(),
    ): String {
        var start = plannedStartIso
        var guard = 0
        while (!ErpDate.isWorkingDay(start, holidays) && guard < 60) {
            start = ErpDate.addDays(start, 1)
            guard++
        }
        if (previousOrderDailyOutput > 0 && previousOrderBalanceQty > previousOrderDailyOutput * 0.75 + EPSILON) {
            var next = ErpDate.addDays(start, 1)
            var g2 = 0
            while (!ErpDate.isWorkingDay(next, holidays) && g2 < 60) {
                next = ErpDate.addDays(next, 1)
                g2++
            }
            return next
        }
        return start
    }

    /** Monthly Budget Capacity Hours = MO Hours * (1 - Absenteeism%/100) * (Eff%/100) */
    fun monthlyBudgetCapacityHours(moHours: Double, absenteeismPct: Double, efficiencyPct: Double): Double {
        if (moHours <= 0.0 || efficiencyPct <= 0.0) return 0.0
        val attendance = (1.0 - absenteeismPct.coerceAtLeast(0.0) / 100.0).coerceAtLeast(0.0)
        return (moHours * attendance * efficiencyPct) / 100.0
    }

    // -------------------------------------------------------------------------
    // Daily Total (FULL_DAY) Slot & End-to-End WIP Pipeline (Synced with Web Portal)
    // -------------------------------------------------------------------------

    const val FULL_DAY_SLOT = "FULL_DAY"

    fun entryWorkingHours(
        hourSlot: String,
        shiftHours: Double = 10.0,
        actualHours: Double? = null,
    ): Double =
        when {
            actualHours != null && actualHours.isFinite() && actualHours > 0.0 -> actualHours
            hourSlot == FULL_DAY_SLOT || hourSlot == "DAY-TOTAL" -> shiftHours.coerceAtLeast(1.0)
            else -> 1.0
        }

    const val EXCESS_CUT_WARNING_PCT = 105.0

    data class WipBalances(
        val cutQty: Int,
        val inputQty: Int,
        val sewQty: Int,
        val finishQty: Int,
        val packQty: Int,
        val shipQty: Int,
        val cutToInputWip: Int,
        val sewingWip: Int,
        val finishingWip: Int,
        val packingWip: Int,
        val readyToShipWip: Int,
        val totalFloorWip: Int,
        val shipPct: Double,
        val hasOverflow: Boolean,
        val cutPct: Double = 0.0,
        val cutToShipPct: Double = 0.0,
        val cutToShipLossQty: Int = 0,
        val cutToShipLossPct: Double = 0.0,
        val isExcessCut: Boolean = false,
        val excessCutQty: Int = 0,
        val rejectQty: Int = 0,
        val rejectPctOfCut: Double = 0.0,
        val netSellableAfterReject: Int = 0,
        val effectiveShortfallRisk: Boolean = false,
        val shortfallRiskQty: Int = 0,
    )

    fun computeWipBalances(
        orderQty: Int,
        cutQty: Int,
        inputQty: Int,
        sewQty: Int,
        finishQty: Int,
        packQty: Int,
        shipQty: Int,
        rejectQty: Int = 0,
    ): WipBalances {
        val safeReject = rejectQty.coerceAtLeast(0)
        val cutToInput = cutQty - inputQty
        val sewingWip = inputQty - sewQty
        val finishingWip = sewQty - finishQty
        val packingWip = finishQty - packQty
        val readyToShip = packQty - shipQty
        val totalWip = listOf(cutToInput, sewingWip, finishingWip, packingWip, readyToShip)
            .sumOf { it.coerceAtLeast(0) }
        val cutPct = if (orderQty > 0) (cutQty.toDouble() / orderQty.toDouble()) * 100.0 else 0.0
        val shipPct = if (orderQty > 0) (shipQty.toDouble() / orderQty.toDouble()) * 100.0 else 0.0
        val cutToShipPct = if (cutQty > 0) (shipQty.toDouble() / cutQty.toDouble()) * 100.0 else 0.0
        val cutToShipLossQty = (cutQty - shipQty).coerceAtLeast(0)
        val cutToShipLossPct = if (cutQty > 0) (cutToShipLossQty.toDouble() / cutQty.toDouble()) * 100.0 else 0.0
        val isExcessCut = orderQty > 0 && cutPct > EXCESS_CUT_WARNING_PCT + EPSILON
        val excessCutQty = if (orderQty > 0) (cutQty - orderQty).coerceAtLeast(0) else 0
        val rejectPctOfCut = if (cutQty > 0) (safeReject.toDouble() / cutQty.toDouble()) * 100.0 else 0.0
        val netSellable = (cutQty - safeReject).coerceAtLeast(0)
        val shortfallRisk = orderQty > 0 && cutQty >= orderQty && netSellable < orderQty
        val shortfallQty = if (shortfallRisk) orderQty - netSellable else 0
        val overflow = cutToInput < 0 || sewingWip < 0 || finishingWip < 0 || packingWip < 0 || readyToShip < 0
        return WipBalances(
            cutQty = cutQty,
            inputQty = inputQty,
            sewQty = sewQty,
            finishQty = finishQty,
            packQty = packQty,
            shipQty = shipQty,
            cutToInputWip = cutToInput,
            sewingWip = sewingWip,
            finishingWip = finishingWip,
            packingWip = packingWip,
            readyToShipWip = readyToShip,
            totalFloorWip = totalWip,
            shipPct = shipPct,
            hasOverflow = overflow,
            cutPct = cutPct,
            cutToShipPct = cutToShipPct,
            cutToShipLossQty = cutToShipLossQty,
            cutToShipLossPct = cutToShipLossPct,
            isExcessCut = isExcessCut,
            excessCutQty = excessCutQty,
            rejectQty = safeReject,
            rejectPctOfCut = rejectPctOfCut,
            netSellableAfterReject = netSellable,
            effectiveShortfallRisk = shortfallRisk,
            shortfallRiskQty = shortfallQty,
        )
    }

    // -------------------------------------------------------------------------
    // Phase 3 Workflow Rules (Synced with Web Portal & PostgreSQL Migration 009)
    // -------------------------------------------------------------------------

    fun sumOperationSmv(operationSmvs: List<Double>): Double =
        kotlin.math.round(operationSmvs.filter { it > 0.0 }.sum() * 10_000.0) / 10_000.0

    fun canApproveStandard(operationSmvs: List<Double>): Boolean =
        operationSmvs.isNotEmpty() && sumOperationSmv(operationSmvs) > 0.0

    fun canOrderBeRunning(plansCount: Int, totalGoodQty: Int): Boolean =
        plansCount > 0 && totalGoodQty > 0

    fun canOrderBeCompleted(orderQty: Int, totalShippedQty: Int): Boolean =
        orderQty > 0 && totalShippedQty >= orderQty

    fun deriveOrderStatus(
        orderQty: Int,
        totalGoodQty: Int,
        plansCount: Int,
        hasOperations: Boolean,
        hasApprovedStandard: Boolean,
        totalShippedQty: Int = 0,
    ): String = when {
        canOrderBeCompleted(orderQty, totalShippedQty) -> "Completed"
        canOrderBeRunning(plansCount, totalGoodQty) -> "Running"
        plansCount > 0 -> "Planned"
        hasOperations || hasApprovedStandard -> "In Planning"
        else -> "Open"
    }

    data class WipStageValidation(
        val valid: Boolean,
        val error: String?,
        val upstreamLabel: String?,
        val upstreamTotal: Int,
        val currentStageTotal: Int,
        val maxAllowedQty: Int?,
    )

    fun validateWipStageSave(
        stage: String,
        qty: Int,
        cutTotal: Int,
        inputTotal: Int,
        sewingTotal: Int,
        finishingTotal: Int,
        packingTotal: Int,
        shipmentTotal: Int,
        qcRejectQty: Int = 0,
        prevFinishingTotal: Int = finishingTotal,
    ): WipStageValidation {
        if (qty <= 0) {
            return WipStageValidation(false, "Quantity must be greater than 0.", null, 0, 0, null)
        }
        val cleanReject = qcRejectQty.coerceAtLeast(0)
        val netSewingAvailable = (sewingTotal - cleanReject).coerceAtLeast(0)
        val nextCut = cutTotal + if (stage == "CUTTING") qty else 0
        val nextInput = inputTotal + if (stage == "INPUT") qty else 0
        val nextFinish = finishingTotal + if (stage == "FINISHING") qty else 0
        val nextPack = packingTotal + if (stage == "PACKING") qty else 0
        val nextShip = shipmentTotal + if (stage == "SHIPMENT") qty else 0

        val (upLabel, upTotal, curTotal, maxAllowed) = when (stage) {
            "INPUT" -> Quad("Cutting", cutTotal, inputTotal, (cutTotal - inputTotal).coerceAtLeast(0))
            "FINISHING" -> Quad(
                if (cleanReject > 0) "Net Sewing (Good − Reject)" else "Sewing Output",
                netSewingAvailable,
                finishingTotal,
                (netSewingAvailable - finishingTotal).coerceAtLeast(0),
            )
            "PACKING" -> Quad("Finishing", finishingTotal, packingTotal, (finishingTotal - packingTotal).coerceAtLeast(0))
            "SHIPMENT" -> Quad("Packing", packingTotal, shipmentTotal, (packingTotal - shipmentTotal).coerceAtLeast(0))
            else -> Quad(null, 0, cutTotal, null)
        }

        val error = when {
            nextInput > nextCut -> "WIP sequence blocked: Line Input ($nextInput pcs) cannot exceed Cutting ($nextCut pcs)."
            nextFinish > netSewingAvailable && nextFinish > prevFinishingTotal ->
                if (cleanReject > 0) {
                    "WIP sequence blocked: Finishing ($nextFinish pcs) cannot exceed Net Sewing ($netSewingAvailable pcs = $sewingTotal Good − $cleanReject QC Reject)."
                } else {
                    "WIP sequence blocked: Finishing ($nextFinish pcs) cannot exceed Sewing Output ($sewingTotal pcs)."
                }
            nextPack > nextFinish -> "WIP sequence blocked: Packing ($nextPack pcs) cannot exceed Finishing ($nextFinish pcs)."
            nextShip > nextPack -> "WIP sequence blocked: Shipment ($nextShip pcs) cannot exceed Packing ($nextPack pcs)."
            else -> null
        }
        return WipStageValidation(error == null, error, upLabel, upTotal, curTotal, maxAllowed)
    }

    data class ProductionLineInputValidation(
        val valid: Boolean,
        val error: String?,
        val inputTotal: Int,
        val otherSewingTotal: Int,
        val availableLineWip: Int,
        val projectedSewingTotal: Int,
    )

    fun validateProductionLineInput(
        goodQty: Int,
        inputTotal: Int,
        otherSewingTotal: Int,
        finishingTotal: Int = 0,
        isUpdate: Boolean = false,
    ): ProductionLineInputValidation {
        val cleanQty = goodQty.coerceAtLeast(0)
        val cleanInput = inputTotal.coerceAtLeast(0)
        val cleanOtherSew = otherSewingTotal.coerceAtLeast(0)
        val cleanFinish = finishingTotal.coerceAtLeast(0)
        val avail = (cleanInput - cleanOtherSew).coerceAtLeast(0)
        val projected = cleanOtherSew + cleanQty

        val error = when {
            cleanQty > 0 && cleanInput <= 0 ->
                "Sewing output blocked: no Line Input has been logged for this style yet. Log Cutting → Line Input in WIP Pipeline first."
            cleanQty > 0 && projected > cleanInput ->
                "Sewing output blocked: cumulative sewing ($projected pcs) exceeds Line Input ($cleanInput pcs). Available Line WIP: $avail pcs."
            isUpdate && cleanFinish > 0 && projected < cleanFinish ->
                "Sewing update blocked: total sewing output ($projected pcs) cannot fall below logged Finishing ($cleanFinish pcs)."
            else -> null
        }
        return ProductionLineInputValidation(
            valid = error == null,
            error = error,
            inputTotal = cleanInput,
            otherSewingTotal = cleanOtherSew,
            availableLineWip = avail,
            projectedSewingTotal = projected,
        )
    }

    fun validateWipStageDelete(
        cutAfter: Int,
        inputAfter: Int,
        sewingTotal: Int,
        finishingAfter: Int,
        packingAfter: Int,
        shipmentAfter: Int,
        deletedStage: String? = null,
    ): String? = when {
        inputAfter > cutAfter -> "Cannot delete Cutting log: remaining Cutting ($cutAfter pcs) < Line Input ($inputAfter pcs)."
        (deletedStage == null || deletedStage == "INPUT") && inputAfter < sewingTotal ->
            "Cannot delete Line Input log: remaining Line Input ($inputAfter pcs) < Sewing Output ($sewingTotal pcs)."
        packingAfter > finishingAfter -> "Cannot delete Finishing log: remaining Finishing ($finishingAfter pcs) < Packing ($packingAfter pcs)."
        shipmentAfter > packingAfter -> "Cannot delete Packing log: remaining Packing ($packingAfter pcs) < Shipment ($shipmentAfter pcs)."
        finishingAfter > sewingTotal -> "WIP sequence violation: Finishing ($finishingAfter pcs) > Sewing Output ($sewingTotal pcs)."
        else -> null
    }

    private data class Quad(
        val a: String?,
        val b: Int,
        val c: Int,
        val d: Int?,
    )

    // -------------------------------------------------------------------------
    // Phase 4: Alerts, Idle Line Target & Cumulative Hourly Variance (Synced)
    // -------------------------------------------------------------------------

    const val EX_FACTORY_ALERT_WORKING_DAYS = 14

    val STANDARD_HOUR_SLOTS = listOf(
        "08:00-09:00",
        "09:00-10:00",
        "10:00-11:00",
        "11:00-12:00",
        "13:00-14:00",
        "14:00-15:00",
        "15:00-16:00",
        "16:00-17:00",
        "17:00-18:00",
        "18:00-19:00",
    )

    fun shiftHourIndex(hourSlot: String): Int? {
        if (hourSlot == FULL_DAY_SLOT || hourSlot == "DAY-TOTAL") return null
        val normalized = hourSlot.trim()
        val idx = STANDARD_HOUR_SLOTS.indexOf(normalized)
        if (idx >= 0) return idx + 1
        val startHr = normalized.substringBefore(":").toIntOrNull() ?: return 1
        return when {
            startHr < 8 -> 1
            startHr <= 11 -> startHr - 7
            startHr == 12 -> 4
            else -> (startHr - 8).coerceAtLeast(1)
        }
    }

    fun cumulativeHourlyTarget(
        perHourTarget: Int,
        hourSlot: String,
        dailyCap: Int? = null,
    ): Int {
        if (perHourTarget <= 0) return 0
        if (hourSlot == FULL_DAY_SLOT || hourSlot == "DAY-TOTAL") {
            return if (dailyCap != null && dailyCap > 0) dailyCap else perHourTarget * 10
        }
        val hrIdx = shiftHourIndex(hourSlot) ?: 1
        val cum = perHourTarget * hrIdx
        return if (dailyCap != null && dailyCap > 0) minOf(dailyCap, cum) else cum
    }

    data class HourlyCumulativeVarianceResult(
        val hourNumber: Int?,
        val cumActual: Int,
        val cumTarget: Int,
        val variance: Int,
        val achievementPct: Double?,
    )

    fun hourlyCumulativeVariance(
        cumActualUpToHour: Int,
        perHourTarget: Int,
        hourSlot: String,
        dailyCap: Int? = null,
    ): HourlyCumulativeVarianceResult {
        val hourNum = shiftHourIndex(hourSlot)
        val cumTarget = cumulativeHourlyTarget(perHourTarget, hourSlot, dailyCap)
        val cumActual = cumActualUpToHour.coerceAtLeast(0)
        val variance = cumActual - cumTarget
        val achPct = if (cumTarget > 0) (cumActual.toDouble() / cumTarget.toDouble()) * 100.0 else null
        return HourlyCumulativeVarianceResult(hourNum, cumActual, cumTarget, variance, achPct)
    }

    fun activeLineDailyTarget(
        hasAllocation: Boolean,
        manpower: Int,
        shiftMinutes: Double,
        targetEffPct: Double,
        smvMin: Double,
        learningCurvePct: Double = 100.0,
    ): Int {
        if (!hasAllocation) return 0
        return dailyTargetFromMinutes(manpower, shiftMinutes, targetEffPct, smvMin, learningCurvePct)
    }

    enum class OrderDeliveryRiskCode {
        COMPLETED,
        OVERDUE,
        LATE_PLAN,
        UNALLOCATED_NEAR_EX_FACTORY,
        PARTIAL_UNALLOCATED_NEAR_EX_FACTORY,
        UNALLOCATED,
        ON_SCHEDULE,
    }

    data class OrderExFactoryRisk(
        val code: OrderDeliveryRiskCode,
        val isRedAlert: Boolean,
        val label: String,
        val reason: String,
        val workingDaysLeft: Int,
        val unallocatedQty: Int,
    )

    fun evaluateOrderExFactoryRisk(
        orderQty: Int,
        allocatedQty: Int,
        producedQty: Int,
        status: String,
        exFactoryIso: String,
        asOfIso: String,
        maxProjectedEndIso: String? = null,
        holidays: Set<String> = emptySet(),
        nearThresholdWorkingDays: Int = EX_FACTORY_ALERT_WORKING_DAYS,
        shippedQty: Int? = null,
    ): OrderExFactoryRisk {
        val unalloc = (orderQty - allocatedQty.coerceAtLeast(0)).coerceAtLeast(0)
        val completed = status == "Completed" || (shippedQty != null && orderQty > 0 && shippedQty >= orderQty)
        val isOverdue = exFactoryIso < asOfIso
        val wdLeft = if (isOverdue) {
            -ErpDate.workingDaysBetween(exFactoryIso, asOfIso, holidays)
        } else {
            ErpDate.workingDaysBetween(asOfIso, exFactoryIso, holidays)
        }

        if (completed) {
            return OrderExFactoryRisk(OrderDeliveryRiskCode.COMPLETED, false, "Completed", "Order completed", wdLeft, 0)
        }
        if (isOverdue) {
            val unallocTag = if (allocatedQty <= 0) " · Unallocated" else ""
            return OrderExFactoryRisk(
                OrderDeliveryRiskCode.OVERDUE,
                true,
                "Overdue",
                "Ex-factory $exFactoryIso passed (${kotlin.math.abs(wdLeft)} wd overdue)$unallocTag.",
                wdLeft,
                unalloc,
            )
        }
        if (!maxProjectedEndIso.isNullOrBlank() && maxProjectedEndIso > exFactoryIso) {
            return OrderExFactoryRisk(
                OrderDeliveryRiskCode.LATE_PLAN,
                true,
                "Late Risk",
                "Projected finish $maxProjectedEndIso exceeds ex-factory $exFactoryIso.",
                wdLeft,
                unalloc,
            )
        }
        if (allocatedQty <= 0 && wdLeft <= nearThresholdWorkingDays) {
            return OrderExFactoryRisk(
                OrderDeliveryRiskCode.UNALLOCATED_NEAR_EX_FACTORY,
                true,
                "Unallocated Risk",
                "Unallocated with only $wdLeft working day(s) left before ex-factory $exFactoryIso.",
                wdLeft,
                unalloc,
            )
        }
        if (allocatedQty > 0 && unalloc > 0 && wdLeft <= nearThresholdWorkingDays) {
            return OrderExFactoryRisk(
                OrderDeliveryRiskCode.PARTIAL_UNALLOCATED_NEAR_EX_FACTORY,
                true,
                "Partial Unalloc Risk",
                "$unalloc pcs still unallocated with $wdLeft working day(s) to ex-factory $exFactoryIso.",
                wdLeft,
                unalloc,
            )
        }
        if (allocatedQty <= 0) {
            return OrderExFactoryRisk(
                OrderDeliveryRiskCode.UNALLOCATED,
                false,
                "Unallocated",
                "Not yet allocated to a sewing line ($wdLeft wd left).",
                wdLeft,
                unalloc,
            )
        }
        return OrderExFactoryRisk(
            OrderDeliveryRiskCode.ON_SCHEDULE,
            false,
            if (producedQty > 0) "On Track" else "Scheduled",
            "Allocated within ex-factory $exFactoryIso ($wdLeft wd left).",
            wdLeft,
            unalloc,
        )
    }

    // -------------------------------------------------------------------------
    // Phase 5: Calendar-Based Factory Capacity & Planned Sewing Date Booking
    // -------------------------------------------------------------------------

    private val MONTH_SHORT_NAMES = arrayOf(
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    )

    fun monthKeyFromIso(iso: String): String = iso.trim().take(7)

    fun formatMonthLabel(monthKey: String): String {
        val parts = monthKey.split("-")
        val y = parts.getOrNull(0) ?: return monthKey
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return monthKey
        if (m !in 1..12) return monthKey
        return "${MONTH_SHORT_NAMES[m - 1]} $y"
    }

    fun nextMonthKey(monthKey: String, offsetMonths: Int): String {
        val parts = monthKey.split("-")
        val y = parts.getOrNull(0)?.toIntOrNull() ?: return monthKey
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return monthKey
        val total = y * 12 + (m - 1) + offsetMonths
        val ny = Math.floorDiv(total, 12)
        val nm = Math.floorMod(total, 12) + 1
        return String.format(java.util.Locale.US, "%04d-%02d", ny, nm)
    }

    data class MonthCalendarInfo(
        val monthKey: String,
        val label: String,
        val calendarDays: Int,
        val workingDays: Int,
        val fridays: Int,
        val holidays: Int,
    )

    fun monthCalendarSummary(monthKey: String, holidays: Set<String> = emptySet()): MonthCalendarInfo {
        val parts = monthKey.split("-")
        val y = parts.getOrNull(0)?.toIntOrNull() ?: return MonthCalendarInfo(monthKey, monthKey, 0, 0, 0, 0)
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return MonthCalendarInfo(monthKey, monthKey, 0, 0, 0, 0)
        if (m !in 1..12) return MonthCalendarInfo(monthKey, monthKey, 0, 0, 0, 0)

        val cal = java.util.Calendar.getInstance().apply {
            clear()
            set(y, m - 1, 1, 12, 0, 0)
        }
        val calendarDays = cal.getActualMaximum(java.util.Calendar.DAY_OF_MONTH)
        var workingDays = 0
        var fridays = 0
        var holidayCount = 0
        for (d in 1..calendarDays) {
            val iso = ErpDate.format(y, m, d)
            when {
                ErpDate.isFriday(iso) -> fridays++
                holidays.contains(iso) -> holidayCount++
                else -> workingDays++
            }
        }
        return MonthCalendarInfo(
            monthKey = monthKey,
            label = formatMonthLabel(monthKey),
            calendarDays = calendarDays,
            workingDays = workingDays,
            fridays = fridays,
            holidays = holidayCount,
        )
    }

    data class CapacityLineInput(
        val id: String,
        val code: String,
        val stdOperators: Int,
        val stdHelpers: Int,
        val active: Boolean,
    )

    data class CapacityPlanInput(
        val id: String,
        val lineId: String,
        val lineCode: String,
        val orderStyleId: String,
        val styleCode: String,
        val buyer: String,
        val startDateIso: String,
        val qty: Int,
        val smvMin: Double,
        val targetEffPct: Double,
        val shiftHours: Double,
        val learningCurve: List<Int>,
        val feedingTimeMin: Double = 0.0,
    )

    data class MonthOrderBooking(
        val planId: String,
        val orderStyleId: String,
        val styleCode: String,
        val buyer: String,
        val lineCode: String,
        val firstSewDate: String,
        val lastSewDate: String,
        val workingDaysInMonth: Int,
        val bookedPcs: Int,
        val bookedHours: Double,
    )

    data class MonthlyCapacityRow(
        val monthKey: String,
        val label: String,
        val workingDays: Int,
        val fridays: Int,
        val holidays: Int,
        val activeLines: Int,
        val totalManpower: Int,
        val shiftHours: Double,
        val grossMoHours: Double,
        val netCapacityHours: Double,
        val bookedHours: Double,
        val bookedPcs: Int,
        val openHours: Double,
        val overbookedHours: Double,
        val utilizationPct: Double,
        val status: CapacityStatus,
        val bookings: List<MonthOrderBooking>,
    )

    /**
     * Unified Phase 5 Factory Monthly Capacity & Planned Sewing Date Booking Engine:
     *  - Capacity per calendar month is derived strictly from actual active lines,
     *    direct manpower (operators + helpers), shift net hours, and the working calendar
     *    (excluding Fridays & configured holidays).
     *  - Each allocated plan is booked day-by-day into the exact calendar months of its
     *    planned sewing schedule (via calculateRampUp).
     *  - No fixed 3-group product capacity split.
     */
    fun computeMonthlyFactoryCapacity(
        lines: List<CapacityLineInput>,
        defaultShiftHours: Double,
        absenteeismPct: Double,
        efficiencyPct: Double,
        holidays: Set<String>,
        asOfIso: String,
        horizonMonths: Int,
        plans: List<CapacityPlanInput>,
    ): List<MonthlyCapacityRow> {
        val activeLines = lines.filter { it.active }
        val lineById = lines.associateBy { it.id }
        val totalManpower = activeLines.sumOf { directManpower(it.stdOperators, it.stdHelpers) }
        val shiftHours = if (defaultShiftHours > 0.0) defaultShiftHours else 10.0

        val bookingsByMonth = mutableMapOf<String, MutableList<MonthOrderBooking>>()

        for (plan in plans) {
            if (plan.qty <= 0 || plan.smvMin <= 0.0) continue
            val line = lineById[plan.lineId] ?: continue
            val mp = directManpower(line.stdOperators, line.stdHelpers)
            if (mp <= 0) continue

            val ramp = calculateRampUp(
                orderQty = plan.qty,
                manpower = mp,
                workingHours = if (plan.shiftHours > 0.0) plan.shiftHours else shiftHours,
                targetEffPct = plan.targetEffPct,
                smvMin = plan.smvMin,
                learningCurve = plan.learningCurve,
                startDateIso = plan.startDateIso,
                holidays = holidays,
                feedingTimeMin = plan.feedingTimeMin,
            )

            data class Agg(var first: String, var last: String, var days: Int, var pcs: Int, var hrs: Double)
            val perMonth = mutableMapOf<String, Agg>()
            var prevCum = 0
            for (day in ramp.schedule) {
                val dayPcs = (day.cumulativePcs - prevCum).coerceAtLeast(0)
                prevCum = day.cumulativePcs
                if (dayPcs <= 0) continue
                val mk = monthKeyFromIso(day.dateIso)
                val dayHrs = requiredMinutes(dayPcs, plan.smvMin) / 60.0
                val cur = perMonth[mk]
                if (cur == null) {
                    perMonth[mk] = Agg(day.dateIso, day.dateIso, 1, dayPcs, dayHrs)
                } else {
                    cur.last = day.dateIso
                    cur.days += 1
                    cur.pcs += dayPcs
                    cur.hrs += dayHrs
                }
            }

            perMonth.forEach { (mk, agg) ->
                val list = bookingsByMonth.getOrPut(mk) { mutableListOf() }
                list.add(
                    MonthOrderBooking(
                        planId = plan.id,
                        orderStyleId = plan.orderStyleId,
                        styleCode = plan.styleCode,
                        buyer = plan.buyer,
                        lineCode = plan.lineCode,
                        firstSewDate = agg.first,
                        lastSewDate = agg.last,
                        workingDaysInMonth = agg.days,
                        bookedPcs = agg.pcs,
                        bookedHours = agg.hrs,
                    ),
                )
            }
        }

        val startMonth = monthKeyFromIso(asOfIso)
        val monthKeySet = linkedSetOf<String>()
        val monthsCount = horizonMonths.coerceIn(1, 12)
        for (i in 0 until monthsCount) {
            monthKeySet.add(nextMonthKey(startMonth, i))
        }
        monthKeySet.addAll(bookingsByMonth.keys)

        return monthKeySet.sorted().map { mk ->
            val cal = monthCalendarSummary(mk, holidays)
            val grossMoHours = totalManpower * cal.workingDays * shiftHours
            val netCapHours = monthlyBudgetCapacityHours(grossMoHours, absenteeismPct, efficiencyPct)
            val bookings = (bookingsByMonth[mk] ?: emptyList()).sortedBy { it.firstSewDate }
            val bookedHours = bookings.sumOf { it.bookedHours }
            val bookedPcs = bookings.sumOf { it.bookedPcs }
            val openHours = (netCapHours - bookedHours).coerceAtLeast(0.0)
            val overbookedHours = (bookedHours - netCapHours).coerceAtLeast(0.0)
            val utilPct = capacityUtilizationPct(bookedHours, netCapHours)
            MonthlyCapacityRow(
                monthKey = mk,
                label = cal.label,
                workingDays = cal.workingDays,
                fridays = cal.fridays,
                holidays = cal.holidays,
                activeLines = activeLines.size,
                totalManpower = totalManpower,
                shiftHours = shiftHours,
                grossMoHours = grossMoHours,
                netCapacityHours = netCapHours,
                bookedHours = bookedHours,
                bookedPcs = bookedPcs,
                openHours = openHours,
                overbookedHours = overbookedHours,
                utilizationPct = utilPct,
                status = capacityStatus(utilPct),
                bookings = bookings,
            )
        }
    }

    enum class ForecastPaceSource {
        COMPLETED,
        BASELINE,
        SLIPPED_START,
        ACTUAL_PACE,
        PLANNED_REMAINING,
    }

    data class PlanLiveForecastResult(
        val forecastEndIso: String,
        val remainingQty: Int,
        val producedQty: Int,
        val slippageDays: Int,
        val isBehindPlan: Boolean,
        val isLateForecast: Boolean,
        val actualDailyAvg: Double?,
        val completedDaysCount: Int,
        val paceSource: ForecastPaceSource,
    )

    /**
     * Dynamic Gantt Re-Forecasting (Gap #3):
     * Compares the frozen baseline `projectedEndIso` against a live `forecastEndIso`
     * computed from remaining quantity, actual completed-day run rate (avoiding
     * partial-day hourly distortion), and working calendar (Fridays/holidays skipped).
     */
    fun computePlanLiveForecast(
        planQty: Int,
        producedQty: Int,
        baselineProjectedEndIso: String,
        startDateIso: String,
        asOfIso: String,
        exFactoryIso: String? = null,
        manpower: Int,
        workingHours: Double,
        targetEffPct: Double,
        smvMin: Double,
        learningCurve: List<Int> = DEFAULT_LEARNING_CURVE,
        feedingTimeMin: Double = 0.0,
        holidays: Set<String> = emptySet(),
        completedDaysQty: Int = 0,
        completedDaysCount: Int = 0,
        hasLogOnAsOfDate: Boolean = false,
        lastLogDateIso: String? = null,
    ): PlanLiveForecastResult {
        val curve = if (learningCurve.isNotEmpty()) learningCurve else DEFAULT_LEARNING_CURVE
        val remainingQty = (planQty - producedQty).coerceAtLeast(0)

        if (planQty > 0 && remainingQty <= 0) {
            val doneDate = lastLogDateIso ?: baselineProjectedEndIso
            val slip = ErpDate.daysDiff(baselineProjectedEndIso, doneDate)
            return PlanLiveForecastResult(
                forecastEndIso = doneDate,
                remainingQty = 0,
                producedQty = producedQty,
                slippageDays = slip,
                isBehindPlan = false,
                isLateForecast = false,
                actualDailyAvg = if (completedDaysCount > 0 && completedDaysQty > 0) {
                    completedDaysQty.toDouble() / completedDaysCount.toDouble()
                } else null,
                completedDaysCount = completedDaysCount,
                paceSource = ForecastPaceSource.COMPLETED,
            )
        }

        // Case 1: No output logged yet
        if (producedQty <= 0) {
            if (asOfIso <= startDateIso) {
                return PlanLiveForecastResult(
                    forecastEndIso = baselineProjectedEndIso,
                    remainingQty = remainingQty,
                    producedQty = 0,
                    slippageDays = 0,
                    isBehindPlan = false,
                    isLateForecast = exFactoryIso != null && baselineProjectedEndIso > exFactoryIso,
                    actualDailyAvg = null,
                    completedDaysCount = 0,
                    paceSource = ForecastPaceSource.BASELINE,
                )
            }
            val slippedRamp = calculateRampUp(
                orderQty = planQty,
                manpower = manpower,
                workingHours = workingHours,
                targetEffPct = targetEffPct,
                smvMin = smvMin,
                learningCurve = curve,
                startDateIso = asOfIso,
                holidays = holidays,
                feedingTimeMin = feedingTimeMin,
            )
            val fcEnd = if (slippedRamp.schedule.isNotEmpty()) slippedRamp.projectedEndDateIso else baselineProjectedEndIso
            val slip = ErpDate.daysDiff(baselineProjectedEndIso, fcEnd)
            return PlanLiveForecastResult(
                forecastEndIso = fcEnd,
                remainingQty = remainingQty,
                producedQty = 0,
                slippageDays = slip,
                isBehindPlan = fcEnd > baselineProjectedEndIso,
                isLateForecast = exFactoryIso != null && fcEnd > exFactoryIso,
                actualDailyAvg = null,
                completedDaysCount = 0,
                paceSource = ForecastPaceSource.SLIPPED_START,
            )
        }

        // Case 2: Running
        val forecastStart = if (hasLogOnAsOfDate) ErpDate.addDays(asOfIso, 1) else asOfIso
        val actualAvg = if (completedDaysCount > 0 && completedDaysQty > 0) {
            completedDaysQty.toDouble() / completedDaysCount.toDouble()
        } else null

        if (actualAvg != null && actualAvg > 0.0) {
            val wdNeeded = ceil(remainingQty.toDouble() / actualAvg - EPSILON).toInt().coerceAtLeast(1)
            val fcEnd = ErpDate.advanceWorkingDays(forecastStart, wdNeeded, holidays)
            val slip = ErpDate.daysDiff(baselineProjectedEndIso, fcEnd)
            return PlanLiveForecastResult(
                forecastEndIso = fcEnd,
                remainingQty = remainingQty,
                producedQty = producedQty,
                slippageDays = slip,
                isBehindPlan = fcEnd > baselineProjectedEndIso,
                isLateForecast = exFactoryIso != null && fcEnd > exFactoryIso,
                actualDailyAvg = actualAvg,
                completedDaysCount = completedDaysCount,
                paceSource = ForecastPaceSource.ACTUAL_PACE,
            )
        }

        // Only partial today output exists — use remaining planned ramp-up
        val elapsedWd = ErpDate.workingDaysBetween(startDateIso, asOfIso, holidays).coerceAtLeast(0)
        val remCurveStart = elapsedWd.coerceAtMost((curve.size - 1).coerceAtLeast(0))
        val remCurve = curve.drop(remCurveStart).ifEmpty { curve }
        val remRamp = calculateRampUp(
            orderQty = remainingQty,
            manpower = manpower,
            workingHours = workingHours,
            targetEffPct = targetEffPct,
            smvMin = smvMin,
            learningCurve = remCurve,
            startDateIso = forecastStart,
            holidays = holidays,
            feedingTimeMin = 0.0,
        )
        val fcEnd = if (remRamp.schedule.isNotEmpty()) remRamp.projectedEndDateIso else baselineProjectedEndIso
        val slip = ErpDate.daysDiff(baselineProjectedEndIso, fcEnd)
        return PlanLiveForecastResult(
            forecastEndIso = fcEnd,
            remainingQty = remainingQty,
            producedQty = producedQty,
            slippageDays = slip,
            isBehindPlan = fcEnd > baselineProjectedEndIso,
            isLateForecast = exFactoryIso != null && fcEnd > exFactoryIso,
            actualDailyAvg = null,
            completedDaysCount = completedDaysCount,
            paceSource = ForecastPaceSource.PLANNED_REMAINING,
        )
    }

    // -------------------------------------------------------------------------
    // Planning SOPs (Gap #6): Risk Analysis Gates & T&A Status Cycling
    // -------------------------------------------------------------------------

    val RISK_GATE_ORDER = listOf("PENDING", "OK", "WATCH", "RISK")
    val TA_STATUS_ORDER = listOf("PENDING", "IN_PROGRESS", "DONE", "DELAYED")

    fun nextGateStatus(current: String): String {
        val idx = RISK_GATE_ORDER.indexOf(current.trim().uppercase())
        return if (idx < 0) RISK_GATE_ORDER.first() else RISK_GATE_ORDER[(idx + 1) % RISK_GATE_ORDER.size]
    }

    fun nextTaStatus(current: String): String {
        val idx = TA_STATUS_ORDER.indexOf(current.trim().uppercase())
        return if (idx < 0) TA_STATUS_ORDER.first() else TA_STATUS_ORDER[(idx + 1) % TA_STATUS_ORDER.size]
    }

    fun countRiskGates(statuses: List<String>): Int =
        statuses.count { it.trim().equals("RISK", ignoreCase = true) }

    fun countWatchGates(statuses: List<String>): Int =
        statuses.count { it.trim().equals("WATCH", ignoreCase = true) }
}
