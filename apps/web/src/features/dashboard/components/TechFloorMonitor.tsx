'use client';

import React, { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Laptop,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { computeTimers } from '@/features/attendance/hooks/useAttendanceTimer';

export type RadarTabKey = 'floor' | 'wfh' | 'leaves';

interface TechFloorMonitorProps {
  floorEmployees: any[];
  wfhEmployees: any[];
  leaveEmployees: any[];
  onLeaveTotal: number;
  isViyana: boolean;
  isRefreshing?: boolean;
  avatarSrc: (img?: string | null) => string;
  initialsOf: (name?: string) => string;
  leaveTypeLabel: (type?: string) => string;
  onRefresh: () => void;
  onOpenHub: () => void;
  onOpenRegistryModal: (payload: {
    type: RadarTabKey;
    title: string;
    subtitle: string;
    list: any[];
  }) => void;
}

function format12hShort(rawTime?: string | null): string {
  if (!rawTime) return '';
  const str = String(rawTime).trim();
  const part = str.includes(' ') ? str.split(' ')[1] : str;
  const [hStr, mStr] = part.split(':');
  const h = Number(hStr);
  if (!Number.isFinite(h)) return part.slice(0, 5);
  const m = (mStr || '00').slice(0, 2);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${m} ${ampm}`;
}

function formatCompactDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function TechFloorMonitor({
  floorEmployees,
  wfhEmployees,
  leaveEmployees,
  onLeaveTotal,
  isViyana,
  isRefreshing = false,
  avatarSrc,
  initialsOf,
  leaveTypeLabel,
  onRefresh,
  onOpenHub,
  onOpenRegistryModal,
}: TechFloorMonitorProps) {
  const [activeRadarTab, setActiveRadarTab] = useState<RadarTabKey>('floor');
  const [radarSearch, setRadarSearch] = useState('');
  const deferredRadarSearch = useDeferredValue(radarSearch);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [, setLiveTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setLiveTick((t) => t + 1), 15000);
    return () => window.clearInterval(id);
  }, []);

  const filteredRadarList = useMemo(() => {
    const q = deferredRadarSearch.trim().toLowerCase();
    let rawList: any[] = [];

    if (activeRadarTab === 'floor') rawList = floorEmployees;
    else if (activeRadarTab === 'wfh') rawList = wfhEmployees;
    else if (activeRadarTab === 'leaves') rawList = leaveEmployees;

    if (!q) return rawList;
    return rawList.filter((emp) => {
      const name = String(emp.name || emp.employee_name || '').toLowerCase();
      const email = String(emp.email || '').toLowerCase();
      const code = String(emp.employee_code || '').toLowerCase();
      const dept = String(emp.department || '').toLowerCase();
      const desig = String(emp.designation || '').toLowerCase();
      return (
        name.includes(q) ||
        email.includes(q) ||
        code.includes(q) ||
        dept.includes(q) ||
        desig.includes(q)
      );
    });
  }, [activeRadarTab, deferredRadarSearch, floorEmployees, wfhEmployees, leaveEmployees]);

  const tabMeta: Array<{
    key: RadarTabKey;
    label: string;
    count: number;
    Icon: React.ComponentType<{ size?: number }>;
  }> = [
    { key: 'floor', label: 'HQ Floor', count: floorEmployees.length, Icon: UserCheck },
    { key: 'wfh', label: 'Remote Squad', count: wfhEmployees.length, Icon: Laptop },
    {
      key: 'leaves',
      label: 'On Leave',
      count: leaveEmployees.length || onLeaveTotal || 0,
      Icon: CalendarDays,
    },
  ];

  const renderPresenceBadge = (item: any, tab: 'floor' | 'wfh') => {
    const isCheckedOut = Boolean(item.is_checked_out || item.check_out);
    const act = String(item.active_activity_type || 'working');
    const isBreak = !isViyana && (act === 'lunch' || act === 'break');
    const isMeeting = !isViyana && act === 'meeting';

    if (!item.check_in && tab === 'wfh') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          WFH Approved
        </span>
      );
    }

    if (isCheckedOut) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          Out: {format12hShort(item.check_out)}
        </span>
      );
    }

    if (isBreak) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
          {act === 'lunch' ? 'On Lunch' : 'On Break'}
        </span>
      );
    }

    if (isMeeting) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
          In Meeting
        </span>
      );
    }

    const liveTimer = computeTimers(item, { isViyana });
    const liveLabel = formatCompactDuration(liveTimer.productive);
    const toneCls =
      tab === 'wfh'
        ? 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800'
        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';

    return (
      <div className="flex flex-col items-end gap-0.5">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${toneCls}`}>
          <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
          In: {item.check_in ? format12hShort(item.check_in) : 'Active'}
        </span>
        <span className="text-[10px] font-mono text-slate-400">
          {liveLabel} worked
        </span>
      </div>
    );
  };

  return (
    <section className="exec-panel p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 shadow-sm">
      {/* Header & Fleet Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Fleet Radar &amp; Live Presence
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
            Real-Time Tech Floor Monitor
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live presence status, biometric check-in timestamps, and active work sessions.
          </p>
        </div>

        {/* Quick Fleet Search, Live Refresh & Hub Link */}
        <div className="flex items-center gap-2.5 w-full md:w-auto">
          <div className="relative flex-1 sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Filter active fleet..."
              value={radarSearch}
              onChange={(e) => setRadarSearch(e.target.value)}
              className="w-full !pl-9 !pr-8 !h-9 !min-h-[36px] !py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
            {radarSearch && (
              <button
                type="button"
                onClick={() => setRadarSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Clear fleet filter"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            title="Refresh live floor presence"
            aria-label="Refresh live floor presence"
            className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
          </button>

          <button
            type="button"
            onClick={onOpenHub}
            className="hidden sm:inline-flex items-center gap-1 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
          >
            Full Hub <ArrowRight size={13} />
          </button>
        </div>
      </div>

      {/* Radar Tabs Switcher */}
      <div className="flex flex-wrap gap-2 mb-6 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
        {tabMeta.map(({ key, label, count, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveRadarTab(key)}
            className={`it-radar-tab ${activeRadarTab === key ? 'active' : ''}`}
          >
            <Icon size={15} />
            <span>
              {label} ({count})
            </span>
          </button>
        ))}
      </div>

      {/* Tab Content: Uniform 4-Column Fleet Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {filteredRadarList.length === 0 ? (
          <div className="col-span-full py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mb-2">
              <CheckCircle2 size={24} />
            </div>
            <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {`No team members found in ${activeRadarTab} channel`}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Check-ins and activity updates appear here automatically as events occur.
            </p>
          </div>
        ) : (
          filteredRadarList.slice(0, 12).map((item, idx) => {
            const empId = item.employee_id || item.id || String(idx);
            const name = item.name || item.employee_name || 'Team Member';
            const code = item.employee_code ? `#${item.employee_code}` : '';
            const dept = item.department || 'Tech Operations';
            const desig = item.designation || 'Engineer';
            const imgSrc = avatarSrc(item.profile_image);
            const showImg = Boolean(imgSrc) && !failedAvatars[empId];

            return (
              <div key={item.id || empId || idx} className="it-fleet-card flex-col !items-stretch gap-2.5">
                <div className="flex items-center justify-between gap-2.5 min-w-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center justify-center font-bold text-sm shrink-0 overflow-hidden">
                      {showImg ? (
                        <img
                          src={imgSrc}
                          alt={name}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                          onError={() =>
                            setFailedAvatars((prev) => ({ ...prev, [empId]: true }))
                          }
                        />
                      ) : (
                        initialsOf(name)
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {name}
                        </span>
                        {code && (
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {code}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {desig} · {dept}
                      </div>
                    </div>
                  </div>

                  {/* Status Indicator */}
                  <div className="text-right shrink-0">
                    {(activeRadarTab === 'floor' || activeRadarTab === 'wfh') &&
                      renderPresenceBadge(item, activeRadarTab)}

                    {activeRadarTab === 'leaves' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border border-purple-200 dark:border-purple-800">
                        {item.leave_type ? leaveTypeLabel(item.leave_type) : 'On Leave'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {filteredRadarList.length > 12 && (
        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
          <button
            type="button"
            onClick={() =>
              onOpenRegistryModal({
                type: activeRadarTab,
                title: `${activeRadarTab.toUpperCase()} Workforce Channel`,
                subtitle: `Full registry of employees currently active in ${activeRadarTab}`,
                list: filteredRadarList,
              })
            }
            className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            +{filteredRadarList.length - 12} more team members · View full channel registry &rarr;
          </button>
        </div>
      )}
    </section>
  );
}

export default memo(TechFloorMonitor);
