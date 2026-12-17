'use client';

import React from 'react';
import { useState, useEffect } from 'react'
import { LogIn, LogOut, Timer, Moon, Play, Clock, Lock } from 'lucide-react'
import { DEFAULT_REQUIRED_WORK_SECONDS } from '@hrms/shared'
import useAttendanceTimer from '@/features/attendance/hooks/useAttendanceTimer'
import {
  useGetDashboardQuery,
  useGetAttendanceSettingsQuery,
  useGetWFHMyStatusTodayQuery,
  useCheckinMutation,
  useCheckoutMutation,
  useEndBreakMutation,
  useRequestCheckoutUndoMutation,
  useRequestEarlyCheckoutMutation,
  useRequestSleepModeMutation,
  useResumeSleepModeMutation,
} from '@/hooks/api'
import {
  nowIST,
  timeToSecs,
  secsToHHMM,
  secsToWorked,
  displayWorkedHours,
  fmtTime,
  DEFAULT_CFG,
  mergeAttendanceSettings,
} from '@/features/attendance/utils/attendanceHelpers'
import { useToast } from '@/App'

export default function WFHAttendancePanel() {
  const { toast } = useToast()
  const [clock, setClock] = useState(nowIST())
  const [checking, setChecking] = useState(false)

  const { data: dashboardRes, refetch: load } = useGetDashboardQuery(undefined, {
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })
  const { data: attSettingsRes, refetch: refetchSettings } = useGetAttendanceSettingsQuery(undefined, {
    pollingInterval: 60000,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })
  const { data: myStatusRes, refetch: refetchMyStatus } = useGetWFHMyStatusTodayQuery(undefined, {
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })

  const [checkinApi] = useCheckinMutation()
  const [checkoutApi] = useCheckoutMutation()
  const [endBreakApi, { isLoading: endingBreak }] = useEndBreakMutation()
  const [requestEarlyCheckoutApi, { isLoading: requestingEarlyCheckout }] = useRequestEarlyCheckoutMutation()
  const [requestCheckoutUndoApi, { isLoading: requestingCheckoutUndo }] = useRequestCheckoutUndoMutation()
  const [requestSleepModeApi, { isLoading: requestingSleepMode }] = useRequestSleepModeMutation()
  const [resumeSleepModeApi, { isLoading: resumingSleepMode }] = useResumeSleepModeMutation()
  const [checkoutUndoSent, setCheckoutUndoSent] = useState(false)
  const [showEarlyModal, setShowEarlyModal] = useState(false)
  const [earlyReason, setEarlyReason] = useState('')
  const [showSleepModal, setShowSleepModal] = useState(false)
  const [sleepReason, setSleepReason] = useState('')

  useEffect(() => {
    const clockInterval = window.setInterval(() => {
      setClock(nowIST())
    }, 1000)
    return () => window.clearInterval(clockInterval)
  }, [])
  useEffect(() => {
    const onAttendanceChanged = () => {
      load()
      refetchSettings()
      refetchMyStatus()
    }
    window.addEventListener('attendance-changed', onAttendanceChanged)
    return () => window.removeEventListener('attendance-changed', onAttendanceChanged)
  }, [load, refetchSettings, refetchMyStatus])

  const data = dashboardRes?.data
  const today = data?.today_attendance
  const activeBreakSession = data?.active_break_session
  
  const cfg = mergeAttendanceSettings(DEFAULT_CFG, data?.attendance_settings, attSettingsRes)

  const nowSecs        = clock.getHours() * 3600 + clock.getMinutes() * 60 + clock.getSeconds()
  const openSecs       = timeToSecs(cfg.checkin_open)
  const closeSecs      = timeToSecs(cfg.checkin_close)

  const isCheckedIn = !!today?.check_in
  const isCheckedOut = !!today?.check_out
  const isAbsent = today?.status === 'absent' || today?.status === 'leave' || today?.status === 'holiday'
  const wfhLiveTimer = useAttendanceTimer(isCheckedIn && !isAbsent ? today : null)
  const requiredWorkSecs =
    Number(today?.required_work_seconds) > 0
      ? Number(today.required_work_seconds)
      : DEFAULT_REQUIRED_WORK_SECONDS
  const remainingWorkSecs = Math.max(0, requiredWorkSecs - wfhLiveTimer.productive)
  const checkoutUnlocked = wfhLiveTimer.productive >= requiredWorkSecs
  const pendingEarlyCheckout = data?.pending_early_checkout_request || null
  const canRequestCheckin = today?.status === 'absent' && today?.source === 'automatic' && !today?.check_in
  const canRequestCheckoutUndo = isCheckedOut && !today?.hr_force_stopped
  const onBreak = !isCheckedOut && Boolean(
    activeBreakSession ||
    today?.active_activity_type === 'lunch' ||
    today?.active_activity_type === 'break'
  )
  const sleepReq = myStatusRes?.data?.sleep_request || null
  const lateQuota = data?.late_checkin_quota || null

  const isBeforeCheckinOpen = !today && nowSecs < openSecs
  const inCheckinWindow  = nowSecs >= openSecs && nowSecs <= closeSecs
  const windowClosed     = (!today || canRequestCheckin) && nowSecs > closeSecs
  const hasPendingLateCheckin = Boolean(lateQuota?.has_pending_today ?? lateQuota?.requested_today)
  const lateQuotaExhausted = windowClosed && !hasPendingLateCheckin && lateQuota && Number(lateQuota.remaining ?? 0) <= 0
  const timeStr = clock.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })
  const dateStr = clock.toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Kolkata' })

  const handleCheckin = async () => {
    setChecking(true)
    let payload: any = {
      work_mode: 'wfh',
      device: navigator.userAgent || 'WFH Web',
      user_agent: navigator.userAgent || '',
      platform: navigator.platform || '',
      language: navigator.language || '',
      screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    }
    if ("geolocation" in navigator) {
      try {
        const pos = await new Promise<any>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 12000,
            maximumAge: 0,
          })
        })
        payload.lat = pos.coords.latitude
        payload.lng = pos.coords.longitude
        payload.accuracy = pos.coords.accuracy
      } catch (err: any) {
        toast('Location access denied. Checking in without location.', 'warning')
      }
    }
    try {
      const r = await checkinApi(payload).unwrap()
      if (r?.success === false) {
        toast(r.message || 'Late check-in approval request sent to HR.', 'warning')
      } else {
        toast(r.message || 'Checked in!', 'success')
      }
      window.dispatchEvent(new Event('attendance-changed'))
    }
    catch (e: any) {
      toast(e.data?.message || e.message || 'Check-in failed', 'error')
    } finally {
      setChecking(false)
    }
  }

  const handleCheckout = async () => {
    if (activeBreakSession) {
      toast('Cannot check out during an active break. Your timer will resume automatically when the break ends.', 'error')
      return
    }
    if (!checkoutUnlocked) {
      toast(
        `Check-out unlocks once you complete your 8-hour working quota (${secsToWorked(remainingWorkSecs)} remaining).`,
        'warning',
      )
      return
    }
    if (!window.confirm('Are you sure you want to check out now?')) return
    setChecking(true)
    try {
      const r = await checkoutApi({ reason: 'WFH End' }).unwrap()
      toast(r.message || 'Checked out!', 'success')
      window.dispatchEvent(new Event('attendance-changed'))
    }
    catch (e: any) {
      toast(e.data?.message || e.message || 'Check-out failed', 'error')
    } finally {
      setChecking(false)
    }
  }

  const handleSubmitEarlyCheckout = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = earlyReason.trim()
    if (clean.length < 3) {
      toast('Please enter a reason (at least 3 characters).', 'error')
      return
    }
    try {
      const r = await requestEarlyCheckoutApi({ reason: clean }).unwrap()
      toast(r?.message || 'Early check-out request sent to HR.', 'success')
      setShowEarlyModal(false)
      setEarlyReason('')
      window.dispatchEvent(new Event('attendance-changed'))
      load()
    } catch (err: any) {
      toast(err?.data?.message || 'Failed to send early check-out request.', 'error')
    }
  }

  const handleSubmitSleepMode = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = sleepReason.trim()
    if (clean.length < 3) {
      toast('Please enter a reason (at least 3 characters) for Sleep Mode.', 'error')
      return
    }
    try {
      const r = await requestSleepModeApi({ reason: clean }).unwrap()
      toast(r?.message || 'Sleep Mode requested. HR has been notified.', 'success')
      setShowSleepModal(false)
      setSleepReason('')
      window.dispatchEvent(new Event('attendance-changed'))
      load()
      refetchMyStatus()
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Failed to request Sleep Mode.', 'error')
    }
  }

  const handleEndBreak = async () => {
    if (endingBreak) return
    try {
      const r = await endBreakApi().unwrap()
      toast(r?.message || 'Break ended. Work timer resumed.', 'success')
      window.dispatchEvent(new Event('attendance-changed'))
      load()
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Unable to end break.', 'error')
    }
  }

  const handleResumeSleepMode = async () => {
    try {
      const r = await resumeSleepModeApi().unwrap()
      toast(r?.message || 'Work timer resumed.', 'success')
      window.dispatchEvent(new Event('attendance-changed'))
      load()
      refetchMyStatus()
    } catch (err: any) {
      toast(err?.data?.message || err?.message || 'Failed to resume from Sleep Mode.', 'error')
    }
  }

  const isSleepPaused = Boolean(today?.is_paused && today?.paused_by === 'sleep_request')
  const isHrOnlyPaused = Boolean((today?.is_paused || today?.hr_timer_paused) && today?.paused_by !== 'sleep_request')

  let activeStateLabel = 'Not Checked In'
  if (isCheckedOut) activeStateLabel = 'Checked Out'
  else if (isAbsent) activeStateLabel = 'Absent'
  else if (isCheckedIn) {
    if (isSleepPaused) {
      activeStateLabel =
        sleepReq?.status === 'pending'
          ? 'Sleep Mode Pending HR Approval'
          : 'Sleep Mode Approved (Timer Paused)'
    } else if (isHrOnlyPaused) {
      activeStateLabel = 'Timer Paused'
    } else if (activeBreakSession?.break_type === 'lunch') activeStateLabel = 'Lunch Break Active'
    else if (activeBreakSession?.break_type === 'evening') activeStateLabel = 'Evening Break Active'
    else if (activeBreakSession?.break_type === 'manual') activeStateLabel = 'Manual Break Active'
    else activeStateLabel = 'Working'
  }

  useEffect(() => {
    if (!isCheckedIn || isCheckedOut) return
    const nowMs = Date.now()
    const istDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    const candidates: number[] = []
    for (const hm of [cfg.lunch_start, cfg.lunch_end, cfg.evening_start, cfg.evening_end]) {
      const clean = String(hm || '').slice(0, 5)
      if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clean)) {
        const dt = new Date(`${istDate}T${clean}:00+05:30`)
        if (!Number.isNaN(dt.getTime()) && dt.getTime() > nowMs) candidates.push(dt.getTime())
      }
    }
    if (activeBreakSession?.expected_end_at) {
      const parsedEnd = new Date(String(activeBreakSession.expected_end_at).replace(' ', 'T') + (String(activeBreakSession.expected_end_at).includes('+') || String(activeBreakSession.expected_end_at).includes('Z') ? '' : '+05:30'))
      if (!Number.isNaN(parsedEnd.getTime()) && parsedEnd.getTime() > nowMs) {
        candidates.push(parsedEnd.getTime())
      }
    }
    if (candidates.length === 0) return
    const delayMs = Math.max(250, Math.min(...candidates) - nowMs + 300)
    if (delayMs > 24 * 60 * 60 * 1000) return
    const timer = window.setTimeout(() => {
      load()
      window.dispatchEvent(new Event('attendance-changed'))
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [isCheckedIn, isCheckedOut, cfg.lunch_start, cfg.lunch_end, cfg.evening_start, cfg.evening_end, activeBreakSession?.expected_end_at, load])

  return (
    <div className="card" style={{ marginBottom: 20, borderRadius: '20px', padding: '24px', border: '1px solid var(--border)', background: 'var(--surface-1, var(--bg-card))', boxShadow: 'var(--shadow-sm)' }}>
      
      {/* Top Header info */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)', background: 'var(--surface-2)', padding: '4px 10px', borderRadius: '99px', border: '1px solid var(--border)' }}>
          <Clock size={12} style={{ color: 'var(--primary)' }} /> India Standard Time (IST)
        </div>
        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>{dateStr}</span>
      </div>

      {/* Center Digital Clock & Status Badge */}
      <div style={{ textAlign: 'center', margin: '10px 0 20px' }}>
        <div style={{ fontSize: '38px', fontWeight: 900, fontFamily: 'Outfit, sans-serif', color: 'var(--text)', letterSpacing: '-0.02em', lineHeight: 1 }}>
          {timeStr}
        </div>
        <div style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 14px', borderRadius: '99px', fontSize: '12px', fontWeight: 700, background: isCheckedOut ? 'rgba(239, 68, 68, 0.12)' : isCheckedIn ? 'rgba(16, 185, 129, 0.12)' : 'rgba(107, 114, 128, 0.12)', color: isCheckedOut ? 'var(--danger)' : isCheckedIn ? 'var(--success)' : 'var(--text-secondary)', border: `1px solid ${isCheckedOut ? 'rgba(239, 68, 68, 0.3)' : isCheckedIn ? 'rgba(16, 185, 129, 0.3)' : 'var(--border)'}` }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: isCheckedOut ? 'var(--danger)' : isCheckedIn ? 'var(--success)' : 'var(--text-secondary)', display: 'inline-block' }} />
          {activeStateLabel}
        </div>
      </div>

      {/* Main Punch Action Button */}
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 20 }}>
        {onBreak ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div
              style={{
                minWidth: 240,
                padding: '12px 24px',
                fontSize: '14px',
                fontWeight: 700,
                borderRadius: '14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                background: 'rgba(245, 158, 11, 0.14)',
                color: '#b45309',
                border: '1px solid rgba(245, 158, 11, 0.35)',
              }}
            >
              <Timer size={18} />
              <span>
                {activeBreakSession?.expected_end_at
                  ? `On Break · Work timer auto-resumes at ${fmtTime(activeBreakSession.expected_end_at)}`
                  : 'On Break · Work timer auto-resumes when break ends'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleEndBreak}
              disabled={endingBreak}
              style={{
                padding: '12px 22px',
                fontSize: '14px',
                fontWeight: 800,
                borderRadius: '14px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                background: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
                border: 'none',
              }}
            >
              <Play size={16} fill="currentColor" />
              {endingBreak ? 'Ending Break...' : 'End Break'}
            </button>
          </div>
        ) : isSleepPaused ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div
              style={{
                minWidth: 240,
                padding: '12px 20px',
                fontSize: '13.5px',
                fontWeight: 700,
                borderRadius: '14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                background: 'rgba(99, 102, 241, 0.12)',
                color: '#4f46e5',
                border: '1px solid rgba(99, 102, 241, 0.3)',
              }}
            >
              <Moon size={18} />
              <span>
                {sleepReq?.status === 'pending'
                  ? 'Sleep Mode Pending HR Approval · Work timer paused'
                  : 'Sleep Mode Approved · Work timer paused'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleResumeSleepMode}
              disabled={resumingSleepMode}
              style={{
                padding: '12px 20px',
                fontSize: '14px',
                fontWeight: 700,
                borderRadius: '14px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                background: 'linear-gradient(135deg, #4f46e5 0%, #4338ca 100%)',
                border: 'none',
                color: '#fff',
              }}
            >
              <Play size={16} />
              {resumingSleepMode
                ? 'Resuming...'
                : sleepReq?.status === 'pending'
                  ? 'Cancel Sleep & Resume'
                  : 'Resume Work'}
            </button>
          </div>
        ) : isHrOnlyPaused ? (
          <div
            style={{
              minWidth: 240,
              padding: '12px 24px',
              fontSize: '14px',
              fontWeight: 700,
              borderRadius: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              background: 'rgba(245, 158, 11, 0.14)',
              color: '#b45309',
              border: '1px solid rgba(245, 158, 11, 0.35)',
            }}
          >
            <Clock size={18} />
            <span>{today?.hr_pause_reason || today?.pause_reason || 'Timer paused by HR'}</span>
          </div>
        ) : isCheckedIn && !isCheckedOut ? (
          checkoutUnlocked ? (
            <button
              type="button"
              className="btn btn-danger"
              style={{ minWidth: 200, padding: '12px 28px', fontSize: '15px', fontWeight: 800, borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, boxShadow: '0 4px 16px rgba(239, 68, 68, 0.3)' }}
              onClick={handleCheckout}
              disabled={checking}
            >
              <LogOut size={18} /> {checking ? 'Checking Out...' : 'Check Out (End Shift)'}
            </button>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <button
                type="button"
                disabled
                title="Check-out opens only after completing 8 hours of productive work."
                style={{
                  minWidth: 230,
                  padding: '12px 22px',
                  fontSize: '14px',
                  fontWeight: 700,
                  borderRadius: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  background: 'var(--surface-2)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)',
                  cursor: 'not-allowed',
                }}
              >
                <Lock size={16} /> Check Out Locked · {secsToWorked(remainingWorkSecs)} to 8h
              </button>
              {pendingEarlyCheckout ? (
                <div
                  style={{
                    padding: '12px 18px',
                    fontSize: '13px',
                    fontWeight: 700,
                    borderRadius: '14px',
                    background: 'rgba(245, 158, 11, 0.14)',
                    color: '#b45309',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                  }}
                >
                  Early Check-Out Pending HR Approval
                </div>
              ) : (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEarlyReason('')
                    setShowEarlyModal(true)
                  }}
                  style={{
                    padding: '12px 18px',
                    fontSize: '13.5px',
                    fontWeight: 700,
                    borderRadius: '14px',
                    background: 'rgba(245, 158, 11, 0.14)',
                    color: '#b45309',
                    border: '1px solid rgba(245, 158, 11, 0.4)',
                    cursor: 'pointer',
                  }}
                >
                  Request Early Check-Out
                </button>
              )}
            </div>
          )
        ) : isCheckedOut ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-2)', padding: '10px 20px', borderRadius: '12px' }}>
              Shift Ended for Today
            </div>
            {canRequestCheckoutUndo && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={requestingCheckoutUndo || checkoutUndoSent}
                onClick={async () => {
                  try {
                    await requestCheckoutUndoApi().unwrap()
                    setCheckoutUndoSent(true)
                    toast('Check-out undo request sent to HR.', 'success')
                    load()
                  } catch (e: any) {
                    toast(e?.data?.message || 'Failed to request check-out undo.', 'error')
                  }
                }}
                style={{ padding: '10px 18px', fontSize: '13px', fontWeight: 700, borderRadius: '12px' }}
              >
                {requestingCheckoutUndo
                  ? 'Sending Request...'
                  : checkoutUndoSent
                    ? 'Undo Request Sent to HR'
                    : 'Request Check-Out Undo'}
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ minWidth: 220, padding: '12px 30px', fontSize: '15px', fontWeight: 800, borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', boxShadow: '0 6px 20px rgba(16, 185, 129, 0.35)', border: 'none' }}
              onClick={handleCheckin}
              disabled={checking || (isAbsent && !canRequestCheckin) || isBeforeCheckinOpen || hasPendingLateCheckin || Boolean(lateQuotaExhausted)}
            >
              <LogIn size={18} />{' '}
              {checking
                ? 'Checking in...'
                : hasPendingLateCheckin
                  ? 'Late Check-In Pending HR'
                  : windowClosed
                    ? 'Request Late Check-In'
                    : 'Check In for WFH'}
            </button>
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)', textAlign: 'center' }}>
              {isBeforeCheckinOpen
                ? `Check-in window opens at ${fmtTime(cfg.checkin_open)} IST`
                : inCheckinWindow
                  ? `Standard window open until ${fmtTime(cfg.checkin_close)} IST`
                  : hasPendingLateCheckin
                    ? `Late check-in request sent to HR (${lateQuota?.remaining ?? 0} monthly quota left).`
                    : lateQuotaExhausted
                      ? 'Monthly late check-in quota exhausted.'
                      : windowClosed
                        ? `Standard window closed at ${fmtTime(cfg.checkin_close)} IST · clicking submits HR approval request`
                        : ''}
            </span>
          </div>
        )}
      </div>

      {/* WFH Controls: Automatic Breaks Notice & Sleep Mode Request */}
      {isCheckedIn && !isCheckedOut && !onBreak && (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 14,
            marginTop: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            Scheduled lunch ({fmtTime(cfg.lunch_start)}–{fmtTime(cfg.lunch_end)}) &amp; tea break ({fmtTime(cfg.evening_start)}–{fmtTime(cfg.evening_end)}) pause and resume automatically.
          </span>
          {!isSleepPaused && !isHrOnlyPaused && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => {
                setSleepReason('')
                setShowSleepModal(true)
              }}
              disabled={requestingSleepMode}
              style={{ borderRadius: '10px', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Moon size={14} /> Request Sleep Mode
            </button>
          )}
        </div>
      )}

      {/* Inline Sleep Mode Request Panel */}
      {showSleepModal && isCheckedIn && !isCheckedOut && !isSleepPaused && (
        <form
          onSubmit={handleSubmitSleepMode}
          style={{
            marginTop: 14,
            padding: 16,
            borderRadius: 14,
            border: '1px solid rgba(99, 102, 241, 0.35)',
            background: 'rgba(99, 102, 241, 0.06)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Moon size={15} style={{ color: '#4f46e5' }} /> Request Sleep Mode (Pauses work timer until HR decides)
          </div>
          <textarea
            value={sleepReason}
            onChange={(e) => setSleepReason(e.target.value)}
            placeholder="Reason for stepping away / putting system to sleep (sent to HR)..."
            required
            minLength={3}
            maxLength={300}
            rows={2}
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: 10,
              border: '1px solid var(--border)',
              background: 'var(--surface-1, #fff)',
              color: 'var(--text)',
              fontSize: 13,
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              onClick={() => setShowSleepModal(false)}
              disabled={requestingSleepMode}
              style={{
                padding: '8px 14px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'transparent',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={requestingSleepMode}
              style={{
                padding: '8px 16px',
                borderRadius: 10,
                border: 'none',
                background: '#4f46e5',
                color: '#fff',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {requestingSleepMode ? 'Sending...' : 'Send Sleep Request'}
            </button>
          </div>
        </form>
      )}
      {/* Inline Early Check-Out Request Panel */}
      {showEarlyModal && isCheckedIn && !isCheckedOut && (
        <form
          onSubmit={handleSubmitEarlyCheckout}
          style={{
            marginTop: 14,
            padding: 16,
            borderRadius: 14,
            border: '1px solid rgba(245, 158, 11, 0.35)',
            background: 'rgba(245, 158, 11, 0.06)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
            Request Early Check-Out ({secsToWorked(wfhLiveTimer.productive)} worked · {secsToWorked(remainingWorkSecs)} remaining)
          </div>
          <textarea
            value={earlyReason}
            onChange={(e) => setEarlyReason(e.target.value)}
            placeholder="Reason for leaving early (sent to HR for approval)..."
            required
            minLength={3}
            maxLength={500}
            rows={2}
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: 10,
              border: '1px solid var(--border)',
              background: 'var(--surface-1, #fff)',
              color: 'var(--text)',
              fontSize: 13,
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              onClick={() => setShowEarlyModal(false)}
              disabled={requestingEarlyCheckout}
              style={{
                padding: '8px 14px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'transparent',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={requestingEarlyCheckout}
              style={{
                padding: '8px 16px',
                borderRadius: 10,
                border: 'none',
                background: '#d97706',
                color: '#fff',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {requestingEarlyCheckout ? 'Sending...' : 'Send Request to HR'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
