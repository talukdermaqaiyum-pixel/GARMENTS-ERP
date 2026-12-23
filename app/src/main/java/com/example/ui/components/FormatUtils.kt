package com.example.ui.components

import java.util.Locale

object FormatUtils {
    fun intComma(value: Int): String = String.format(Locale.US, "%,d", value)
    fun doubleComma(value: Double, decimals: Int = 0): String =
        String.format(Locale.US, "%,.${decimals}f", value)

    fun pct(value: Double, decimals: Int = 1): String =
        String.format(Locale.US, "%.${decimals}f%%", value)

    fun num(value: Double, decimals: Int = 2): String =
        String.format(Locale.US, "%.${decimals}f", value)
}
