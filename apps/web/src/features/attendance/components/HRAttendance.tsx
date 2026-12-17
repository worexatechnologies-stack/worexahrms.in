'use client';

import React from 'react';
import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  useGetAttendanceQuery,
  useGetWeeklyAttendanceOverviewQuery,
  useGetAttendanceSettingsQuery,
  useUpdateAttendanceSettingsMutation,
  useManualCreateAttendanceMutation,
  useManualUpdateAttendanceMutation,
  useGetEmployeesQuery,
  useGetEmployeeQuery
} from '@/hooks/api'
import { useToast, useAuth } from '@/App'
import { resolveAvatarUrl } from '@/lib/api/client'
import { RefreshCw, Settings, Save, Clock, Coffee, LogIn, LogOut, Sunset, Plus, ChevronLeft, ChevronRight, User, Mail, Phone, Briefcase, Calendar, MapPin, X, Pencil, CheckCircle2, XCircle, Clock3, AlertCircle, Search, Filter, UserCheck, FileText, Users } from 'lucide-react'
import { DEFAULT_CFG } from '@/features/attendance/utils/attendanceHelpers'
import { computeTimers } from '@/features/attendance/hooks/useAttendanceTimer'
import StatusBadge from '@/components/ui/StatusBadge'
import AttendanceSheetView from '@/features/attendance-sheet/components/AttendanceSheetView'
import WeeklyAttendanceDashboard from '@/features/attendance/components/WeeklyAttendanceDashboard'
import DailyRecordsDashboard from '@/features/attendance/components/DailyRecordsDashboard'
import { useVisibilityPolling } from '@/hooks/useVisibilityPolling'
import { detectDeviceInfo, formatDeviceLines } from '@/utils/deviceInfo'

function AttendanceAvatar({ name, image, size = 36 }: any) {
  const src = resolveAvatarUrl(image)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [src])

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setImgFailed(true)}
        style={{ width: size, height: size, borderRadius: '10px', objectFit: 'cover', border: '1px solid var(--border)', flexShrink: 0 }}
      />
    )
  }
  const initials = (name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
  const hue = ((name || '').charCodeAt(0) || 0) * 19 % 360
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '10px',
        background: `hsl(${hue}, 65%, 52%)`,
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 800,
        fontSize: size * 0.36,
        fontFamily: 'Outfit, sans-serif',
        flexShrink: 0,
        border: '1px solid rgba(255,255,255,0.15)',
      }}
    >
      {initials}
    </div>
  )
}

const STATUS_OPTIONS = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'absent', label: 'Absent' },
  { value: 'early_checkout', label: 'Early Checkout' },
  { value: 'half_day', label: 'Half Day' },
]

const blankForm = () => ({
  employee_id: '',
  date: new Date().toISOString().slice(0, 10),
  status: 'present',
  check_in: '',
  check_out: '',
  late_minutes: '0',
  working_hours: '',
  daily_task_update: '',
  checkin_location: '',
  checkin_lat: '',
  checkin_lng: '',
  checkin_device: '',
  breaks: defaultBreaks(),
})

const PER_PAGE = 20

const BREAK_TYPE_OPTIONS = [
  { value: 'lunch', label: 'Lunch Break' },
  { value: 'evening', label: 'Evening Break' },
  { value: 'break', label: 'Short Break' },
]

const formatTime24 = (t) => {
  if (!t) return ''
  const str = String(t).trim()
  const part = str.includes(' ') ? str.split(' ')[1] : str
  return part.slice(0, 5)
}

const format12HourTime = (t) => {
  if (!t) return ''
  const str = String(t).trim()
  const part = str.includes(' ') ? str.split(' ')[1] : str
  const [hStr, mStr] = part.split(':')
  const h = parseInt(hStr, 10)
  if (isNaN(h)) return part.slice(0, 5)
  const m = mStr ? mStr.slice(0, 2) : '00'
  const hour = h % 12 || 12
  const ampm = h >= 12 ? 'PM' : 'AM'
  return `${hour}:${m} ${ampm}`
}

const defaultBreaks = () => [
  { break_type: 'lunch', started_at: '', ended_at: '' },
  { break_type: 'break', started_at: '', ended_at: '' },
]

function timeToSecForm(t) {
  if (!t) return null
  const [h = 0, m = 0] = String(t).split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return h * 3600 + m * 60
}

function nowSecIST() {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }))
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()
}

