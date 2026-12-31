package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountTree
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.Assessment
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Engineering
import androidx.compose.material.icons.filled.FactCheck
import androidx.compose.material.icons.filled.Factory
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.SyncProblem
import androidx.compose.material.icons.filled.Timeline
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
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
import com.example.domain.ErpModule
import com.example.domain.RbacPolicy
import com.example.domain.UserRole
import com.example.ui.ErpUiState
import com.example.ui.components.ErpAlertBanner
import com.example.ui.components.PillTone
import com.example.ui.components.StatusPill
import com.example.ui.theme.BorderLine
import com.example.ui.theme.CanvasBg
import com.example.ui.theme.CardSurface
import com.example.ui.theme.CyanAccent
import com.example.ui.theme.InkMuted
import com.example.ui.theme.InkPrimary
import com.example.ui.theme.NavyDeep
import com.example.ui.theme.NavySidebar
import com.example.ui.theme.StatusDanger
import com.example.ui.theme.StatusSuccess
import com.example.ui.theme.StatusWarning
import com.example.ui.theme.TealLight
import com.example.ui.theme.TealPrimary
import com.example.ui.theme.TopBarBg
import kotlinx.coroutines.launch

fun moduleIcon(module: ErpModule): ImageVector = when (module) {
    ErpModule.DASHBOARD -> Icons.Filled.Dashboard
    ErpModule.ORDERS -> Icons.Filled.ReceiptLong
    ErpModule.CAPACITY -> Icons.Filled.Tune
    ErpModule.LINE_LOADING -> Icons.Filled.Timeline
    ErpModule.PLANNING_SOPS -> Icons.Filled.FactCheck
    ErpModule.IE_STANDARDS -> Icons.Filled.Engineering
    ErpModule.FLOOR_ENTRY -> Icons.Filled.Factory
    ErpModule.WIP_PIPELINE -> Icons.Filled.AccountTree
    ErpModule.QUALITY -> Icons.Filled.CheckCircle
    ErpModule.SYNC_QUEUE -> Icons.Filled.Sync
    ErpModule.REPORTS -> Icons.Filled.Assessment
    ErpModule.MASTER_DATA -> Icons.Filled.Settings
    ErpModule.USERS_AUDIT -> Icons.Filled.AdminPanelSettings
}

/**
 * 3-tier Adaptive Shell (Compact / Medium / Expanded):
 * - Expanded (width >= 840dp): Permanent #0E1B2E sidebar + centered max-1280dp canvas.
 * - Medium (600dp..839dp — foldables, small tablets, landscape phones): Sleek NavigationRail + Drawer.
 * - Compact (width < 600dp — handheld phones): Modal drawer + sticky topbar + M3 bottom NavigationBar.
 */
