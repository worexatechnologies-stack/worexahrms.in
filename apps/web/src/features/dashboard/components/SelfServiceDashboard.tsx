'use client';

import React, { memo } from 'react';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation';
import { useAuth, useToast } from '@/App'
import {
  useCheckinMutation, useCheckoutMutation,
  useGetDashboardQuery, useRequestBreakMutation, useRequestEarlyCheckoutMutation, useStartBreakMutation, useEndBreakMutation,
  useGetAttendanceSettingsQuery, useGetMyEssOnboardingQuery,
} from '@/hooks/api'
import {
  ArrowRight, Clock3, FileText,
  X, MapPin, Coffee, CheckCircle2,
  AlertCircle, Play, TrendingUp,
  Sun, Moon, Sunrise, Sunset, Radio, Zap, RefreshCw
} from 'lucide-react'
import useAttendanceTimer, { parseServerDate } from '@/features/attendance/hooks/useAttendanceTimer'
import WelcomeTour from '@/features/auth/components/WelcomeTour'
import AttendanceShiftHub from '@/features/attendance/components/AttendanceShiftHub'
import {
  DEFAULT_ATTENDANCE_SETTINGS,
  DEFAULT_GEOFENCE_RADIUS_METERS,
  DEFAULT_OFFICE_LOCATION,
  DEFAULT_REQUIRED_WORK_SECONDS,
  MAX_MONTHLY_LATE_CHECKIN_REQUESTS,
} from '@hrms/shared'
import {
  evaluateOfficeGeofence,
  formatGeofenceDistance,
} from '@hrms/shared-utils'
import { requestLocationWithStatus, GeoCoordinates } from '@/utils/geoLocation'
import {
  fmtTime,
  mergeAttendanceSettings,
  resolveBreakWindowInfo,
} from '@/features/attendance/utils/attendanceHelpers'

function formatTimer(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainingSeconds = total % 60
  return [hours, minutes, remainingSeconds].map(value => String(value).padStart(2, '0')).join(':')
}

