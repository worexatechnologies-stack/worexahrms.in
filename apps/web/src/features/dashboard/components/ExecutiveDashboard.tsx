'use client';

import React, { memo, useCallback, useDeferredValue, useMemo, useRef, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation';
import { useAuth, useToast } from '@/App'
import { resolveAvatarUrl } from '@/lib/api/client'
import {
  useGetDashboardQuery,
  useDecideLeaveMutation,
  useDecideWFHRequestMutation,
  useDecideBreakMutation,
  useDecideLateCheckinMutation,
  useResetLateCheckinTokensMutation,
} from '@/hooks/api'
import { useVisibilityPolling } from '@/hooks/useVisibilityPolling'
import TechFloorMonitor from '@/features/dashboard/components/TechFloorMonitor'
import ApprovalsCommandCenter from '@/features/dashboard/components/ApprovalsCommandCenter'
import { parseServerDate } from '@/features/attendance/hooks/useAttendanceTimer'
import {
  Users,
  UserCheck,
  UserX,
  CalendarDays,
  BriefcaseBusiness,
  Plus,
  FileText,
  Clock3,
  Laptop,
  Home,
  ChevronRight,
  Bell,
  LogOut,
  Check,
  X,
  Building2,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Search,
  Activity,
  TrendingUp,
  Zap,
  Radio,
  Clock,
  Eye,
  Filter
} from 'lucide-react'

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`

/* ── Leave display helpers ── */
const LEAVE_TYPE_LABELS = {
  casual: 'Casual Leave',
  sick: 'Sick Leave',
  earned: 'Annual Leave',
  other: 'Other Leave',
}
const leaveTypeLabel = (t) =>
  LEAVE_TYPE_LABELS[t] ||
  (t ? t.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : 'Leave')

const fmtShortDate = (d) => {
  if (!d) return ''
  const dt = new Date(d + 'T00:00:00')
  return isNaN(+dt) ? d : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/* ── Break request helper ── */
const breakTypeLabel = (r) => {
  const t = String(r?.request_type || r?.break_type || '').toLowerCase()
  if (t === 'early_checkout') return 'Early Check-Out'
  if (t === 'checkout_undo') return 'Check-Out Undo'
  if (t === 'late_return') return 'Late Break Return'
  if (t === 'meeting') return 'Client / Tech Meeting'
  if (t === 'lunch_break' || t === 'lunch') return 'Lunch Break'
  if (t === 'evening_break' || t === 'evening') return 'Evening Break'
  if (t === 'break' || t === 'manual') return 'Code Pause'
  return r?.break_type ? r.break_type.replace('_', ' ') : 'Break'
}
const fmtTimeHM = (t) => (t ? String(t).slice(0, 5) : '')

/* ── Isolated Live Clock & Greeting Chips (prevents 1s root dashboard re-renders) ── */
function getGreetingLabel(date: Date): string {
  const hour = date.getHours()
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : hour < 21 ? 'Good evening' : 'Good night'
}

const LiveGreetingBadge = memo(function LiveGreetingBadge({ firstName }: { firstName: string }) {
  const [greeting, setGreeting] = useState(() => getGreetingLabel(new Date()))
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getGreetingLabel(new Date())
      setGreeting((prev) => (prev === next ? prev : next))
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <span className="inline-flex items-center gap-2 h-9 px-3.5 rounded-full bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 shadow-2xs text-xs font-bold text-slate-900 dark:text-white">
      <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
      <span>{greeting}, {firstName || 'Admin'}</span>
    </span>
  )
})

const LiveIstClockBadge = memo(function LiveIstClockBadge() {
  const [timeText, setTimeText] = useState(() =>
    new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }),
  )
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTimeText(
        new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }),
      )
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <span className="inline-flex items-center gap-2 h-9 px-3.5 rounded-full bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 shadow-2xs text-xs">
      <Clock className="h-3.5 w-3.5 text-blue-500 shrink-0" />
      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums">
        {timeText}
      </span>
      <span className="text-[10px] font-bold text-slate-400 uppercase">IST</span>
    </span>
  )
})

/* ── Modern IT Metric Card Component ── */
const MetricCommandCard = memo(function MetricCommandCard({ icon: Icon, label, value, subtext, tone = 'blue', onClick }: any) {
  return (
    <article
      className={`exec-kpi ${tone} h-full flex flex-col justify-between relative overflow-hidden group cursor-pointer transition-all duration-200 hover:-translate-y-1`}
      onClick={onClick}
    >
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2 mb-3.5 min-w-0">
          <span className="exec-kpi-icon shrink-0">
            <Icon size={20} strokeWidth={2.1} />
          </span>
        </div>

        <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
          {value}
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">{label}</span>
          {onClick && (
            <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 whitespace-nowrap">
              Inspect &rarr;
            </span>
          )}
        </div>
      </div>

      {subtext && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
          {subtext}
        </div>
      )}
    </article>
  )
})

export default function ExecutiveDashboard() {
  const { user } = useAuth()
  const { toast } = useToast()
  const router = useRouter()
  const isViyana = user?.company_slug === 'viyana'
  const isHr = user?.role === 'hr'
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true)
  const autoRefreshRef = useRef(true)
  autoRefreshRef.current = autoRefreshEnabled
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const basePollingInterval = useVisibilityPolling(10000, 60000)
  const pollingInterval = autoRefreshEnabled ? basePollingInterval : 0
  const { data: response, isFetching: dashboardFetching, refetch: refetchDashboard } = useGetDashboardQuery(
    { range: 'month' },
    { refetchOnFocus: true, refetchOnReconnect: true, pollingInterval }
  )

  useEffect(() => {
    const onAttendanceChanged = (ev: Event) => {
      const source = (ev as CustomEvent<{ source?: string }>)?.detail?.source
      if (source === 'notification-stream' && !autoRefreshRef.current) return
      refetchDashboard()
    }
    window.addEventListener('attendance-changed', onAttendanceChanged)
    return () => window.removeEventListener('attendance-changed', onAttendanceChanged)
  }, [refetchDashboard])

  const handleToggleAutoRefresh = useCallback(() => {
    setAutoRefreshEnabled((prev) => {
      const next = !prev
      autoRefreshRef.current = next
      if (next) {
        refetchDashboard()
      }
      return next
    })
  }, [refetchDashboard])

  // Session-only hydration cache (cleared on logout/tab close to avoid persisting HR PII in localStorage)
  const hrCacheKey = user?.id ? `hrms_hr_dash_cache_${user.id}` : 'hrms_hr_dash_cache_default'
  const [cachedStats, setCachedStats] = useState(() => {
    try {
      const raw = sessionStorage.getItem(hrCacheKey)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  })

  useEffect(() => {
    if (response?.data) {
      setCachedStats(response.data)
      setLastSyncedAt(Date.now())
      try {
        sessionStorage.setItem(hrCacheKey, JSON.stringify(response.data))
      } catch { }
    }
  }, [response?.data, hrCacheKey])

  const stats = response?.data || cachedStats || {}
  const hires = stats.recent_hires || []
  const [activeKpiModal, setActiveKpiModal] = useState<any>(null)
  const [modalSearch, setModalSearch] = useState('')
  const deferredModalSearch = useDeferredValue(modalSearch)
  const [modalVisibleLimit, setModalVisibleLimit] = useState(60)

  useEffect(() => {
    setModalVisibleLimit(60)
  }, [activeKpiModal, deferredModalSearch])

  // Departments & Tech Squads Breakdown
  const departments = useMemo(() => {
    const palette = [
      '#2563eb', // Royal Blue
      '#06b6d4', // Cyan
      '#8b5cf6', // Violet
      '#f59e0b', // Amber
      '#10b981', // Emerald
      '#ec4899', // Pink
      '#f97316', // Orange
      '#64748b', // Slate
    ]
    let list = stats.department_summary || stats.departments
    if (Array.isArray(list) && list.length) {
      const total = list.reduce((sum, d) => sum + Number(d.count ?? d.employee_count ?? 0), 0) || stats.total_employees || 1
      return list.map((d, i) => {
        const count = Number(d.count ?? d.employee_count ?? 0)
        const percentage =
          typeof d.percentage === 'number'
            ? d.percentage
            : Number(((count / total) * 100).toFixed(1))
        return {
          ...d,
          count,
          percentage,
          color: d.color || palette[i % palette.length],
        }
      })
    }
    if (Array.isArray(stats.total_employees_list) && stats.total_employees_list.length) {
      const counts: Record<string, number> = {}
      stats.total_employees_list.forEach((emp) => {
        const d = (emp.department || 'General Tech').trim()
        counts[d] = (counts[d] || 0) + 1
      })
      const total = stats.total_employees_list.length
      list = Object.entries(counts)
        .sort((a: any, b: any) => Number(b[1]) - Number(a[1]))
        .map(([name, count], i) => ({
          name,
          count,
          percentage: Number(((count / total) * 100).toFixed(1)),
          color: palette[i % palette.length],
        }))
    }
    return list && list.length
      ? list
      : [{ name: 'Engineering Fleet', count: stats.total_employees || 0, percentage: 100, color: '#2563eb' }]
  }, [stats])

  const donutGradient = useMemo(() => {
    if (!departments || !departments.length) return 'conic-gradient(#2563eb 0 100%)'
    let currentPct = 0
    const stops: string[] = []
    departments.forEach((d) => {
      const start = currentPct
      currentPct += d.percentage || 0
      stops.push(`${d.color} ${start}% ${currentPct}%`)
    })
    if (currentPct < 100 && departments.length) {
      stops.push(`${departments[departments.length - 1].color} ${currentPct}% 100%`)
    }
    return `conic-gradient(${stops.join(', ')})`
  }, [departments])

  // Extract core active workforce lists & normalized counts
  const presentEmployees = Array.isArray(stats.present_employees) ? stats.present_employees : []
  const wfhEmployees = Array.isArray(stats.wfh_employees) ? stats.wfh_employees : []
  const floorEmployees = Array.isArray(stats.floor_employees)
    ? stats.floor_employees
    : presentEmployees.filter((e: any) => e.mode !== 'wfh' && e.work_mode !== 'wfh')
  const absentEmployees = Array.isArray(stats.absent_employees) ? stats.absent_employees : []
  const leaveEmployees = Array.isArray(stats.on_leave_employees) ? stats.on_leave_employees : []

  const presentCount = typeof stats.present_today === 'number' ? stats.present_today : presentEmployees.length
  const wfhCount = typeof stats.wfh_today === 'number' ? stats.wfh_today : wfhEmployees.length
  const absentCount = typeof stats.absent_today === 'number' ? stats.absent_today : absentEmployees.length
  const onLeaveCount = typeof stats.on_leave_today === 'number' ? stats.on_leave_today : leaveEmployees.length

  const filteredModalList = useMemo(() => {
    if (!activeKpiModal?.list) return []
    const q = deferredModalSearch.trim().toLowerCase()
    if (!q) return activeKpiModal.list
    return activeKpiModal.list.filter(
      (emp) =>
        (emp.name && emp.name.toLowerCase().includes(q)) ||
        (emp.employee_name && emp.employee_name.toLowerCase().includes(q)) ||
        (emp.email && emp.email.toLowerCase().includes(q)) ||
        (emp.employee_code && String(emp.employee_code).toLowerCase().includes(q)) ||
        (emp.department && emp.department.toLowerCase().includes(q)) ||
        (emp.designation && emp.designation.toLowerCase().includes(q))
    )
  }, [activeKpiModal, deferredModalSearch])

  /* ── Leave & WFH approve / reject mutations ── */
  const [decideLeave] = useDecideLeaveMutation()
  const [decideWfh] = useDecideWFHRequestMutation()
  const [decideBreak] = useDecideBreakMutation()
  const [decideLate] = useDecideLateCheckinMutation()
  const [resetLateTokens, { isLoading: resettingLateTokens }] = useResetLateCheckinTokensMutation()
  const [busyId, setBusyId] = useState<any>(null)
  const [actionError, setActionError] = useState('')

  const sortByLatest = (list) =>
    [...(list || [])].sort((a, b) => {
      const tA = parseServerDate(a.created_at || a.applied_on || a.date || a.check_in_date)?.getTime() || 0
      const tB = parseServerDate(b.created_at || b.applied_on || b.date || b.check_in_date)?.getTime() || 0
      return tB - tA
    })

  const pendingLeaves = useMemo(() => sortByLatest(stats.pending_leave_requests), [stats.pending_leave_requests])
  const pendingWfh = useMemo(() => sortByLatest(stats.pending_wfh_requests), [stats.pending_wfh_requests])
  const pendingBreaks = useMemo(() => sortByLatest(stats.pending_break_requests), [stats.pending_break_requests])
  const pendingLates = useMemo(() => sortByLatest(stats.pending_late_approvals), [stats.pending_late_approvals])

  const wrap = async (key, fn, successMessage?: string) => {
    if (busyId || approveAllBusy) return
    setBusyId(key)
    setActionError('')
    try {
      await fn()
      if (successMessage) toast(successMessage, 'success')
      refetchDashboard()
      window.dispatchEvent(new Event('attendance-changed'))
    } catch (e: any) {
      const msg = e?.data?.message || e?.message || 'Could not update this request. Please retry.'
      setActionError(msg)
      toast(msg, 'error')
    } finally {
      setBusyId(null)
    }
  }

  const handleDecide = (request, status) =>
    wrap(
      request.id + ':' + status,
      () => decideLeave({ id: request.id, status }).unwrap(),
      `Leave request ${status}.`,
    )

  const handleDecideWfh = (request, status) =>
    wrap(
      'wfh:' + request.id + ':' + status,
      () => decideWfh({ id: request.id, status }).unwrap(),
      `WFH request ${status}.`,
    )

  const handleDecideBreak = (request, status) =>
    wrap(
      'brk:' + request.id + ':' + status,
      () => decideBreak({ action: status, body: { request_id: request.id } }).unwrap(),
      `Break request ${status === 'approve' ? 'approved' : 'rejected'}.`,
    )

  const handleDecideLate = (request, status) =>
    wrap(
      'late:' + request.id + ':' + status,
      () => decideLate({ action: status, notificationId: request.id }).unwrap(),
      `Late check-in ${status === 'approve' ? 'approved' : 'rejected'}.`,
    )

  const handleResetLateTokens = () => {
    if (busyId || approveAllBusy || resettingLateTokens) return
    if (
      !window.confirm(
        'Reset clock-in approval tokens for ALL employees?\n\nThis clears all clock-in approval notifications and restores the monthly 3/3 clock-in approval quota for every employee without affecting today\'s punches or live timers.'
      )
    ) {
      return
    }
    return wrap(
      'late:reset-all-tokens',
      () => resetLateTokens({}).unwrap(),
      'All employee clock-in approval tokens have been reset.',
    )
  }

  /* ── Unified Approvals Center ── */
  const [approveAllBusy, setApproveAllBusy] = useState(false)
  const totalPending = pendingWfh.length + pendingLeaves.length + pendingLates.length + pendingBreaks.length

  const handleApproveAll = async () => {
    if (approveAllBusy || busyId || totalPending === 0) return
    if (
      !window.confirm(
        `Approve all ${totalPending} pending requests?\n\nAll currently pending WFH, Leave, Late Login, and Break requests will be processed.`
      )
    ) {
      return
    }
    setApproveAllBusy(true)
    setActionError('')

    const tasks: Array<() => Promise<unknown>> = [
      ...pendingWfh.map((r) => () => decideWfh({ id: r.id, status: 'approved' }).unwrap()),
      ...pendingLeaves.map((r) => () => decideLeave({ id: r.id, status: 'approved' }).unwrap()),
      ...pendingLates.map((r) => () => decideLate({ action: 'approve', notificationId: r.id }).unwrap()),
      ...pendingBreaks.map((r) => () => decideBreak({ action: 'approve', body: { request_id: r.id } }).unwrap()),
    ]

    let succeeded = 0
    let failed = 0
    let firstError = ''
    const BATCH_SIZE = 5

    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const batch = tasks.slice(i, i + BATCH_SIZE)
      const results = await Promise.allSettled(batch.map((run) => run()))
      for (const res of results) {
        if (res.status === 'fulfilled') {
          succeeded++
        } else {
          failed++
          if (!firstError) {
            firstError = res.reason?.data?.message || res.reason?.message || 'Some requests could not be approved.'
          }
        }
      }
    }

    setApproveAllBusy(false)
    refetchDashboard()
    window.dispatchEvent(new Event('attendance-changed'))

    if (failed > 0) {
      const msg = `Approved ${succeeded} request(s); ${failed} failed or conflicted${firstError ? ` (${firstError})` : ''}.`
      setActionError(msg)
      toast(msg, 'error')
    } else {
      toast(`Approved all ${succeeded} pending request(s).`, 'success')
    }
  }

  const avatarSrc = (img) => resolveAvatarUrl(img)
  const initialsOf = (n) =>
    (n || '?')
      .split(' ')
      .map((x) => x[0])
      .join('')
      .slice(0, 2)
      .toUpperCase()

  return (
    <div className="exec-dashboard w-full pb-10">

      {/* ── 1. EXECUTIVE STATUS & LIVE TELEMETRY BADGE STRIP ── */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <LiveGreetingBadge firstName={user?.name?.split(' ')[0] || 'Admin'} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LiveIstClockBadge />

          <button
            type="button"
            onClick={() => router.push('/employees')}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-xs transition-all active:scale-95 cursor-pointer whitespace-nowrap"
          >
            <Plus size={14} /> Add Employee
          </button>
        </div>
      </div>

      {/* ── 2. HIGH-IMPACT TECH KPI COMMAND GRID (4 COLUMNS) ── */}
      <div className="it-kpi-grid">
        {/* KPI 1: Total Tech Fleet */}
        <MetricCommandCard
          icon={Users}
          label="Total Workforce"
          value={stats.total_employees || 0}
          subtext={`${stats.workforce_stats?.full_time_count ?? stats.active_employees ?? 0} Full-time · ${stats.workforce_stats?.intern_count ?? 0} Intern`}
          tone="blue"
          onClick={() => {
            setModalSearch('')
            setActiveKpiModal({
              type: 'total',
              title: 'Total Workforce Fleet',
              subtitle: 'All active employees and contractors in the organization',
              list: stats.total_employees_list || [],
            })
          }}
        />

        {/* KPI 2: Floor Presence HQ */}
        <MetricCommandCard
          icon={UserCheck}
          label="Present in Office"
          value={presentCount}
          subtext="On-time biometric arrival · HQ Floor"
          tone="green"
          onClick={() => {
            setModalSearch('')
            setActiveKpiModal({
              type: 'present',
              title: 'Present in Office HQ',
              subtitle: 'Employees who marked biometric or attendance punch today',
              list: presentEmployees,
            })
          }}
        />

        {/* KPI 3: Remote Fleet WFH */}
        <MetricCommandCard
          icon={Laptop}
          label="Remote Fleet (WFH)"
          value={wfhCount}
          subtext="Geofence & IP Guard Verified"
          tone="cyan"
          onClick={() => {
            setModalSearch('')
            setActiveKpiModal({
              type: 'wfh',
              title: 'Remote Workforce (WFH)',
              subtitle: 'Active employees operating from approved remote locations today',
              list: wfhEmployees,
            })
          }}
        />

        {/* KPI 4: Absent & Planned Off */}
        <MetricCommandCard
          icon={UserX}
          label="Absent / On Leave"
          value={`${absentCount} / ${onLeaveCount}`}
          subtext={`${absentCount} Unplanned · ${onLeaveCount} Planned Leave`}
          tone="rose"
          onClick={() => {
            setModalSearch('')
            setActiveKpiModal({
              type: 'absent',
              title: 'Absent & On Leave Today',
              subtitle: 'Employees without punch records or on approved time off today',
              list: [...absentEmployees, ...leaveEmployees],
            })
          }}
        />
      </div>

      {/* ── 3. GOVERNANCE & APPROVALS CENTER (ACTION-FIRST PRIORITY) ── */}
      <ApprovalsCommandCenter
        pendingLeaves={pendingLeaves}
        pendingWfh={pendingWfh}
        pendingLates={pendingLates}
        pendingBreaks={pendingBreaks}
        overdueCount={stats.overdue_pending_approvals || 0}
        busyId={busyId}
        approveAllBusy={approveAllBusy}
        actionError={actionError}
        isRefreshing={dashboardFetching}
        autoRefreshEnabled={autoRefreshEnabled}
        lastSyncedAt={lastSyncedAt}
        avatarSrc={avatarSrc}
        initialsOf={initialsOf}
        leaveTypeLabel={leaveTypeLabel}
        breakTypeLabel={breakTypeLabel}
        fmtShortDate={fmtShortDate}
        fmtTimeHM={fmtTimeHM}
        onRefresh={() => refetchDashboard()}
        onToggleAutoRefresh={handleToggleAutoRefresh}
        onNavigate={(path) => router.push(path)}
        onDecideLeave={handleDecide}
        onDecideWfh={handleDecideWfh}
        onDecideLate={handleDecideLate}
        onDecideBreak={handleDecideBreak}
        onApproveAll={handleApproveAll}
        onResetLateTokens={isHr ? handleResetLateTokens : undefined}
        resettingLateTokens={resettingLateTokens}
      />

      {/* ── 4. REAL-TIME TECH FLEET & FLOOR RADAR ── */}
      <TechFloorMonitor
        floorEmployees={floorEmployees}
        wfhEmployees={wfhEmployees}
        leaveEmployees={leaveEmployees}
        onLeaveTotal={stats.on_leave_today || 0}
        isViyana={isViyana}
        isRefreshing={dashboardFetching}
        avatarSrc={avatarSrc}
        initialsOf={initialsOf}
        leaveTypeLabel={leaveTypeLabel}
        onRefresh={() => refetchDashboard()}
        onOpenHub={() => router.push('/attendance')}
        onOpenRegistryModal={(modalPayload) => {
          setModalSearch('')
          setActiveKpiModal(modalPayload)
        }}
      />

      {/* ── 5. DEPARTMENT DISTRIBUTION ── */}
      <section className="exec-panel exec-workforce-panel p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between gap-3 mb-5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <span className="exec-kicker">Department Distribution</span>
              <h2>Departments &amp; Teams</h2>
            </div>
            {!isViyana && (
              <button
                className="exec-select text-xs font-bold text-blue-600 dark:text-blue-400 shrink-0"
                onClick={() => router.push('/departments')}
                title="Manage all departments"
              >
                <span>All departments</span>
                <ChevronRight size={14} />
              </button>
            )}
          </div>

          <div className="workforce-body-grid">
            {/* Multi-Segment Donut Core */}
            <div className="workforce-chart-pane">
              <div className="workforce-donut-ring" style={{ background: donutGradient }}>
                <div className="workforce-donut-core">
                  <strong>{stats.active_employees || stats.total_employees || 0}</strong>
                  <span>Active Staff</span>
                  <span className="workforce-status-tag">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Operational
                  </span>
                </div>
              </div>
              <div className="workforce-chart-caption">
                <span>{departments.length} Departments Active</span>
              </div>
            </div>

            {/* Squad Spectrum Bars */}
            <div className="workforce-legend-pane">
              <div className="workforce-teams-list">
                {departments.map((d, i) => (
                  <div
                    key={d.id || d.name || i}
                    className="workforce-team-row"
                    onClick={() => {
                      setModalSearch(d.name)
                      setActiveKpiModal({
                        type: 'dept',
                        title: `${d.name} Department`,
                        subtitle: `${d.count} employee${d.count === 1 ? '' : 's'} in ${d.name}`,
                        list: (stats.total_employees_list || []).filter(
                          (e) => (e.department || '').toLowerCase() === d.name.toLowerCase()
                        ),
                      })
                    }}
                    title={`View ${d.name} team members`}
                  >
                    <div className="workforce-team-title">
                      <span className="workforce-team-dot" style={{ backgroundColor: d.color }} />
                      <span className="workforce-team-label" title={d.name}>{d.name}</span>
                    </div>

                    <div className="workforce-team-bar-track">
                      <div
                        className="workforce-team-bar-fill"
                        style={{
                          width: `${d.count > 0 ? Math.min(100, Math.max(8, d.percentage)) : 0}%`,
                          backgroundColor: d.color,
                        }}
                      />
                    </div>

                    <div className="workforce-team-figures">
                      <span className="workforce-team-count">{d.count}</span>
                      <span className="workforce-team-pct">{d.percentage}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom Squad Intelligence Strip */}
          <div className="workforce-intel-strip">
            <div className="workforce-intel-item">
              <span className="workforce-intel-lbl">Primary Department</span>
              <strong className="workforce-intel-val text-blue-600">
                {departments[0]?.name || 'N/A'} ({departments[0]?.percentage || 0}%)
              </strong>
            </div>
            <div className="workforce-intel-item">
              <span className="workforce-intel-lbl">Total Departments</span>
              <strong className="workforce-intel-val">
                {departments.length} Departments Active
              </strong>
            </div>
            <div className="workforce-intel-item">
              <span className="workforce-intel-lbl">Workforce Split</span>
              <strong className="workforce-intel-val">
                {stats.workforce_stats?.full_time_count ?? (stats.active_employees || 0)} Full-Time {stats.workforce_stats?.intern_count ? `· ${stats.workforce_stats.intern_count} Intern` : ''}
              </strong>
            </div>
          </div>
        </section>

      {/* ── 8. KPI DETAIL LIST MODAL (DRILL DOWN) ── */}
      {activeKpiModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              inset: 0,
              width: '100vw',
              height: '100vh',
              background: 'rgba(15,23,42,0.65)',
              backdropFilter: 'blur(3px)',
              WebkitBackdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 999999,
              padding: '20px',
              boxSizing: 'border-box',
            }}
            onClick={() => setActiveKpiModal(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'relative',
                width: '100%',
                maxWidth: '640px',
                background: 'var(--bg-card)',
                color: 'var(--text)',
                borderRadius: '24px',
                boxShadow: '0 25px 60px -15px rgba(15,23,42,0.4)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                maxHeight: 'calc(100vh - 60px)',
                overflow: 'hidden',
              }}
            >
              {/* Header */}
              <div
                style={{
                  padding: '20px 24px',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <h2
                    style={{
                      fontSize: '18px',
                      fontWeight: 800,
                      margin: 0,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      color: 'var(--text)',
                    }}
                  >
                    {activeKpiModal.title}
                    <span
                      style={{
                        fontSize: '12px',
                        padding: '2px 9px',
                        borderRadius: 99,
                        background: 'var(--primary-soft)',
                        color: 'var(--primary)',
                        fontWeight: 800,
                      }}
                    >
                      {filteredModalList.length}
                    </span>
                  </h2>
                  <small style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: 2, display: 'block' }}>
                    {activeKpiModal.subtitle}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveKpiModal(null)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Search Input */}
              <div
                style={{
                  padding: '12px 24px',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--surface-2)',
                }}
              >
                <div style={{ position: 'relative' }}>
                  <Search
                    size={15}
                    style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }}
                  />
                  <input
                    type="text"
                    className="!pl-9 !pr-9"
                    placeholder="Search by engineer name, code, designation, or squad..."
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '9px 36px 9px 36px',
                      borderRadius: '12px',
                      border: '1px solid var(--border)',
                      background: 'var(--bg-card)',
                      color: 'var(--text)',
                      fontSize: '13px',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                    autoFocus
                  />
                  {modalSearch && (
                    <button
                      type="button"
                      onClick={() => setModalSearch('')}
                      style={{
                        position: 'absolute',
                        right: 12,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* Employee list scroll */}
              <div style={{ padding: '16px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {filteredModalList.length === 0 ? (
                  <div style={{ padding: '36px 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13.5px' }}>
                    No team members found matching your search.
                  </div>
                ) : (
                  <>
                    {filteredModalList.slice(0, modalVisibleLimit).map((emp, i) => {
                      const empName = emp.name || emp.employee_name || 'Team Member'
                      const empCode = emp.employee_code ? `#${emp.employee_code}` : ''
                      const empDept = emp.department || 'Tech Operations'
                      const empDesig = emp.designation || 'Engineer'
                      const imgSrc = avatarSrc(emp.profile_image)

                      return (
                        <div
                          key={emp.id || emp.employee_id || i}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '12px 16px',
                            borderRadius: '14px',
                            background: 'var(--surface-2)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div
                              style={{
                                width: 38,
                                height: 38,
                                borderRadius: '10px',
                                background: 'var(--primary-soft)',
                                color: 'var(--primary)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 800,
                                fontSize: '14px',
                                overflow: 'hidden',
                                flexShrink: 0,
                              }}
                            >
                              {imgSrc ? (
                                <img src={imgSrc} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                initialsOf(empName)
                              )}
                            </div>
                          <div>
                            <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text)' }}>
                              {empName}
                              {empCode && (
                                <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: 6, fontWeight: 600 }}>
                                  {empCode}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                              {empDesig} · {empDept}
                            </div>
                          </div>
                        </div>

                        {/* Status Badges on right */}
                        <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                          {emp.check_in && (
                            <div style={{ fontSize: '12px', fontWeight: 700, color: '#10b981' }}>
                              In: {String(emp.check_in).slice(0, 5)}
                            </div>
                          )}

                          {emp.break_type && (
                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 99,
                                background: 'rgba(245, 158, 11, 0.15)',
                                color: '#d97706',
                              }}
                            >
                              {breakTypeLabel(emp)}
                            </span>
                          )}

                          {emp.work_mode && (
                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 99,
                                background:
                                  emp.work_mode === 'wfh'
                                    ? 'rgba(6, 182, 212, 0.15)'
                                    : 'rgba(99, 102, 241, 0.15)',
                                color: emp.work_mode === 'wfh' ? '#06b6d4' : '#6366f1',
                              }}
                            >
                              {emp.work_mode === 'wfh' ? 'WFH' : 'HQ FLOOR'}
                            </span>
                          )}

                          {activeKpiModal.type === 'absent' && (
                            emp.leave_type ? (
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  padding: '2px 8px',
                                  borderRadius: 99,
                                  background: 'rgba(139, 92, 246, 0.14)',
                                  color: '#7c3aed',
                                }}
                              >
                                On Leave · {leaveTypeLabel(emp.leave_type)}
                              </span>
                            ) : (
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  padding: '2px 8px',
                                  borderRadius: 99,
                                  background: 'rgba(239, 68, 68, 0.15)',
                                  color: 'var(--danger)',
                                }}
                              >
                                Absent
                              </span>
                            )
                          )}

                          {activeKpiModal.type === 'wfh' && emp.reason && (
                            <div
                              style={{
                                fontSize: '11px',
                                color: 'var(--text-muted)',
                                maxWidth: 160,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {emp.reason}
                            </div>
                          )}
                          </div>
                        </div>
                      )
                    })
                    }
                    {filteredModalList.length > modalVisibleLimit && (
                      <button
                        type="button"
                        onClick={() => setModalVisibleLimit((prev) => prev + 100)}
                        style={{
                          marginTop: 4,
                          padding: '10px 14px',
                          borderRadius: '12px',
                          border: '1px solid var(--border)',
                          background: 'var(--bg-card)',
                          color: 'var(--primary)',
                          fontWeight: 700,
                          fontSize: '12.5px',
                          cursor: 'pointer',
                        }}
                      >
                        Show more ({filteredModalList.length - modalVisibleLimit} remaining)
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