@Composable
fun ErpAppShell(
    state: ErpUiState,
    onNavigate: (ErpModule) -> Unit,
    onToggleOffline: () -> Unit,
    onSyncNow: () -> Unit,
    onSignOut: () -> Unit,
    onClearToast: () -> Unit,
    content: @Composable (ErpModule, Boolean) -> Unit,
) {
    val snackbarHostState = remember { SnackbarHostState() }
    LaunchedEffect(state.toastMessage) {
        val msg = state.toastMessage
        if (msg != null) {
            snackbarHostState.showSnackbar(msg)
            onClearToast()
        }
    }

    val visibleModules = remember(state.currentRole) { RbacPolicy.visibleModules(state.currentRole) }

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val isExpanded = maxWidth >= 840.dp
        val isMedium = maxWidth >= 600.dp && maxWidth < 840.dp

        if (isExpanded) {
            Row(modifier = Modifier.fillMaxSize().background(CanvasBg)) {
                ErpSidebar(
                    state = state,
                    modules = visibleModules,
                    onSelect = onNavigate,
                    onSignOut = onSignOut,
                    modifier = Modifier.width(248.dp).fillMaxHeight(),
                )
                Scaffold(
                    modifier = Modifier.weight(1f),
                    containerColor = CanvasBg,
                    snackbarHost = { SnackbarHost(snackbarHostState) },
                    topBar = {
                        ErpTopBar(
                            state = state,
                            showMenuButton = false,
                            onMenuClick = {},
                            onToggleOffline = onToggleOffline,
                            onSyncNow = onSyncNow,
                            onSyncClick = { onNavigate(ErpModule.SYNC_QUEUE) },
                        )
                    },
                ) { padding ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(padding),
                        contentAlignment = Alignment.TopCenter,
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxHeight()
                                .widthIn(max = 1280.dp)
                                .fillMaxWidth(),
                        ) {
                            OfflineBannerIfNeeded(state)
                            content(state.activeModule, true)
                        }
                    }
                }
            }
        } else {
            val drawerState = rememberDrawerState(DrawerValue.Closed)
            val scope = rememberCoroutineScope()
            val quickTabs = remember(state.currentRole, visibleModules) {
                pickBottomTabs(state.currentRole, visibleModules)
            }
            ModalNavigationDrawer(
                drawerState = drawerState,
                drawerContent = {
                    ModalDrawerSheet(
                        drawerContainerColor = NavySidebar,
                        modifier = Modifier.width(280.dp),
                    ) {
                        ErpSidebar(
                            state = state,
                            modules = visibleModules,
                            onSelect = { module ->
                                onNavigate(module)
                                scope.launch { drawerState.close() }
                            },
                            onSignOut = {
                                scope.launch { drawerState.close() }
                                onSignOut()
                            },
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                },
            ) {
                if (isMedium) {
                    Row(modifier = Modifier.fillMaxSize().background(CanvasBg)) {
                        NavigationRail(
                            containerColor = NavySidebar,
                            contentColor = Color.White,
                            modifier = Modifier.fillMaxHeight(),
                            header = {
                                Spacer(Modifier.height(6.dp))
                                IconButton(
                                    onClick = { scope.launch { drawerState.open() } },
                                    modifier = Modifier.testTag("menu_button"),
                                ) {
                                    Icon(
                                        Icons.Filled.Menu,
                                        contentDescription = "Open all modules",
                                        tint = Color.White,
                                    )
                                }
                            },
                        ) {
                            Spacer(Modifier.height(6.dp))
                            quickTabs.forEach { module ->
                                val selected = state.activeModule == module
                                NavigationRailItem(
                                    selected = selected,
                                    onClick = { onNavigate(module) },
                                    icon = {
                                        if (module == ErpModule.SYNC_QUEUE && (state.pendingSyncCount + state.conflictCount) > 0) {
                                            BadgedBox(badge = {
                                                Badge(containerColor = if (state.conflictCount > 0) StatusDanger else StatusWarning) {
                                                    Text("${state.pendingSyncCount + state.conflictCount}")
                                                }
                                            }) {
                                                Icon(moduleIcon(module), contentDescription = module.title)
                                            }
                                        } else {
                                            Icon(moduleIcon(module), contentDescription = module.title)
                                        }
                                    },
                                    label = {
                                        Text(
                                            shortTabTitle(module),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            style = MaterialTheme.typography.labelSmall,
                                        )
                                    },
                                    colors = NavigationRailItemDefaults.colors(
                                        selectedIconColor = Color.White,
                                        selectedTextColor = Color.White,
                                        indicatorColor = TealPrimary,
                                        unselectedIconColor = Color(0xFFADC4CF),
                                        unselectedTextColor = Color(0xFFADC4CF),
                                    ),
                                    modifier = Modifier.testTag("tab_${module.name.lowercase()}"),
                                )
                            }
                        }

                        Scaffold(
                            modifier = Modifier.weight(1f),
                            containerColor = CanvasBg,
                            snackbarHost = { SnackbarHost(snackbarHostState) },
                            topBar = {
                                ErpTopBar(
                                    state = state,
                                    showMenuButton = false,
                                    onMenuClick = {},
                                    onToggleOffline = onToggleOffline,
                                    onSyncNow = onSyncNow,
                                    onSyncClick = { onNavigate(ErpModule.SYNC_QUEUE) },
                                )
                            },
                        ) { padding ->
                            Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(padding),
                            ) {
                                OfflineBannerIfNeeded(state)
                                content(state.activeModule, true)
                            }
                        }
                    }
                } else {
                    Scaffold(
                        containerColor = CanvasBg,
                        snackbarHost = { SnackbarHost(snackbarHostState) },
                        topBar = {
                            ErpTopBar(
                                state = state,
                                showMenuButton = true,
                                onMenuClick = { scope.launch { drawerState.open() } },
                                onToggleOffline = onToggleOffline,
                                onSyncNow = onSyncNow,
                                onSyncClick = { onNavigate(ErpModule.SYNC_QUEUE) },
                            )
                        },
                        bottomBar = {
                            NavigationBar(
                                containerColor = CardSurface,
                                tonalElevation = 3.dp,
                                windowInsets = WindowInsets.navigationBars,
                            ) {
                                quickTabs.forEach { module ->
                                    val selected = state.activeModule == module
                                    NavigationBarItem(
                                        selected = selected,
                                        onClick = { onNavigate(module) },
                                        icon = {
                                            if (module == ErpModule.SYNC_QUEUE && (state.pendingSyncCount + state.conflictCount) > 0) {
                                                BadgedBox(badge = {
                                                    Badge(containerColor = if (state.conflictCount > 0) StatusDanger else StatusWarning) {
                                                        Text("${state.pendingSyncCount + state.conflictCount}")
                                                    }
                                                }) {
                                                    Icon(moduleIcon(module), contentDescription = module.title)
                                                }
                                            } else {
                                                Icon(moduleIcon(module), contentDescription = module.title)
                                            }
                                        },
                                        label = {
                                            Text(
                                                shortTabTitle(module),
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                style = MaterialTheme.typography.labelSmall,
                                            )
                                        },
                                        colors = NavigationBarItemDefaults.colors(
                                            selectedIconColor = TealPrimary,
                                            selectedTextColor = TealPrimary,
                                            indicatorColor = TealLight,
                                            unselectedIconColor = InkMuted,
                                            unselectedTextColor = InkMuted,
                                        ),
                                        modifier = Modifier.testTag("tab_${module.name.lowercase()}"),
                                    )
                                }
                            }
                        },
                    ) { padding ->
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(padding),
                        ) {
                            OfflineBannerIfNeeded(state)
                            content(state.activeModule, false)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun OfflineBannerIfNeeded(state: ErpUiState) {
    if (!state.isOnline) {
        Box(modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)) {
            ErpAlertBanner(
                title = "Offline Mode Active",
                message = "New floor & QC entries save to Room SQLite with a unique client_sync_id until reconnected. Pending: ${state.pendingSyncCount}",
                tone = PillTone.WARNING,
            )
        }
    }
}

@Composable
private fun ErpTopBar(
    state: ErpUiState,
    showMenuButton: Boolean,
    onMenuClick: () -> Unit,
    onToggleOffline: () -> Unit,
    onSyncNow: () -> Unit,
    onSyncClick: () -> Unit,
) {
    Surface(
        color = TopBarBg,
        tonalElevation = 0.dp,
        shadowElevation = 1.dp,
        modifier = Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars),
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(58.dp)
                    .padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f),
                ) {
                    if (showMenuButton) {
                        IconButton(onClick = onMenuClick, modifier = Modifier.testTag("menu_button")) {
                            Icon(Icons.Filled.Menu, contentDescription = "Open navigation menu", tint = InkPrimary)
                        }
                    } else {
                        Spacer(Modifier.width(12.dp))
                    }
                    Column {
                        Text(
                            state.activeModule.title,
                            style = MaterialTheme.typography.titleMedium,
                            color = InkPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            "${if (state.isSupabaseConnected) "Supabase Live" else "Local"} · ${state.currentRole.label} · ${state.selectedDateIso}",
                            style = MaterialTheme.typography.bodySmall,
                            color = if (state.isSupabaseConnected) StatusSuccess else InkMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    val hasPendingOrConflict = state.pendingSyncCount > 0 || state.conflictCount > 0
                    val badgeCount = if (state.conflictCount > 0) state.conflictCount else state.pendingSyncCount
                    val badgeLabel = if (badgeCount > 99) "99+" else badgeCount.toString()

                    if (showMenuButton) {
                        // Compact phone layout: single badged sync IconButton to keep title/subtitle readable
                        if (hasPendingOrConflict) {
                            IconButton(
                                onClick = onSyncClick,
                                modifier = Modifier.testTag("topbar_sync_queue_btn"),
                            ) {
                                BadgedBox(
                                    badge = {
                                        Badge(
                                            containerColor = if (state.conflictCount > 0) StatusDanger else StatusWarning,
                                            contentColor = Color.White,
                                        ) {
                                            Text(badgeLabel)
                                        }
                                    },
                                ) {
                                    Icon(
                                        imageVector = if (state.conflictCount > 0) Icons.Filled.SyncProblem else Icons.Filled.Sync,
                                        contentDescription = if (state.conflictCount > 0) {
                                            "${state.conflictCount} sync conflicts — open sync queue"
                                        } else {
                                            "${state.pendingSyncCount} pending sync items — open sync queue"
                                        },
                                        tint = if (state.conflictCount > 0) StatusDanger else StatusWarning,
                                    )
                                }
                            }
                        } else if (state.isSupabaseConnected && state.isOnline) {
                            IconButton(
                                onClick = onSyncNow,
                                enabled = !state.isSyncing,
                                modifier = Modifier.testTag("topbar_sync_btn"),
                            ) {
                                Icon(
                                    Icons.Filled.Sync,
                                    contentDescription = "Sync with Supabase now",
                                    tint = TealPrimary,
                                )
                            }
                        }
                    } else if (state.isSupabaseConnected && state.isOnline) {
                        IconButton(
                            onClick = onSyncNow,
                            enabled = !state.isSyncing,
                            modifier = Modifier.testTag("topbar_sync_btn"),
                        ) {
                            Icon(
                                Icons.Filled.Sync,
                                contentDescription = "Sync with Supabase now",
                                tint = TealPrimary,
                            )
                        }
                    }
                    // Online/offline toggle button (48dp touch target)
                    IconButton(onClick = onToggleOffline, modifier = Modifier.testTag("network_toggle_btn")) {
                        Icon(
                            if (state.isOnline) Icons.Filled.CloudDone else Icons.Filled.CloudOff,
                            contentDescription = if (state.isOnline) "Online — tap to simulate offline" else "Offline — tap to go online",
                            tint = if (state.isOnline) StatusSuccess else StatusWarning,
                        )
                    }
                    // Wide sync status pill only on expanded/tablet screens
                    if (!showMenuButton && hasPendingOrConflict) {
                        val tone = if (state.conflictCount > 0) PillTone.DANGER else PillTone.WARNING
                        Box(
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .clickable(onClick = onSyncClick)
                                .padding(horizontal = 4.dp)
                                .testTag("topbar_sync_pill"),
                            contentAlignment = Alignment.Center,
                        ) {
                            StatusPill(
                                label = if (state.conflictCount > 0) "${state.conflictCount} Conflict" else "${state.pendingSyncCount} Pending",
                                tone = tone,
                            )
                        }
                    }
                    Spacer(Modifier.width(4.dp))
                }
            }
            HorizontalDivider(color = BorderLine)
        }
    }
}

@Composable
private fun ErpSidebar(
    state: ErpUiState,
    modules: List<ErpModule>,
    onSelect: (ErpModule) -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .background(Brush.verticalGradient(listOf(NavySidebar, NavyDeep)))
            .windowInsetsPadding(WindowInsets.statusBars)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(horizontal = 12.dp, vertical = 14.dp),
    ) {
        // Brand Header
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(38.dp)
                    .clip(RoundedCornerShape(11.dp))
                    .background(Brush.linearGradient(listOf(CyanAccent, TealPrimary))),
                contentAlignment = Alignment.Center,
            ) {
                Text("M", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 19.sp)
            }
            Column {
                Text("GARMENTS MES", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, letterSpacing = 0.4.sp)
                Text("PLANNING & IE ERP", color = Color(0xFF91AAB7), fontSize = 9.sp, letterSpacing = 0.9.sp)
            }
        }
        Spacer(Modifier.height(10.dp))
        HorizontalDivider(color = Color.White.copy(alpha = 0.10f))
        Spacer(Modifier.height(10.dp))

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Text(
                "WORKSPACE",
                color = Color(0xFF7B98A8),
                style = MaterialTheme.typography.labelSmall,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            )
            modules.filter { it != ErpModule.MASTER_DATA && it != ErpModule.USERS_AUDIT }.forEach { module ->
                SidebarItem(
                    module = module,
                    selected = state.activeModule == module,
                    badge = if (module == ErpModule.SYNC_QUEUE) state.pendingSyncCount + state.conflictCount else 0,
                    onClick = { onSelect(module) },
                )
            }

            val adminMods = modules.filter { it == ErpModule.MASTER_DATA || it == ErpModule.USERS_AUDIT }
            if (adminMods.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                Text(
                    "ADMINISTRATION",
                    color = Color(0xFF7B98A8),
                    style = MaterialTheme.typography.labelSmall,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                )
                adminMods.forEach { module ->
                    SidebarItem(
                        module = module,
                        selected = state.activeModule == module,
                        badge = 0,
                        onClick = { onSelect(module) },
                    )
                }
            }
        }

        HorizontalDivider(color = Color.White.copy(alpha = 0.10f))
        Spacer(Modifier.height(10.dp))

        val user = state.currentUser
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(TealPrimary.copy(alpha = 0.35f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        (user?.fullName ?: "U").take(2).uppercase(),
                        color = Color.White,
                        style = MaterialTheme.typography.labelMedium,
                    )
                }
                Spacer(Modifier.width(8.dp))
                Column {
                    Text(
                        user?.fullName ?: "Guest",
                        color = Color.White,
                        style = MaterialTheme.typography.labelLarge,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        state.currentRole.label,
                        color = Color(0xFF93B3C0),
                        style = MaterialTheme.typography.bodySmall,
                        maxLines = 1,
                    )
                }
            }
            IconButton(onClick = onSignOut, modifier = Modifier.testTag("sign_out_btn")) {
                Icon(Icons.Filled.Logout, contentDescription = "Sign out", tint = Color(0xFFC5D5DD))
            }
        }
    }
}

