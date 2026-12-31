package com.example

import com.example.domain.ErpDate
import com.example.domain.IeFormulaEngine
import com.example.domain.RbacPolicy
import com.example.domain.UserRole
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Unit tests covering ALL TRD v1.1 Section 4 test vectors and RBAC constraints.
 */
class IeFormulaEngineTest {

    @Test
    fun testVector1_basicTimeAndSmv() {
        val smv = IeFormulaEngine.smv(observed = 0.50, ratingPct = 90.0, allowancePct = 15.0)
        assertEquals(0.5175, smv, 1e-6)
    }

    @Test
    fun testVector2_netCapacityAndDailyTarget() {
        val m = IeFormulaEngine.directManpower(operators = 30, helpers = 5)
        assertEquals(35, m)
        val cap = IeFormulaEngine.netDailyCapacity(manpower = m, workingHours = 10.0, targetEffPct = 70.0)
        assertEquals(14_700.0, cap, 1e-6)
        val target = IeFormulaEngine.dailyTarget(
            manpower = m,
            workingHours = 10.0,
            targetEffPct = 70.0,
            learningCurvePct = 100.0,
            smvMin = 18.0,
        )
        assertEquals(816, target)
    }

    @Test
    fun testVector3_lineBalancingEfficiencyAndLoss() {
        val lbe = IeFormulaEngine.lineBalancingEfficiency(totalSmvMin = 18.0, manpower = 35, bctMin = 0.65)
        assertEquals(79.12, lbe, 0.01)
        val loss = IeFormulaEngine.balanceLossPct(lbe)
        assertEquals(20.88, loss, 0.01)
    }

    @Test
    fun testVector4_efficiencyNptAndProductivity() {
        val gross = IeFormulaEngine.grossAvailableMinutes(manpower = 35, workingHours = 10.0)
        val net = IeFormulaEngine.netAvailableMinutes(gross, nptManMinutes = 1_050.0)
        val earned = IeFormulaEngine.earnedMinutes(goodQty = 700, smvMin = 18.0)

        assertEquals(60.00, IeFormulaEngine.grossEfficiencyPct(earned, gross), 0.01)
        assertEquals(63.16, IeFormulaEngine.netEfficiencyPct(earned, net), 0.01)
        assertEquals(5.00, IeFormulaEngine.nptPct(1_050.0, gross), 0.01)
        assertEquals(2.00, IeFormulaEngine.labourProductivity(700, 35, 10.0), 0.01)
    }

    @Test
    fun testVector5_learningCurveRampUpAnd1e9Tolerance() {
        val ramp = IeFormulaEngine.calculateRampUp(
            orderQty = 10_000,
            manpower = 35,
            workingHours = 10.0,
            targetEffPct = 70.0,
            smvMin = 18.0,
            learningCurve = listOf(40, 60, 80, 100),
            startDateIso = "2026-12-19", // Saturday
            holidays = emptySet(),
        )
        assertEquals(326, ramp.schedule[0].plannedPcs)
        assertEquals(490, ramp.schedule[1].plannedPcs) // verifies 1e-9 epsilon prevents 489!
        assertEquals(653, ramp.schedule[2].plannedPcs)
        assertEquals(816, ramp.schedule[3].plannedPcs)
        assertEquals(14, ramp.workingDaysRequired)
    }

    @Test
    fun testVector6_capacityUtilizationOverbooked() {
        val util = IeFormulaEngine.capacityUtilizationPct(
            bookedRequiredMin = 180_000.0,
            availableNetCapacityMin = 12 * 14_700.0,
        )
        assertEquals(102.04, util, 0.01)
        assertEquals(IeFormulaEngine.CapacityStatus.OVERBOOKED, IeFormulaEngine.capacityStatus(util))
    }

    @Test
    fun testVector7_qualityKpis() {
        assertEquals(93.0, IeFormulaEngine.rftPct(passPcs = 372, checkedPcs = 400), 0.01)
        assertEquals(5.0, IeFormulaEngine.alterPct(alterPcs = 20, checkedPcs = 400), 0.01)
        assertEquals(2.0, IeFormulaEngine.rejectPct(rejectPcs = 8, checkedPcs = 400), 0.01)
        assertEquals(9.0, IeFormulaEngine.dhuPct(totalDefects = 36, checkedPcs = 400), 0.01)
    }

    @Test
    fun testKnitFabricWeightExcludesDia() {
        // 0.88 m2 * (220 / 1000) * 1000 * 1.06 = 205.216 kg
        val kg = IeFormulaEngine.knitFabricKg(bodyAreaM2 = 0.88, gsm = 220.0, qty = 1000, lossPct = 6.0)
        assertEquals(205.216, kg, 1e-3)
    }

    @Test
    fun testZeroDenominatorsReturnZero() {
        assertEquals(0, IeFormulaEngine.dailyTarget(35, 10.0, 70.0, 100.0, 0.0))
        assertEquals(0.0, IeFormulaEngine.dhuPct(10, 0), 1e-6)
        assertEquals(0.0, IeFormulaEngine.pitchTime(18.0, 0), 1e-6)
        assertEquals(0.0, IeFormulaEngine.netEfficiencyPct(1000.0, 0.0), 1e-6)
    }

