package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.theme.BorderLine
import com.example.ui.theme.CardSurface
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.MonoFormulaStyle
import com.example.ui.theme.OrangeAccent
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerBorder
import com.example.ui.theme.StatusDangerText
import com.example.ui.theme.StatusInfo
import com.example.ui.theme.StatusInfoBg
import com.example.ui.theme.StatusInfoBorder
import com.example.ui.theme.StatusInfoText
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusSuccessBorder
import com.example.ui.theme.StatusSuccessText
import com.example.ui.theme.StatusWarning
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningBorder
import com.example.ui.theme.StatusWarningText
import com.example.ui.theme.SurfaceSubtle
import com.example.ui.theme.TealLight
import com.example.ui.theme.TealPrimary

enum class PillTone { SUCCESS, WARNING, DANGER, INFO, NEUTRAL }

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PageHeader(
    eyebrow: String,
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    actions: @Composable () -> Unit = {},
) {
    BoxWithConstraints(modifier = modifier.fillMaxWidth()) {
        val isCompactWidth = maxWidth < 460.dp
        Column(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = eyebrow.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = TealPrimary,
                letterSpacing = 1.1.sp,
            )
            Spacer(Modifier.height(3.dp))
            if (isCompactWidth) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.headlineMedium,
                    color = InkPrimary,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = InkMuted,
                )
                Spacer(Modifier.height(10.dp))
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    actions()
                }
            } else {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.headlineMedium,
                            color = InkPrimary,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            color = InkMuted,
                        )
                    }
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        actions()
                    }
                }
            }
        }
    }
}

@Composable
fun ErpPanel(
    title: String,
    subtitle: String? = null,
    modifier: Modifier = Modifier,
    headerAction: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = CardSurface,
        border = BorderStroke(1.dp, BorderLine),
        tonalElevation = 0.dp,
        shadowElevation = 2.dp,
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 13.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = if (headerAction != null) 8.dp else 0.dp)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleSmall,
                        color = InkPrimary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (!subtitle.isNullOrBlank()) {
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            color = InkMuted,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                if (headerAction != null) {
                    headerAction()
                }
            }
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(1.dp)
                    .background(BorderLine.copy(alpha = 0.7f)),
            )
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                content = content,
            )
        }
    }
}

