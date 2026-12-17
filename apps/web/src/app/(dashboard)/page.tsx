'use client';

import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AppContext';

function DashboardContentSkeleton() {
  return (
    <div className="space-y-6 pb-10">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-36 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800 p-4 animate-pulse"
          />
        ))}
      </div>
      <div className="h-64 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800 animate-pulse" />
    </div>
  );
}

const CeoDashboard = dynamic(() => import('@/features/dashboard/components/CeoDashboard'), {
  loading: () => <DashboardContentSkeleton />,
});
const ExecutiveDashboard = dynamic(
  () => import('@/features/dashboard/components/ExecutiveDashboard'),
  { loading: () => <DashboardContentSkeleton /> },
);
const SelfServiceDashboard = dynamic(
  () => import('@/features/dashboard/components/SelfServiceDashboard'),
  { loading: () => <DashboardContentSkeleton /> },
);

export default function HomeDashboardPage() {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (user?.role === 'ceo') {
      router.replace('/ceo-dashboard');
    }
  }, [user?.role, router]);

  if (!user) return null;
  if (user.role === 'ceo') return <CeoDashboard />;
  return user.role === 'hr' ? <ExecutiveDashboard /> : <SelfServiceDashboard />;
}