    @Test
    fun testFridaySkippedAsDefaultHoliday() {
        assertTrue(ErpDate.isFriday("2026-12-25"))
        assertFalse(ErpDate.isWorkingDay("2026-12-25", emptySet()))
    }

    @Test
    fun testRbacEnforcesTrdMatrix() {
        assertTrue(RbacPolicy.canWriteOrders(UserRole.PLANNER))
        assertFalse(RbacPolicy.canWriteAndApproveIe(UserRole.PLANNER))
        assertTrue(RbacPolicy.canWriteAndApproveIe(UserRole.IE))
        assertFalse(RbacPolicy.canWriteProduction(UserRole.QC))
        assertTrue(RbacPolicy.canWriteQuality(UserRole.QC))
        assertTrue(RbacPolicy.canViewAudit(UserRole.ADMIN))
        assertFalse(RbacPolicy.canViewAudit(UserRole.PLANNER))
    }

    @Test
    fun testPlanningDepartmentStandards() {
        assertEquals(65.0, IeFormulaEngine.standardPeakPlanEffPct(12.0), 1e-6)
        assertEquals(55.0, IeFormulaEngine.standardPeakPlanEffPct(18.0), 1e-6)
        assertEquals(50.0, IeFormulaEngine.standardPeakPlanEffPct(24.0), 1e-6)

        assertEquals(listOf(60, 80, 100), IeFormulaEngine.newStylePlanningLadder(6.0))
        assertEquals(listOf(50, 80, 100), IeFormulaEngine.newStylePlanningLadder(9.0))
        assertEquals(listOf(50, 70, 80, 100), IeFormulaEngine.newStylePlanningLadder(18.0))
        assertEquals(listOf(40, 60, 80, 100), IeFormulaEngine.newStylePlanningLadder(25.0))

        assertEquals(listOf(80, 100), IeFormulaEngine.repeatStylePlanningLadder(6.0))
        assertEquals(listOf(70, 100), IeFormulaEngine.repeatStylePlanningLadder(9.0))
        assertEquals(listOf(70, 80, 100), IeFormulaEngine.repeatStylePlanningLadder(18.0))
        assertEquals(listOf(60, 80, 100), IeFormulaEngine.repeatStylePlanningLadder(25.0))

        assertEquals(360.0, IeFormulaEngine.lineFeedingTimeMinutes(18.0, false), 1e-6)
        assertEquals(432.0, IeFormulaEngine.lineFeedingTimeMinutes(18.0, true), 1e-6)

        // 75% WIP Rule: 800 balance > 75% of 1000 daily output -> shifts Thursday 2026-12-24 -> Saturday 2026-12-26 (skips Friday!)
        val shifted = IeFormulaEngine.resolveNewStyleFirstDay("2026-12-24", 800, 1000)
        assertEquals("2026-12-26", shifted)
        val unshifted = IeFormulaEngine.resolveNewStyleFirstDay("2026-12-24", 700, 1000)
        assertEquals("2026-12-24", unshifted)

        // Excel monthly capacity budget: 165,480 * (1 - 5%) * 50% = 78,603
        assertEquals(78_603.0, IeFormulaEngine.monthlyBudgetCapacityHours(165_480.0, 5.0, 50.0), 1e-6)
    }

    @Test
    fun testPhase2_unifiedTierPeakEffAndShiftMinuteDailyTarget() {
        // Peak plan efficiency strictly by tier: Basic 65%, Semi-Critical 55%, Critical 50%
        assertEquals(65.0, IeFormulaEngine.peakPlanEffByTier("BASIC", 22.0), 1e-6)
        assertEquals(55.0, IeFormulaEngine.peakPlanEffByTier("SEMI_CRITICAL", 12.0), 1e-6)
        assertEquals(50.0, IeFormulaEngine.peakPlanEffByTier("CRITICAL", 10.0), 1e-6)

        // ST-1047 (Semi-Critical, SMV 16.5m) must resolve to 55% everywhere
        val st1047Eff = IeFormulaEngine.peakPlanEffByTier("SEMI_CRITICAL", 16.5)
        assertEquals(55.0, st1047Eff, 1e-6)

        // Daily target = manpower * shift minutes * efficiency / SMV
        // 35 * 600 * 0.55 / 16.5 = 700.0 -> 700 pcs
        assertEquals(600.0, IeFormulaEngine.shiftMinutesFromHours(10.0), 1e-6)
        assertEquals(700, IeFormulaEngine.dailyTargetFromMinutes(35, 600.0, st1047Eff, 16.5))
        assertEquals(700, IeFormulaEngine.dailyTarget(35, 10.0, st1047Eff, 100.0, 16.5))
    }

