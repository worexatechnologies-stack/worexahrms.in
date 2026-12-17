'use client';

import React, { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AppContext';
import Layout from '@/layouts/AppLayout';

const WelcomeTour = dynamic(() => import('@/features/auth/components/WelcomeTour'), {
  ssr: false,
});

function PortalShellSkeleton() {
  return (
    <div className="min-h-screen flex bg-[#edf2f7] dark:bg-[#080c15]">
      <aside className="hidden lg:flex w-[260px] shrink-0 flex-col bg-[#050507] border-r border-[#253044] p-5 gap-4">
        <div className="h-9 w-36 rounded-lg bg-slate-800/80 animate-pulse" />
        <div className="space-y-2.5 mt-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-10 rounded-lg bg-slate-800/50 animate-pulse" />
          ))}
        </div>
      </aside>
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-[72px] border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/80 px-6 flex items-center justify-between">
          <div className="h-5 w-44 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-9 w-28 rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
        </header>
        <main className="p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-36 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800 p-4 animate-pulse"
              />
            ))}
          </div>
          <div className="h-64 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800 animate-pulse" />
        </main>
      </div>
    </div>
  );
}

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [user, loading, router]);

  if (loading || !user) {
    return <PortalShellSkeleton />;
  }

  return (
    <>
      <Layout>{children}</Layout>
      <WelcomeTour />
    </>
  );
}
