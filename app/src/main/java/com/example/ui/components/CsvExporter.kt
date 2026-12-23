package com.example.ui.components

import android.content.Context
import android.content.Intent

/** Shares generated CSV reports directly through Android's system share sheet (no storage permission needed). */
object CsvExporter {
    fun shareCsv(context: Context, title: String, rows: List<List<String>>) {
        val csv = rows.joinToString("\n") { row ->
            row.joinToString(",") { cell ->
                "\"${cell.replace("\"", "\"\"")}\""
            }
        }
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/csv"
            putExtra(Intent.EXTRA_SUBJECT, title)
            putExtra(Intent.EXTRA_TEXT, csv)
        }
        context.startActivity(Intent.createChooser(intent, "Export $title"))
    }
}