    @Test
    fun testPhase3_workflowRules() {
        // Rule 1: SMV cannot be approved without operations; header SMV = sum of operations
        assertFalse(IeFormulaEngine.canApproveStandard(emptyList()))
        assertFalse(IeFormulaEngine.canApproveStandard(listOf(0.0)))
        val opSmvs = listOf(4.5, 4.5, 4.5, 3.0)
        assertTrue(IeFormulaEngine.canApproveStandard(opSmvs))
        assertEquals(16.5, IeFormulaEngine.sumOperationSmv(opSmvs), 1e-6)

        // Rule 3: Order cannot be Running without BOTH allocation AND output > 0
        assertFalse(IeFormulaEngine.canOrderBeRunning(plansCount = 0, totalGoodQty = 0))
        assertFalse(IeFormulaEngine.canOrderBeRunning(plansCount = 1, totalGoodQty = 0))
        assertFalse(IeFormulaEngine.canOrderBeRunning(plansCount = 0, totalGoodQty = 250))
        assertTrue(IeFormulaEngine.canOrderBeRunning(plansCount = 1, totalGoodQty = 250))

        // deriveOrderStatus reflects allocation + output + shipment-based Completed invariant
        assertEquals("Planned", IeFormulaEngine.deriveOrderStatus(10_000, 0, plansCount = 1, hasOperations = true, hasApprovedStandard = true))
        assertEquals("Running", IeFormulaEngine.deriveOrderStatus(10_000, 120, plansCount = 1, hasOperations = true, hasApprovedStandard = true))
        assertEquals("In Planning", IeFormulaEngine.deriveOrderStatus(10_000, 120, plansCount = 0, hasOperations = true, hasApprovedStandard = true))
        // Sewing done without shipment stays Running; Completed requires totalShippedQty >= orderQty
        assertEquals("Running", IeFormulaEngine.deriveOrderStatus(10_000, 10_000, plansCount = 1, hasOperations = true, hasApprovedStandard = true, totalShippedQty = 0))
        assertEquals("Completed", IeFormulaEngine.deriveOrderStatus(10_000, 10_000, plansCount = 1, hasOperations = true, hasApprovedStandard = true, totalShippedQty = 10_000))
    }

    @Test
    fun testPhase4_alertsIdleAndHourlyCumulativeVariance() {
        // 1. Idle lines have 0 target
        assertEquals(
            0,
            IeFormulaEngine.activeLineDailyTarget(
                hasAllocation = false,
                manpower = 35,
                shiftMinutes = 600.0,
                targetEffPct = 55.0,
                smvMin = 16.5,
            ),
        )
        assertEquals(
            700,
            IeFormulaEngine.activeLineDailyTarget(
                hasAllocation = true,
                manpower = 35,
                shiftMinutes = 600.0,
                targetEffPct = 55.0,
                smvMin = 16.5,
            ),
        )

        // 2. Hourly variance compares cumulative actual vs cumulative target up to that hour
        assertEquals(1, IeFormulaEngine.shiftHourIndex("08:00-09:00"))
        assertEquals(3, IeFormulaEngine.shiftHourIndex("10:00-11:00"))
        assertEquals(5, IeFormulaEngine.shiftHourIndex("13:00-14:00")) // lunch 12-13 skipped
        assertEquals(null, IeFormulaEngine.shiftHourIndex(IeFormulaEngine.FULL_DAY_SLOT))

        val hr3 = IeFormulaEngine.hourlyCumulativeVariance(
            cumActualUpToHour = 195,
            perHourTarget = 70,
            hourSlot = "10:00-11:00",
            dailyCap = 700,
        )
        assertEquals(3, hr3.hourNumber)
        assertEquals(210, hr3.cumTarget)
        assertEquals(-15, hr3.variance)
        assertEquals(92.857, hr3.achievementPct ?: 0.0, 0.01)

        val hr5 = IeFormulaEngine.hourlyCumulativeVariance(
            cumActualUpToHour = 365,
            perHourTarget = 70,
            hourSlot = "13:00-14:00",
            dailyCap = 700,
        )
        assertEquals(5, hr5.hourNumber)
        assertEquals(350, hr5.cumTarget)
        assertEquals(15, hr5.variance)

        // 3. Red alerts for unallocated or late-risk orders near ex-factory date
        val unallocNear = IeFormulaEngine.evaluateOrderExFactoryRisk(
            orderQty = 14_000,
            allocatedQty = 0,
            producedQty = 0,
            status = "In Planning",
            exFactoryIso = "2027-01-04",
            asOfIso = "2026-12-30",
        )
        assertTrue(unallocNear.isRedAlert)
        assertEquals(IeFormulaEngine.OrderDeliveryRiskCode.UNALLOCATED_NEAR_EX_FACTORY, unallocNear.code)

        val latePlan = IeFormulaEngine.evaluateOrderExFactoryRisk(
            orderQty = 10_000,
            allocatedQty = 10_000,
            producedQty = 0,
            status = "Planned",
            exFactoryIso = "2027-01-06",
            asOfIso = "2026-12-30",
            maxProjectedEndIso = "2027-01-12",
        )
        assertTrue(latePlan.isRedAlert)
        assertEquals(IeFormulaEngine.OrderDeliveryRiskCode.LATE_PLAN, latePlan.code)

        val overdue = IeFormulaEngine.evaluateOrderExFactoryRisk(
            orderQty = 8_500,
            allocatedQty = 0,
            producedQty = 0,
            status = "Open",
            exFactoryIso = "2026-12-20",
            asOfIso = "2026-12-30",
        )
        assertTrue(overdue.isRedAlert)
        assertEquals(IeFormulaEngine.OrderDeliveryRiskCode.OVERDUE, overdue.code)

        val unallocFar = IeFormulaEngine.evaluateOrderExFactoryRisk(
            orderQty = 9_000,
            allocatedQty = 0,
            producedQty = 0,
            status = "Open",
            exFactoryIso = "2027-02-20",
            asOfIso = "2026-12-30",
        )
        assertFalse(unallocFar.isRedAlert)
        assertEquals(IeFormulaEngine.OrderDeliveryRiskCode.UNALLOCATED, unallocFar.code)

        val scheduledNoOutput = IeFormulaEngine.evaluateOrderExFactoryRisk(
            orderQty = 9_000,
            allocatedQty = 9_000,
            producedQty = 0,
            status = "Planned",
            exFactoryIso = "2027-01-25",
            asOfIso = "2026-12-30",
            maxProjectedEndIso = "2027-01-20",
        )
        assertFalse(scheduledNoOutput.isRedAlert)
        assertEquals("Scheduled", scheduledNoOutput.label)
    }

