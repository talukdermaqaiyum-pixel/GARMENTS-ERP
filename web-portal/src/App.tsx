import React, { useState } from 'react';
import { Clock } from 'lucide-react';
import { Layout } from './components/Layout';
import { SignInPage } from './pages/SignInPage';
import { DashboardPage } from './pages/DashboardPage';
import { LineLoadingPage } from './pages/LineLoadingPage';
import { IeStandardsPage } from './pages/IeStandardsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { buildSeedDataset } from './data/seedData';
import type { ErpDataset, LineLoadingPlan, ObOperation, Profile, WebRoute } from './types/erp';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [route, setRoute] = useState<WebRoute>('dashboard');
  const [data, setData] = useState<ErpDataset>(() => buildSeedDataset());

  const appendAudit = (
    prev: ErpDataset,
    table_name: string,
    record_id: string,
    action: string,
    old_value: Record<string, unknown> | null,
    new_value: Record<string, unknown> | null,
  ) => [
    {
      id: `aud-${Date.now()}`,
      table_name,
      record_id,
      action,
      old_value,
      new_value,
      changed_by: profile?.full_name ?? 'system',
      occurred_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    },
    ...prev.auditLogs,
  ];

  const handleSignOut = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    setProfile(null);
    setRoute('dashboard');
  };

  if (!profile) {
    return <SignInPage onSignedIn={(p) => setProfile(p)} />;
  }

  if (!profile.active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#162238] p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl">
          <Clock className="mx-auto mb-3 h-10 w-10 text-amber-500" />
          <h2 className="text-lg font-bold text-slate-900">Account Pending Approval</h2>
          <p className="mt-2 text-xs text-slate-600">
            <strong>{profile.email}</strong> has no active role or data access until an Admin activates it in Supabase.
          </p>
          <button
            onClick={handleSignOut}
            className="mt-6 min-h-[42px] w-full rounded-lg bg-[#087F8C] text-xs font-bold text-white"
          >
            Back to Sign In
          </button>
        </div>
      </div>
    );
  }

  const handleAddPlan = async (plan: LineLoadingPlan) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('line_loading_plans').insert(plan);
      if (error) return alert(error.message);
    }
    setData((prev) => ({
      ...prev,
      plans: [...prev.plans, plan],
      auditLogs: appendAudit(prev, 'line_loading_plans', plan.id, 'INSERT', null, { ...plan }),
    }));
  };

  const handleDeletePlan = async (id: string) => {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('line_loading_plans').delete().eq('id', id);
    }
    setData((prev) => {
      const old = prev.plans.find((p) => p.id === id);
      return {
        ...prev,
        plans: prev.plans.filter((p) => p.id !== id),
        auditLogs: appendAudit(prev, 'line_loading_plans', id, 'DELETE', old ? { ...old } : null, null),
      };
    });
  };

  const handleAddOp = (standardId: string, op: Omit<ObOperation, 'id' | 'standard_id' | 'seq'>) => {
    setData((prev) => {
      const existing = prev.operations.filter((o) => o.standard_id === standardId);
      const nextOp: ObOperation = {
        ...op,
        id: `ob-${Date.now()}`,
        standard_id: standardId,
        seq: (existing.reduce((m, o) => Math.max(m, o.seq), 0)) + 1,
      };
      const allOps = [...prev.operations, nextOp];
      const newSum = allOps.filter((o) => o.standard_id === standardId).reduce((s, o) => s + o.smv, 0);
      const oldStd = prev.standards.find((s) => s.id === standardId);
      return {
        ...prev,
        operations: allOps,
        standards: prev.standards.map((s) =>
          s.id === standardId ? { ...s, smv: newSum, status: 'DRAFT', approved_by: null, approved_at: null } : s,
        ),
        auditLogs: appendAudit(prev, 'ie_style_standards', standardId, 'UPDATE_OB', { smv: oldStd?.smv }, { smv: newSum, status: 'DRAFT' }),
      };
    });
  };

  const handleDeleteOp = (standardId: string, opId: string) => {
    setData((prev) => {
      const allOps = prev.operations.filter((o) => o.id !== opId);
      const newSum = Math.max(0.5, allOps.filter((o) => o.standard_id === standardId).reduce((s, o) => s + o.smv, 0));
      return {
        ...prev,
        operations: allOps,
        standards: prev.standards.map((s) =>
          s.id === standardId ? { ...s, smv: newSum, status: 'DRAFT', approved_by: null, approved_at: null } : s,
        ),
        auditLogs: appendAudit(prev, 'ob_operations', opId, 'DELETE', { id: opId }, null),
      };
    });
  };

  const handleApproveStd = (standardId: string) => {
    setData((prev) => {
      const oldStd = prev.standards.find((s) => s.id === standardId);
      return {
        ...prev,
        standards: prev.standards.map((s) =>
          s.id === standardId
            ? { ...s, status: 'APPROVED', approved_by: profile.full_name, approved_at: new Date().toISOString() }
            : s,
        ),
        auditLogs: appendAudit(prev, 'ie_style_standards', standardId, 'APPROVE', { status: oldStd?.status }, { status: 'APPROVED', smv: oldStd?.smv }),
      };
    });
  };

  return (
    <Layout profile={profile} activeRoute={route} onNavigate={setRoute} onSignOut={handleSignOut}>
      {route === 'dashboard' && <DashboardPage data={data} />}
      {route === 'loading' && (
        <LineLoadingPage data={data} role={profile.role} onAddPlan={handleAddPlan} onDeletePlan={handleDeletePlan} />
      )}
      {route === 'ie' && (
        <IeStandardsPage
          data={data}
          role={profile.role}
          onAddOp={handleAddOp}
          onDeleteOp={handleDeleteOp}
          onApproveStd={handleApproveStd}
        />
      )}
      {route === 'reports' && <ReportsPage data={data} />}
      {route === 'audit' && <AuditLogPage data={data} role={profile.role} />}
    </Layout>
  );
}