@Composable
fun KpiCard(
    label: String,
    value: String,
    footnote: String,
    icon: ImageVector,
    accent: Color = TealPrimary,
    tint: Color = TealLight,
    badgeText: String? = null,
    badgeTone: PillTone = PillTone.NEUTRAL,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(16.dp),
        color = CardSurface,
        border = BorderStroke(1.dp, accent.copy(alpha = 0.16f)),
        shadowElevation = 2.dp,
    ) {
        BoxWithConstraints(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.linearGradient(
                        colors = listOf(
                            tint.copy(alpha = 0.55f),
                            tint.copy(alpha = 0.18f),
                            CardSurface,
                        ),
                    ),
                ),
        ) {
            val isTightCard = maxWidth < 175.dp
            // Subtle decorative corner glow matching Web Portal pastel KPI cards
            Box(
                modifier = Modifier
                    .size(68.dp)
                    .align(Alignment.TopEnd)
                    .offset(x = 18.dp, y = (-20).dp)
                    .clip(CircleShape)
                    .background(tint.copy(alpha = 0.75f)),
            )
            Column(modifier = Modifier.padding(if (isTightCard) 12.dp else 14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelMedium,
                        color = InkSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(6.dp))
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(tint),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = icon,
                            contentDescription = label,
                            tint = accent,
                            modifier = Modifier.size(17.dp),
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                Text(
                    text = value,
                    style = MaterialTheme.typography.headlineMedium.copy(
                        fontSize = if (isTightCard) 19.sp else 22.sp,
                        fontFeatureSettings = "tnum",
                        fontWeight = FontWeight.ExtraBold,
                    ),
                    color = InkPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(6.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (badgeText != null) {
                        StatusPill(label = badgeText, tone = badgeTone)
                    }
                    Text(
                        text = footnote,
                        style = MaterialTheme.typography.bodySmall,
                        color = InkMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

/** Always pairs dot/icon + label text per UI/UX Spec accessibility rule. */
@Composable
fun StatusPill(
    label: String,
    tone: PillTone = PillTone.NEUTRAL,
    modifier: Modifier = Modifier,
) {
    val (bg, fg, dot) = when (tone) {
        PillTone.SUCCESS -> Triple(StatusSuccessBg, StatusSuccessText, StatusSuccess)
        PillTone.WARNING -> Triple(StatusWarningBg, StatusWarningText, StatusWarning)
        PillTone.DANGER -> Triple(StatusDangerBg, StatusDangerText, StatusDanger)
        PillTone.INFO -> Triple(StatusInfoBg, StatusInfoText, StatusInfo)
        PillTone.NEUTRAL -> Triple(SurfaceSubtle, InkSecondary, InkMuted)
    }
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(20.dp))
            .background(bg)
            .padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(
            modifier = Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(dot),
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
            color = fg,
            maxLines = 1,
        )
    }
}

@Composable
fun ErpAlertBanner(
    title: String,
    message: String,
    tone: PillTone,
    modifier: Modifier = Modifier,
) {
    val (bg, border, iconColor, icon) = when (tone) {
        PillTone.DANGER -> Quad(StatusDangerBg, StatusDangerBorder, StatusDanger, Icons.Filled.ErrorOutline)
        PillTone.WARNING -> Quad(StatusWarningBg, StatusWarningBorder, StatusWarning, Icons.Filled.WarningAmber)
        PillTone.SUCCESS -> Quad(StatusSuccessBg, StatusSuccessBorder, StatusSuccess, Icons.Filled.CheckCircle)
        else -> Quad(StatusInfoBg, StatusInfoBorder, StatusInfo, Icons.Filled.Info)
    }
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(bg)
            .border(1.dp, border, RoundedCornerShape(10.dp))
            .padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(icon, contentDescription = title, tint = iconColor, modifier = Modifier.size(18.dp))
        Column {
            Text(title, style = MaterialTheme.typography.labelLarge, color = InkPrimary)
            Spacer(Modifier.height(2.dp))
            Text(message, style = MaterialTheme.typography.bodySmall, color = InkSecondary)
        }
    }
}

private data class Quad<A, B, C, D>(val a: A, val b: B, val c: C, val d: D)

@Composable
fun FormulaBox(formula: String, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(Color(0xFFF3F8F9))
            .border(1.dp, Color(0xFFD6E9EB), RoundedCornerShape(8.dp)),
    ) {
        Box(
            modifier = Modifier
                .width(4.dp)
                .heightIn(min = 38.dp)
                .background(OrangeAccent),
        )
        Text(
            text = formula,
            style = MonoFormulaStyle,
            color = Color(0xFF1F3F4F),
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
        )
    }
}

/** Ergonomic 48dp+ touch-target stepper for sewing floor operators & QC inspectors. */
@Composable
fun FloorStepper(
    label: String,
    value: Int,
    onValueChange: (Int) -> Unit,
    step: Int = 1,
    quickAdd: Int? = null,
    minValue: Int = 0,
    testTagPrefix: String = "stepper",
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = InkSecondary)
        Spacer(Modifier.height(6.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Surface(
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .clickable { onValueChange((value - step).coerceAtLeast(minValue)) }
                    .testTag("${testTagPrefix}_minus"),
                shape = RoundedCornerShape(10.dp),
                color = SurfaceSubtle,
                border = BorderStroke(1.dp, BorderLine),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Remove, contentDescription = "Decrease $label", tint = InkPrimary)
                }
            }
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(CardSurface)
                    .border(1.dp, BorderLine, RoundedCornerShape(10.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = FormatUtils.intComma(value),
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontFeatureSettings = "tnum",
                        fontWeight = FontWeight.Bold,
                        fontSize = 18.sp,
                    ),
                    color = InkPrimary,
                )
            }
            Surface(
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .clickable { onValueChange(value + step) }
                    .testTag("${testTagPrefix}_plus"),
                shape = RoundedCornerShape(10.dp),
                color = TealPrimary,
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Add, contentDescription = "Increase $label", tint = Color.White)
                }
            }
            if (quickAdd != null) {
                OutlinedButton(
                    onClick = { onValueChange(value + quickAdd) },
                    modifier = Modifier
                        .height(48.dp)
                        .testTag("${testTagPrefix}_plus_$quickAdd"),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, TealPrimary),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = TealPrimary),
                ) {
                    Text("+$quickAdd", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
fun PrimaryActionButton(
    text: String,
    icon: ImageVector? = null,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 48.dp),
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = TealPrimary, contentColor = Color.White),
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
        }
        Text(text, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun ErpEmptyState(
    icon: ImageVector,
    title: String,
    description: String,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 28.dp, horizontal = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            modifier = Modifier
                .size(52.dp)
                .clip(CircleShape)
                .background(TealLight),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = title, tint = TealPrimary, modifier = Modifier.size(26.dp))
        }
        Spacer(Modifier.height(10.dp))
        Text(title, style = MaterialTheme.typography.titleSmall, color = InkPrimary)
        Spacer(Modifier.height(4.dp))
        Text(description, style = MaterialTheme.typography.bodySmall, color = InkMuted)
    }
}

fun syncStatusTone(status: String): PillTone = when (status) {
    "SYNCED" -> PillTone.SUCCESS
    "PENDING" -> PillTone.WARNING
    "FAILED", "CONFLICT" -> PillTone.DANGER
    else -> PillTone.NEUTRAL
}

fun orderStatusTone(status: String): PillTone = when (status) {
    "Running", "Planned", "Completed", "APPROVED", "Active" -> PillTone.SUCCESS
    "In Planning", "Open" -> PillTone.INFO
    "DRAFT", "Configured", "Watch" -> PillTone.WARNING
    "At Risk", "Overbooked", "Delayed" -> PillTone.DANGER
    else -> PillTone.NEUTRAL
}