    @Test
    fun testPhase5_calendarCapacityAndPlannedSewingMonthBooking() {
        // 1. Working calendar summary excludes Fridays and configured holidays
        val decNoHol = IeFormulaEngine.monthCalendarSummary("2026-12", emptySet())
        assertEquals(31, decNoHol.calendarDays)
        assertEquals(4, decNoHol.fridays)
        assertEquals(27, decNoHol.workingDays)

        val decWithHol = IeFormulaEngine.monthCalendarSummary("2026-12", setOf("2026-12-16"))
        assertEquals(1, decWithHol.holidays)
        assertEquals(26, decWithHol.workingDays)

        val jan2027 = IeFormulaEngine.monthCalendarSummary("2027-01", emptySet())
        assertEquals(5, jan2027.fridays)
        assertEquals(26, jan2027.workingDays)

        // 2. Unified factory capacity from actual active lines (no 3-group split) + cross-month booking by sewing dates
        val lines = listOf(
            IeFormulaEngine.CapacityLineInput("L1", "A", stdOperators = 30, stdHelpers = 5, active = true),
            IeFormulaEngine.CapacityLineInput("L2", "B", stdOperators = 34, stdHelpers = 6, active = true),
            IeFormulaEngine.CapacityLineInput("L3", "C", stdOperators = 25, stdHelpers = 5, active = false), // inactive excluded
        )
        val crossMonthPlan = IeFormulaEngine.CapacityPlanInput(
            id = "P1",
            lineId = "L1",
            lineCode = "A",
            orderStyleId = "O1",
            styleCode = "ST-1047",
            buyer = "H&M Studio",
            startDateIso = "2026-12-29", // Tue: 3 working days in Dec (29,30,31) -> 350+490+560 = 1,400 pcs
            qty = 5_000,
            smvMin = 16.5,
            targetEffPct = 55.0,
            shiftHours = 10.0,
            learningCurve = listOf(50, 70, 80, 100),
        )
        val rows = IeFormulaEngine.computeMonthlyFactoryCapacity(
            lines = lines,
            defaultShiftHours = 10.0,
            absenteeismPct = 5.0,
            efficiencyPct = 55.0,
            holidays = setOf("2026-12-16"),
            asOfIso = "2026-12-30",
            horizonMonths = 2,
            plans = listOf(crossMonthPlan),
        )
        assertEquals(2, rows.size)
        val decRow = rows[0]
        val janRow = rows[1]
        assertEquals("2026-12", decRow.monthKey)
        assertEquals("2027-01", janRow.monthKey)

        // Active lines = 2, total manpower = 75 M, 26 wd * 10h = 19,500 gross MO hrs -> 10,188.75 net hrs
        assertEquals(2, decRow.activeLines)
        assertEquals(75, decRow.totalManpower)
        assertEquals(19_500.0, decRow.grossMoHours, 1e-6)
        assertEquals(10_188.75, decRow.netCapacityHours, 1e-6)

        // Exact cross-month split by planned sewing dates: 1,400 pcs (385h) in Dec 2026, 3,600 pcs (990h) in Jan 2027
        assertEquals(1_400, decRow.bookedPcs)
        assertEquals(385.0, decRow.bookedHours, 1e-6)
        assertEquals(1, decRow.bookings.size)
        assertEquals("2026-12-29", decRow.bookings[0].firstSewDate)
        assertEquals("2026-12-31", decRow.bookings[0].lastSewDate)

        assertEquals(3_600, janRow.bookedPcs)
        assertEquals(990.0, janRow.bookedHours, 1e-6)
        assertEquals(1, janRow.bookings.size)
        assertEquals("2027-01-02", janRow.bookings[0].firstSewDate) // skips Fri 2027-01-01!
        assertEquals(5_000, decRow.bookedPcs + janRow.bookedPcs)
    }