@Composable
private fun SidebarItem(
    module: ErpModule,
    selected: Boolean,
    badge: Int,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(48.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(
                if (selected) Brush.horizontalGradient(listOf(TealPrimary, Color(0xFF0E687A)))
                else Brush.horizontalGradient(listOf(Color.Transparent, Color.Transparent)),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp)
            .testTag("nav_${module.name.lowercase()}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
            Icon(
                moduleIcon(module),
                contentDescription = module.title,
                tint = if (selected) Color.White else Color(0xFFADC4CF),
                modifier = Modifier.size(19.dp),
            )
            Text(
                module.title,
                color = if (selected) Color.White else Color(0xFFC7D7DF),
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
            )
        }
        if (badge > 0) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(StatusWarning)
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text("$badge", color = Color.White, style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

private fun pickBottomTabs(role: UserRole, available: List<ErpModule>): List<ErpModule> = when (role) {
    UserRole.SUPERVISOR -> listOf(ErpModule.FLOOR_ENTRY, ErpModule.WIP_PIPELINE, ErpModule.SYNC_QUEUE, ErpModule.DASHBOARD)
    UserRole.QC -> listOf(ErpModule.QUALITY, ErpModule.SYNC_QUEUE, ErpModule.DASHBOARD, ErpModule.REPORTS)
    else -> listOf(ErpModule.DASHBOARD, ErpModule.ORDERS, ErpModule.WIP_PIPELINE, ErpModule.FLOOR_ENTRY, ErpModule.REPORTS)
}.filter { it in available }

private fun shortTabTitle(module: ErpModule): String = when (module) {
    ErpModule.DASHBOARD -> "Home"
    ErpModule.ORDERS -> "Orders"
    ErpModule.CAPACITY -> "Capacity"
    ErpModule.LINE_LOADING -> "Gantt"
    ErpModule.PLANNING_SOPS -> "SOPs"
    ErpModule.IE_STANDARDS -> "IE / SMV"
    ErpModule.FLOOR_ENTRY -> "Floor"
    ErpModule.WIP_PIPELINE -> "WIP"
    ErpModule.QUALITY -> "QC"
    ErpModule.SYNC_QUEUE -> "Sync"
    ErpModule.REPORTS -> "Reports"
    ErpModule.MASTER_DATA -> "Masters"
    ErpModule.USERS_AUDIT -> "Users"
}
