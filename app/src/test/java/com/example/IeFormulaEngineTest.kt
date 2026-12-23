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
}