    @Test
    fun testPhase6_logicalFlowHardGates() {
        // 1. Shipment-based Completed gate
        assertFalse(IeFormulaEngine.canOrderBeCompleted(10_000, 9_999))
        assertTrue(IeFormulaEngine.canOrderBeCompleted(10_000, 10_000))

        // 2. WIP sequential save validation
        val badInput = IeFormulaEngine.validateWipStageSave(
            stage = "INPUT", qty = 600,
            cutTotal = 500, inputTotal = 0, sewingTotal = 0, finishingTotal = 0, packingTotal = 0, shipmentTotal = 0,
        )
        assertFalse(badInput.valid)
        assertEquals(500, badInput.maxAllowedQty)

        val badFinish = IeFormulaEngine.validateWipStageSave(
            stage = "FINISHING", qty = 450,
            cutTotal = 500, inputTotal = 500, sewingTotal = 400, finishingTotal = 0, packingTotal = 0, shipmentTotal = 0,
        )
        assertFalse(badFinish.valid)
        assertEquals(400, badFinish.maxAllowedQty)

        val badPack = IeFormulaEngine.validateWipStageSave(
            stage = "PACKING", qty = 350,
            cutTotal = 500, inputTotal = 500, sewingTotal = 400, finishingTotal = 300, packingTotal = 0, shipmentTotal = 0,
        )
        assertFalse(badPack.valid)

        val badShip = IeFormulaEngine.validateWipStageSave(
            stage = "SHIPMENT", qty = 250,
            cutTotal = 500, inputTotal = 500, sewingTotal = 400, finishingTotal = 300, packingTotal = 200, shipmentTotal = 0,
        )
        assertFalse(badShip.valid)

        val validShip = IeFormulaEngine.validateWipStageSave(
            stage = "SHIPMENT", qty = 200,
            cutTotal = 500, inputTotal = 500, sewingTotal = 400, finishingTotal = 300, packingTotal = 200, shipmentTotal = 0,
        )
        assertTrue(validShip.valid)

        // 3. WIP sequential delete guard
        val badDelCut = IeFormulaEngine.validateWipStageDelete(
            cutAfter = 300, inputAfter = 400, sewingTotal = 400, finishingAfter = 300, packingAfter = 200, shipmentAfter = 100,
        )
        assertTrue(badDelCut != null)
        val okDelShip = IeFormulaEngine.validateWipStageDelete(
            cutAfter = 500, inputAfter = 400, sewingTotal = 400, finishingAfter = 300, packingAfter = 200, shipmentAfter = 0,
        )
        assertEquals(null, okDelShip)

        // 4. Ex-factory risk does not clear to COMPLETED from sewing output alone; requires shipment
        val sewnNotShipped = IeFormulaEngine.evaluateOrderExFactoryRisk(
            orderQty = 1_000,
            allocatedQty = 1_000,
            producedQty = 1_000,
            status = "Running",
            exFactoryIso = "2026-12-20",
            asOfIso = "2026-12-30",
            shippedQty = 0,
        )
        assertTrue(sewnNotShipped.isRedAlert)
        assertEquals(IeFormulaEngine.OrderDeliveryRiskCode.OVERDUE, sewnNotShipped.code)

        val shippedFull = IeFormulaEngine.evaluateOrderExFactoryRisk(
            orderQty = 1_000,
            allocatedQty = 1_000,
            producedQty = 1_000,
            status = "Running",
            exFactoryIso = "2026-12-20",
            asOfIso = "2026-12-30",
            shippedQty = 1_000,
        )
        assertFalse(shippedFull.isRedAlert)
        assertEquals(IeFormulaEngine.OrderDeliveryRiskCode.COMPLETED, shippedFull.code)
    }

    @Test
    fun testGap1_lineInputToSewingGate() {
        // 1. Sewing blocked when Line Input = 0
        val noInput = IeFormulaEngine.validateProductionLineInput(
            goodQty = 80,
            inputTotal = 0,
            otherSewingTotal = 0,
        )
        assertFalse(noInput.valid)
        assertEquals(0, noInput.availableLineWip)

        // 2. Sewing blocked when cumulative sewing exceeds Line Input
        val overInput = IeFormulaEngine.validateProductionLineInput(
            goodQty = 150,
            inputTotal = 500,
            otherSewingTotal = 400,
        )
        assertFalse(overInput.valid)
        assertEquals(100, overInput.availableLineWip)

        // 3. Sewing allowed up to available Line Input
        val validSew = IeFormulaEngine.validateProductionLineInput(
            goodQty = 100,
            inputTotal = 500,
            otherSewingTotal = 400,
        )
        assertTrue(validSew.valid)
        assertEquals(500, validSew.projectedSewingTotal)

        // 4. Updating sewing downward below logged Finishing is blocked
        val belowFinish = IeFormulaEngine.validateProductionLineInput(
            goodQty = 50,
            inputTotal = 500,
            otherSewingTotal = 200,
            finishingTotal = 300,
            isUpdate = true,
        )
        assertFalse(belowFinish.valid)

        // 5. Deleting Line Input below Sewing Output is blocked
        val delInputBlocked = IeFormulaEngine.validateWipStageDelete(
            cutAfter = 1000,
            inputAfter = 300,
            sewingTotal = 400,
            finishingAfter = 200,
            packingAfter = 100,
            shipmentAfter = 0,
            deletedStage = "INPUT",
        )
        assertTrue(delInputBlocked != null)

        val delInputOk = IeFormulaEngine.validateWipStageDelete(
            cutAfter = 1000,
            inputAfter = 450,
            sewingTotal = 400,
            finishingAfter = 200,
            packingAfter = 100,
            shipmentAfter = 0,
            deletedStage = "INPUT",
        )
        assertEquals(null, delInputOk)
    }