const SelfServiceClockBar = memo(function SelfServiceClockBar({
  displayName,
  checkIn,
  checkOut,
  estCheckoutTime,
}: {
  displayName: string
  checkIn?: string | null
  checkOut?: string | null
  estCheckoutTime?: string | null
}) {
  const [liveClock, setLiveClock] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setLiveClock(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const hour = liveClock.getHours()
  const greeting =
    hour >= 4 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 17
        ? 'Good afternoon'
        : hour >= 17 && hour < 21
          ? 'Good evening'
          : 'Good night'
  const GreetingIcon =
    hour >= 5 && hour < 12
      ? Sunrise
      : hour >= 12 && hour < 18
        ? Sun
        : hour >= 18 && hour < 21
          ? Sunset
          : Moon
  const liveTimeString = liveClock.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white dark:bg-[#0e1422] border border-slate-200/90 dark:border-slate-800 shadow-2xs text-xs font-bold text-slate-900 dark:text-white">
          <GreetingIcon size={14} className="text-amber-500 shrink-0" />
          <span>{greeting?.trim()}, {displayName?.trim()}</span>
        </span>

        {checkIn ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-xs font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>CLOCKED IN · {fmtTime(checkIn)}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 text-xs font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
            <span>OFFLINE · READY</span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {checkIn && !checkOut && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-500/20 text-xs font-semibold">
            <Zap size={13} className="text-amber-500 shrink-0" />
            <span>{estCheckoutTime ? `Est. ${estCheckoutTime}` : '8h Goal'}</span>
          </span>
        )}

        <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white dark:bg-[#0e1422] border border-slate-200/90 dark:border-slate-800 shadow-2xs text-xs">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
            {liveTimeString}
          </span>
          <span className="text-[10px] font-bold uppercase text-slate-400">IST</span>
          <span className="text-slate-300 dark:text-slate-700">·</span>
          <span className="text-slate-500 dark:text-slate-400 font-medium">
            {liveClock.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}
          </span>
        </span>
      </div>
    </div>
  )
})

export default function SelfServiceDashboard() {
  const { user, login } = useAuth()
  const { toast } = useToast()
  const router = useRouter()
  const { data: response, refetch: refreshDashboard } = useGetDashboardQuery(undefined, { refetchOnFocus: true, refetchOnReconnect: true, pollingInterval: 30000 })
  const { data: essOnbRes } = useGetMyEssOnboardingQuery()
  const { data: attSettings, refetch: refetchSettings } = useGetAttendanceSettingsQuery(undefined, { pollingInterval: 60000, refetchOnFocus: true, refetchOnReconnect: true })
  const [startBreak, { isLoading: startingBreak }] = useStartBreakMutation()
  const [endBreak, { isLoading: endingBreak }] = useEndBreakMutation()
  const [requestBreak, { isLoading: requestingBreak }] = useRequestBreakMutation()
  const [requestEarlyCheckout, { isLoading: requestingEarlyCheckout }] = useRequestEarlyCheckoutMutation()
  const [checkout, { isLoading: checkingOut }] = useCheckoutMutation()
  const [checkin, { isLoading: checkingIn }] = useCheckinMutation()
  const [showCheckinModal, setShowCheckinModal] = useState(false)
  const [showCheckoutModal, setShowCheckoutModal] = useState(false)
  const [showEarlyCheckoutModal, setShowEarlyCheckoutModal] = useState(false)
  const [earlyCheckoutReason, setEarlyCheckoutReason] = useState('')
  const [checkinLocation, setCheckinLocation] = useState<GeoCoordinates | null>(null)
  const [locatingCheckin, setLocatingCheckin] = useState(false)
  const locatingRef = useRef(false)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [geofenceAlert, setGeofenceAlert] = useState<string | null>(null)
  const [showBreakModal, setShowBreakModal] = useState(false)
  const [breakMinutes, setBreakMinutes] = useState(15)
  const [breakReason, setBreakReason] = useState('')

  const isViyana = user?.company_slug === 'viyana'
  
  // Session-only hydration cache (cleared on logout/tab close to avoid persisting PII in localStorage)
  const cacheKey = user?.id ? `hrms_dashboard_cache_${user.id}` : 'hrms_dashboard_cache_default'
  const [cachedData, setCachedData] = useState(() => {
    try {
      const raw = sessionStorage.getItem(cacheKey)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  })

  useEffect(() => {
    if (response?.data) {
      setCachedData(response.data)
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify(response.data))
      } catch {}
    }
  }, [response?.data, cacheKey])

  useEffect(() => {
    const onAttendanceChanged = () => {
      refreshDashboard()
      refetchSettings()
    }
    window.addEventListener('attendance-changed', onAttendanceChanged)
    return () => window.removeEventListener('attendance-changed', onAttendanceChanged)
  }, [refreshDashboard, refetchSettings])

  const data = response?.data || cachedData || {}
  const rawSettings = useMemo(
    () =>
      mergeAttendanceSettings(
        DEFAULT_ATTENDANCE_SETTINGS,
        data?.attendance_settings,
        attSettings,
      ),
    [data?.attendance_settings, attSettings],
  )
  const today = data.today_attendance || data.today || data.attendance || {}
  const hasApprovedCheckin = Boolean(today.check_in && today.status !== 'absent')
  const liveTimer = useAttendanceTimer(hasApprovedCheckin ? today : null, { isViyana })
  
  const isCheckedOut = !!(today.is_checked_out || today.check_out)
  const isManualSnapshot = !isViyana && Array.isArray(today.breaks) && today.breaks.length > 0 && isCheckedOut
  const manualBreakSecs = isManualSnapshot ? (() => {
    const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }))
    const nowSec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()
    let total = 0
    for (const b of today.breaks) {
      const s = String(b.started_at || '').split(':').map(Number)
      const e = String(b.ended_at || '').split(':').map(Number)
      if (s.length < 2 || e.length < 2) continue
      const sSec = s[0] * 3600 + s[1] * 60
      const eSec = e[0] * 3600 + e[1] * 60
      let start = sSec
      let end = eSec
      if (end < start) end += 86400
      if (nowSec <= start) continue
      const nowAdj = nowSec < start ? nowSec + 86400 : nowSec
      total += Math.max(0, Math.min(nowAdj, end) - start)
    }
    return total
  })() : 0

  const storedNet = today.working_hours || today.net_working_hours
  const liveNetSecs = Math.max(0, liveTimer.productive - (isViyana ? 0 : manualBreakSecs))
  const workingHours = hasApprovedCheckin
    ? (!isViyana && isManualSnapshot && storedNet ? storedNet : formatTimer(liveNetSecs))
    : '00:00:00'

  useEffect(() => {
    if (isViyana || !hasApprovedCheckin || isCheckedOut) return

    const nowMs = Date.now()
    const istDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    const rawCfg = rawSettings
    const lunchStartHm = String(rawCfg?.lunch_start || DEFAULT_ATTENDANCE_SETTINGS.lunch_start || '13:30').slice(0, 5)
    const lunchEndHm = String(rawCfg?.lunch_end || DEFAULT_ATTENDANCE_SETTINGS.lunch_end || '14:30').slice(0, 5)
    const eveningStartHm = String(rawCfg?.evening_start || DEFAULT_ATTENDANCE_SETTINGS.evening_start || '16:30').slice(0, 5)
    const eveningEndHm = String(rawCfg?.evening_end || DEFAULT_ATTENDANCE_SETTINGS.evening_end || '17:00').slice(0, 5)

    const boundaryTimestamps: number[] = []
    for (const hm of [lunchStartHm, lunchEndHm, eveningStartHm, eveningEndHm]) {
      if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hm)) {
        const dt = new Date(`${istDate}T${hm}:00+05:30`)
        if (!Number.isNaN(dt.getTime()) && dt.getTime() > nowMs) {
          boundaryTimestamps.push(dt.getTime())
        }
      }
    }
    const activeExpectedEnd = data?.active_break_session?.expected_end_at
    if (activeExpectedEnd) {
      const parsedEnd = parseServerDate(activeExpectedEnd)
      if (parsedEnd && parsedEnd.getTime() > nowMs) {
        boundaryTimestamps.push(parsedEnd.getTime())
      }
    }

    if (boundaryTimestamps.length === 0) return
    const nextBoundaryMs = Math.min(...boundaryTimestamps)
    const delayMs = Math.max(250, nextBoundaryMs - nowMs + 300)
    // Clamp timer delay safely under 24h max setTimeout limit
    if (delayMs > 24 * 60 * 60 * 1000) return

    const timer = window.setTimeout(() => {
      refreshDashboard()
      window.dispatchEvent(new Event('attendance-changed'))
    }, delayMs)

    return () => window.clearTimeout(timer)
  }, [
    isViyana,
    hasApprovedCheckin,
    isCheckedOut,
    rawSettings,
    data?.active_break_session?.expected_end_at,
    refreshDashboard,
  ])

  const activeBreak = !isViyana && !isCheckedOut && Boolean(
    data.active_break_session ||
    today.active_activity_type === 'break' ||
    today.active_activity_type === 'lunch'
  )
  const isWfh =
    Boolean(data.approved_wfh_today) ||
    today.work_mode === 'wfh' ||
    String(user?.work_mode || '').toLowerCase() === 'wfh'

  const checkinOpenHm = String(
    rawSettings?.checkin_open || DEFAULT_ATTENDANCE_SETTINGS.checkin_open || '09:00',
  ).slice(0, 5)
  const checkinCloseHm = String(
    rawSettings?.checkin_close || DEFAULT_ATTENDANCE_SETTINGS.checkin_close || '09:40',
  ).slice(0, 5)
  const [windowTick, setWindowTick] = useState(0)
  useEffect(() => {
    if (isViyana || hasApprovedCheckin) return
    const id = window.setInterval(() => setWindowTick(t => t + 1), 15000)
    return () => window.clearInterval(id)
  }, [isViyana, hasApprovedCheckin])
  const istNowHms = useMemo(
    () =>
      new Date().toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [windowTick, showCheckinModal, checkinOpenHm, checkinCloseHm],
  )
  const isBeforeCheckinOpen = !isViyana && istNowHms < `${checkinOpenHm}:00`
  const isPastCheckinClose = !isViyana && istNowHms > `${checkinCloseHm}:00`
  const lateQuota = data?.late_checkin_quota || {
    limit: MAX_MONTHLY_LATE_CHECKIN_REQUESTS,
    used: 0,
    remaining: MAX_MONTHLY_LATE_CHECKIN_REQUESTS,
    requested_today: false,
    has_pending_today: false,
  }
  const hasPendingToday = Boolean(lateQuota.has_pending_today ?? lateQuota.requested_today)
  const lateLimitReached =
    isPastCheckinClose && !hasPendingToday && Number(lateQuota.remaining ?? 0) <= 0
  const officeLocations = useMemo(() => {
    const list = Array.isArray(rawSettings?.office_locations)
      ? rawSettings.office_locations
      : []
    return list.length > 0 ? list : [{ ...DEFAULT_OFFICE_LOCATION }]
  }, [rawSettings?.office_locations])

  const geofenceRadius = useMemo(() => {
    const r = Number(rawSettings?.geofence_radius_meters)
    return Number.isFinite(r) && r > 0 ? r : DEFAULT_GEOFENCE_RADIUS_METERS
  }, [rawSettings?.geofence_radius_meters])

  const geofenceCheck = useMemo(() => {
    if (isWfh || !checkinLocation) return null
    return evaluateOfficeGeofence(
      checkinLocation.lat,
      checkinLocation.lng,
      officeLocations,
      geofenceRadius,
    )
  }, [isWfh, checkinLocation, officeLocations, geofenceRadius])

  const captureCheckinLocation = useCallback(async (isManualRetry = false): Promise<GeoCoordinates | null> => {
    if (locatingRef.current) return null
    locatingRef.current = true
    setLocatingCheckin(true)
    setLocationError(null)
    setGeofenceAlert(null)
    const startedAt = Date.now()
    try {
      const result = await requestLocationWithStatus()
      if (isManualRetry) {
        const elapsed = Date.now() - startedAt
        if (elapsed < 280) {
          await new Promise((resolve) => setTimeout(resolve, 280 - elapsed))
        }
      }
      if (!result.coords) {
        const errMsg =
          result.errorMessage ||
          'Location access is required to clock in. Please go to the office and enable GPS location.'
        setCheckinLocation(null)
        setLocationError(errMsg)
        if (isManualRetry) {
          toast(errMsg, 'error')
        }
        return null
      }
      setCheckinLocation(result.coords)
      if (!isWfh) {
        const evalRes = evaluateOfficeGeofence(
          result.coords.lat,
          result.coords.lng,
          officeLocations,
          geofenceRadius,
        )
        if (!evalRes.withinGeofence && evalRes.nearestOffice && evalRes.distanceMeters !== null) {
          const distLabel = formatGeofenceDistance(evalRes.distanceMeters)
          const alertMsg = `You are ${distLabel} away from ${evalRes.nearestOffice.name}. Please go to the office and clock in within ${evalRes.radiusMeters} meters.`
          setGeofenceAlert(alertMsg)
          if (isManualRetry) {
            toast(alertMsg, 'error')
          }
          return result.coords
        }
      }
      if (isManualRetry) {
        toast('Location verified successfully.', 'success')
      }
      return result.coords
    } finally {
      locatingRef.current = false
      setLocatingCheckin(false)
    }
  }, [isWfh, officeLocations, geofenceRadius, toast])

  useEffect(() => {
    if (!showCheckinModal || isWfh || typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return
    }
    let cancelled = false
    let permStatus: PermissionStatus | null = null

    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((status) => {
        if (cancelled) return
        permStatus = status
        status.onchange = () => {
          if (!cancelled && status.state === 'granted') {
            void captureCheckinLocation(false)
          }
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
      if (permStatus) {
        permStatus.onchange = null
      }
    }
  }, [showCheckinModal, isWfh, captureCheckinLocation])

  const prepareCheckin = async () => {
    setShowCheckinModal(true)
    await captureCheckinLocation(false)
  }

  const confirmCheckin = async () => {
    let activeLoc = checkinLocation
    if (!isWfh && !activeLoc) {
      activeLoc = await captureCheckinLocation(false)
    }

    if (!isWfh && !activeLoc) {
      const msg =
        locationError ||
        'Location access is required to clock in. Please go to the office and enable location access.'
      setLocationError(msg)
      toast(msg, 'error')
      return
    }

    if (!isWfh && activeLoc) {
      const evalRes = evaluateOfficeGeofence(
        activeLoc.lat,
        activeLoc.lng,
        officeLocations,
        geofenceRadius,
      )
      if (!evalRes.withinGeofence && evalRes.nearestOffice && evalRes.distanceMeters !== null) {
        const distLabel = formatGeofenceDistance(evalRes.distanceMeters)
        const alertMsg = `You are ${distLabel} away from ${evalRes.nearestOffice.name}. Go to the office and clock in within ${evalRes.radiusMeters} meters.`
        setGeofenceAlert(alertMsg)
        toast(alertMsg, 'error')
        return
      }
    }

    const payload: any = {
      work_mode: isWfh ? 'wfh' : 'office',
      device: navigator.userAgent || '',
      user_agent: navigator.userAgent || '',
      platform: navigator.platform || '',
      language: navigator.language || '',
      screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    }
    if (activeLoc) {
      payload.lat = activeLoc.lat
      payload.lng = activeLoc.lng
      payload.accuracy = Math.round(activeLoc.accuracy || 0)
    }

    try {
      const result = await checkin(payload).unwrap()
      if (result?.success === false) {
        toast(result.message || 'Late check-in approval request sent to HR.', 'warning')
      } else {
        toast(result.message || 'Attendance marked. Timer started.', 'success')
      }
      setShowCheckinModal(false)
      window.dispatchEvent(new Event('attendance-changed'))
      await refreshDashboard()
    } catch (error: any) {
      const msg = error?.data?.message || error?.message || 'Unable to mark attendance.'
      if (!isWfh && /office|meter|location/i.test(msg)) {
        setGeofenceAlert(msg)
      }
      toast(msg, 'error')
    }
  }

  const confirmCheckout = async () => {
    try {
      await checkout({ reason: 'End of workday' }).unwrap()
      toast('Checked out successfully.', 'success')
      setShowCheckoutModal(false)
      await refreshDashboard()
    } catch (error) {
      toast(error?.data?.message || 'Unable to check out.', 'error')
    }
  }

  const handleEndBreak = async () => {
    if (endingBreak) return
    try {
      const res = await endBreak().unwrap()
      toast(res?.message || 'Break ended. Work timer resumed.', 'success')
      window.dispatchEvent(new Event('attendance-changed'))
      await refreshDashboard()
    } catch (error: any) {
      toast(error?.data?.message || error?.message || 'Unable to end break.', 'error')
    }
  }

  const handleSendBreakRequest = async (e) => {
    if (e) e.preventDefault()
    if (!breakReason.trim()) {
      toast('Please enter a reason for the break.', 'error')
      return
    }
    try {
      await requestBreak({
        break_type: 'manual',
        requested_minutes: Number(breakMinutes),
        reason: breakReason.trim()
      }).unwrap()
      toast('Break request sent to HR.', 'success')
      setShowBreakModal(false)
      setBreakReason('')
      await refreshDashboard()
    } catch (error) {
      toast(error?.data?.message || 'Unable to send break request.', 'error')
    }
  }

  const handleSendEarlyCheckoutRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanReason = earlyCheckoutReason.trim()
    if (cleanReason.length < 3) {
      toast('Please enter a reason (at least 3 characters) for leaving early.', 'error')
      return
    }
    try {
      const res = await requestEarlyCheckout({ reason: cleanReason }).unwrap()
      toast(res?.message || 'Early check-out request sent to HR for approval.', 'success')
      setShowEarlyCheckoutModal(false)
      setEarlyCheckoutReason('')
      window.dispatchEvent(new Event('attendance-changed'))
      await refreshDashboard()
    } catch (error: any) {
      toast(error?.data?.message || error?.message || 'Unable to send early check-out request.', 'error')
    }
  }

  const shiftTargetSecs =
    Number(today?.required_work_seconds) > 0
      ? Number(today.required_work_seconds)
      : DEFAULT_REQUIRED_WORK_SECONDS // 8 hours
  const shiftProgressPercent = Math.min(100, Math.round((liveNetSecs / shiftTargetSecs) * 100))

  // Estimate expected departure from individual 8-hour quota (preferring server break-aware estimate)
  const estCheckoutTime = useMemo(() => {
    if (!today?.check_in) return null
    if (today?.checkout_unlocks_at) {
      const serverFormatted = fmtTime(today.checkout_unlocks_at)
      if (serverFormatted && serverFormatted !== '—') return serverFormatted
    }
    try {
      const str = String(today.check_in).trim()
      const part = str.includes(' ') ? str.split(' ')[1] : str
      const [h, m] = part.split(':').map(Number)
      if (isNaN(h) || isNaN(m)) return null
      const checkInMins = h * 60 + m
      let endMins = checkInMins + Math.round(shiftTargetSecs / 60)

      if (!isViyana) {
        const toMins = (hm: string) => {
          const [bh, bm] = String(hm || '').split(':').map(Number)
          return Number.isFinite(bh) && Number.isFinite(bm) ? bh * 60 + bm : null
        }
        const lunchInfo = resolveBreakWindowInfo(
          rawSettings?.lunch_start,
          rawSettings?.lunch_end,
          rawSettings?.lunch_duration_min,
          60,
        )
        const eveningInfo = resolveBreakWindowInfo(
          rawSettings?.evening_start,
          rawSettings?.evening_end,
          rawSettings?.evening_duration_min,
          30,
        )
        const windows = [
          lunchInfo.enabled ? { start: toMins(lunchInfo.startHm), dur: lunchInfo.effectiveMins } : null,
          eveningInfo.enabled ? { start: toMins(eveningInfo.startHm), dur: eveningInfo.effectiveMins } : null,
        ].filter((w): w is { start: number; dur: number } => Boolean(w && w.start !== null && w.dur > 0))
        windows.sort((a, b) => a.start - b.start)
        for (const w of windows) {
          if (w.start >= checkInMins && w.start < endMins) {
            endMins += w.dur
          }
        }
      }

      const outH = Math.floor(endMins / 60) % 24
      const outM = endMins % 60
      const ampm = outH >= 12 ? 'PM' : 'AM'
      const displayH = (outH % 12) || 12
      return `${displayH}:${String(outM).padStart(2, '0')} ${ampm}`
    } catch {
      return null
    }
  }, [
    today?.check_in,
    today?.checkout_unlocks_at,
    shiftTargetSecs,
    isViyana,
    rawSettings?.lunch_start,
    rawSettings?.lunch_end,
    rawSettings?.lunch_duration_min,
    rawSettings?.evening_start,
    rawSettings?.evening_end,
    rawSettings?.evening_duration_min,
  ])

  const firstName = user?.name ? user.name.split(' ')[0] : 'there'
  // Clean capitalization (e.g. "SACHIN" -> "Sachin")
  const displayName = firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase()

  return (
    <div className="self-dashboard w-full pb-10">
      <WelcomeTour />

      {/* ─── WORKSPACE GREETING & LIVE CLOCK BADGE STRIP ─── */}
      <SelfServiceClockBar
        displayName={displayName}
        checkIn={today.check_in}
        checkOut={today.check_out}
        estCheckoutTime={estCheckoutTime}
      />

      {/* ─── ESS ONBOARDING ACTION STRIP (WHEN PENDING / CORRECTIONS REQUESTED) ─── */}
      {(() => {
        const ob = essOnbRes?.data?.initiated ? essOnbRes?.data?.onboarding : null
        if (!ob || !['invited', 'ess_in_progress', 'changes_requested', 'submitted'].includes(ob.status)) {
          return null
        }
        const isActionNeeded = ob.status === 'changes_requested'
        const isPendingReview = ob.status === 'submitted'
        return (
          <div
            className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
              isActionNeeded
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60'
                : isPendingReview
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60'
                  : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/60'
            }`}
          >
            <div className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100">
              {isActionNeeded
                ? 'HR requested corrections on your onboarding packet. Please update and resubmit.'
                : isPendingReview
                  ? 'Your onboarding submission is awaiting HR review.'
                  : 'Complete your ESS Onboarding profile, bank details, family info & document uploads.'}
            </div>
            <button
              type="button"
              onClick={() => router.push('/ess-onboarding')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              <span>{isActionNeeded ? 'Fix & Resubmit' : isPendingReview ? 'View Submission' : 'Open ESS Onboarding'}</span>
              <ArrowRight size={13} />
            </button>
          </div>
        )
      })()}

      {/* ─── UNIFIED ATTENDANCE & SHIFT COMMAND CENTER ─── */}
      <AttendanceShiftHub
        today={today}
        fmtTime={fmtTime}
        isWfh={isWfh}
        isViyana={isViyana}
        workingHours={workingHours}
        liveNetSecs={liveNetSecs}
        shiftProgressPercent={shiftProgressPercent}
        shiftTargetSecs={shiftTargetSecs}
        estCheckoutTime={estCheckoutTime}
        activeBreak={activeBreak}
        manualBreakSecs={manualBreakSecs}
        pendingLeaves={data.pending_leaves || 0}
        upcomingHolidays={data.upcoming_holidays || []}
        prepareCheckin={prepareCheckin}
        checkingIn={checkingIn}
        setShowCheckoutModal={setShowCheckoutModal}
        checkingOut={checkingOut}
        setShowBreakModal={setShowBreakModal}
        setBreakMinutes={setBreakMinutes}
        setBreakReason={setBreakReason}
        requestingBreak={requestingBreak}
        onEndBreak={handleEndBreak}
        endingBreak={endingBreak}
        activeBreakSession={data?.active_break_session || null}
        attendanceSettings={rawSettings}
        pendingEarlyCheckout={data?.pending_early_checkout_request || null}
        onOpenEarlyCheckoutModal={() => {
          setEarlyCheckoutReason('')
          setShowEarlyCheckoutModal(true)
        }}
        lateQuota={lateQuota}
        navigate={router.push}
      />

      {/* ─── TIER 3: TODAY'S BREAK SESSIONS ─── */}
      {!isViyana && (() => {
        const breakSessions = data?.today_break_sessions?.length
          ? data.today_break_sessions
          : Array.isArray(today.breaks)
            ? today.breaks
            : []

        return (
          <section className="bg-white dark:bg-[#0e1422] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col gap-4 self-card-surface">
                <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-200/80 dark:border-slate-800">
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
                      Today&apos;s Break Sessions
                    </h3>
                    <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-0.5 mb-0 leading-snug">
                      Logged pauses &amp; meal breaks
                    </p>
                  </div>
                  <span className="inline-flex items-center h-8 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 px-3 rounded-full shrink-0 whitespace-nowrap">
                    {breakSessions.length} logged
                  </span>
                </div>

                {breakSessions.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-6 px-5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-dashed border-slate-200 dark:border-slate-800">
                    <div className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-slate-400 mb-2.5 shadow-2xs">
                      <Coffee size={17} />
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                      No breaks logged today
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-400 dark:text-slate-500 mt-1 max-w-[240px] leading-relaxed">
                      Scheduled or approved break sessions will appear here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[220px] pr-0.5">
                    {breakSessions.map((b, idx) => {
                      const type = (b.break_type || 'break').toLowerCase()
                      const label =
                        type === 'lunch'
                          ? 'Lunch Break'
                          : type === 'evening'
                            ? 'Evening Break'
                            : 'Short Break'
                      const sTime = fmtTime(b.started_at)
                      const eTime = b.ended_at
                        ? fmtTime(b.ended_at)
                        : b.status === 'active'
                          ? 'Ongoing'
                          : ''
                      return (
                        <div
                          key={idx}
                          className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3 self-item-row"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                              <Coffee size={15} />
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block truncate">
                                {label}
                              </span>
                              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block tabular-nums">
                                {sTime}{eTime ? ` – ${eTime}` : ''}
                              </span>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 whitespace-nowrap ${
                              b.ended_at
                                ? 'bg-slate-200/70 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                            }`}
                          >
                            {b.ended_at ? 'Completed' : 'Active'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Current Status</span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold text-[11px] shrink-0 whitespace-nowrap ${
                      activeBreak
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${activeBreak ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
                    <span>{activeBreak ? 'Currently on break' : 'Active work mode'}</span>
                  </span>
                </div>
          </section>
        )
      })()}

      {/* ─── BOTTOM SECTION: STANDARD OFFICE TIMINGS ─── */}
      {!isViyana && (() => {
            const cfg = rawSettings
            const fmt = (t: any) => {
              if (t === null || t === undefined || t === '') return '—'
              const str = String(t).trim()
              if (!str || str === '—') return '—'
              if (!str.includes(':')) return str
              const parts = str.split(':')
              const h = Number(parts[0])
              const m = Number(parts[1])
              if (isNaN(h) || isNaN(m)) return str
              const ampm = h >= 12 ? 'PM' : 'AM'
              const hour = h % 12 || 12
              return `${hour}:${String(m).padStart(2, '0')} ${ampm}`
            }
            const fmtWindow = (start: any, end: any) => {
              const s = fmt(start)
              const e = fmt(end)
              return s === e ? s : `${s} – ${e}`
            }

            const lunchInfo = resolveBreakWindowInfo(
              cfg.lunch_start,
              cfg.lunch_end,
              cfg.lunch_duration_min,
              60,
            )
            const eveningInfo = resolveBreakWindowInfo(
              cfg.evening_start,
              cfg.evening_end,
              cfg.evening_duration_min,
              30,
            )
            const officeCheckoutWindow = fmtWindow(cfg.checkout_open, cfg.checkout_close)

            const checkoutRuleLabel = isViyana
              ? { label: 'Check-Out Window', time: 'Anytime', hint: 'Flexible shift completion' }
              : isCheckedOut
                ? { label: 'Check-Out Window', time: 'Completed', hint: `8h daily quota fulfilled · Window ${officeCheckoutWindow}` }
                : hasApprovedCheckin
                  ? liveNetSecs >= shiftTargetSecs
                    ? { label: 'Check-Out Window', time: 'Open Now', hint: `8h quota completed · Overtime after ${fmt(cfg.checkout_close)}` }
                    : { label: 'Check-Out Window', time: estCheckoutTime ? `Opens at ${estCheckoutTime}` : officeCheckoutWindow, hint: `${formatTimer(shiftTargetSecs - liveNetSecs)} left · Office ${officeCheckoutWindow}` }
                  : { label: 'Check-Out Window', time: officeCheckoutWindow, hint: `Opens after 8h worked · OT after ${fmt(cfg.checkout_close)}` }

            const scheduleItems = [
              {
                label: 'Check-In Window',
                time: fmtWindow(cfg.checkin_open, cfg.checkin_close),
                hint: `Late after ${fmt(cfg.late_after)} · Auto-absent ${fmt(cfg.absence_mark_after)}`,
              },
              {
                label: 'Lunch Break',
                time: lunchInfo.enabled ? fmtWindow(cfg.lunch_start, cfg.lunch_end) : 'Disabled',
                hint: !lunchInfo.enabled
                  ? 'Auto-pause disabled by HR'
                  : lunchInfo.effectiveMins < lunchInfo.windowSpanMins
                    ? `${lunchInfo.effectiveMins} mins from ${fmt(cfg.lunch_start)} · Auto-resumes`
                    : `${lunchInfo.effectiveMins} mins · Auto-pauses & resumes`,
              },
              {
                label: 'Tea / Evening Break',
                time: eveningInfo.enabled ? fmtWindow(cfg.evening_start, cfg.evening_end) : 'Disabled',
                hint: !eveningInfo.enabled
                  ? 'Auto-pause disabled by HR'
                  : eveningInfo.effectiveMins < eveningInfo.windowSpanMins
                    ? `${eveningInfo.effectiveMins} mins from ${fmt(cfg.evening_start)} · Auto-resumes`
                    : `${eveningInfo.effectiveMins} mins · Auto-pauses & resumes`,
              },
              checkoutRuleLabel,
            ]

            return (
              <section className="w-full bg-white dark:bg-[#0e1422] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-4 self-card-surface">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                      Standard Office Timings
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Company policy &amp; attendance rules</p>
                  </div>
                  <span className="inline-flex items-center h-6 px-2.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70 shrink-0 whitespace-nowrap">
                    IST (UTC+05:30)
                  </span>
                </div>

                <div className="flex-1 space-y-2">
                  {scheduleItems.map((item, i) => (
                    <div key={i} className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3 flex items-center justify-between self-item-row">
                      <div>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                          {item.label}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {item.hint}
                        </span>
                      </div>
                      <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1 rounded-lg self-timing-badge">
                        {item.time}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )
          })()}

      {/* ─── MODALS ─── */}
      {/* Break Request Modal */}
      {!isViyana && showBreakModal && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => !requestingBreak && setShowBreakModal(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden p-6 space-y-5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Coffee size={18} className="text-blue-500" />
                <span>Request a Break</span>
              </h2>
              <button
                type="button"
                onClick={() => !requestingBreak && setShowBreakModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSendBreakRequest} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-2">
                  Select Duration
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[10, 15, 20, 30, 45, 60].map(mins => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setBreakMinutes(mins)}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        breakMinutes === mins
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {mins === 60 ? '1 Hour' : `${mins} mins`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-2">
                  Reason (Required for HR)
                </label>
                <textarea
                  value={breakReason}
                  onChange={e => setBreakReason(e.target.value)}
                  placeholder="e.g. Tea break, quick rest, client call..."
                  required
                  rows={3}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-slate-800 dark:text-slate-100 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBreakModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-xs sm:text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={requestingBreak || !breakReason.trim()}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm shadow-xs transition-all cursor-pointer"
                >
                  {requestingBreak ? 'Submitting...' : 'Send Request'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Check In Modal */}
      {showCheckinModal && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => !checkingIn && !locatingCheckin && setShowCheckinModal(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Confirm Clock-In
              </h2>
              <button
                type="button"
                onClick={() => !checkingIn && !locatingCheckin && setShowCheckinModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isWfh
                ? 'Ready to begin your WFH workday? Your start time and device will be recorded.'
                : `Ready to begin your workday? You must be within ${geofenceRadius} meters of ${officeLocations[0]?.name || 'the office'} to clock in.`}
            </p>

            {locatingCheckin && (
              <div className="flex items-center gap-2 text-xs text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 p-3 rounded-xl border border-blue-200/70 dark:border-blue-800/60">
                <MapPin size={14} className="shrink-0 animate-pulse" />
                <span>Checking your current location against the office geofence...</span>
              </div>
            )}

            {!locatingCheckin && !isWfh && locationError && (
              <div
                role="alert"
                className="flex flex-col gap-2.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 p-3.5 rounded-xl border border-rose-200 dark:border-rose-800/70"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span className="font-medium leading-relaxed">{locationError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void captureCheckinLocation(true)}
                  disabled={locatingCheckin || checkingIn}
                  className="self-start inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-rose-950/80 border border-rose-200 dark:border-rose-700/80 text-[11px] font-semibold text-rose-700 dark:text-rose-200 hover:bg-rose-100/70 dark:hover:bg-rose-900/60 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw size={12} className={locatingCheckin ? 'animate-spin' : ''} />
                  <span>Retry location check</span>
                </button>
              </div>
            )}

            {!locatingCheckin && !isWfh && geofenceAlert && (
              <div
                role="alert"
                className="flex flex-col gap-2.5 text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 p-3.5 rounded-xl border border-rose-300 dark:border-rose-800"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <div>
                    <p className="font-bold text-rose-800 dark:text-rose-200">
                      Clock-In Blocked — Outside Office Area
                    </p>
                    <p className="mt-0.5 leading-relaxed">{geofenceAlert}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void captureCheckinLocation(true)}
                  disabled={locatingCheckin || checkingIn}
                  className="self-start inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-rose-950/80 border border-rose-200 dark:border-rose-700/80 text-[11px] font-semibold text-rose-700 dark:text-rose-200 hover:bg-rose-100/70 dark:hover:bg-rose-900/60 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw size={12} className={locatingCheckin ? 'animate-spin' : ''} />
                  <span>Refresh location</span>
                </button>
              </div>
            )}

            {!locatingCheckin && checkinLocation && (isWfh || geofenceCheck?.withinGeofence) && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-3 rounded-xl border border-emerald-200/70 dark:border-emerald-800/60">
                <MapPin size={14} className="shrink-0" />
                <span>
                  {isWfh
                    ? 'WFH location captured successfully'
                    : `Verified inside ${geofenceCheck?.nearestOffice?.name || 'office'} (${Math.round(geofenceCheck?.distanceMeters || 0)}m away)`}
                </span>
              </div>
            )}

            {isBeforeCheckinOpen && (
              <div
                role="status"
                className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/70"
              >
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span className="leading-relaxed">
                  Check-in window is not open yet. Office clock-in opens at <strong>{fmtTime(checkinOpenHm)} IST</strong>.
                </span>
              </div>
            )}

            {isPastCheckinClose && (
              lateLimitReached ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 p-3.5 rounded-xl border border-rose-300 dark:border-rose-800"
                >
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span className="leading-relaxed">
                    <strong>Monthly clock-in request limit reached</strong> ({lateQuota.used}/{lateQuota.limit} used this month). Please contact HR directly.
                  </span>
                </div>
              ) : (
                <div
                  role="status"
                  className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/70"
                >
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span className="leading-relaxed">
                    {hasPendingToday ? (
                      <>
                        Your <strong>Late Check-In Approval</strong> request for today is already pending HR review ({lateQuota.used}/{lateQuota.limit} used this month).
                      </>
                    ) : (
                      <>
                        Check-in cutoff ({checkinCloseHm} IST) has passed. Submitting will send a{' '}
                        <strong>Late Check-In Approval</strong> request to HR ({lateQuota.remaining} of {lateQuota.limit} monthly requests left).
                      </>
                    )}
                  </span>
                </div>
              )
            )}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCheckinModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-xs sm:text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmCheckin}
                disabled={checkingIn || locatingCheckin || lateLimitReached || isBeforeCheckinOpen}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm shadow-xs cursor-pointer"
              >
                {checkingIn
                  ? 'Submitting...'
                  : locatingCheckin
                    ? 'Locating...'
                    : isBeforeCheckinOpen
                      ? `Opens at ${fmtTime(checkinOpenHm)}`
                      : lateLimitReached
                        ? 'Monthly Limit Reached'
                        : isPastCheckinClose
                          ? 'Request HR Approval'
                          : 'Yes, Clock In'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Check Out Modal */}
      {showCheckoutModal && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => !checkingOut && setShowCheckoutModal(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Confirm Check Out
              </h2>
              <button
                type="button"
                onClick={() => !checkingOut && setShowCheckoutModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300">
              Are you sure you want to end your workday? Total hours logged today: <strong className="font-mono text-slate-900 dark:text-white font-bold">{workingHours}</strong> / <strong className="font-mono text-slate-900 dark:text-white font-bold">{formatTimer(shiftTargetSecs)}</strong> required.
            </p>

            {!isViyana && liveNetSecs < shiftTargetSecs && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200 font-medium">
                Check-out is locked until you complete your 8-hour daily working quota. You have <strong className="font-mono">{formatTimer(shiftTargetSecs - liveNetSecs)}</strong> remaining.
              </div>
            )}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCheckoutModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-xs sm:text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmCheckout}
                disabled={checkingOut || (!isViyana && liveNetSecs < shiftTargetSecs)}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs sm:text-sm shadow-xs cursor-pointer"
              >
                {checkingOut ? 'Checking out...' : !isViyana && liveNetSecs < shiftTargetSecs ? '8h Quota Not Met' : 'Yes, Check Out'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Request Early Check-Out Modal */}
      {!isViyana && showEarlyCheckoutModal && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
          onClick={() => !requestingEarlyCheckout && setShowEarlyCheckoutModal(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden p-6 space-y-5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock3 size={18} className="text-amber-500" />
                <span>Request Early Check-Out</span>
              </h2>
              <button
                type="button"
                onClick={() => !requestingEarlyCheckout && setShowEarlyCheckoutModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSendEarlyCheckoutRequest} className="space-y-4">
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <p>
                  Logged today: <strong className="font-mono">{workingHours}</strong> /{' '}
                  <strong className="font-mono">{formatTimer(shiftTargetSecs)}</strong> (
                  <strong className="font-mono">{formatTimer(Math.max(0, shiftTargetSecs - liveNetSecs))}</strong> remaining).
                </p>
                <p className="text-[11px] opacity-90">
                  Once HR approves this request, your shift will be closed and your timer stopped immediately.
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-2">
                  Reason for Early Departure (Required for HR)
                </label>
                <textarea
                  value={earlyCheckoutReason}
                  onChange={e => setEarlyCheckoutReason(e.target.value)}
                  placeholder="e.g. Medical appointment, family emergency, personal urgency..."
                  required
                  minLength={3}
                  maxLength={500}
                  rows={3}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEarlyCheckoutModal(false)}
                  disabled={requestingEarlyCheckout}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-xs sm:text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={requestingEarlyCheckout}
                  className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer"
                >
                  {requestingEarlyCheckout ? 'Sending Request...' : 'Send Request to HR'}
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
