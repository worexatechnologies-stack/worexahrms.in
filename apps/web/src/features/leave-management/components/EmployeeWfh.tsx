'use client';

import React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Ban,
  Briefcase,
  Calendar,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Eye,
  FileText,
  MousePointer2,
  Plus,
  RefreshCw,
  Timer,
  X
} from 'lucide-react'
import { countLeaveWorkingDays } from '@hrms/shared-utils'
import {
  useCancelWFHRequestMutation,
  useCreateWFHRequestMutation,
  useGetAttendanceSettingsQuery,
  useGetAttendanceStatusTodayQuery,
  useGetDashboardQuery,
  useGetWFHMyStatusTodayQuery,
  useGetWFHRequestsQuery,
  useSubmitWFHStatusMutation
} from '@/hooks/api'
import { useToast } from '@/App'
import WFHAttendancePanel from '@/features/leave-management/components/WFHAttendancePanel'
import useAttendanceTimer from '@/features/attendance/hooks/useAttendanceTimer'
import useIdleActivityTracker from '@/features/attendance/hooks/useIdleActivityTracker'
import {
  DEFAULT_CFG,
  mergeAttendanceSettings,
  resolveBreakWindowInfo,
  secsToHHMM,
} from '@/features/attendance/utils/attendanceHelpers'

const PER_PAGE = 15
const IDLE_TIMEOUT_MS = 10 * 60 * 1000

const STATUS_META = {
  active: { label: 'Active', color: 'var(--success)', bg: 'var(--success-soft, rgba(16,185,129,0.12))', icon: Activity },
  away: { label: 'Away', color: 'var(--danger)', bg: 'var(--danger-soft, rgba(239,68,68,0.12))', icon: AlertTriangle },
  meeting: { label: 'In Meeting', color: 'var(--warning)', bg: 'var(--warning-soft, rgba(245,158,11,0.12))', icon: Briefcase },
  break: { label: 'On Break', color: 'var(--info, #3b82f6)', bg: 'var(--info-soft, rgba(59,130,246,0.12))', icon: Coffee },
  sleep: { label: 'Sleep/Lock', color: 'var(--warning)', bg: 'var(--warning-soft, rgba(245,158,11,0.12))', icon: AlertTriangle },
  offline: { label: 'Offline', color: 'var(--text-muted)', bg: 'var(--bg-input)', icon: Clock },
}