    @Test
    fun testGap2_feedingTimeDeductedFromDay1() {
        val curve = listOf(50, 70, 80, 100)
        // 1. Zero feeding leaves Day-1 unchanged: 35M * 600m * 0.55 * 0.50 / 18 = 320 pcs
        val noFeed = IeFormulaEngine.calculateRampUp(
            orderQty = 10_000,
            manpower = 35,
            workingHours = 10.0,
            targetEffPct = 55.0,
            smvMin = 18.0,
            learningCurve = curve,
            startDateIso = "2026-12-28",
            holidays = emptySet(),
            feedingTimeMin = 0.0,
        )
        assertEquals(320, noFeed.schedule[0].plannedPcs)
        assertEquals(600.0, noFeed.schedule[0].availableMin, 0.01)
        assertEquals(449, noFeed.schedule[1].plannedPcs)

        // 2. 360 min COT (SMV 18 * 20): Day 1 gets 240 min -> floor(35 * 240 * 0.55 * 0.50 / 18) = 128 pcs
        val withFeed = IeFormulaEngine.calculateRampUp(
            orderQty = 10_000,
            manpower = 35,
            workingHours = 10.0,
            targetEffPct = 55.0,
            smvMin = 18.0,
            learningCurve = curve,
            startDateIso = "2026-12-28",
            holidays = emptySet(),
            feedingTimeMin = 360.0,
        )
        assertEquals(360.0, withFeed.feedingTimeMinDeducted, 0.01)
        assertEquals(360.0, withFeed.schedule[0].feedingUsedMin, 0.01)
        assertEquals(240.0, withFeed.schedule[0].availableMin, 0.01)
        assertEquals(128, withFeed.schedule[0].plannedPcs)
        assertEquals(0.0, withFeed.schedule[1].feedingUsedMin, 0.01)
        assertEquals(600.0, withFeed.schedule[1].availableMin, 0.01)
        assertEquals(449, withFeed.schedule[1].plannedPcs)

        // 3. Spillover when feeding > shift length: 8h (480 min) shift with 528 min COT
        val spill = IeFormulaEngine.calculateRampUp(
            orderQty = 5_000,
            manpower = 40,
            workingHours = 8.0,
            targetEffPct = 50.0,
            smvMin = 22.0,
            learningCurve = listOf(40, 60, 80, 100),
            startDateIso = "2026-12-28",
            holidays = emptySet(),
            feedingTimeMin = 528.0,
        )
        assertEquals(528.0, spill.feedingTimeMinDeducted, 0.01)
        assertEquals(480.0, spill.schedule[0].feedingUsedMin, 0.01)
        assertEquals(0.0, spill.schedule[0].availableMin, 0.01)
        assertEquals(0, spill.schedule[0].plannedPcs)
        assertEquals(48.0, spill.schedule[1].feedingUsedMin, 0.01)
        assertEquals(432.0, spill.schedule[1].availableMin, 0.01)
        assertTrue(spill.schedule[1].plannedPcs > 0)
        assertEquals(0.0, spill.schedule[2].feedingUsedMin, 0.01)
        assertEquals(480.0, spill.schedule[2].availableMin, 0.01)
    }