function fmtHMS(secs) {
  if (secs == null || !Number.isFinite(secs) || secs < 0) return ''
  const s = Math.floor(secs)
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function computeBreakSecondsFromForm(f) {
  let total = 0
  ;(f?.breaks || []).forEach((b) => {
    const s = timeToSecForm(b.started_at)
    const e = timeToSecForm(b.ended_at)
    if (s == null || e == null) return
    let d = e - s
    if (d < 0) d += 86400 // break crosses midnight
    if (d > 0) total += d
  })
  return total
}

/** Net working hours = (check-out − check-in) − total break time, auto-computed.
 *  When check-out is empty (employee still active), counts from check-in until
 *  the current IST time — so working hours are always populated. */
function computeNetHoursFromForm(f) {
  const cin = timeToSecForm(f?.check_in)
  if (cin == null) return ''
  let cout = timeToSecForm(f?.check_out)
  if (cout == null) {
    const now = nowSecIST()
    if (cin > now) return '' // future check-in is invalid
    cout = now
  }
  let gross = cout - cin
  if (gross < 0) gross += 86400 // shift crosses midnight
  return fmtHMS(Math.max(0, gross - computeBreakSecondsFromForm(f)))
}

function formatSeconds(seconds) {
  const safe = Math.max(0, Number(seconds) || 0)
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = Math.floor(safe % 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function getDeviceLabel(record) {
  if (!record) return '—'
  if (record.checkin_device === 'Biometric Scanner') return 'Biometric Scanner'
  if (record.checkin_device) return record.checkin_device
  if (record.checkin_user_agent) {
    const di = detectDeviceInfo(record.checkin_user_agent)
    const lines = formatDeviceLines(di)
    return lines[0] || 'Web Browser'
  }
  return '—'
}

function hrNetHours(record, isViyana = false) {
  if (!record?.check_in) return '—'
  if (isViyana) {
    return formatSeconds(computeTimers(record, { isViyana: true }).productive)
  }

  const isCheckedIn = !!record.check_in && !record.check_out && !record.is_checked_out
  if (!isCheckedIn) {
    return record?.net_working_hours || record?.working_hours || formatSeconds(computeTimers(record, { isViyana: false }).productive)
  }

  // Active checked-in employee: calculate live productive hours so the timer ticks every second
  return formatSeconds(computeTimers(record, { isViyana: false }).productive)
}

export default function HrAttendance() {
  const { user } = useAuth()
  const isViyana = user?.company_slug === 'viyana'
  // Keep open HR pages in sync with the employee's running timer.
  const [, setTimerTick] = useState(0)
  useEffect(() => {
    const interval = window.setInterval(() => setTimerTick(tick => tick + 1), 1000)
    return () => window.clearInterval(interval)
  }, [])

  const [pauseConfirmRecord, setPauseConfirmRecord] = useState<any>(null)

  // Form & Settings state
  const [showAdd,    setShowAdd]    = useState(false)
  // Non-null when the open form is editing an existing record (saves via PUT).
  const [editingId,  setEditingId]  = useState<any>(null)
  const [showCfg,    setShowCfg]    = useState(false)
  const [cfg,        setCfg]        = useState(DEFAULT_CFG)
  const [form,       setForm]       = useState(blankForm)
  const [saving,     setSaving]     = useState(false)
  const [updatingId, setUpdatingId] = useState<any>(null)
  const [activeView, setActiveView] = useState('weekly')

  // Search, Filters & Pagination
  const [search,         setSearch]         = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [selectedDate,   setSelectedDate]   = useState(new Date().toISOString().slice(0, 10))
  const [statusFilter,   setStatusFilter]   = useState('')
  const [page,           setPage]           = useState(1)
  const [weeklyDepartment, setWeeklyDepartment] = useState('')
  const [weeklyStatusFilters, setWeeklyStatusFilters] = useState<string[]>([])
  const [weeklyPage, setWeeklyPage] = useState(1)

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
      setWeeklyPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [search])

  const [selectedEmpId, setSelectedEmpId] = useState<any>(null)

  // Prevent background scroll when modal is open
  useEffect(() => {
    if (selectedEmpId) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [selectedEmpId])

  const { data: employeeDetailsRes, isFetching: loadingEmpDetails } = useGetEmployeeQuery(selectedEmpId, {
    skip: !selectedEmpId
  })

  const { data: employeeAttendanceRes, isFetching: loadingEmpAttendance } = useGetAttendanceQuery({
    employee_id: selectedEmpId,
    per_page: 200
  }, {
    skip: !selectedEmpId
  })

  const employeeData = useMemo(() => {
    if (!employeeDetailsRes) return null
    const rawData = employeeDetailsRes.data || employeeDetailsRes
    if (Array.isArray(rawData)) {
      return rawData[0] || null
    }
    return rawData
  }, [employeeDetailsRes])
  const empRecords = employeeAttendanceRes?.data?.records || employeeAttendanceRes?.data || []

  const [statsRange, setStatsRange] = useState('30') // '7', '30', '90', 'custom', 'all'
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')

  const filteredRecords = useMemo(() => {
    if (!empRecords) return []
    return empRecords.filter(rec => {
      if (!rec.date) return false
      
      if (statsRange === '7') {
        const cutoff = new Date()
        cutoff.setDate(cutoff.getDate() - 7)
        const cutoffStr = cutoff.toISOString().slice(0, 10)
        return rec.date >= cutoffStr
      }
      if (statsRange === '30') {
        const cutoff = new Date()
        cutoff.setDate(cutoff.getDate() - 30)
        const cutoffStr = cutoff.toISOString().slice(0, 10)
        return rec.date >= cutoffStr
      }
      if (statsRange === '90') {
        const cutoff = new Date()
        cutoff.setDate(cutoff.getDate() - 90)
        const cutoffStr = cutoff.toISOString().slice(0, 10)
        return rec.date >= cutoffStr
      }
      if (statsRange === 'custom') {
        let match = true
        if (customStartDate) {
          match = match && (rec.date >= customStartDate)
        }
        if (customEndDate) {
          match = match && (rec.date <= customEndDate)
        }
        return match
      }
      return true // 'all'
    })
  }, [empRecords, statsRange, customStartDate, customEndDate])

  const stats = useMemo(() => {
    const s = {
      present: 0,
      absent: 0,
      late: 0,
      halfDay: 0,
      earlyCheckout: 0,
      wfhDays: 0,
      officeDays: 0,
      totalDays: filteredRecords.length
    }

    filteredRecords.forEach(rec => {
      if (rec.status === 'present') s.present++
      else if (rec.status === 'absent') s.absent++
      else if (rec.status === 'late') {
        s.present++
        s.late++
      }
      else if (rec.status === 'half_day') s.halfDay++
      else if (rec.status === 'early_checkout') {
        s.present++
        s.earlyCheckout++
      }

      if (rec.mode === 'wfh' || rec.work_mode === 'wfh') s.wfhDays++
      else if (rec.mode === 'office' || rec.work_mode === 'office') s.officeDays++
    })
    return s
  }, [filteredRecords])

  const { toast } = useToast()

  // ----- RTK Query Hooks -----
  const pollingInterval = useVisibilityPolling(15000, 60000)
  const { data: attendanceRes, isFetching: loading, refetch: load } = useGetAttendanceQuery({
    page,
    per_page: PER_PAGE,
    ...(selectedDate ? { date: selectedDate } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(debouncedSearch ? { search: debouncedSearch } : {})
  }, { pollingInterval, skip: activeView !== 'records' })

  const { data: weeklyOverviewRes, isFetching: loadingWeekly, refetch: refetchWeekly } = useGetWeeklyAttendanceOverviewQuery({
    date: selectedDate || new Date().toISOString().slice(0, 10),
    page: weeklyPage,
    per_page: PER_PAGE,
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(weeklyDepartment ? { department: weeklyDepartment } : {}),
    ...(weeklyStatusFilters.length > 0 ? { statuses: weeklyStatusFilters.join(',') } : {}),
  }, { pollingInterval, skip: activeView !== 'weekly' })

  const { data: settingsRes, refetch: refetchSettings } = useGetAttendanceSettingsQuery()

  const normalizeAttendanceCfg = useCallback((raw: any) => {
    const merged = { ...DEFAULT_CFG, ...(raw?.data || raw || {}) }
    const hhmm = (v: any, fallback: string) => {
      const s = String(v ?? fallback ?? '').trim()
      return /^\d{2}:\d{2}/.test(s) ? s.slice(0, 5) : fallback
    }
    const numOr = (v: any, fallback: number) => {
      const n = Number(v)
      return Number.isFinite(n) && v !== '' && v !== null && v !== undefined ? n : fallback
    }
    return {
      ...merged,
      checkin_open: hhmm(merged.checkin_open, DEFAULT_CFG.checkin_open),
      late_after: hhmm(merged.late_after, DEFAULT_CFG.late_after),
      checkin_close: hhmm(merged.checkin_close, DEFAULT_CFG.checkin_close),
      checkout_open: hhmm(merged.checkout_open, DEFAULT_CFG.checkout_open),
      checkout_close: hhmm(merged.checkout_close, DEFAULT_CFG.checkout_close),
      lunch_start: hhmm(merged.lunch_start, DEFAULT_CFG.lunch_start),
      lunch_end: hhmm(merged.lunch_end, DEFAULT_CFG.lunch_end),
      evening_start: hhmm(merged.evening_start, DEFAULT_CFG.evening_start),
      evening_end: hhmm(merged.evening_end, DEFAULT_CFG.evening_end),
      absence_mark_after: hhmm(merged.absence_mark_after, DEFAULT_CFG.absence_mark_after),
      lunch_duration_min: numOr(merged.lunch_duration_min, DEFAULT_CFG.lunch_duration_min),
      evening_duration_min: numOr(merged.evening_duration_min, DEFAULT_CFG.evening_duration_min),
      geofence_radius_meters: Number(merged.geofence_radius_meters ?? DEFAULT_CFG.geofence_radius_meters) || 50,
      office_locations: Array.isArray(merged.office_locations)
        ? merged.office_locations.map((l: any) => ({ name: l?.name || '', lat: l?.lat ?? '', lng: l?.lng ?? '' }))
        : [...DEFAULT_CFG.office_locations],
    }
  }, [])

  const savedCfg = useMemo(
    () => normalizeAttendanceCfg(settingsRes?.data),
    [settingsRes?.data, normalizeAttendanceCfg],
  )

  // Keep saved policy reflected outside the modal without clobbering active unsaved draft edits.
  useEffect(() => {
    if (!showCfg) {
      setCfg(savedCfg)
    }
  }, [savedCfg, showCfg])

  const updateBreakWindowField = useCallback(
    (kind: 'lunch' | 'evening', edge: 'start' | 'end', nextTime: string) => {
      const startKey = `${kind}_start`
      const endKey = `${kind}_end`
      const durKey = `${kind}_duration_min`
      const maxMin = kind === 'lunch' ? 120 : 60
      setCfg((prev: any) => {
        const next = { ...prev, [edge === 'start' ? startKey : endKey]: nextTime }
        const toMins = (hm: string) => {
          const m = String(hm || '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/)
          return m ? Number(m[1]) * 60 + Number(m[2]) : null
        }
        const prevStart = toMins(prev[startKey])
        const prevEnd = toMins(prev[endKey])
        const nextStart = toMins(next[startKey])
        const nextEnd = toMins(next[endKey])
        if (nextStart !== null && nextEnd !== null && nextEnd > nextStart) {
          const nextSpan = Math.min(maxMin, nextEnd - nextStart)
          const prevSpan = prevStart !== null && prevEnd !== null && prevEnd > prevStart ? prevEnd - prevStart : null
          const curDur = Number(prev[durKey])
          if (prevSpan !== null && curDur === prevSpan) {
            next[durKey] = nextSpan
          } else if (Number.isFinite(curDur) && curDur > nextSpan) {
            next[durKey] = nextSpan
          }
        }
        return next
      })
    },
    [],
  )

  useEffect(() => {
    if (!showCfg) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setShowCfg(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showCfg, saving])

  const { data: employeesRes } = useGetEmployeesQuery(
    { per_page: 500 },
    { skip: !showAdd }
  )

  const [updateSettings] = useUpdateAttendanceSettingsMutation()
  const [addRecord] = useManualCreateAttendanceMutation()
  const [updateRecord] = useManualUpdateAttendanceMutation()

  const d = attendanceRes?.data
  const records = d?.records || d || []
  const pagination = d?.pagination || null

  const employees = employeesRes?.data?.employees || employeesRes?.data || []

  // Reset to page 1 when filters change
  const applyFilter = (newDate, newStatus) => {
    setSelectedDate(newDate)
    setStatusFilter(newStatus)
    setPage(1)
  }

  const toggleSettings = () => {
    setShowCfg((prev) => {
      const next = !prev
      if (next) {
        setCfg(savedCfg)
        refetchSettings()
      }
      return next
    })
  }

  // When false, the Net Working Hours field is auto-filled from check-in/out
  // and break timings. Setting it true means HR typed a manual override.
  const manualHoursRef = useRef(false)

  // Opens a fresh "Add" form (header button) with an empty record.
  const openAddForm = () => {
    manualHoursRef.current = false
    setEditingId(null)
    setForm(blankForm())
    setShowAdd(true)
  }

  const openAddForCell = (emp: any, dateStr: string, existingRecord: any | null) => {
    if (existingRecord) {
      editRecord({ ...existingRecord, employee_id: emp.id })
      return
    }
    manualHoursRef.current = false
    setEditingId(null)
    setForm({
      ...blankForm(),
      employee_id: emp.id,
      date: dateStr,
      status: 'present',
    })
    setShowAdd(true)
  }

  // Close + reset, used by the header Close button, Cancel and after save.
  const closeForm = () => {
    setShowAdd(false)
    setEditingId(null)
    manualHoursRef.current = false
  }

  const handleBreakChange = (idx, key, value) => {
    setForm(p => ({ ...p, breaks: p.breaks.map((b, i) => i === idx ? { ...b, [key]: value } : b) }))
  }

  const handleAddBreak = () => {
    setForm(p => ({ ...p, breaks: [...p.breaks, { break_type: 'break', started_at: '', ended_at: '' }] }))
  }

  const handleRemoveBreak = (idx) => {
    setForm(p => (p.breaks.length <= 1 ? p : { ...p, breaks: p.breaks.filter((_, i) => i !== idx) }))
  }

  // Auto-fill net working hours whenever punch times or breaks change, unless
  // HR has manually overridden the value.
  useEffect(() => {
    if (manualHoursRef.current) return
    const calc = computeNetHoursFromForm(form)
    if (calc !== '' && calc !== form.working_hours) {
      setForm(p => ({ ...p, working_hours: calc }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.check_in, form.check_out, form.breaks])

  const editRecord = (record) => {
    manualHoursRef.current = false
    const savedBreaks = Array.isArray(record.breaks) && record.breaks.length
      ? record.breaks.map(b => ({
          break_type: ['lunch', 'evening', 'break', 'manual'].includes(b.break_type) ? b.break_type : 'break',
          started_at: formatTime24(b.started_at),
          ended_at: formatTime24(b.ended_at),
        }))
      : defaultBreaks()
    setForm({
      employee_id: record.employee_id,
      date: record.date || new Date().toISOString().slice(0, 10),
      status: record.status || 'present',
      check_in: record.check_in?.slice(0, 5) || '',
      check_out: record.check_out?.slice(0, 5) || '',
      late_minutes: String(record.late_minutes || 0),
      working_hours: record.working_hours || record.net_working_hours || computeNetHoursFromForm(record) || '',
      daily_task_update: record.daily_task_update || '',
      checkin_location: record.checkin_location || '',
      checkin_lat: record.checkin_lat ?? '',
      checkin_lng: record.checkin_lng ?? '',
      checkin_device: record.checkin_device || '',
      breaks: savedBreaks,
    })
    setEditingId(record.id || record._id || null)
    setShowAdd(true)
  }

  const saveCfg = async () => {
    const cleanTime = (v: any) => String(v || '').trim().slice(0, 5)
    const isHm = (v: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)
    const toMins = (v: string) => {
      const [h, m] = v.split(':').map(Number)
      return h * 60 + m
    }
    const checkinOpen = cleanTime(cfg.checkin_open)
    const lateAfter = cleanTime(cfg.late_after)
    const checkinClose = cleanTime(cfg.checkin_close)
    const checkoutOpen = cleanTime(cfg.checkout_open)
    const checkoutClose = cleanTime(cfg.checkout_close)
    const lunchStart = cleanTime(cfg.lunch_start)
    const lunchEnd = cleanTime(cfg.lunch_end)
    const eveningStart = cleanTime(cfg.evening_start)
    const eveningEnd = cleanTime(cfg.evening_end)
    const absenceAfter = cleanTime(cfg.absence_mark_after || DEFAULT_CFG.absence_mark_after)

    if (!isHm(checkinOpen) || !isHm(lateAfter) || !isHm(checkinClose)) {
      toast('Please enter valid Check-In Opens, Late Threshold, and Window Closes times.', 'error')
      return
    }
    if (!isHm(checkoutOpen) || !isHm(checkoutClose) || !isHm(absenceAfter)) {
      toast('Please enter valid Checkout Opens, Checkout Closes, and Auto-Absent Cutoff times.', 'error')
      return
    }
    if (checkinOpen > lateAfter || lateAfter > checkinClose) {
      toast('Check-In schedule must follow Opens <= Late Threshold <= Closes.', 'error')
      return
    }
    if (checkoutOpen > checkoutClose) {
      toast('Checkout Opens must be before or equal to Checkout Closes.', 'error')
      return
    }

    const lunchDur = cfg.lunch_duration_min === '' ? NaN : Number(cfg.lunch_duration_min)
    const eveningDur = cfg.evening_duration_min === '' ? NaN : Number(cfg.evening_duration_min)
    if (!isViyana) {
      if (!isHm(lunchStart) || !isHm(lunchEnd)) {
        toast('Please enter valid Lunch Start and Lunch End times.', 'error')
        return
      }
      if (lunchStart > lunchEnd) {
        toast('Lunch Start must be before or equal to Lunch End.', 'error')
        return
      }
      if (!Number.isFinite(lunchDur) || lunchDur < 0 || lunchDur > 120) {
        toast('Lunch allowed duration must be between 0 and 120 minutes.', 'error')
        return
      }
      const lunchSpan = toMins(lunchEnd) - toMins(lunchStart)
      if (lunchDur > 0 && lunchSpan > 0 && lunchDur > lunchSpan) {
        toast(`Lunch duration (${lunchDur}m) cannot exceed the Lunch window (${lunchSpan}m).`, 'error')
        return
      }
      if (!isHm(eveningStart) || !isHm(eveningEnd)) {
        toast('Please enter valid Evening Break Start and End times.', 'error')
        return
      }
      if (eveningStart > eveningEnd) {
        toast('Evening Break Start must be before or equal to Evening Break End.', 'error')
        return
      }
      if (!Number.isFinite(eveningDur) || eveningDur < 0 || eveningDur > 60) {
        toast('Evening break allowed duration must be between 0 and 60 minutes.', 'error')
        return
      }
      const eveningSpan = toMins(eveningEnd) - toMins(eveningStart)
      if (eveningDur > 0 && eveningSpan > 0 && eveningDur > eveningSpan) {
        toast(`Evening break duration (${eveningDur}m) cannot exceed the Break window (${eveningSpan}m).`, 'error')
        return
      }
    }

    const radius = Number(cfg.geofence_radius_meters)
    if (!Number.isFinite(radius) || radius < 10 || radius > 5000) {
      toast('Geofence radius must be between 10 and 5000 meters.', 'error')
      return
    }

    const rawLocations = Array.isArray(cfg.office_locations) ? cfg.office_locations : []
    const cleanedLocations: Array<{ name: string; lat: number; lng: number }> = []
    for (const loc of rawLocations) {
      const name = String(loc?.name || '').trim()
      const latEmpty = loc?.lat === '' || loc?.lat === null || loc?.lat === undefined
      const lngEmpty = loc?.lng === '' || loc?.lng === null || loc?.lng === undefined
      const lat = Number(loc?.lat)
      const lng = Number(loc?.lng)
      if (!name || latEmpty || lngEmpty || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) {
        toast('Each office location needs a name and valid latitude / longitude.', 'error')
        return
      }
      cleanedLocations.push({ name, lat, lng })
    }
    if (cleanedLocations.length === 0) {
      toast('At least one office location is required for geofencing.', 'error')
      return
    }

    const payload = {
      checkin_open: checkinOpen,
      late_after: lateAfter,
      checkin_close: checkinClose,
      checkout_open: checkoutOpen,
      checkout_close: checkoutClose,
      lunch_start: lunchStart,
      lunch_end: lunchEnd,
      lunch_duration_min: Math.max(0, Math.min(120, Number.isFinite(lunchDur) ? Math.trunc(lunchDur) : 60)),
      evening_start: eveningStart,
      evening_end: eveningEnd,
      evening_duration_min: Math.max(0, Math.min(60, Number.isFinite(eveningDur) ? Math.trunc(eveningDur) : 30)),
      absence_mark_after: absenceAfter,
      auto_presence_pause_enabled: false,
      geofence_radius_meters: Math.round(radius),
      office_locations: cleanedLocations,
    }

    setSaving(true)
    try {
      await updateSettings(payload).unwrap()
      toast('Attendance rules saved and synced across all portals.', 'success')
      setShowCfg(false)
      refetchSettings()
      if (activeView === 'records') load()
      if (activeView === 'weekly') refetchWeekly()
      window.dispatchEvent(new CustomEvent('attendance-changed', { detail: { source: 'settings-updated' } }))
    } catch (err: any) {
      const msg = Array.isArray(err?.data?.message)
        ? err.data.message[0]
        : (err?.data?.message || err?.message || 'Failed to save settings.')
      toast(msg, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveRecord = async (e) => {
    e.preventDefault()
    if (!form.employee_id || !form.date || !form.status) {
      toast('Employee, date and status are required.', 'error')
      return
    }
    setSaving(true)
    try {
      const payload: any = { ...form }
      // Always send late_minutes as a number, not a string.
      payload.late_minutes = Number(payload.late_minutes) || 0
      // Preserve null when cleared during edit, omit when blank on create (never coerce "" -> 0).
      payload.checkin_lat =
        form.checkin_lat === '' || form.checkin_lat === null || form.checkin_lat === undefined
          ? (editingId ? null : undefined)
          : Number(form.checkin_lat)
      payload.checkin_lng =
        form.checkin_lng === '' || form.checkin_lng === null || form.checkin_lng === undefined
          ? (editingId ? null : undefined)
          : Number(form.checkin_lng)
      // Send only filled break windows.
      payload.breaks = (form.breaks || []).filter(b => b.started_at && b.ended_at)
      // Always recompute net working hours from punches if available.
      if (payload.status !== 'absent' && payload.check_in) {
        const recomputed = computeNetHoursFromForm(payload)
        if (recomputed) payload.working_hours = recomputed
      }
      if (payload.status === 'absent') {
        payload.check_in = ''; payload.check_out = ''
        payload.late_minutes = 0; payload.working_hours = ''; payload.breaks = []
      }
      if (editingId) {
        await updateRecord({ id: editingId, data: payload }).unwrap()
      } else {
        await addRecord(payload).unwrap()
      }
      toast(editingId ? 'Attendance record updated.' : 'Attendance record saved.', 'success')
      manualHoursRef.current = false
      setEditingId(null)
      setForm(blankForm())
      setShowAdd(false)
      if (!editingId) setPage(1)
      // Force an immediate refetch so the table updates right away.
      load()
      refetchWeekly()
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to save attendance.', 'error')
    } finally { setSaving(false) }
  }

  const updateStatus = async (record, status) => {
    setUpdatingId(record.id)
    try {
      await updateRecord({ id: record.id, data: { status } }).unwrap()
      toast('Attendance updated.', 'success')
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to update.', 'error')
    } finally { setUpdatingId(null) }
  }

  const totalPages = pagination ? Math.ceil(pagination.total / PER_PAGE) : 1

  // Live Attendance Metrics
  const totalScheduledCount = pagination ? pagination.total : records.length
  const presentCount = records.filter(r => r.status === 'present' || r.status === 'half_day').length
  const lateCount = records.filter(r => r.status === 'late' || (r.late_minutes && Number(r.late_minutes) > 0)).length
  const onBreakCount = records.filter(r => {
    return r.active_activity_type === 'lunch' ||
      r.active_activity_type === 'evening' ||
      r.active_activity_type === 'break' ||
      (Array.isArray(r.breaks) && r.breaks.some(b => b.status === 'active'))
  }).length
  const absentCount = records.filter(r => r.status === 'absent').length

  return (
    <div className="hr-attendance-page">
      {activeView === 'sheet' ? (
        <AttendanceSheetView
          mode="hr"
          activeView={activeView}
          onChangeView={setActiveView}
          onOpenSettings={toggleSettings}
        />
      ) : (
        <>
          {activeView === 'weekly' && (
            <div style={{ marginBottom: showCfg || showAdd ? 18 : 0 }}>
              <WeeklyAttendanceDashboard
                overview={weeklyOverviewRes?.data}
                loading={loadingWeekly}
                selectedDate={selectedDate || new Date().toISOString().slice(0, 10)}
                onChangeDate={(next) => {
                  setSelectedDate(next);
                  setWeeklyPage(1);
                }}
                search={search}
                onChangeSearch={setSearch}
                department={weeklyDepartment}
                onChangeDepartment={(dept) => {
                  setWeeklyDepartment(dept);
                  setWeeklyPage(1);
                }}
                statusFilters={weeklyStatusFilters}
                onChangeStatusFilters={(next) => {
                  setWeeklyStatusFilters(next);
                  setWeeklyPage(1);
                }}
                page={weeklyPage}
                onChangePage={setWeeklyPage}
                activeView={activeView}
                onChangeView={setActiveView}
                onRefresh={() => refetchWeekly()}
                onOpenSettings={toggleSettings}
                onOpenAdd={openAddForm}
                onSelectEmployee={(empId) => setSelectedEmpId(empId)}
                onSelectCell={openAddForCell}
              />
            </div>
          )}

          {activeView === 'records' && (
            <div style={{ marginBottom: showCfg || showAdd ? 18 : 0 }}>
              <DailyRecordsDashboard
                records={records}
                pagination={pagination}
                loading={loading}
                isViyana={isViyana}
                cfg={savedCfg}
                selectedDate={selectedDate}
                statusFilter={statusFilter}
                search={search}
                page={page}
                perPage={PER_PAGE}
                activeView={activeView}
                updatingId={updatingId}
                onChangeView={setActiveView}
                onChangeSearch={setSearch}
                onApplyFilter={applyFilter}
                onChangePage={setPage}
                onRefresh={() => load()}
                onOpenSettings={toggleSettings}
                onOpenAdd={openAddForm}
                onSelectEmployee={(empId) => setSelectedEmpId(empId)}
                onEditRecord={editRecord}
                onUpdateStatus={updateStatus}
              />
            </div>
          )}

      {/* Settings Modal Overlay */}
      {showCfg && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9998] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => { if (!saving) setShowCfg(false) }}
          role="dialog"
          aria-modal="true"
          aria-label="Attendance Rules & Timing Policies"
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-indigo-50/90 via-slate-50 to-violet-50/70 dark:from-indigo-950/35 dark:via-[#111827] dark:to-violet-950/25 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
                  <Settings size={19} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-[17px] font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
                    Attendance Rules &amp; Timing Policies
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-0 leading-snug">
                    Configure check-in windows, break policies, and office geofence locations
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden sm:inline-flex items-center h-7 px-2.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70 whitespace-nowrap">
                  IST (UTC+05:30)
                </span>
                <button
                  type="button"
                  onClick={() => setShowCfg(false)}
                  disabled={saving}
                  aria-label="Close attendance settings"
                  className="h-8 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <X size={14} />
                  <span>Close</span>
                </button>
              </div>
            </div>

            {/* Scrollable Form Body */}
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">

              {/* Shift & Break Windows: Symmetrical 2-Column Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">

                {/* 1. Check-In Window */}
                <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 flex flex-col gap-3.5">
                  <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
                    <span className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <LogIn size={15} />
                    </span>
                    <h4 className="text-[13px] font-extrabold text-slate-900 dark:text-white tracking-tight m-0">
                      Check-In Window
                    </h4>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Window Opens
                      </label>
                      <input
                        type="time"
                        value={cfg.checkin_open || ''}
                        onChange={e => setCfg(p => ({ ...p, checkin_open: e.target.value }))}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Earliest allowed punch-in time
                      </span>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Late Threshold
                      </label>
                      <input
                        type="time"
                        value={cfg.late_after || ''}
                        onChange={e => setCfg(p => ({ ...p, late_after: e.target.value }))}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Punches after this time are flagged as Late
                      </span>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Window Closes (Cutoff)
                      </label>
                      <input
                        type="time"
                        value={cfg.checkin_close || ''}
                        onChange={e => setCfg(p => ({ ...p, checkin_close: e.target.value }))}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        HR approval required for late check-in after cutoff
                      </span>
                    </div>
                  </div>
                </section>

                {/* 2. Checkout Window */}
                <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 flex flex-col gap-3.5">
                  <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
                    <span className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <LogOut size={15} />
                    </span>
                    <h4 className="text-[13px] font-extrabold text-slate-900 dark:text-white tracking-tight m-0">
                      Checkout Window
                    </h4>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Checkout Opens
                      </label>
                      <input
                        type="time"
                        value={cfg.checkout_open || ''}
                        onChange={e => setCfg(p => ({ ...p, checkout_open: e.target.value }))}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Checkouts earlier than this are marked Early Checkout
                      </span>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Checkout Closes
                      </label>
                      <input
                        type="time"
                        value={cfg.checkout_close || ''}
                        onChange={e => setCfg(p => ({ ...p, checkout_close: e.target.value }))}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Punches beyond this time count toward Overtime
                      </span>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Auto-Absent Cutoff
                      </label>
                      <input
                        type="time"
                        value={cfg.absence_mark_after || ''}
                        onChange={e => setCfg(p => ({ ...p, absence_mark_after: e.target.value }))}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Unpunched employees are marked Absent after this cutoff
                      </span>
                    </div>
                  </div>
                </section>

                {/* 3. Lunch Break & 4. Evening Break */}
                {!isViyana && (
                  <>
                    <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 flex flex-col gap-3.5">
                      <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
                        <span className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200/70 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                          <Coffee size={15} />
                        </span>
                        <h4 className="text-[13px] font-extrabold text-slate-900 dark:text-white tracking-tight m-0">
                          Lunch Break Policy
                        </h4>
                      </div>
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              Lunch Start
                            </label>
                              <input
                              type="time"
                              value={cfg.lunch_start || ''}
                              onChange={e => updateBreakWindowField('lunch', 'start', e.target.value)}
                              className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              Lunch End
                            </label>
                            <input
                              type="time"
                              value={cfg.lunch_end || ''}
                              onChange={e => updateBreakWindowField('lunch', 'end', e.target.value)}
                              className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            Allowed Duration (Minutes)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={120}
                            value={cfg.lunch_duration_min ?? ''}
                            onChange={e => setCfg(p => ({ ...p, lunch_duration_min: e.target.value }))}
                            className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                          <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            Excluded from net productive working hours
                          </span>
                        </div>
                      </div>
                    </section>

                    <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 flex flex-col gap-3.5">
                      <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
                        <span className="w-7 h-7 rounded-lg bg-purple-50 dark:bg-purple-950/60 border border-purple-200/70 dark:border-purple-800/70 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                          <Sunset size={15} />
                        </span>
                        <h4 className="text-[13px] font-extrabold text-slate-900 dark:text-white tracking-tight m-0">
                          Evening / Tea Break Policy
                        </h4>
                      </div>
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              Break Start
                            </label>
                            <input
                              type="time"
                              value={cfg.evening_start || ''}
                              onChange={e => updateBreakWindowField('evening', 'start', e.target.value)}
                              className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              Break End
                            </label>
                            <input
                              type="time"
                              value={cfg.evening_end || ''}
                              onChange={e => updateBreakWindowField('evening', 'end', e.target.value)}
                              className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            Allowed Duration (Minutes)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={cfg.evening_duration_min ?? ''}
                            onChange={e => setCfg(p => ({ ...p, evening_duration_min: e.target.value }))}
                            className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                          <span className="block mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            Excluded from net productive working hours
                          </span>
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </div>

              {/* Office Locations (Geofencing) */}
              <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/70 dark:border-blue-800/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                      <MapPin size={15} />
                    </span>
                    <h4 className="text-[13px] font-extrabold text-slate-900 dark:text-white tracking-tight m-0">
                      Office Locations (Geofencing)
                    </h4>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Radius (m)</span>
                      <input
                        type="number"
                        min={10}
                        max={5000}
                        value={cfg.geofence_radius_meters ?? ''}
                        onChange={e => setCfg(p => ({ ...p, geofence_radius_meters: e.target.value === '' ? '' : Number(e.target.value) }))}
                        className="w-16 h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-xs font-bold text-slate-900 dark:text-white text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setCfg(p => ({ ...p, office_locations: [...(p.office_locations || []), { name: '', lat: '', lng: '' }] }))}
                      className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Plus size={12} />
                      <span>Add Location</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {(cfg.office_locations || []).map((loc, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_115px_115px_30px] gap-2 items-center bg-white dark:bg-[#0f172a] p-2 rounded-xl border border-slate-200/80 dark:border-slate-800"
                    >
                      <input
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 min-w-0"
                        placeholder="Office Name (e.g. HQ Bengaluru)"
                        value={loc.name || ''}
                        onChange={e => {
                          const arr = [...(cfg.office_locations || [])]
                          arr[i] = { ...arr[i], name: e.target.value }
                          setCfg(p => ({ ...p, office_locations: arr }))
                        }}
                      />
                      <input
                        type="number"
                        step="any"
                        className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 min-w-0"
                        placeholder="Latitude"
                        value={loc.lat ?? ''}
                        onChange={e => {
                          const arr = [...(cfg.office_locations || [])]
                          arr[i] = { ...arr[i], lat: e.target.value }
                          setCfg(p => ({ ...p, office_locations: arr }))
                        }}
                      />
                      <input
                        type="number"
                        step="any"
                        className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 min-w-0"
                        placeholder="Longitude"
                        value={loc.lng ?? ''}
                        onChange={e => {
                          const arr = [...(cfg.office_locations || [])]
                          arr[i] = { ...arr[i], lng: e.target.value }
                          setCfg(p => ({ ...p, office_locations: arr }))
                        }}
                      />
                      <button
                        type="button"
                        aria-label="Remove location"
                        disabled={(cfg.office_locations || []).length <= 1}
                        title={(cfg.office_locations || []).length <= 1 ? 'At least one office location is required' : 'Remove location'}
                        onClick={() => {
                          const arr = [...(cfg.office_locations || [])]
                          if (arr.length <= 1) return
                          arr.splice(i, 1)
                          setCfg(p => ({ ...p, office_locations: arr }))
                        }}
                        className="h-8 w-full sm:w-[30px] rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 disabled:opacity-40 disabled:cursor-not-allowed text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                  {(!cfg.office_locations || cfg.office_locations.length === 0) && (
                    <div className="min-h-[64px] rounded-xl border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 px-3 py-4 text-center">
                      No office locations configured.
                    </div>
                  )}
                </div>
              </section>

              {/* Active Policy Summary Bar */}
              <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/25 px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200">
                <Clock size={15} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 leading-relaxed">
                  <span>
                    <strong className="text-slate-900 dark:text-white">Shift:</strong> {cfg.checkin_open} – {cfg.checkout_close}
                  </span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">Late After:</strong> {cfg.late_after}
                  </span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">Auto-Absent:</strong> {cfg.absence_mark_after || DEFAULT_CFG.absence_mark_after}
                  </span>
                  {!isViyana && (
                    <>
                      <span>
                        <strong className="text-slate-900 dark:text-white">Lunch:</strong> {cfg.lunch_start} – {cfg.lunch_end} ({cfg.lunch_duration_min}m)
                      </span>
                      <span>
                        <strong className="text-slate-900 dark:text-white">Evening Break:</strong> {cfg.evening_start} – {cfg.evening_end} ({cfg.evening_duration_min}m)
                      </span>
                    </>
                  )}
                  <span>
                    <strong className="text-slate-900 dark:text-white">Geofence:</strong> {(cfg.office_locations || []).length} office{(cfg.office_locations || []).length === 1 ? '' : 's'} · {cfg.geofence_radius_meters || 50}m
                  </span>
                </div>
              </div>

            </div>

            {/* Sticky Footer */}
            <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                Updated timing policies apply immediately to new punches &amp; breaks.
              </span>
              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={() => setShowCfg(false)}
                  disabled={saving}
                  className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveCfg}
                  disabled={saving}
                  className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer transition-colors"
                >
                  <Save size={14} />
                  <span>{saving ? 'Saving Settings...' : 'Save Timing Policy'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Add / Update Attendance Form */}
      {showAdd && (
        <form className="card" style={{ marginBottom: 22, borderRadius: '20px', border: '1px solid var(--border)', boxShadow: 'var(--shadow-md)', padding: 0, overflow: 'hidden' }} onSubmit={saveRecord}>
          
          {/* Header */}
          <div style={{ padding: '20px 24px', background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.08) 0%, rgba(99, 102, 241, 0.04) 100%)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 42, height: 42, borderRadius: '12px', background: '#3b82f6', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(59, 130, 246, 0.3)' }}>
                <Plus size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: 'var(--text)', fontFamily: 'Outfit, sans-serif' }}>{editingId ? 'Update Attendance Record' : 'Manual Attendance Entry'}</h3>
                <p style={{ margin: '3px 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>Log or modify shift hours, punch times, and work updates for any employee</p>
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-secondary" onClick={closeForm} style={{ borderRadius: '10px' }}>
              <X size={14} /> Close Form
            </button>
          </div>

          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
            
            {/* Section 1: Employee, Date, Status, Late Minutes */}
            <div style={{ background: 'var(--surface-2)', padding: '18px', borderRadius: '16px', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                <User size={15} style={{ color: 'var(--primary)' }} /> Employee & Status Details
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                
                {/* Employee Select */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-employee" style={{ fontSize: '12px', fontWeight: 700 }}>Employee <span style={{ color: 'var(--danger)' }}>*</span></label>
                  <select className="form-select" id="record-employee" value={form.employee_id}
                    onChange={e => setForm(p => ({ ...p, employee_id: e.target.value }))}
                    style={{ borderRadius: '10px' }} required>
                    <option value="">Select an employee...</option>
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.employee_code ? `#${emp.employee_code}` : ''}) {!isViyana && emp.department ? `· ${emp.department}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Date */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-date" style={{ fontSize: '12px', fontWeight: 700 }}>Attendance Date <span style={{ color: 'var(--danger)' }}>*</span></label>
                  <input type="date" className="form-input" id="record-date" value={form.date}
                    onChange={e => setForm(p => ({ ...p, date: e.target.value }))}
                    style={{ borderRadius: '10px' }} required />
                </div>

                {/* Status */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-status" style={{ fontSize: '12px', fontWeight: 700 }}>Attendance Status <span style={{ color: 'var(--danger)' }}>*</span></label>
                  <select className="form-select" id="record-status" value={form.status}
                    onChange={e => setForm(p => ({ ...p, status: e.target.value }))}
                    style={{ borderRadius: '10px' }}>
                    {STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>

                {/* Late Minutes */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-late-minutes" style={{ fontSize: '12px', fontWeight: 700 }}>Late Arrival (Mins)</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input type="number" min="0" className="form-input" id="record-late-minutes" value={form.late_minutes}
                      disabled={form.status === 'absent'}
                      onChange={e => setForm(p => ({ ...p, late_minutes: e.target.value }))}
                      style={{ borderRadius: '10px', flex: 1 }} />
                    <button type="button" className="btn btn-secondary btn-sm" style={{ borderRadius: '8px', fontSize: '11px', padding: '0 8px' }}
                      disabled={form.status === 'absent'}
                      onClick={() => setForm(p => ({ ...p, late_minutes: String((Number(p.late_minutes) || 0) + 15) }))}>
                      +15m
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ borderRadius: '8px', fontSize: '11px', padding: '0 8px' }}
                      disabled={form.status === 'absent'}
                      onClick={() => setForm(p => ({ ...p, late_minutes: '0' }))}>
                      0m
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Shift Timings & Work Updates */}
            <div style={{ background: 'var(--surface-2)', padding: '18px', borderRadius: '16px', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={15} style={{ color: '#10b981' }} /> Timings & Work Update
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-checkin" style={{ fontSize: '12px', fontWeight: 700 }}>Check-In Time</label>
                  <input type="time" className="form-input" id="record-checkin" value={form.check_in}
                    disabled={form.status === 'absent'}
                    onChange={e => setForm(p => ({ ...p, check_in: e.target.value }))}
                    style={{ borderRadius: '10px' }} />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-checkout" style={{ fontSize: '12px', fontWeight: 700 }}>Check-Out Time</label>
                  <input type="time" className="form-input" id="record-checkout" value={form.check_out}
                    disabled={form.status === 'absent'}
                    onChange={e => setForm(p => ({ ...p, check_out: e.target.value }))}
                    style={{ borderRadius: '10px' }} />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '12px', fontWeight: 700 }}>Net Working Hours</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="form-input" placeholder="Auto from check-in/out" value={form.working_hours}
                      disabled={form.status === 'absent'}
                      onChange={e => {
                        manualHoursRef.current = true
                        setForm(p => ({ ...p, working_hours: e.target.value }))
                      }}
                      style={{ borderRadius: '10px', flex: 1 }} />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      title="Recompute from check-in/out and breaks"
                      disabled={form.status === 'absent'}
                      onClick={() => {
                        manualHoursRef.current = false
                        setForm(p => ({ ...p, working_hours: computeNetHoursFromForm(p) }))
                      }}
                      style={{ borderRadius: '8px', fontSize: '11px', padding: '0 10px', whiteSpace: 'nowrap' }}
                    >
                      ↻ Auto
                    </button>
                  </div>
                </div>
              </div>

              {/* Break Timings - deducts lunch/break from net hours */}
              {!isViyana && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <Coffee size={14} style={{ color: '#f59e0b' }} />
                    <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text)' }}>Break Timings</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Net hours = Check-out − Check-in minus breaks</span>
                  </div>
                  {(form.breaks || []).map((b, idx) => (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 10, alignItems: 'end' }}>
                      <div>
                        <label className="form-label" style={{ fontSize: '11px', fontWeight: 700 }}>Break Type</label>
                        <select
                          className="form-select"
                          value={b.break_type}
                          disabled={form.status === 'absent'}
                          onChange={e => handleBreakChange(idx, 'break_type', e.target.value)}
                          style={{ borderRadius: '10px' }}
                        >
                          {BREAK_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '11px', fontWeight: 700 }}>
                          {b.break_type === 'lunch' ? 'Went on Lunch' : 'Started (on break)'}
                        </label>
                        <input
                          type="time"
                          className="form-input"
                          value={b.started_at}
                          disabled={form.status === 'absent'}
                          onChange={e => handleBreakChange(idx, 'started_at', e.target.value)}
                          style={{ borderRadius: '10px' }}
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '11px', fontWeight: 700 }}>
                          {b.break_type === 'lunch' ? 'Ended Lunch (back to work)' : 'Ended (back to work)'}
                        </label>
                        <input
                          type="time"
                          className="form-input"
                          value={b.ended_at}
                          disabled={form.status === 'absent'}
                          onChange={e => handleBreakChange(idx, 'ended_at', e.target.value)}
                          style={{ borderRadius: '10px' }}
                        />
                      </div>
                      {form.breaks.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={form.status === 'absent' || form.breaks.length <= 1}
                          onClick={() => handleRemoveBreak(idx)}
                          style={{ borderRadius: '8px', fontSize: '11px', justifySelf: 'end', padding: '6px 10px' }}
                        >
                          <X size={12} /> Remove
                        </button>
                      )}
                    </div>
                  ))}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    {form.breaks.length < 3 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={form.status === 'absent'}
                        onClick={handleAddBreak}
                        style={{ borderRadius: '8px', fontSize: '11px', padding: '6px 10px' }}
                      >
                        <Plus size={12} /> Add Break
                      </button>
                    )}
                    <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      Total break: <b style={{ color: '#f59e0b' }}>{computeBreakSecondsFromForm(form) > 0 ? fmtHMS(computeBreakSecondsFromForm(form)) : '—'}</b>
                    </span>
                    <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                      Auto net: <b style={{ color: 'var(--primary)' }}>{computeNetHoursFromForm(form) || '—'}</b>
                    </span>
                  </div>
                </div>
              )}

              {/* Daily Task Update */}
              <div className="form-group" style={{ marginTop: 14, marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: '12px', fontWeight: 700 }}>Daily Standup / Work Summary</label>
                <textarea className="form-input" rows={2} maxLength={2000}
                  placeholder="Summary of accomplishments or tasks completed during this shift..."
                  value={form.daily_task_update}
                  onChange={e => setForm(p => ({ ...p, daily_task_update: e.target.value }))}
                  style={{ borderRadius: '10px' }} />
              </div>
            </div>

            {/* Section 3: Geolocation & Device Verification */}
            <div style={{ background: 'var(--surface-2)', padding: '18px', borderRadius: '16px', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text)', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                <MapPin size={15} style={{ color: '#06b6d4' }} /> Location & Device Verification
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
                
                {/* Location Select */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-location" style={{ fontSize: '12px', fontWeight: 700 }}>Saved Office Location</label>
                  <select className="form-select" id="record-location" value={form.checkin_location}
                    onChange={e => {
                      const loc = (cfg.office_locations || []).find(l => l.name === e.target.value)
                      setForm(p => ({
                        ...p,
                        checkin_location: e.target.value,
                        checkin_lat: loc ? String(loc.lat) : p.checkin_lat,
                        checkin_lng: loc ? String(loc.lng) : p.checkin_lng,
                      }))
                    }}
                    disabled={form.status === 'absent'}
                    style={{ borderRadius: '10px' }}>
                    <option value="">Select location...</option>
                    {(cfg.office_locations || []).map(l => (
                      <option key={l.name} value={l.name}>{l.name}</option>
                    ))}
                  </select>
                </div>

                {/* Latitude */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-lat" style={{ fontSize: '12px', fontWeight: 700 }}>Latitude</label>
                  <input className="form-input" id="record-lat" type="number" step="any" placeholder="12.9265"
                    value={form.checkin_lat}
                    disabled={form.status === 'absent'}
                    onChange={e => setForm(p => ({ ...p, checkin_lat: e.target.value }))}
                    style={{ borderRadius: '10px' }} />
                </div>

                {/* Longitude */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-lng" style={{ fontSize: '12px', fontWeight: 700 }}>Longitude</label>
                  <input className="form-input" id="record-lng" type="number" step="any" placeholder="77.5508"
                    value={form.checkin_lng}
                    disabled={form.status === 'absent'}
                    onChange={e => setForm(p => ({ ...p, checkin_lng: e.target.value }))}
                    style={{ borderRadius: '10px' }} />
                </div>

                {/* Device */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" htmlFor="record-device" style={{ fontSize: '12px', fontWeight: 700 }}>Device Profile</label>
                  <select className="form-select" id="record-device"
                    value={(cfg.devices || []).some(d => (typeof d === 'object' ? d.name : d) === form.checkin_device) ? form.checkin_device : '__other'}
                    disabled={form.status === 'absent'}
                    onChange={e => setForm(p => ({ ...p, checkin_device: e.target.value === '__other' ? '' : e.target.value }))}
                    style={{ borderRadius: '10px' }}>
                    <option value="">Select device...</option>
                    {(cfg.devices || []).map((d, i) => {
                      const name = typeof d === 'object' ? (d.name || '') : String(d)
                      return <option key={i} value={name}>{name}</option>
                    })}
                    <option value="__other">Other / Custom…</option>
                  </select>
                </div>
              </div>

              {/* Custom Device field if needed */}
              {form.checkin_device && !(cfg.devices || []).some(d => (typeof d === 'object' ? d.name : d) === form.checkin_device) && (
                <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
                  <label className="form-label" htmlFor="record-device-custom" style={{ fontSize: '12px', fontWeight: 700 }}>Custom Device Name</label>
                  <input className="form-input" id="record-device-custom" placeholder="e.g. Biometric Scanner, Dell Latitude 5420"
                    value={form.checkin_device}
                    disabled={form.status === 'absent'}
                    onChange={e => setForm(p => ({ ...p, checkin_device: e.target.value }))}
                    style={{ borderRadius: '10px' }} />
                </div>
              )}

              {/* Location Google Maps Live Preview */}
              {form.checkin_lat && form.checkin_lng && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ width: '100%', height: 180, borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                    <iframe
                      title="Attendance location preview"
                      src={`https://maps.google.com/maps?q=${encodeURIComponent(form.checkin_lat)},${encodeURIComponent(form.checkin_lng)}&z=15&output=embed`}
                      style={{ width: '100%', height: '100%', border: 0 }}
                      loading="lazy"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Form Action Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 4 }}>
              <button type="button" className="btn btn-secondary" onClick={closeForm} style={{ borderRadius: '10px' }}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={saving} style={{ borderRadius: '10px', padding: '9px 22px', fontWeight: 700 }}>
                <Save size={15} /> {saving ? (editingId ? 'Updating Record...' : 'Saving Record...') : (editingId ? 'Update Attendance Record' : 'Save Attendance Record')}
              </button>
            </div>
          </div>
        </form>
      )}

      {selectedEmpId && typeof document !== 'undefined' && createPortal(
        <div style={{ position: 'fixed', inset: 0, top: 0, left: 0, right: 0, bottom: 0, width: '100vw', height: '100vh', background: 'rgba(15,23,42,0.65)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '20px', boxSizing: 'border-box', overflowY: 'auto' }} onClick={() => setSelectedEmpId(null)}>
          <div className="emp-modal-dialog" onClick={e => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="emp-modal-header">
              <div className="emp-modal-header-info">
                <div className="emp-modal-icon-pill">
                  <User size={18} />
                </div>
                <div>
                  <h2 className="emp-modal-title">Employee Profile & Attendance Summary</h2>
                  <p className="emp-modal-subtitle">
                    {employeeData ? `${employeeData.name} (${employeeData.employee_code || 'ID: #' + employeeData.id})` : 'Employee Details'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="emp-modal-close-btn"
                onClick={() => setSelectedEmpId(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Content */}
            <div className="emp-modal-content">
              {loadingEmpDetails || loadingEmpAttendance ? (
                <div className="emp-modal-loading">
                  <div className="spinner" />
                  <span>Loading employee profile & attendance history...</span>
                </div>
              ) : !employeeData ? (
                <div className="emp-modal-empty">
                  <AlertCircle size={32} style={{ opacity: 0.5, marginBottom: 8 }} />
                  <div>Employee details not found.</div>
                </div>
              ) : (
                <div className="emp-modal-grid">
                  {/* Left Column: Biodata Card */}
                  <div className="emp-profile-card">
                    <div className="emp-profile-header">
                      <AttendanceAvatar name={employeeData.name} image={employeeData.profile_image} size={56} />
                      <div className="emp-profile-identity">
                        <h3 className="emp-profile-name">{employeeData.name}</h3>
                        <div className="emp-profile-badges">
                          <span className="emp-code-badge">{employeeData.employee_code || `#${employeeData.id}`}</span>
                          <span className={`emp-status-badge status-${employeeData.status}`}>
                            {employeeData.status === 'active' ? '● Active' : '● Inactive'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="emp-profile-divider" />

                    <div className="emp-profile-details">
                      <div className="emp-detail-row">
                        <div className="emp-detail-icon"><Mail size={15} /></div>
                        <div className="emp-detail-info">
                          <span className="emp-detail-label">Email Address</span>
                          <span className="emp-detail-value email-text" title={employeeData.email}>{employeeData.email || 'N/A'}</span>
                        </div>
                      </div>

                      <div className="emp-detail-row">
                        <div className="emp-detail-icon"><Phone size={15} /></div>
                        <div className="emp-detail-info">
                          <span className="emp-detail-label">Phone</span>
                          <span className="emp-detail-value">{employeeData.phone || 'N/A'}</span>
                        </div>
                      </div>

                      <div className="emp-detail-row">
                        <div className="emp-detail-icon"><Briefcase size={15} /></div>
                        <div className="emp-detail-info">
                          <span className="emp-detail-label">Designation & Dept</span>
                          <span className="emp-detail-value">{employeeData.designation || 'N/A'} · {employeeData.department || 'N/A'}</span>
                        </div>
                      </div>

                      <div className="emp-detail-row">
                        <div className="emp-detail-icon"><MapPin size={15} /></div>
                        <div className="emp-detail-info">
                          <span className="emp-detail-label">Branch Location</span>
                          <span className="emp-detail-value">{employeeData.branch || 'N/A'}</span>
                        </div>
                      </div>

                      <div className="emp-detail-row">
                        <div className="emp-detail-icon"><Calendar size={15} /></div>
                        <div className="emp-detail-info">
                          <span className="emp-detail-label">Joining Date</span>
                          <span className="emp-detail-value">{employeeData.joining_date || 'N/A'}</span>
                        </div>
                      </div>

                      <div className="emp-detail-row">
                        <div className="emp-detail-icon"><User size={15} /></div>
                        <div className="emp-detail-info">
                          <span className="emp-detail-label">Employment Type</span>
                          <span className="emp-detail-value" style={{ textTransform: 'capitalize' }}>
                            {employeeData.employment_type?.replace('_', ' ') || 'Full Time'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Attendance Analytics */}
                  <div className="emp-analytics-card">
                    {/* Header + Range Filter */}
                    <div className="emp-analytics-header">
                      <div>
                        <h3 className="emp-analytics-title">Attendance Analytics</h3>
                        <span className="emp-analytics-subtitle">Summary & performance trends</span>
                      </div>
                      <select
                        value={statsRange}
                        onChange={(e) => setStatsRange(e.target.value)}
                        className="emp-analytics-select"
                      >
                        <option value="7">Last 7 Days</option>
                        <option value="30">Last 30 Days (Default)</option>
                        <option value="90">Last 90 Days</option>
                        <option value="all">All Records</option>
                        <option value="custom">Custom Range...</option>
                      </select>
                    </div>

                    {statsRange === 'custom' && (
                      <div className="emp-custom-dates-bar">
                        <div className="emp-date-field">
                          <label>From Date</label>
                          <input
                            type="date"
                            value={customStartDate}
                            onChange={(e) => setCustomStartDate(e.target.value)}
                          />
                        </div>
                        <div className="emp-date-field">
                          <label>To Date</label>
                          <input
                            type="date"
                            value={customEndDate}
                            onChange={(e) => setCustomEndDate(e.target.value)}
                          />
                        </div>
                      </div>
                    )}

                    {/* 4 Primary KPI Cards (2x2 Grid) */}
                    <div className="emp-kpi-grid">
                      {/* Present */}
                      <div className="emp-kpi-box kpi-present">
                        <div className="emp-kpi-icon-wrap">
                          <CheckCircle2 size={20} />
                        </div>
                        <div className="emp-kpi-content">
                          <div className="emp-kpi-number">{stats.present}</div>
                          <div className="emp-kpi-label">Days Present</div>
                        </div>
                      </div>

                      {/* Absent */}
                      <div className="emp-kpi-box kpi-absent">
                        <div className="emp-kpi-icon-wrap">
                          <XCircle size={20} />
                        </div>
                        <div className="emp-kpi-content">
                          <div className="emp-kpi-number">{stats.absent}</div>
                          <div className="emp-kpi-label">Days Absent</div>
                        </div>
                      </div>

                      {/* Late */}
                      <div className="emp-kpi-box kpi-late">
                        <div className="emp-kpi-icon-wrap">
                          <Clock size={20} />
                        </div>
                        <div className="emp-kpi-content">
                          <div className="emp-kpi-number">{stats.late}</div>
                          <div className="emp-kpi-label">Late Arrivals</div>
                        </div>
                      </div>

                      {/* Half Days */}
                      <div className="emp-kpi-box kpi-halfday">
                        <div className="emp-kpi-icon-wrap">
                          <Clock3 size={20} />
                        </div>
                        <div className="emp-kpi-content">
                          <div className="emp-kpi-number">{stats.halfDay}</div>
                          <div className="emp-kpi-label">Half Days</div>
                        </div>
                      </div>
                    </div>

                    {/* Summary Insights Box */}
                    <div className="emp-summary-box">
                      <div className="emp-summary-row">
                        <span className="emp-summary-label">Total Tracked Days</span>
                        <strong className="emp-summary-value">{stats.totalDays}</strong>
                      </div>

                      <div className="emp-summary-row">
                        <span className="emp-summary-label">Early Checkouts</span>
                        <strong className="emp-summary-value">{stats.earlyCheckout}</strong>
                      </div>

                      <div className="emp-summary-row">
                        <span className="emp-summary-label">Work Mode Distribution</span>
                        <div className="emp-mode-pills">
                          <span className="emp-mode-pill mode-office">{stats.officeDays} Office</span>
                          <span className="emp-mode-pill mode-wfh">{stats.wfhDays} WFH</span>
                        </div>
                      </div>

                      {stats.totalDays > 0 && (
                        <div className="emp-rate-block">
                          <div className="emp-rate-header">
                            <span className="emp-summary-label">Attendance Reliability Rate</span>
                            <span className="emp-rate-percentage">
                              {Math.round((stats.present / stats.totalDays) * 100)}%
                            </span>
                          </div>
                          <div className="emp-rate-track">
                            <div
                              className="emp-rate-fill"
                              style={{ width: `${Math.min(100, Math.round((stats.present / stats.totalDays) * 100))}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
        </>
      )}
    </div>
  )
}