function todayIstDateString(date = new Date()) {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

function formatDaysLabel(days: number) {
  const n = Number(days) || 0
  return `${n} Day${n === 1 ? '' : 's'}`
}

function isTodayInRange(request: any, istToday = todayIstDateString()) {
  if (request?.status !== 'approved') return false
  const start = String(request.start_date || '').slice(0, 10)
  const end = String(request.end_date || '').slice(0, 10)
  if (!start || !end) return false
  return istToday >= start && istToday <= end
}

function formatRelativeSeconds(seconds) {
  const safe = Math.max(0, Number(seconds) || 0)
  if (safe < 60) return `${safe}s`
  const minutes = Math.floor(safe / 60)
  if (minutes < 60) return `${minutes}m ${safe % 60}s`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${minutes % 60}m`
}

function latestTimelineItem(timeline) {
  return Array.isArray(timeline) && timeline.length > 0 ? timeline[0] : null
}

export default function EmpWFH() {
  const [showForm, setShowForm] = useState(false)
  const [viewWFH, setViewWFH] = useState<any>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [form, setForm] = useState<any>({ start_date: '', end_date: '', reason: '' })
  const [page, setPage] = useState(1)
  const { toast } = useToast()

  const autoStateRef = useRef({ idle: false, sleepLogged: false })

  const { data: dashboardRes, refetch: refetchDashboard } = useGetDashboardQuery(undefined, {
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })
  const { data: wfhRes, isLoading: loading, refetch: load } = useGetWFHRequestsQuery(
    { page, per_page: PER_PAGE },
    { refetchOnFocus: true, refetchOnReconnect: true },
  )
  const [createWFHRequest, { isLoading: submitting }] = useCreateWFHRequestMutation()
  const [cancelWFHRequest] = useCancelWFHRequestMutation()
  const [submitWFHStatus, { isLoading: updatingStatus }] = useSubmitWFHStatusMutation()

  const data = wfhRes?.data
  const requests = data?.wfh_requests || data || []
  const pagination = data?.pagination || null
  const holidaySet = useMemo(
    () => new Set<string>(Array.isArray(data?.holiday_dates) ? data.holiday_dates : []),
    [data?.holiday_dates],
  )
  const bypassSaturdayRule = Boolean(data?.bypass_saturday_rule)

  const istToday = todayIstDateString()
  const activeWfhToday = useMemo(() => (
    Array.isArray(requests) ? requests.find(r => isTodayInRange(r, istToday)) : null
  ), [requests, istToday])
  const hasActiveWFHToday = Boolean(dashboardRes?.data?.approved_wfh_today) || Boolean(activeWfhToday)

  const { data: statusRes, refetch: refetchStatus } = useGetWFHMyStatusTodayQuery(undefined, {
    skip: !hasActiveWFHToday,
    pollingInterval: hasActiveWFHToday ? 30000 : 0,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })

  const { data: attendanceRes, refetch: refetchAttendance } = useGetAttendanceStatusTodayQuery(undefined, {
    skip: !hasActiveWFHToday,
    pollingInterval: hasActiveWFHToday ? 60000 : 0,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })
  const { data: settingsRes, refetch: refetchSettings } = useGetAttendanceSettingsQuery(undefined, {
    pollingInterval: 60000,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })

  useEffect(() => {
    const onAttendanceChanged = () => {
      void load()
      void refetchDashboard()
      void refetchSettings()
      if (hasActiveWFHToday) {
        void refetchAttendance()
        void refetchStatus()
      }
    }
    window.addEventListener('attendance-changed', onAttendanceChanged)
    return () => window.removeEventListener('attendance-changed', onAttendanceChanged)
  }, [hasActiveWFHToday, load, refetchDashboard, refetchSettings, refetchAttendance, refetchStatus])

  const attCfg = useMemo(
    () => mergeAttendanceSettings(DEFAULT_CFG, null, settingsRes),
    [settingsRes],
  )
  const exemptWindows = useMemo(() => {
    const lunch = resolveBreakWindowInfo(
      attCfg.lunch_start,
      attCfg.lunch_end,
      attCfg.lunch_duration_min,
      60,
    )
    const evening = resolveBreakWindowInfo(
      attCfg.evening_start,
      attCfg.evening_end,
      attCfg.evening_duration_min,
      30,
    )
    const windows: Array<{ start: string; end: string }> = []
    if (lunch.enabled && lunch.startHm && lunch.endHm) {
      windows.push({ start: lunch.startHm, end: lunch.endHm })
    }
    if (evening.enabled && evening.startHm && evening.endHm) {
      windows.push({ start: evening.startHm, end: evening.endHm })
    }
    return windows
  }, [
    attCfg.lunch_start,
    attCfg.lunch_end,
    attCfg.lunch_duration_min,
    attCfg.evening_start,
    attCfg.evening_end,
    attCfg.evening_duration_min,
  ])

  const attendanceToday = attendanceRes?.data
  const liveTimers = useAttendanceTimer(hasActiveWFHToday ? attendanceToday : null)
  const isShiftCheckedIn = Boolean(attendanceToday?.check_in)
  const isShiftCheckedOut = Boolean(attendanceToday?.is_checked_out || attendanceToday?.check_out)
  const isShiftPaused = Boolean(attendanceToday?.is_paused || attendanceToday?.hr_timer_paused)
  const idleTrackerEnabled = hasActiveWFHToday && isShiftCheckedIn && !isShiftCheckedOut && !isShiftPaused

  const {
    isIdle,
    isAsleep,
    secondsSinceActivity,
    reset: resetActivityTracker
  } = useIdleActivityTracker({
    enabled: idleTrackerEnabled,
    idleTimeoutMs: IDLE_TIMEOUT_MS,
    exemptWindows,
  })

  const timelineToday = statusRes?.data?.timeline || []
  const latestStatus = latestTimelineItem(timelineToday)

  const visibleStatus = isShiftPaused && attendanceToday?.paused_by === 'sleep_request'
    ? 'sleep'
    : !isShiftCheckedIn || isShiftCheckedOut
      ? 'offline'
      : isIdle
        ? 'away'
        : (statusRes?.data?.status || (hasActiveWFHToday ? 'active' : 'offline'))
  const statusMeta = STATUS_META[visibleStatus] || STATUS_META.offline
  const StatusIcon = statusMeta.icon
  const currentStatusText = isShiftPaused && attendanceToday?.paused_by === 'sleep_request'
    ? 'Sleep Mode active — timer is paused.'
    : isShiftCheckedOut
      ? 'Shift ended for today.'
      : !isShiftCheckedIn
        ? (hasActiveWFHToday ? 'Check in to start your WFH shift and activity tracking.' : 'No active WFH approval today.')
        : isIdle
          ? (isAsleep ? 'Away - Sleep/lock detected' : 'Away - Idle (no activity 10+ min)')
          : (latestStatus?.custom_status || 'Automatic activity tracker is watching for idle time.')

  const silentSubmitStatus = useCallback(async (payload) => {
    try {
      await submitWFHStatus(payload).unwrap()
      refetchStatus()
    } catch {
      // Automatic proof logging is intentionally quiet; HR will see the next successful pulse.
    }
  }, [submitWFHStatus, refetchStatus])

  useEffect(() => {
    if (!idleTrackerEnabled) {
      autoStateRef.current = { idle: false, sleepLogged: false }
      return
    }

    if (isIdle) {
      const shouldLogSleep = isAsleep && !autoStateRef.current.sleepLogged
      if (!autoStateRef.current.idle || shouldLogSleep) {
        autoStateRef.current = {
          idle: true,
          sleepLogged: autoStateRef.current.sleepLogged || isAsleep
        }
        silentSubmitStatus({
          status: 'away',
          custom_status: isAsleep
            ? 'Away - Sleep/lock detected'
            : 'Away - Idle (no activity 10+ min)'
        })
      }
      return
    }

    if (autoStateRef.current.idle) {
      autoStateRef.current = { idle: false, sleepLogged: false }
      silentSubmitStatus({ status: 'active', custom_status: 'Active - resumed' })
      resetActivityTracker()
    }
  }, [idleTrackerEnabled, isAsleep, isIdle, resetActivityTracker, silentSubmitStatus])

  useEffect(() => {
    if (!hasActiveWFHToday) return undefined

    const handleFocusRefresh = () => {
      refetchAttendance()
      refetchStatus()
    }

    window.addEventListener('focus', handleFocusRefresh)
    return () => window.removeEventListener('focus', handleFocusRefresh)
  }, [hasActiveWFHToday, refetchAttendance, refetchStatus])

  const previewCalc = useMemo(() => {
    if (!form.start_date || !form.end_date) return { workingDays: 0, calendarDays: 0, valid: false, inverted: false }
    if (form.end_date < form.start_date) return { workingDays: 0, calendarDays: 0, valid: false, inverted: true }
    const { workingDays, calendarDays } = countLeaveWorkingDays(
      form.start_date,
      form.end_date,
      holidaySet,
      bypassSaturdayRule,
      false,
    )
    return { workingDays, calendarDays, valid: true, inverted: false }
  }, [form.start_date, form.end_date, holidaySet, bypassSaturdayRule])

  const zeroWorkingDays = previewCalc.valid && !previewCalc.inverted && previewCalc.workingDays === 0

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!form.start_date || !form.end_date || !form.reason.trim()) {
      toast('Fill all fields.', 'error')
      return
    }
    if (form.end_date < form.start_date) {
      toast('Start date cannot be after end date.', 'error')
      return
    }
    if (zeroWorkingDays) {
      toast('Selected dates fall only on weekends or company holidays.', 'error')
      return
    }

    try {
      const res = await createWFHRequest({ ...form, reason: form.reason.trim() }).unwrap()
      toast(res.message || 'Work from home request submitted.', 'success')
      setShowForm(false)
      setForm({ start_date: '', end_date: '', reason: '' })
      setPage(1)
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to submit.', 'error')
    }
  }

  const handleCancelWfh = async (id: string) => {
    setCancellingId(id)
    try {
      await cancelWFHRequest(id).unwrap()
      toast('Pending WFH request cancelled.', 'success')
      if (viewWFH?.id === id) setViewWFH(null)
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Unable to cancel WFH request.', 'error')
    } finally {
      setCancellingId(null)
    }
  }

  const handleManualStatus = async (status) => {
    const messages = {
      active: 'Active - manual override',
      meeting: 'In Meeting - manual override',
      break: 'On Break - manual override',
    }

    try {
      if (status === 'active') {
        autoStateRef.current = { idle: false, sleepLogged: false }
        resetActivityTracker()
      }
      await submitWFHStatus({ status, custom_status: messages[status] }).unwrap()
      refetchStatus()
      toast('WFH status updated.', 'success')
    } catch (err: any) {
      toast(err.data?.message || 'Failed to update status.', 'error')
    }
  }

  const refreshAll = () => {
    load()
    if (hasActiveWFHToday) {
      refetchStatus()
      refetchAttendance()
    }
  }

  const stats = useMemo(() => {
    let approved = 0
    let pending = 0
    let rejected = 0
    if (Array.isArray(requests)) {
      requests.forEach(r => {
        if (r.status === 'approved') approved++
        else if (r.status === 'pending') pending++
        else if (r.status === 'rejected') rejected++
      })
    }
    return { total: pagination?.total || requests.length, approved, pending, rejected }
  }, [requests, pagination])

  const totalPages = pagination ? Math.ceil((pagination.total || requests.length) / PER_PAGE) : 1

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <style>{`
        @keyframes pulse-dot {
          0% { transform: scale(0.95); opacity: 0.6; }
          50% { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(0.95); opacity: 0.6; }
        }
        .wfh-proof-card {
          display: grid;
          grid-template-columns: minmax(0, 1.2fr) minmax(280px, 0.8fr);
          gap: 16px;
          margin-bottom: 20px;
        }
        @media (max-width: 900px) {
          .wfh-proof-card { grid-template-columns: 1fr; }
        }
      `}</style>

      {/* Top Hero Toolbar Card */}
      <div className="card" style={{ padding: '20px 24px', borderRadius: '20px', border: '1px solid var(--border)', background: 'var(--bg-card)', boxShadow: 'var(--shadow-sm)', display: 'flex', flexDirection: 'column', gap: 16 }}>
        
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14 }}>
          {/* Title & Subtitle */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 44, height: 44, borderRadius: '14px', background: 'linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 14px rgba(6, 182, 212, 0.35)', flexShrink: 0 }}>
              <Briefcase size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--text)', fontFamily: 'Outfit, sans-serif' }}>Work From Home Portal</h2>
              <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' }}>Manage your remote requests, shift attendance, and real-time activity verification</p>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-secondary" onClick={refreshAll} title="Refresh WFH requests">
              <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
            </button>
            <button className="btn btn-primary" onClick={() => setShowForm(true)} style={{ borderRadius: '12px', padding: '9px 18px', fontWeight: 700 }}>
              <Plus size={16} /> Request Work From Home
            </button>
          </div>
        </div>

        {/* 3 Metric Pills */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <div style={{ background: 'var(--surface-2)', padding: '10px 14px', borderRadius: '12px', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
            <FileText size={18} style={{ color: 'var(--primary)' }} />
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Total Requests</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text)' }}>{stats.total}</div>
            </div>
          </div>

          <div style={{ background: 'var(--surface-2)', padding: '10px 14px', borderRadius: '12px', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
            <CheckCircle size={18} style={{ color: 'var(--success)' }} />
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Approved</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--success)' }}>{stats.approved}</div>
            </div>
          </div>

          <div style={{ background: 'var(--surface-2)', padding: '10px 14px', borderRadius: '12px', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
            <Clock size={18} style={{ color: 'var(--warning)' }} />
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Pending</div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--warning)' }}>{stats.pending}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Active WFH Shift Today */}
      {hasActiveWFHToday && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <WFHAttendancePanel />

          <div className="wfh-proof-card">
            {/* Real-time Activity Tracker */}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16, borderTop: `4px solid ${statusMeta.color}`, borderRadius: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, alignItems: 'flex-start' }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <div style={{ width: 42, height: 42, borderRadius: 10, background: statusMeta.bg, color: statusMeta.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <StatusIcon size={21} />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Automatic Activity Tracker</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <span style={{ width: 9, height: 9, borderRadius: '50%', background: statusMeta.color, animation: visibleStatus === 'active' ? 'pulse-dot 1.8s infinite ease-in-out' : 'none' }} />
                      <strong style={{ color: statusMeta.color, fontSize: '14px' }}>{statusMeta.label}</strong>
                    </div>
                  </div>
                </div>
                <span className="status-badge" style={{ background: statusMeta.bg, color: statusMeta.color, border: `1px solid ${statusMeta.color}`, borderRadius: '99px', fontSize: '11px', padding: '3px 10px' }}>
                  {todayIstDateString()}
                </span>
              </div>

              <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>Current Evidence</div>
                <div style={{ color: 'var(--text)', fontSize: '13px', lineHeight: 1.45 }}>{currentStatusText}</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                <div style={{ background: 'var(--surface-2)', borderRadius: 10, padding: 12, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>Since Activity</div>
                  <strong style={{ color: isIdle ? 'var(--danger)' : 'var(--text)', display: 'flex', alignItems: 'center', gap: 6, fontSize: '13px' }}>
                    <MousePointer2 size={14} /> {formatRelativeSeconds(secondsSinceActivity)}
                  </strong>
                </div>
                <div style={{ background: 'var(--surface-2)', borderRadius: 10, padding: 12, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>Productive Time</div>
                  <strong style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6, fontSize: '13px' }}>
                    <Timer size={14} /> {secsToHHMM(Math.floor(liveTimers.productive || 0))}
                  </strong>
                </div>
                <div style={{ background: 'var(--surface-2)', borderRadius: 10, padding: 12, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>Break Exemptions</div>
                  <strong style={{ color: 'var(--text)', fontSize: '11.5px' }}>
                    {exemptWindows.length > 0
                      ? exemptWindows.map(w => `${w.start}-${w.end}`).join(' · ')
                      : 'Disabled'}
                  </strong>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                {[
                  { status: 'active', label: 'Active', Icon: Activity },
                  { status: 'meeting', label: 'In Meeting', Icon: Briefcase },
                  { status: 'break', label: 'On Break', Icon: Coffee },
                ].map(({ status, label, Icon }) => (
                  <button
                    key={status}
                    type="button"
                    className={`btn btn-sm ${visibleStatus === status ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handleManualStatus(status)}
                    disabled={updatingStatus || !idleTrackerEnabled}
                    title={!idleTrackerEnabled ? 'Available only while actively checked in and unpaused' : undefined}
                    style={{ borderRadius: '8px', fontSize: '12px' }}
                  >
                    <Icon size={13} /> {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Today's Timeline Feed */}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, borderRadius: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <h3 className="card-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8, fontSize: '14px' }}>
                  <Clock size={15} style={{ color: 'var(--primary)' }} /> Today's Activity Timeline
                </h3>
                <button className="btn btn-sm btn-secondary" onClick={() => refetchStatus()} style={{ borderRadius: '8px', padding: '4px 8px' }}>
                  <RefreshCw size={12} />
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                {timelineToday.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '24px 4px', textAlign: 'center' }}>
                    No proof events recorded yet today.
                  </div>
                ) : (
                  timelineToday.map((log) => {
                    const meta = STATUS_META[log.status] || STATUS_META.offline
                    return (
                      <div key={log.id} style={{ display: 'grid', gridTemplateColumns: '65px auto', gap: 10, padding: '8px 10px', background: 'var(--surface-2)', borderRadius: 8, borderLeft: `3px solid ${meta.color}` }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>{log.created_at}</span>
                        <div style={{ minWidth: 0 }}>
                          <span className="status-badge" style={{ background: meta.bg, color: meta.color, fontSize: 10, padding: '1px 6px', marginBottom: 2 }}>
                            {meta.label}
                          </span>
                          <div style={{ fontSize: 12, color: 'var(--text)', marginTop: 2, overflowWrap: 'anywhere' }}>{log.custom_status}</div>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WFH Requests History Table Card */}
      <div className="card" style={{ padding: 0, overflow: 'hidden', borderRadius: '18px', border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)' }}>
        
        {/* Table Header */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface-2)' }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: 'var(--text)', fontFamily: 'Outfit, sans-serif' }}>
            My WFH Requests
          </h3>
          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', background: 'var(--bg-card)', padding: '3px 10px', borderRadius: '99px', border: '1px solid var(--border)' }}>
            {pagination ? `${pagination.total} Total` : `${requests.length} Total`}
          </span>
        </div>

        {loading ? (
          <div className="loading-container" style={{ padding: '60px 0' }}><div className="spinner" /></div>
        ) : requests.length === 0 ? (
          <div className="table-empty" style={{ padding: '60px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
            <p style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>No Work From Home requests submitted yet.</p>
          </div>
        ) : (
          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--border)' }}>
                  <th style={{ padding: '13px 16px', fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>Dates & Duration</th>
                  <th style={{ padding: '13px 16px', fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>Days</th>
                  <th style={{ padding: '13px 16px', fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>Reason</th>
                  <th style={{ padding: '13px 16px', fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>Status</th>
                  <th style={{ padding: '13px 16px', textAlign: 'right', fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.map(request => (
                  <tr
                    key={request.id}
                    style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.12s ease' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    {/* Dates */}
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Calendar size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text)' }}>
                          {request.start_date} <span style={{ color: 'var(--text-muted)' }}>→</span> {request.end_date}
                        </span>
                      </div>
                    </td>

                    {/* Working Days */}
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>
                        {formatDaysLabel(request.working_days ?? 0)}
                      </span>
                      {Number(request.calendar_days ?? 0) > Number(request.working_days ?? 0) && (
                        <span className="block text-[11px] text-slate-400 mt-0.5">
                          {request.calendar_days} cal
                        </span>
                      )}
                    </td>

                    {/* Reason */}
                    <td style={{ padding: '12px 16px', maxWidth: 280 }}>
                      <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }} title={request.reason}>
                        {request.reason}
                      </span>
                    </td>

                    {/* Status Badge */}
                    <td style={{ padding: '12px 16px' }}>
                      <span className={`status-badge status-${request.status}`} style={{ textTransform: 'capitalize', fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '99px' }}>
                        {request.status}
                      </span>
                    </td>

                    {/* Actions Column */}
                    <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '5px 12px',
                            borderRadius: '8px',
                            fontWeight: 700,
                            fontSize: '12px',
                            color: 'var(--primary)',
                            background: 'var(--surface-2)',
                            border: '1px solid var(--border)',
                            cursor: 'pointer',
                          }}
                          onClick={() => setViewWFH(request)}
                          title="View request details"
                        >
                          <Eye size={14} style={{ color: 'var(--primary)', stroke: 'var(--primary)' }} />
                          <span>View</span>
                        </button>
                        {request.status === 'pending' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger btn-icon"
                            disabled={cancellingId === request.id}
                            onClick={() => void handleCancelWfh(request.id)}
                            title="Cancel pending request"
                            aria-label="Cancel pending request"
                          >
                            <Ban size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination */}
            {pagination && totalPages > 1 && (
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'12px 20px', borderTop:'1px solid var(--border)', background:'var(--bg-card)' }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  Page {page} of {totalPages} &nbsp;·&nbsp; {pagination.total} requests
                </span>
                <div style={{ display:'flex', gap: 6, alignItems:'center' }}>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(1)} disabled={page === 1} aria-label="First page">«</button>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(page - 1)} disabled={page === 1} aria-label="Previous page">
                    <ChevronLeft size={14} />
                  </button>
                  <span style={{ fontSize: 13, padding: '0 8px' }}>{page}</span>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(page + 1)} disabled={page >= totalPages} aria-label="Next page">
                    <ChevronRight size={14} />
                  </button>
                  <button className="btn btn-sm btn-secondary" onClick={() => setPage(totalPages)} disabled={page >= totalPages} aria-label="Last page">»</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* View Request Details Modal (aligned with Leave Request Details) */}
      {viewWFH && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="WFH Request Details"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setViewWFH(null)}
        >
          <div
            onClick={event => event.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-32px)]"
          >
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200/80 dark:border-cyan-800/70 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                  <FileText size={17} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
                    WFH Request Details
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 m-0 leading-snug">
                    {viewWFH.created_at ? `Submitted ${viewWFH.created_at}` : 'Remote work summary & status'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewWFH(null)}
                aria-label="Close details"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Calendar size={12} /> Date Range
                  </span>
                  <span className="text-sm font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                    {viewWFH.start_date === viewWFH.end_date
                      ? viewWFH.start_date
                      : `${viewWFH.start_date} → ${viewWFH.end_date}`}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Clock size={12} /> Working Days
                  </span>
                  <div>
                    <span className="text-sm font-bold text-slate-900 dark:text-white block">
                      {formatDaysLabel(viewWFH.working_days ?? 0)}
                    </span>
                    {Number(viewWFH.calendar_days ?? 0) > Number(viewWFH.working_days ?? 0) && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        {viewWFH.calendar_days} calendar days total
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-2 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <CheckCircle size={12} /> Approval Status
                  </span>
                  <span className={`status-badge status-${viewWFH.status}`}>{viewWFH.status}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 space-y-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <FileText size={12} /> Reason for WFH
                </span>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words max-h-40 overflow-y-auto m-0">
                  {viewWFH.reason}
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
              <button type="button" className="btn btn-secondary" onClick={() => setViewWFH(null)}>
                Close
              </button>
              {viewWFH.status === 'pending' && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={cancellingId === viewWFH.id}
                  onClick={() => void handleCancelWfh(viewWFH.id)}
                >
                  {cancellingId === viewWFH.id ? 'Cancelling...' : 'Cancel Request'}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Apply for Work From Home Modal */}
      {showForm && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Apply for Work From Home"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => !submitting && setShowForm(false)}
        >
          <div
            onClick={event => event.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-32px)]"
          >
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200/80 dark:border-cyan-800/70 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                  <Plus size={17} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
                    Apply for Work From Home
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 m-0 leading-snug">
                    Select working dates and provide your remote work reason
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setShowForm(false)}
                aria-label="Close form"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="p-6 space-y-4 overflow-y-auto">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="form-group m-0">
                    <label className="form-label" htmlFor="start-date">Start Date <span className="text-rose-500">*</span></label>
                    <input
                      type="date"
                      className="form-input"
                      id="start-date"
                      value={form.start_date}
                      onChange={event => {
                        const val = event.target.value
                        setForm(prev => ({
                          ...prev,
                          start_date: val,
                          end_date: !prev.end_date || prev.end_date < val ? val : prev.end_date,
                        }))
                      }}
                      required
                    />
                  </div>
                  <div className="form-group m-0">
                    <label className="form-label" htmlFor="end-date">End Date <span className="text-rose-500">*</span></label>
                    <input
                      type="date"
                      className="form-input"
                      id="end-date"
                      min={form.start_date || undefined}
                      value={form.end_date}
                      onChange={event => setForm(prev => ({ ...prev, end_date: event.target.value }))}
                      required
                    />
                  </div>
                </div>

                {previewCalc.valid && !previewCalc.inverted && (
                  <div
                    className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
                      zeroWorkingDays
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                        : 'bg-cyan-50 dark:bg-cyan-950/35 border-cyan-200/80 dark:border-cyan-800/60 text-cyan-900 dark:text-cyan-200'
                    }`}
                  >
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <div>
                      {zeroWorkingDays ? (
                        <span>
                          Selected dates contain <strong>0 working days</strong> (only Sundays, off-Saturdays, or company holidays).
                        </span>
                      ) : (
                        <span>
                          Working Duration: <strong>{formatDaysLabel(previewCalc.workingDays)}</strong>
                          {previewCalc.calendarDays > previewCalc.workingDays && (
                            <span> ({previewCalc.calendarDays} calendar days, excluding weekends &amp; holidays)</span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="form-group m-0">
                  <label className="form-label" htmlFor="wfh-reason">Reason for Remote Work <span className="text-rose-500">*</span></label>
                  <textarea
                    className="form-textarea"
                    id="wfh-reason"
                    rows={3}
                    value={form.reason}
                    onChange={event => setForm({ ...form, reason: event.target.value })}
                    placeholder="Explain why you need to work from home..."
                    required
                  />
                </div>
              </div>

              <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)} disabled={submitting}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting || zeroWorkingDays}>
                  {submitting ? 'Submitting Request...' : 'Submit WFH Request'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