    @Test
    fun testGap3_dynamicGanttReForecasting() {
        // 1. Completed days running slower than plan: 5,000 qty, 800 produced over 2 days (400/d)
        // Baseline 2027-01-05, today 2026-12-30 (no log today) -> 4200 / 400 = 11 wd skipping Fri Jan 1 & Jan 8 -> 2027-01-11 (+6d)
        val slow = IeFormulaEngine.computePlanLiveForecast(
            planQty = 5_000,
            producedQty = 800,
            baselineProjectedEndIso = "2027-01-05",
            startDateIso = "2026-12-28",
            asOfIso = "2026-12-30",
            exFactoryIso = "2027-01-08",
            manpower = 35,
            workingHours = 10.0,
            targetEffPct = 55.0,
            smvMin = 18.0,
            completedDaysQty = 800,
            completedDaysCount = 2,
            hasLogOnAsOfDate = false,
        )
        assertEquals(IeFormulaEngine.ForecastPaceSource.ACTUAL_PACE, slow.paceSource)
        assertEquals("2027-01-11", slow.forecastEndIso)
        assertEquals(6, slow.slippageDays)
        assertTrue(slow.isBehindPlan)
        assertTrue(slow.isLateForecast)

        // 2. Fast pace pulls forecast earlier than baseline (-3d)
        val fast = IeFormulaEngine.computePlanLiveForecast(
            planQty = 5_000,
            producedQty = 2_000,
            baselineProjectedEndIso = "2027-01-05",
            startDateIso = "2026-12-28",
            asOfIso = "2026-12-30",
            exFactoryIso = "2027-01-08",
            manpower = 35,
            workingHours = 10.0,
            targetEffPct = 55.0,
            smvMin = 18.0,
            completedDaysQty = 2_000,
            completedDaysCount = 2,
            hasLogOnAsOfDate = false,
        )
        assertEquals("2027-01-02", fast.forecastEndIso)
        assertEquals(-3, fast.slippageDays)
        assertFalse(fast.isBehindPlan)
        assertFalse(fast.isLateForecast)

        // 3. Partial today output only (completedDaysCount = 0) uses planned remaining rate, not partial-hour extrapolation
        val partial = IeFormulaEngine.computePlanLiveForecast(
            planQty = 5_000,
            producedQty = 120,
            baselineProjectedEndIso = "2027-01-05",
            startDateIso = "2026-12-30",
            asOfIso = "2026-12-30",
            exFactoryIso = "2027-01-15",
            manpower = 35,
            workingHours = 10.0,
            targetEffPct = 55.0,
            smvMin = 18.0,
            completedDaysQty = 0,
            completedDaysCount = 0,
            hasLogOnAsOfDate = true,
        )
        assertEquals(IeFormulaEngine.ForecastPaceSource.PLANNED_REMAINING, partial.paceSource)
        assertEquals(null, partial.actualDailyAvg)

        // 4. Delayed start (0 output after startDate) triggers SLIPPED_START
        val delayed = IeFormulaEngine.computePlanLiveForecast(
            planQty = 5_000,
            producedQty = 0,
            baselineProjectedEndIso = "2027-01-05",
            startDateIso = "2026-12-28",
            asOfIso = "2026-12-30",
            exFactoryIso = "2027-01-15",
            manpower = 35,
            workingHours = 10.0,
            targetEffPct = 55.0,
            smvMin = 18.0,
        )
        assertEquals(IeFormulaEngine.ForecastPaceSource.SLIPPED_START, delayed.paceSource)
        assertTrue(delayed.isBehindPlan)
    }

    @Test
    fun testGap4_actualHoursOtTracking() {
        // Null falls back to shift default for FULL_DAY / DAY-TOTAL, and 1.0h for hourly slots
        assertEquals(10.0, IeFormulaEngine.entryWorkingHours(IeFormulaEngine.FULL_DAY_SLOT, 10.0, null), 0.001)
        assertEquals(8.0, IeFormulaEngine.entryWorkingHours("DAY-TOTAL", 8.0, null), 0.001)
        assertEquals(1.0, IeFormulaEngine.entryWorkingHours("08:00-09:00", 10.0, null), 0.001)

        // Explicit actualHours overrides shift default (12h OT, 8h short day, 11.5h OT)
        assertEquals(12.0, IeFormulaEngine.entryWorkingHours(IeFormulaEngine.FULL_DAY_SLOT, 10.0, 12.0), 0.001)
        assertEquals(8.0, IeFormulaEngine.entryWorkingHours(IeFormulaEngine.FULL_DAY_SLOT, 10.0, 8.0), 0.001)
        assertEquals(11.5, IeFormulaEngine.entryWorkingHours(IeFormulaEngine.FULL_DAY_SLOT, 10.0, 11.5), 0.001)

        // Invalid values safely fall back
        assertEquals(10.0, IeFormulaEngine.entryWorkingHours(IeFormulaEngine.FULL_DAY_SLOT, 10.0, 0.0), 0.001)
        assertEquals(1.0, IeFormulaEngine.entryWorkingHours("08:00-09:00", 10.0, -3.0), 0.001)

        // Efficiency impact: 600 pcs @ SMV 18, 35M — 10h default (~51.4%) vs 12h OT (~42.9%)
        val earned = IeFormulaEngine.earnedMinutes(600, 18.0)
        val gross10 = IeFormulaEngine.grossAvailableMinutes(35, IeFormulaEngine.entryWorkingHours(IeFormulaEngine.FULL_DAY_SLOT, 10.0, null))
        val gross12 = IeFormulaEngine.grossAvailableMinutes(35, IeFormulaEngine.entryWorkingHours(IeFormulaEngine.FULL_DAY_SLOT, 10.0, 12.0))
        val eff10 = IeFormulaEngine.grossEfficiencyPct(earned, gross10)
        val eff12 = IeFormulaEngine.grossEfficiencyPct(earned, gross12)
        assertTrue(eff10 > 51.0 && eff10 < 52.0)
        assertTrue(eff12 > 42.0 && eff12 < 43.0)
        assertTrue(eff12 < eff10)
    }

