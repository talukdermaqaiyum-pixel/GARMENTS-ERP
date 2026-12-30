package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.HourglassTop
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.UserProfileEntity
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.PillTone
import com.example.ui.components.StatusPill
import com.example.ui.theme.CardSurface
import com.example.ui.theme.CyanAccent
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.InkSecondary
import com.example.ui.theme.NavyDeep
import com.example.ui.theme.NavySidebar
import com.example.ui.theme.OrangeAccent
import com.example.ui.theme.TealPrimary

/**
 * Sign-in screen:
 * NO role selector dropdown and NO seeded/demo account shortcuts.
 * Authentication and role resolution are strictly enforced by Supabase Auth + PostgreSQL RLS.
 */
@Composable
fun SignInScreen(
    errorMessage: String?,
    isSupabaseConfigured: Boolean,
    isSyncing: Boolean,
    onEmailSignIn: (email: String, password: String) -> Unit,
    onClearError: () -> Unit,
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var showForgotDialog by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.linearGradient(
                    colors = listOf(NavySidebar, NavyDeep, Color(0xFF075E68)),
                ),
            )
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .imePadding(),
        contentAlignment = Alignment.Center,
    ) {
        // Subtle ambient corner highlights
        Box(
            modifier = Modifier
                .size(220.dp)
                .align(Alignment.TopStart)
                .offset(x = (-70).dp, y = (-70).dp)
                .clip(CircleShape)
                .background(CyanAccent.copy(alpha = 0.12f)),
        )
        Box(
            modifier = Modifier
                .size(240.dp)
                .align(Alignment.BottomEnd)
                .offset(x = 80.dp, y = 80.dp)
                .clip(CircleShape)
                .background(TealPrimary.copy(alpha = 0.14f)),
        )

        Column(
            modifier = Modifier
                .widthIn(max = 460.dp)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Brand mark
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Brush.linearGradient(listOf(CyanAccent, TealPrimary))),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("M", color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
                }
                Column {
                    Text(
                        "GARMENTS MES",
                        color = Color.White,
                        style = MaterialTheme.typography.headlineSmall,
                        letterSpacing = 0.8.sp,
                    )
                    Text(
                        "PLANNING & IE MINI-ERP · v1.1",
                        color = Color(0xFF9AC0CD),
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
            }

            Spacer(Modifier.height(20.dp))

            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                color = CardSurface,
                shadowElevation = 8.dp,
            ) {
                Column(modifier = Modifier.padding(20.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "Sign in to workspace",
                            style = MaterialTheme.typography.headlineSmall,
                            color = InkPrimary,
                            modifier = Modifier.weight(1f),
                        )
                        StatusPill(
                            label = if (isSupabaseConfigured) "Supabase Live" else "Config Required",
                            tone = if (isSupabaseConfigured) PillTone.SUCCESS else PillTone.WARNING,
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(
                        if (isSupabaseConfigured) {
                            "Sign in with your Supabase factory email & password to sync live with the web portal."
                        } else {
                            "Configure SUPABASE_URL and SUPABASE_ANON_KEY to authenticate with your factory account."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = InkMuted,
                    )

                    Spacer(Modifier.height(16.dp))

                    if (!isSupabaseConfigured) {
                        ErpAlertBanner(
                            "Supabase not configured",
                            "Add SUPABASE_URL and SUPABASE_ANON_KEY in app secrets to enable sign-in.",
                            PillTone.WARNING,
                        )
                        Spacer(Modifier.height(12.dp))
                    }

                    if (!errorMessage.isNullOrBlank()) {
                        ErpAlertBanner("Sign-in error", errorMessage, PillTone.DANGER)
                        Spacer(Modifier.height(12.dp))
                    }

                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it; onClearError() },
                        label = { Text("Work email") },
                        leadingIcon = { Icon(Icons.Filled.Email, contentDescription = null) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        modifier = Modifier.fillMaxWidth().testTag("login_email_input"),
                        shape = RoundedCornerShape(10.dp),
                    )
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it; onClearError() },
                        label = { Text("Password") },
                        leadingIcon = { Icon(Icons.Filled.Lock, contentDescription = null) },
                        trailingIcon = {
                            IconButton(onClick = { showPassword = !showPassword }) {
                                Icon(
                                    if (showPassword) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                                    contentDescription = if (showPassword) "Hide password" else "Show password",
                                )
                            }
                        },
                        visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("login_password_input"),
                        shape = RoundedCornerShape(10.dp),
                    )

                    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                        TextButton(onClick = { showForgotDialog = true }) {
                            Text("Forgot password?", color = TealPrimary, style = MaterialTheme.typography.labelMedium)
                        }
                    }

                    Button(
                        onClick = { onEmailSignIn(email, password) },
                        enabled = !isSyncing && isSupabaseConfigured,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .testTag("login_button"),
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                    ) {
                        Text(if (isSyncing) "Connecting to Supabase..." else "Sign in", fontWeight = FontWeight.Bold)
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
            Text(
                "Role & line permissions strictly enforced by Supabase Auth and PostgreSQL RLS",
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFFA2BECB),
                textAlign = TextAlign.Center,
            )
        }
    }

    if (showForgotDialog) {
        AlertDialog(
            onDismissRequest = { showForgotDialog = false },
            title = { Text("Reset password") },
            text = {
                Text(
                    "Contact your factory Admin to reset your password in Supabase Authentication, or request a password reset email for your verified work address.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            },
            confirmButton = {
                TextButton(onClick = { showForgotDialog = false }) { Text("Close") }
            },
        )
    }
}

/** Pending approval screen per PRD A0 & TRD Section 1. */
@Composable
fun PendingApprovalScreen(
    profile: UserProfileEntity,
    onBackToSignIn: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(NavySidebar)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            modifier = Modifier.widthIn(max = 440.dp).fillMaxWidth(),
            shape = RoundedCornerShape(18.dp),
            color = CardSurface,
        ) {
            Column(
                modifier = Modifier.padding(26.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    modifier = Modifier
                        .size(64.dp)
                        .clip(RoundedCornerShape(18.dp))
                        .background(Color(0xFFFFF4E5)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.HourglassTop,
                        contentDescription = "Pending approval",
                        tint = OrangeAccent,
                        modifier = Modifier.size(34.dp),
                    )
                }
                Spacer(Modifier.height(16.dp))
                Text("Account Pending Approval", style = MaterialTheme.typography.headlineSmall, color = InkPrimary)
                Spacer(Modifier.height(8.dp))
                StatusPill("No role assigned yet", PillTone.WARNING)
                Spacer(Modifier.height(12.dp))
                Text(
                    "${profile.email} has been registered, but has zero access to factory data until an Admin activates the account and assigns a role and sewing line(s).",
                    style = MaterialTheme.typography.bodyMedium,
                    color = InkSecondary,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(20.dp))
                Button(
                    onClick = onBackToSignIn,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                    shape = RoundedCornerShape(10.dp),
                ) {
                    Icon(Icons.Filled.ArrowBack, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Back to Sign In")
                }
            }
        }
    }
}
