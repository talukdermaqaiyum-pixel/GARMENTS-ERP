package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.domain.ErpModule
import com.example.domain.RbacPolicy
import com.example.ui.AuthState
import com.example.ui.ErpUiState
import com.example.ui.ErpViewModel
import com.example.ui.screens.CapacityScreen
import com.example.ui.screens.DashboardScreen
import com.example.ui.screens.ErpAppShell
import com.example.ui.screens.FloorEntryScreen
import com.example.ui.screens.IeStandardsScreen
import com.example.ui.screens.LineLoadingScreen
import com.example.ui.screens.MasterDataScreen
import com.example.ui.screens.OrdersScreen
import com.example.ui.screens.PendingApprovalScreen
import com.example.ui.screens.PlanningSopsScreen
import com.example.ui.screens.QualityScreen
import com.example.ui.screens.ReportsScreen
import com.example.ui.screens.SignInScreen
import com.example.ui.screens.SyncQueueScreen
import com.example.ui.screens.UsersAuditScreen
import com.example.ui.screens.WipPipelineScreen
import com.example.ui.theme.GarmentsMesTheme
import com.example.ui.theme.TealPrimary

class MainActivity : ComponentActivity() {
    private val viewModel: ErpViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            GarmentsMesTheme {
                val state by viewModel.uiState.collectAsStateWithLifecycle()
                val authError by viewModel.authError.collectAsStateWithLifecycle()

                GarmentsMesRoot(
                    state = state,
                    authError = authError,
                    viewModel = viewModel,
                )
            }
        }
    }
}

@Composable
private fun GarmentsMesRoot(
    state: ErpUiState,
    authError: String?,
    viewModel: ErpViewModel,
) {
    when (val auth = state.auth) {
        AuthState.Loading -> {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = TealPrimary)
            }
        }
        AuthState.SignedOut -> {
            SignInScreen(
                errorMessage = authError,
                isSupabaseConfigured = state.isSupabaseConfigured,
                isSyncing = state.isSyncing,
                onEmailSignIn = viewModel::signInWithEmail,
                onClearError = viewModel::clearAuthError,
            )
        }
        is AuthState.PendingApproval -> {
            BackHandler { viewModel.backToSignIn() }
            PendingApprovalScreen(
                profile = auth.profile,
                onBackToSignIn = viewModel::backToSignIn,
            )
        }
        is AuthState.Authenticated -> {
            val defaultHome = RbacPolicy.defaultStartModule(auth.role)
            if (state.activeModule != defaultHome) {
                BackHandler { viewModel.navigateTo(defaultHome) }
            }
            ErpAppShell(
                state = state,
                onNavigate = viewModel::navigateTo,
                onToggleOffline = viewModel::toggleNetworkSimulation,
                onSyncNow = viewModel::syncNow,
                onSignOut = viewModel::signOut,
                onClearToast = viewModel::clearToast,
            ) { module, isExpanded ->
                when (module) {
                    ErpModule.DASHBOARD -> DashboardScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onFloorChange = viewModel::setFloorFilter,
                        onNavigate = viewModel::navigateTo,
                    )
                    ErpModule.ORDERS -> OrdersScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onCreateOrder = viewModel::createOrder,
                        onDeleteOrder = viewModel::deleteOrder,
                    )
                    ErpModule.CAPACITY -> CapacityScreen(
                        state = state,
                        isExpanded = isExpanded,
                    )
                    ErpModule.LINE_LOADING -> LineLoadingScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onAllocate = viewModel::saveLinePlan,
                        onDeletePlan = viewModel::deletePlan,
                    )
                    ErpModule.PLANNING_SOPS -> PlanningSopsScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onAddTa = viewModel::addTaMilestone,
                        onCycleTaStatus = viewModel::cycleTaStatus,
                        onDeleteTa = viewModel::deleteTaMilestone,
                        onCycleRiskGate = viewModel::cycleRiskGate,
                    )
                    ErpModule.IE_STANDARDS -> IeStandardsScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onAddOperation = viewModel::addObOperation,
                        onDeleteOperation = viewModel::deleteObOperation,
                        onUpdateParams = viewModel::updateStandardParams,
                        onApprove = viewModel::approveStandard,
                    )
                    ErpModule.FLOOR_ENTRY -> FloorEntryScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onDateChange = viewModel::setDateFilter,
                        onSaveEntry = viewModel::saveHourlyEntry,
                        onDeleteEntry = viewModel::deleteHourlyEntry,
                    )
                    ErpModule.WIP_PIPELINE -> WipPipelineScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onSaveWip = viewModel::saveWipLog,
                        onDeleteWip = viewModel::deleteWipLog,
                    )
                    ErpModule.QUALITY -> QualityScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onSaveQc = viewModel::saveQcEntry,
                    )
                    ErpModule.SYNC_QUEUE -> SyncQueueScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onSyncNow = viewModel::syncNow,
                        onPullCloud = viewModel::pullFromCloud,
                        onSimulateConflict = viewModel::triggerTestConflict,
                        onResolveConflict = viewModel::resolveConflict,
                    )
                    ErpModule.REPORTS -> ReportsScreen(
                        state = state,
                        isExpanded = isExpanded,
                    )
                    ErpModule.MASTER_DATA -> MasterDataScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onAddLine = viewModel::addLine,
                        onDeleteLine = viewModel::deleteLine,
                        onAddShift = viewModel::addShift,
                        onAddHoliday = viewModel::addHoliday,
                        onDeleteHoliday = viewModel::deleteHoliday,
                        onAddDefect = viewModel::addDefectType,
                        onToggleDefect = viewModel::toggleDefectType,
                        onAddNptReason = viewModel::addNptReason,
                        onToggleNptReason = viewModel::toggleNptReason,
                    )
                    ErpModule.USERS_AUDIT -> UsersAuditScreen(
                        state = state,
                        isExpanded = isExpanded,
                        onUpdateUser = viewModel::updateUserProfile,
                    )
                }
            }
        }
    }
}
