package com.example.domain

import java.util.Calendar
import java.util.Locale

/** API-24-safe ISO date utilities (YYYY-MM-DD) with Friday holiday support. */
object ErpDate {
    fun today(): String {
        val cal = Calendar.getInstance()
        return format(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))
    }

    fun format(year: Int, month: Int, day: Int): String =
        String.format(Locale.US, "%04d-%02d-%02d", year, month, day)

    fun toCalendar(iso: String): Calendar {
        val parts = iso.trim().split("-")
        val y = parts.getOrNull(0)?.toIntOrNull() ?: 2026
        val m = (parts.getOrNull(1)?.toIntOrNull() ?: 1) - 1
        val d = parts.getOrNull(2)?.toIntOrNull() ?: 1
        return Calendar.getInstance().apply {
            clear()
            set(y, m, d, 12, 0, 0)
        }
    }

    fun addDays(iso: String, days: Int): String {
        val cal = toCalendar(iso)
        cal.add(Calendar.DAY_OF_MONTH, days)
        return format(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))
    }

    fun dayOfWeek(iso: String): Int = toCalendar(iso).get(Calendar.DAY_OF_WEEK)

    fun isFriday(iso: String): Boolean = dayOfWeek(iso) == Calendar.FRIDAY

    fun shortLabel(iso: String): String {
        val cal = toCalendar(iso)
        val months = arrayOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
        val m = cal.get(Calendar.MONTH).coerceIn(0, 11)
        val d = cal.get(Calendar.DAY_OF_MONTH)
        return "${months[m]} $d"
    }

    fun weekdayShort(iso: String): String = when (dayOfWeek(iso)) {
        Calendar.SUNDAY -> "Sun"
        Calendar.MONDAY -> "Mon"
        Calendar.TUESDAY -> "Tue"
        Calendar.WEDNESDAY -> "Wed"
        Calendar.THURSDAY -> "Thu"
        Calendar.FRIDAY -> "Fri"
        Calendar.SATURDAY -> "Sat"
        else -> ""
    }

    /** Returns true if [iso] is a working day (not Friday and not in holiday set). */
    fun isWorkingDay(iso: String, holidays: Set<String>): Boolean =
        !isFriday(iso) && !holidays.contains(iso)

    /** Counts working days inclusive between [startIso] and [endIso]. */
    fun workingDaysBetween(startIso: String, endIso: String, holidays: Set<String>): Int {
        if (endIso < startIso) return 0
        var count = 0
        var cur = startIso
        var guard = 0
        while (cur <= endIso && guard < 1500) {
            if (isWorkingDay(cur, holidays)) count++
            cur = addDays(cur, 1)
            guard++
        }
        return count
    }

    /** Calculates calendar days offset (can be negative). */
    fun daysDiff(fromIso: String, toIso: String): Int {
        val a = toCalendar(fromIso).timeInMillis
        val b = toCalendar(toIso).timeInMillis
        return ((b - a) / 86_400_000L).toInt()
    }

    /** Adds N working days starting at [startIso], returning the final working day. */
    fun advanceWorkingDays(startIso: String, workingDays: Int, holidays: Set<String>): String {
        if (workingDays <= 0) return startIso
        var cur = startIso
        var counted = 0
        var guard = 0
        while (guard < 2000) {
            if (isWorkingDay(cur, holidays)) {
                counted++
                if (counted >= workingDays) return cur
            }
            cur = addDays(cur, 1)
            guard++
        }
        return cur
    }

    fun timestampNow(): String {
        val cal = Calendar.getInstance()
        return String.format(
            Locale.US,
            "%04d-%02d-%02d %02d:%02d:%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH),
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE),
            cal.get(Calendar.SECOND),
        )
    }

    fun timeShort(timestamp: String): String =
        if (timestamp.length >= 19) timestamp.substring(11, 19) else timestamp
}