    @Test
    fun testGap5_cutToShipExcessAndRejectImpact() {
        // 1. Exact 105% boundary is NOT excess cut
        val exact105 = IeFormulaEngine.computeWipBalances(
            orderQty = 1_000, cutQty = 1_050, inputQty = 1_050, sewQty = 1_030,
            finishQty = 1_010, packQty = 1_000, shipQty = 1_000, rejectQty = 20,
        )
        assertFalse(exact105.isExcessCut)
        assertFalse(exact105.effectiveShortfallRisk)
        assertEquals(1_030, exact105.netSellableAfterReject)
        assertEquals(95.24, exact105.cutToShipPct, 0.01)

        // 2. Excess cut >105% warning
        val excess = IeFormulaEngine.computeWipBalances(
            orderQty = 1_000, cutQty = 1_080, inputQty = 1_060, sewQty = 1_020,
            finishQty = 1_000, packQty = 995, shipQty = 990, rejectQty = 10,
        )
        assertTrue(excess.isExcessCut)
        assertEquals(80, excess.excessCutQty)
        assertEquals(90, excess.cutToShipLossQty)

        // 3. Reject shortfall risk: PO 1,000, Cut 1,030, Reject 45 -> net 985 < 1,000 (-15 pcs)
        val shortfall = IeFormulaEngine.computeWipBalances(
            orderQty = 1_000, cutQty = 1_030, inputQty = 1_030, sewQty = 985,
            finishQty = 985, packQty = 985, shipQty = 985, rejectQty = 45,
        )
        assertFalse(shortfall.isExcessCut)
        assertTrue(shortfall.effectiveShortfallRisk)
        assertEquals(15, shortfall.shortfallRiskQty)
        assertEquals(985, shortfall.netSellableAfterReject)
        assertEquals(95.63, shortfall.cutToShipPct, 0.01)
        assertEquals(4.37, shortfall.rejectPctOfCut, 0.01)

        // 4. Partial daily cutting (2,000 / 10,000) must NOT trigger false shortfall risk
        val partial = IeFormulaEngine.computeWipBalances(
            orderQty = 10_000, cutQty = 2_000, inputQty = 1_500, sewQty = 0,
            finishQty = 0, packQty = 0, shipQty = 0, rejectQty = 0,
        )
        assertFalse(partial.effectiveShortfallRisk)
        assertEquals(0, partial.shortfallRiskQty)

        val partialWithRej = IeFormulaEngine.computeWipBalances(
            orderQty = 10_000, cutQty = 2_000, inputQty = 1_500, sewQty = 0,
            finishQty = 0, packQty = 0, shipQty = 0, rejectQty = 25,
        )
        assertFalse(partialWithRej.effectiveShortfallRisk)
        assertEquals(0, partialWithRej.shortfallRiskQty)
    }

    @Test
    fun testGap6_planningSopStatusCyclingAndRiskCount() {
        // 1. Risk gate cycle matches Web PlanningSopsPage.tsx: PENDING -> OK -> WATCH -> RISK -> PENDING
        assertEquals("OK", IeFormulaEngine.nextGateStatus("PENDING"))
        assertEquals("WATCH", IeFormulaEngine.nextGateStatus("OK"))
        assertEquals("RISK", IeFormulaEngine.nextGateStatus("WATCH"))
        assertEquals("PENDING", IeFormulaEngine.nextGateStatus("RISK"))
        assertEquals("PENDING", IeFormulaEngine.nextGateStatus("UNKNOWN"))

        // 2. T&A status cycle: PENDING -> IN_PROGRESS -> DONE -> DELAYED -> PENDING
        assertEquals("IN_PROGRESS", IeFormulaEngine.nextTaStatus("PENDING"))
        assertEquals("DONE", IeFormulaEngine.nextTaStatus("IN_PROGRESS"))
        assertEquals("DELAYED", IeFormulaEngine.nextTaStatus("DONE"))
        assertEquals("PENDING", IeFormulaEngine.nextTaStatus("DELAYED"))

        // 3. Risk & Watch gate counts
        val sampleGates = listOf("OK", "OK", "WATCH", "RISK", "PENDING", "RISK", "WATCH")
        assertEquals(2, IeFormulaEngine.countRiskGates(sampleGates))
        assertEquals(2, IeFormulaEngine.countWatchGates(sampleGates))
    }

    @Test
    fun testSection2_finishingCapDeductsQcRejects() {
        // Sewing 1000, QC Reject 50 -> Net available for Finishing is 950
        val blocked = IeFormulaEngine.validateWipStageSave(
            stage = "FINISHING",
            qty = 60,
            cutTotal = 1200,
            inputTotal = 1000,
            sewingTotal = 1000,
            finishingTotal = 900,
            packingTotal = 500,
            shipmentTotal = 0,
            qcRejectQty = 50,
            prevFinishingTotal = 900,
        )
        assertFalse(blocked.valid)
        assertEquals(50, blocked.maxAllowedQty)
        assertTrue(blocked.error!!.contains("950"))

        val allowed = IeFormulaEngine.validateWipStageSave(
            stage = "FINISHING",
            qty = 50,
            cutTotal = 1200,
            inputTotal = 1000,
            sewingTotal = 1000,
            finishingTotal = 900,
            packingTotal = 500,
            shipmentTotal = 0,
            qcRejectQty = 50,
            prevFinishingTotal = 900,
        )
        assertTrue(allowed.valid)

        // Legacy deadlock-free: unrelated stage (Packing) still allowed even if Finishing was already > net sewing
        val legacyUnrelated = IeFormulaEngine.validateWipStageSave(
            stage = "PACKING",
            qty = 100,
            cutTotal = 1200,
            inputTotal = 1000,
            sewingTotal = 1000,
            finishingTotal = 980,
            packingTotal = 500,
            shipmentTotal = 0,
            qcRejectQty = 50,
            prevFinishingTotal = 980,
        )
        assertTrue(legacyUnrelated.valid)
    }
}




