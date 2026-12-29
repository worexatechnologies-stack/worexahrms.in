'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth, useToast, useTheme } from '@/App'
import { useState, useEffect, useMemo, useRef } from 'react'
import api from '@/lib/api/client'
const logo = '/logo.png';
const logoIcon = '/logo-icon.png';
import {
  useGetEmployeesQuery,
  useGetNotificationsQuery,
  useGetNotificationSummaryQuery,
  useReadNotificationMutation,
  useClearAllNotificationsMutation,
  useDeleteNotificationMutation,
  useLogoutMutation,
  useDecideLateCheckinMutation,
  useMarkRequestTypeViewedMutation,
} from '@/hooks/api'
import { useVisibilityPolling } from '@/hooks/useVisibilityPolling'
import {
  LayoutDashboard, Users, DollarSign, Clock, FileText,
  CalendarDays, Receipt, Bell, LogOut, Menu, X,
  Search, BookUser, Building2,
  Settings, Home, ChevronRight,
  Sun, Moon, ClipboardCheck, Crown, Package, SlidersHorizontal
} from 'lucide-react'
import { cleanNotificationMessage } from '@/features/notifications/utils/cleanNotificationMessage'
import { notificationService } from '@/features/notifications/services/notificationService'
import { unlockAudio } from '@/utils/audioHelper'

const NotificationCenter = dynamic(
  () => import('@/features/notifications/components/NotificationCenter'),
  { ssr: false },
)
const NotificationSettingsModal = dynamic(
  () => import('@/features/notifications/components/NotificationSettingsModal'),
  { ssr: false },
)
const EmployeeProfileOverviewModal = dynamic(
  () => import('@/components/profile/EmployeeProfileOverviewModal'),
  { ssr: false },
)

const hrNavGroups = [
  {
    title: 'Workspace',
    items: [
      { to: '/', label: 'Overview Dashboard', Icon: LayoutDashboard, end: true },
      { to: '/attendance', label: 'Attendance Hub', Icon: Clock, end: true },
      { to: '/clock-in-override', label: 'Clock-In Override', Icon: SlidersHorizontal },
    ],
  },
  {
    title: 'People & Teams',
    items: [
      { to: '/employees', label: 'Employee Directory', Icon: Users },
      { to: '/departments', label: 'Departments', Icon: Building2, requireNotViyana: true },
    ],
  },
  {
    title: 'Operations & Payroll',
    items: [
      { to: '/payroll', label: 'Payroll Engine', Icon: DollarSign },
      { to: '/onboarding', label: 'Onboarding', Icon: ClipboardCheck },
      { to: '/leaves', label: 'Leave Requests', Icon: FileText, badgeKey: 'leave' },
      { to: '/wfh', label: 'Remote / WFH', Icon: Home, badgeKey: 'wfh' },
    ],
  },
  {
    title: 'Platform & Audit',
    items: [
      { to: '/assets', label: 'Assets', Icon: Package },
      { to: '/letters', label: 'HR Letters', Icon: FileText },
      { to: '/holidays', label: 'Holiday Calendar', Icon: CalendarDays, requireNotViyana: true },
    ],
  },
]

const ceoNavGroups = [
  {
    title: 'Executive',
    items: [
      { to: '/ceo-dashboard', label: 'CEO Dashboard', Icon: Crown, end: true },
      { to: '/attendance', label: 'Attendance Hub', Icon: Clock, end: true },
      { to: '/clock-in-override', label: 'Clock-In Override', Icon: SlidersHorizontal },
    ],
  },
  {
    title: 'People & Teams',
    items: [
      { to: '/employees', label: 'Employee Directory', Icon: Users },
      { to: '/departments', label: 'Departments', Icon: Building2, requireNotViyana: true },
    ],
  },
  {
    title: 'Operations & Requests',
    items: [
      { to: '/leaves', label: 'Leave Requests', Icon: FileText, badgeKey: 'leave' },
      { to: '/wfh', label: 'Remote / WFH', Icon: Home, badgeKey: 'wfh' },
    ],
  },
  {
    title: 'Platform & Audit',
    items: [
      { to: '/assets', label: 'Assets', Icon: Package },
      { to: '/holidays', label: 'Holiday Calendar', Icon: CalendarDays, requireNotViyana: true },
    ],
  },
]

const empNavGroups = [
  {
    title: 'My Workspace',
    items: [
      { to: '/', label: 'Self-Service Home', Icon: LayoutDashboard, end: true },
      { to: '/ess-onboarding', label: 'My Onboarding', Icon: ClipboardCheck },
      { to: '/attendance', label: 'My Attendance', Icon: Clock, end: true },
      { to: '/attendance-sheet', label: 'Daily Work Update', Icon: FileText },
    ],
  },
  {
    title: 'Leaves & Remote',
    items: [
      { to: '/leaves', label: 'My Leaves', Icon: FileText },
      { to: '/wfh', label: 'Work From Home', Icon: Home },
      { to: '/holidays', label: 'Company Holidays', Icon: CalendarDays, requireNotViyana: true },
    ],
  },
  {
    title: 'Finance, Support & Directory',
    items: [
      { to: '/payslips', label: 'Salary Payslips', Icon: Receipt },
      { to: '/my-assets', label: 'My Assets', Icon: Package },
      { to: '/directory', label: 'Team Directory', Icon: BookUser },
    ],
  },
]

const NAV_SEARCH_KEYWORDS: Record<string, string[]> = {
  '/': ['overview', 'dashboard', 'home', 'kpi', 'radar', 'summary', 'stats'],
  '/ceo-dashboard': ['ceo', 'executive', 'command', 'leadership', 'dashboard', 'overview', 'people'],
  '/employees': ['employee', 'employees', 'staff', 'directory', 'people', 'code', 'id', 'profile'],
  '/departments': ['department', 'departments', 'squad', 'squads', 'team', 'units', 'org'],
  '/payroll': ['payroll', 'payslip', 'payslips', 'salary', 'epf', 'pt', 'esic', 'lop', 'deduction', 'wages'],
  '/payslips': ['payslip', 'payslips', 'salary', 'epf', 'pt', 'esic', 'pdf', 'statement'],
  '/onboarding': ['onboarding', 'invite', 'new hire', 'setup', 'ess', 'documents'],
  '/ess-onboarding': ['onboarding', 'profile', 'ess', 'documents'],
  '/leaves': ['leave', 'leaves', 'pto', 'vacation', 'sick', 'casual', 'unpaid', 'lop', 'time off'],
  '/wfh': ['wfh', 'remote', 'work from home', 'hybrid'],
  '/attendance': ['attendance', 'check in', 'clock in', 'late', 'absent', 'present', 'shift'],
  '/clock-in-override': ['override', 'manual', 'clock in override', 'timing', 'timings', 'edit time', 'check in time', 'productive hours'],
  '/attendance-sheet': ['daily update', 'attendance sheet', 'task', 'work update'],
  '/assets': ['asset', 'assets', 'handover', 'laptop', 'equipment', 'serial', 'device', 'inventory'],
  '/my-assets': ['my assets', 'asset', 'assets', 'handover', 'laptop', 'equipment', 'serial', 'device'],
  '/letters': ['letter', 'letters', 'offer', 'experience', 'termination', 'certificate'],
  '/holidays': ['holiday', 'holidays', 'calendar', 'festival'],
  '/directory': ['directory', 'colleague', 'colleagues', 'team', 'people'],
}

function getEmployeeInitials(name?: string): string {
  if (!name) return 'EM'
  return name
    .split(' ')
    .filter(Boolean)
    .map(part => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

const notificationMessage = cleanNotificationMessage

function assetUrl(path) {
  if (!path) return ''
  if (/^(https?:|data:|blob:)/.test(path)) return path
  const cleanPath = String(path).replace(/^\/+/, '')
  const cleanBase = String(api.defaults.baseURL || '').replace(/\/+$/, '')
  return `${cleanBase}/${cleanPath}`
}

function UserAvatar({ user, initials, className }: any) {
  const photo = assetUrl(user?.profile_image)
  const [imageFailed, setImageFailed] = useState(false)

  useEffect(() => {
    setImageFailed(false)
  }, [photo])

  if (photo && !imageFailed) {
    return (
      <img
        className={`${className} user-avatar-img`}
        src={photo}
        alt={user?.name || 'User'}
        loading="lazy"
        decoding="async"
        onError={() => setImageFailed(true)}
      />
    )
  }
  return <div className={className}>{initials}</div>
}

/* ── Browser tab notification indicator ───────────────────────────────────
   Shows a live unread-count badge in the browser tab (title + favicon) so a
   new HR/employee notification is visible even when the tab is not focused. */
const BASE_DOC_TITLE = 'Worexa Technologies HRMS'
// Use the imported asset URL (Vite resolves to the hashed file in production)
const FAVICON_SRC = logoIcon

let faviconBasePromise: any = null
function getFaviconBase() {
  if (!faviconBasePromise) {
    faviconBasePromise = new Promise((resolve) => {
      if (typeof document === 'undefined') { resolve(null); return }
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = FAVICON_SRC
    })
  }
  return faviconBasePromise
}

async function renderTabBadge(count) {
  if (typeof document === 'undefined') return
  const link: any = document.querySelector('link[rel="icon"]') || document.createElement('link')
  if (!(count > 0)) {
    link.href = FAVICON_SRC
    if (typeof link.setAttribute === 'function') link.setAttribute('type', 'image/png')
    if (link.dataset) link.dataset.badge = 'false'
    if (link.parentNode) { /* already in head */ }
    else document.head?.appendChild(link)
    return
  }

  const img = await getFaviconBase()
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 32
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  if (img) {
    try { ctx.drawImage(img, 0, 0, 32, 32) } catch { /* ignore */ }
  }

  const badgeRadius = count > 99 ? 14 : (count > 9 ? 9 : 7)
  const cx = 25
  const cy = 8
  ctx.fillStyle = '#ef4444'
  ctx.beginPath()
  ctx.arc(cx, cy, badgeRadius, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1.5
  ctx.stroke()

  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 9px system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(count > 99 ? '99+' : String(count), cx, cy + 0.5)

  link.type = 'image/png'
  link.href = canvas.toDataURL('image/png')
  if (link.dataset) link.dataset.badge = 'true'
  if (!link.parentNode) document.head?.appendChild(link)
}

/** Keep the browser-tab title and favicon in sync with the unread count. */
export function useTabNotificationIndicator(unreadCount) {
  useEffect(() => {
    if (typeof document === 'undefined') return
    document.title = unreadCount > 0 ? `(${Math.min(unreadCount, 99)}) ${BASE_DOC_TITLE}` : BASE_DOC_TITLE
    renderTabBadge(unreadCount)
  }, [unreadCount])
}

export default function Layout({ children }: { children?: React.ReactNode }) {
  const { user, logout } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'
  const router = useRouter()
  const pathname = usePathname()

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [showNotifs, setShowNotifs] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [showProfileModal, setShowProfileModal] = useState(false)
  const [searchVal, setSearchVal] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const [headerScrolled, setHeaderScrolled] = useState(false)
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' ? window.innerWidth < 1024 : false)

  const { toast } = useToast()

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024
      setIsMobile(mobile)
      if (!mobile) {
        setSidebarOpen(false)
        setMobileSearchOpen(false)
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const notifBellRef = useRef<any>(null)
  const notifPanelRef = useRef<any>(null)
  const searchWrapRef = useRef<any>(null)
  const searchInputRef = useRef<any>(null)

  const isCeo = user?.role === 'ceo'
  const isHr = user?.role === 'hr' || isCeo
  const isViyana = user?.company_slug === 'viyana'

  const { data: searchEmpRes, isFetching: searchingEmployees } = useGetEmployeesQuery(
    {
      per_page: 500,
      status: isHr ? '' : 'active',
      ...(isHr ? {} : { mode: 'directory' }),
    },
    {
      skip: !user || (!searchOpen && !mobileSearchOpen && !searchVal.trim()),
      staleTime: 5 * 60 * 1000,
    },
  )

  const searchableEmployees = useMemo<any[]>(() => {
    const raw = searchEmpRes?.data?.employees ?? searchEmpRes?.data ?? []
    return Array.isArray(raw) ? raw : []
  }, [searchEmpRes])

  const navGroups = useMemo(() => {
    const rawGroups = isCeo ? ceoNavGroups : (isHr ? hrNavGroups : empNavGroups)
    return rawGroups.map(g => ({
      ...g,
      items: g.items.filter((item: any) => !(isViyana && item.requireNotViyana))
    })).filter(g => g.items.length > 0)
  }, [isCeo, isHr, isViyana])

  const navItems = useMemo(() => {
    return navGroups.flatMap(g => g.items)
  }, [navGroups])

  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (window.innerWidth < 768) {
          setMobileSearchOpen(true)
          setTimeout(() => searchInputRef.current?.focus(), 20)
        } else {
          searchInputRef.current?.focus()
        }
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [])

  useEffect(() => {
    if (!searchOpen) return
    const handleOutside = (event: MouseEvent) => {
      if (!searchWrapRef.current?.contains(event.target as Node)) {
        setSearchOpen(false)
        setActiveSearchIndex(-1)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [searchOpen])

  const searchTerm = searchVal.trim().toLowerCase()

  const searchSections = useMemo(() => {
    if (!searchTerm) {
      return { people: [], departments: [], pages: [], flat: [] as Array<{ to: string; key: string }> }
    }

    const people = searchableEmployees
      .filter((emp) => {
        const haystacks = [
          emp.name,
          emp.employee_code,
          emp.email,
          emp.department,
          emp.designation,
          emp.branch,
          emp.status,
        ]
        return haystacks.some(
          (val) => val && String(val).toLowerCase().includes(searchTerm),
        )
      })
      .sort((a, b) => {
        const aName = String(a.name || '').toLowerCase()
        const bName = String(b.name || '').toLowerCase()
        const aCode = String(a.employee_code || '').toLowerCase()
        const bCode = String(b.employee_code || '').toLowerCase()
        const aStarts = aName.startsWith(searchTerm) || aCode.startsWith(searchTerm) ? 0 : 1
        const bStarts = bName.startsWith(searchTerm) || bCode.startsWith(searchTerm) ? 0 : 1
        if (aStarts !== bStarts) return aStarts - bStarts
        return aName.localeCompare(bName)
      })
      .slice(0, 6)
      .map((emp) => ({
        key: `emp-${emp.id}`,
        emp,
        to: isHr
          ? `/employees?search=${encodeURIComponent(emp.name || emp.employee_code || searchVal.trim())}&emp=${encodeURIComponent(String(emp.id))}`
          : `/directory?search=${encodeURIComponent(emp.name || searchVal.trim())}`,
      }))

    const deptSet = new Set<string>()
    if (isHr && !isViyana) {
      for (const emp of searchableEmployees) {
        const dept = String(emp.department || '').trim()
        if (dept && dept.toLowerCase().includes(searchTerm)) {
          deptSet.add(dept)
        }
      }
    }
    const departments = Array.from(deptSet)
      .sort()
      .slice(0, 3)
      .map((dept) => ({
        key: `dept-${dept}`,
        dept,
        to: `/employees?department=${encodeURIComponent(dept)}`,
      }))

    const pages = (navItems as any[])
      .filter((item) => {
        if (item.label.toLowerCase().includes(searchTerm)) return true
        const aliases = NAV_SEARCH_KEYWORDS[item.to] || []
        return aliases.some((kw) => kw.includes(searchTerm) || searchTerm.includes(kw))
      })
      .slice(0, 5)
      .map((item) => ({
        key: `page-${item.to}`,
        to: item.to,
        label: item.label,
        Icon: item.Icon,
      }))

    const flat: Array<{ to: string; key: string }> = [
      ...people.map((p) => ({ key: p.key, to: p.to })),
      ...departments.map((d) => ({ key: d.key, to: d.to })),
      ...pages.map((p) => ({ key: p.key, to: p.to })),
    ]

    if (flat.length === 0 && isHr) {
      flat.push({
        key: 'fallback-employees',
        to: `/employees?search=${encodeURIComponent(searchVal.trim())}`,
      })
    }

    return { people, departments, pages, flat }
  }, [searchTerm, searchVal, searchableEmployees, navItems, isHr, isViyana])

  useEffect(() => {
    setActiveSearchIndex(searchSections.flat.length > 0 ? 0 : -1)
  }, [searchTerm, searchSections.flat.length])

  const queryClient = useQueryClient()
  const notifSummaryInterval = useVisibilityPolling(5000, 60000)

  const [cursor, setCursor] = useState('')
  const lastUserRef = useRef<any>(null)
  const lastProcessedCursor = useRef<any>(null)
  const prevNotifCountsRef = useRef<{ unread: number; leave: number; wfh: number } | null>(null)
  const prevSettingsVersionRef = useRef<string | null>(null)

  useEffect(() => {
    if (user?.id !== lastUserRef.current) {
      setCursor('')
      lastProcessedCursor.current = null
      prevNotifCountsRef.current = null
      prevSettingsVersionRef.current = null
      lastUserRef.current = user?.id || null
    }
  }, [user])

  const { data: notifSummaryData } = useGetNotificationSummaryQuery({ after: cursor }, {
    skip: !user,
    pollingInterval: notifSummaryInterval,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })

  useEffect(() => {
    const resumeAudio = () => {
      unlockAudio().then((unlocked) => {
        if (!unlocked) return
        window.removeEventListener('click', resumeAudio)
        window.removeEventListener('keydown', resumeAudio)
        window.removeEventListener('pointerdown', resumeAudio)
        window.removeEventListener('touchstart', resumeAudio)
      }).catch(() => {})
    }
    window.addEventListener('click', resumeAudio)
    window.addEventListener('keydown', resumeAudio)
    window.addEventListener('pointerdown', resumeAudio)
    window.addEventListener('touchstart', resumeAudio)
    return () => {
      window.removeEventListener('click', resumeAudio)
      window.removeEventListener('keydown', resumeAudio)
      window.removeEventListener('pointerdown', resumeAudio)
      window.removeEventListener('touchstart', resumeAudio)
    }
  }, [])

  useEffect(() => {
    if (!notifSummaryData?.data) return

    const {
      latest_event_cursor,
      events,
      unread_count = 0,
      leave_unread = 0,
      wfh_unread = 0,
      settings_updated_at = '',
    } = notifSummaryData.data
    const prevSettingsVer = prevSettingsVersionRef.current
    const settingsChanged =
      prevSettingsVer !== null &&
      Boolean(settings_updated_at) &&
      settings_updated_at !== prevSettingsVer
    if (settings_updated_at || prevSettingsVer === null) {
      prevSettingsVersionRef.current = settings_updated_at || ''
    }
    if (settingsChanged) {
      queryClient.invalidateQueries({
        predicate: (query) => {
          const key = String(query.queryKey?.[0] || '')
          return key === 'Dashboard' || key === 'Attendance' || key === 'AttendanceSheet'
        },
      })
      window.dispatchEvent(
        new CustomEvent('attendance-changed', { detail: { source: 'settings-updated' } }),
      )
    }
    const prevCounts = prevNotifCountsRef.current
    const countsChanged =
      prevCounts !== null &&
      (unread_count !== prevCounts.unread ||
        leave_unread !== prevCounts.leave ||
        wfh_unread !== prevCounts.wfh)
    prevNotifCountsRef.current = { unread: unread_count, leave: leave_unread, wfh: wfh_unread }

    if (!cursor) {
      if (latest_event_cursor) {
        setCursor(latest_event_cursor)
        lastProcessedCursor.current = latest_event_cursor
      }
      if (countsChanged) {
        queryClient.invalidateQueries({ queryKey: ['Notification'] })
        if (leave_unread !== prevCounts!.leave || wfh_unread !== prevCounts!.wfh) {
          queryClient.invalidateQueries({ queryKey: ['Dashboard'] })
          window.dispatchEvent(
            new CustomEvent('attendance-changed', { detail: { source: 'notification-stream' } }),
          )
        }
      }
      return
    }

    const cursorChanged = Boolean(latest_event_cursor && latest_event_cursor !== lastProcessedCursor.current)
    if (cursorChanged || countsChanged) {
      let shouldRefreshAttendance = Boolean(
        countsChanged && prevCounts && (leave_unread !== prevCounts.leave || wfh_unread !== prevCounts.wfh),
      )

      if (cursorChanged && events && events.length > 0) {
        events.forEach((event) => {
          const evType = String(event.event_type || '').toLowerCase()
          const evTitle = String(event.title || '').toLowerCase()
          if (
            evType.includes('presence_') ||
            evType.includes('break') ||
            evType.includes('meeting') ||
            evType.includes('extension') ||
            evType.includes('checkout') ||
            evType.includes('attendance') ||
            evType.includes('leave') ||
            evType.includes('wfh') ||
            evType.includes('approval') ||
            evType.includes('sleep') ||
            evType.includes('request') ||
            evTitle.includes('request') ||
            evTitle.includes('approval') ||
            evTitle.includes('check-in') ||
            evTitle.includes('break')
          ) {
            shouldRefreshAttendance = true
          }
          notificationService.notify({
            type: event.type || 'info',
            message: notificationMessage(event.message),
            speakText: event.speak_text || notificationMessage(event.message),
            eventId: event.event_id || event.id,
            speak: true,
            sound: true,
            toast: true,
            forceSpeak: true,
            title: event.title || '',
          })
        })
      } else if (cursorChanged && isHr) {
        // Fallback: if HR cursor moved without detailed events, keep Approvals Command Center fresh.
        shouldRefreshAttendance = true
      }

      queryClient.invalidateQueries({ queryKey: ['Notification'] })

      if (shouldRefreshAttendance) {
        queryClient.invalidateQueries({
          predicate: (query) => {
            const key = String(query.queryKey?.[0] || '')
            return key === 'Dashboard' || key === 'Attendance' || key === 'Leave' || key === 'WFH'
          },
        })
        window.dispatchEvent(
          new CustomEvent('attendance-changed', { detail: { source: 'notification-stream' } }),
        )
      }

      if (latest_event_cursor && latest_event_cursor !== cursor) {
        setCursor(latest_event_cursor)
      }
      if (latest_event_cursor) {
        lastProcessedCursor.current = latest_event_cursor
      }
    }
  }, [notifSummaryData, cursor, isHr, queryClient])

  const { data: notifData } = useGetNotificationsQuery(undefined, {
    skip: !user || !showNotifs,
    refetchOnMountOrArgChange: true,
  })

  // Pending counts for sidebar badges (Leave & WFH) — derived from the
  // existing notification read-status so badges persist per HR user and a new
  // request that arrives after viewing creates a fresh badge automatically.
  const leaveUnreadCount = notifSummaryData?.data?.leave_unread ?? 0
  const wfhUnreadCount = notifSummaryData?.data?.wfh_unread ?? 0
  const badgeLabel = n => n === 0 ? null : String(n)
  const [markRequestTypeViewed] = useMarkRequestTypeViewedMutation()
  const handleMarkTypeViewed = (type) => { markRequestTypeViewed(type).catch(() => {}) }

  const [readNotif] = useReadNotificationMutation()
  const [clearAllNotifs] = useClearAllNotificationsMutation()
  const [deleteNotif] = useDeleteNotificationMutation()
  const [decideLateCheckin] = useDecideLateCheckinMutation()
  const [logoutApi] = useLogoutMutation()

  const displayUser = user
  const companyAdminLabel = useMemo(() => {
    if (isCeo) return 'Chief Executive'
    if (user?.company_slug === 'viyana') return 'Viyana Admin'
    if (user?.company_name) return `${user.company_name} Admin`
    return 'Worexa Admin'
  }, [isCeo, user?.company_slug, user?.company_name])

  const initials = useMemo(() => (
    displayUser?.name
      ? displayUser.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
      : (user?.company_slug === 'viyana' ? 'VA' : 'WA')
  ), [displayUser?.name, user?.company_slug])

  const notifications = useMemo(() => notifData?.data?.notifications || notifData?.data || [], [notifData])
  const notifCount = useMemo(
    () => {
      if (showNotifs && notifData?.data?.unread_count !== undefined) return notifData.data.unread_count
      return notifSummaryData?.data?.unread_count ?? notifData?.data?.unread_count ?? notifications.filter(n => !n.is_read).length
    },
    [showNotifs, notifData, notifSummaryData, notifications]
  )

  // Browser tab indicator: title "(N) HRMS" + favicon badge, updates live
  useTabNotificationIndicator(notifCount)

  useEffect(() => {
    const handleScroll = () => setHeaderScrolled(window.scrollY > 8)
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    if (!showNotifs) return

    const closeOnOutsideClick = (event) => {
      if (
        notifPanelRef.current?.contains(event.target) ||
        notifBellRef.current?.contains(event.target)
      ) return
      setShowNotifs(false)
    }

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setShowNotifs(false)
    }

    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [showNotifs])

  const handleMarkRead = async (notif) => {
    if (notif.is_read) return
    try { await readNotif(notif.id).unwrap() } catch {}
  }

  const handleMarkAllRead = async () => {
    try { await readNotif(undefined).unwrap() } catch {}
  }

  const handleClearNotifications = async () => {
    try { await clearAllNotifs().unwrap() } catch {}
  }

  const handleDeleteNotification = async (e, id) => {
    e.stopPropagation()
    try { await deleteNotif(id).unwrap() } catch {}
  }

  const handleApproveLateCheckin = async (e, notif) => {
    e.stopPropagation()
    try {
      await decideLateCheckin({ action: 'approve', notificationId: notif.id }).unwrap()
    } catch {}
  }

  const handleRejectLateCheckin = async (e, notif) => {
    e.stopPropagation()
    try {
      await decideLateCheckin({ action: 'reject', notificationId: notif.id }).unwrap()
    } catch {}
  }

  const handleLogout = async () => {
    try { await logoutApi().unwrap() } catch {}
    logout()
    notificationService.notifySuccess('Logout successful.', {
      eventId: `auth:logout:${Date.now()}`,
      forceSpeak: true,
    })
    router.push('/login')
  }

  const getTitle = () => {
    const exact = navItems.find(n => n.to === pathname)
    if (exact) return exact.label
    const match = [...(navItems as any[])].sort((a, b) => b.to.length - a.to.length).find(n => n.end ? pathname === '/' : (pathname || '').startsWith(n.to) && n.to !== '/')
    return match?.label || 'Dashboard'
  }

  const goToSearchMatch = (item?: { to: string }) => {
    if (!item?.to) return
    router.push(item.to)
    setSearchVal('')
    setSearchOpen(false)
    setActiveSearchIndex(-1)
    setSidebarOpen(false)
    setMobileSearchOpen(false)
  }

  return (
    <div className={`app-layout ${isHr ? 'role-hr' : 'role-employee'}`}>
      {/* Overlay for mobile sidebar */}
      {sidebarOpen && (
        <div className="mobile-sidebar-overlay" onClick={() => setSidebarOpen(false)} />
      )}

      {/* ─── SIDEBAR ─── */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        {/* Brand Header */}
        <div className="sidebar-brand">
          <div className="sidebar-brand-emblem">
            <img src={logoIcon} alt="HRMS" className="sidebar-brand-icon-img" decoding="async" />
          </div>
          <div className="sidebar-brand-info">
            <div className="sidebar-brand-title">
              <span className="sidebar-brand-company">{user?.company_name?.toUpperCase() || 'WOREXA'}</span>
            </div>
            <div className="sidebar-brand-tag">
              <span className="brand-dot" />
              <span className="sidebar-brand-role">{isCeo ? 'CEO COMMAND' : (isHr ? 'HR & PEOPLE OPS' : 'EMPLOYEE PORTAL')}</span>
            </div>
          </div>
        </div>

        {/* Quick Search Shortcut Button */}
        <button
          type="button"
          className="sidebar-quick-search"
          onClick={() => {
            setSidebarOpen(false)
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              setMobileSearchOpen(true)
            }
            setSearchOpen(true)
            setTimeout(() => searchInputRef.current?.focus(), 30)
          }}
          title="Search workspace (⌘K)"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Search size={13} />
            <span>Search workspace...</span>
          </div>
          <kbd>⌘K</kbd>
        </button>

        {/* Grouped Navigation */}
        <nav className="sidebar-nav">
          {navGroups.map((group) => (
            <div key={group.title} className="sidebar-nav-group">
              <div className="sidebar-nav-group-title">
                <span>{group.title}</span>
              </div>
              {group.items.map(({ to, label, Icon, end, badgeKey }: any) => {
                let badge: any = null
                if (isHr) {
                  if (badgeKey === 'leave') badge = badgeLabel(leaveUnreadCount)
                  if (badgeKey === 'wfh') badge = badgeLabel(wfhUnreadCount)
                }
                const isActive = end ? pathname === to : pathname?.startsWith(to)
                return (
                  <Link
                    key={to}
                    href={to}
                    className={`nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setSidebarOpen(false)
                      if (badgeKey === 'leave') handleMarkTypeViewed('leave')
                      if (badgeKey === 'wfh') handleMarkTypeViewed('wfh')
                    }}
                  >
                    <span className="nav-icon">
                      <Icon size={16} strokeWidth={1.8} />
                    </span>
                    <span className="nav-label">{label}</span>
                    {badge && <span className="nav-badge">{badge}</span>}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>

        {/* Modern Sidebar Footer with User Details & Theme Switcher */}
        <div className="sidebar-footer">
          <div
            className="user-info"
            onClick={() => {
              if (!isHr) {
                setSidebarOpen(false)
                setShowProfileModal(true)
              }
            }}
            style={!isHr ? { cursor: 'pointer' } : undefined}
            title={!isHr ? 'View Profile Overview' : undefined}
          >
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <UserAvatar user={displayUser} initials={initials} className="avatar" />
              <span
                style={{
                  position: 'absolute',
                  bottom: -1,
                  right: -1,
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  backgroundColor: '#10b981',
                  border: '2px solid #0f172a',
                }}
              />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="user-name">{displayUser?.name || companyAdminLabel}</div>
              <div className="user-role">{isHr ? companyAdminLabel : 'Staff Member'}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              onClick={toggleTheme}
              className="logout-btn"
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              className="logout-btn"
              onClick={handleLogout}
              title="Logout from session"
              aria-label="Logout"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* ─── MAIN CONTENT ─── */}
      <main className="main-content">

        {/* Header */}
        <header className={`main-header ${headerScrolled ? 'scrolled' : ''}`}>
          <div className="header-title-group">
            {isMobile && (
              <button
                className="sidebar-toggle"
                onClick={() => setSidebarOpen(v => !v)}
                aria-label="Toggle sidebar"
              >
                {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
            )}
            <div className="header-title-container">
              <h1>{getTitle()}</h1>
            </div>
          </div>

          {/* Search bar */}
          <div
            ref={searchWrapRef}
            className={`header-search-wrap ${mobileSearchOpen ? 'is-mobile-open' : ''}`}
          >
            <Search size={14} className="search-icon" />
            <input
              ref={searchInputRef}
              className="header-search-input"
              placeholder={isHr ? 'Search Employee, ID, Dept, Page…' : 'Search colleagues, attendance, payslips…'}
              value={searchVal}
              onFocus={() => setSearchOpen(true)}
              onChange={e => {
                setSearchVal(e.target.value)
                setSearchOpen(true)
              }}
              onKeyDown={e => {
                const flat = searchSections.flat
                if (e.key === 'ArrowDown' && flat.length > 0) {
                  e.preventDefault()
                  setSearchOpen(true)
                  setActiveSearchIndex((idx) => (idx + 1) % flat.length)
                } else if (e.key === 'ArrowUp' && flat.length > 0) {
                  e.preventDefault()
                  setSearchOpen(true)
                  setActiveSearchIndex((idx) => (idx <= 0 ? flat.length - 1 : idx - 1))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  const picked = flat[activeSearchIndex >= 0 ? activeSearchIndex : 0]
                  if (picked) goToSearchMatch(picked)
                } else if (e.key === 'Escape') {
                  setSearchVal('')
                  setSearchOpen(false)
                  setMobileSearchOpen(false)
                  searchInputRef.current?.blur()
                }
              }}
            />
            {(searchVal || mobileSearchOpen) && (
              <button
                className="header-search-clear"
                type="button"
                onClick={() => {
                  if (searchVal) {
                    setSearchVal('')
                    searchInputRef.current?.focus()
                  } else {
                    setMobileSearchOpen(false)
                    setSearchOpen(false)
                  }
                }}
                title="Clear search"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
            {searchOpen && searchTerm && (
              <div className="header-search-results">
                {searchingEmployees && searchSections.people.length === 0 && (
                  <div className="header-search-group-label">Searching directory…</div>
                )}

                {searchSections.people.length > 0 && (
                  <>
                    <div className="header-search-group-label">
                      {isHr ? 'Employees' : 'Colleagues'}
                    </div>
                    {searchSections.people.map(({ key, emp, to }) => {
                      const flatIdx = searchSections.flat.findIndex((f) => f.key === key)
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`header-search-item ${flatIdx === activeSearchIndex ? 'is-active' : ''}`}
                          onMouseEnter={() => setActiveSearchIndex(flatIdx)}
                          onMouseDown={(e) => {
                            e.preventDefault()
                            goToSearchMatch({ to })
                          }}
                        >
                          <span className="header-search-avatar">{getEmployeeInitials(emp.name)}</span>
                          <span className="header-search-meta">
                            <strong>{emp.name}</strong>
                            <small>
                              {[emp.employee_code, emp.department, emp.designation]
                                .filter(Boolean)
                                .join(' · ') || emp.email}
                            </small>
                          </span>
                          <ChevronRight size={13} className="header-search-chevron" />
                        </button>
                      )
                    })}
                  </>
                )}

                {searchSections.departments.length > 0 && (
                  <>
                    <div className="header-search-group-label">Departments</div>
                    {searchSections.departments.map(({ key, dept, to }) => {
                      const flatIdx = searchSections.flat.findIndex((f) => f.key === key)
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`header-search-item ${flatIdx === activeSearchIndex ? 'is-active' : ''}`}
                          onMouseEnter={() => setActiveSearchIndex(flatIdx)}
                          onMouseDown={(e) => {
                            e.preventDefault()
                            goToSearchMatch({ to })
                          }}
                        >
                          <Building2 size={14} />
                          <span className="header-search-meta">
                            <strong>{dept}</strong>
                            <small>Filter Employee Directory</small>
                          </span>
                          <ChevronRight size={13} className="header-search-chevron" />
                        </button>
                      )
                    })}
                  </>
                )}

                {searchSections.pages.length > 0 && (
                  <>
                    <div className="header-search-group-label">Pages</div>
                    {searchSections.pages.map(({ key, to, label, Icon }) => {
                      const flatIdx = searchSections.flat.findIndex((f) => f.key === key)
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`header-search-item ${flatIdx === activeSearchIndex ? 'is-active' : ''}`}
                          onMouseEnter={() => setActiveSearchIndex(flatIdx)}
                          onMouseDown={(e) => {
                            e.preventDefault()
                            goToSearchMatch({ to })
                          }}
                        >
                          <Icon size={14} />
                          <span className="header-search-meta">
                            <strong>{label}</strong>
                          </span>
                          <ChevronRight size={13} className="header-search-chevron" />
                        </button>
                      )
                    })}
                  </>
                )}

                {searchSections.people.length === 0 &&
                  searchSections.departments.length === 0 &&
                  searchSections.pages.length === 0 &&
                  !searchingEmployees && (
                    isHr ? (
                      <button
                        type="button"
                        className="header-search-item is-active"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          goToSearchMatch({
                            to: `/employees?search=${encodeURIComponent(searchVal.trim())}`,
                          })
                        }}
                      >
                        <Search size={14} />
                        <span className="header-search-meta">
                          <strong>Search Employee Directory for “{searchVal.trim()}”</strong>
                          <small>Press Enter to filter full directory</small>
                        </span>
                      </button>
                    ) : (
                      <div className="header-search-empty">No matching colleagues or pages</div>
                    )
                  )}
              </div>
            )}
          </div>

          <div className="header-actions">
            {/* Bell */}
            <button
              ref={notifBellRef}
              className="notif-bell"
              onClick={() => { setShowNotifs(v => !v); notificationService.requestNativePermission() }}
              aria-label="Notifications"
              aria-expanded={showNotifs}
            >
              <Bell size={17} strokeWidth={2} />
              {notifCount > 0 && <span className="notif-badge">{notifCount > 99 ? '99+' : notifCount}</span>}
            </button>

            {/* Notification Settings */}
            <button
              className="notif-bell"
              onClick={() => setShowSettingsModal(true)}
              title="Notification Settings"
              aria-label="Notification Settings"
            >
              <Settings size={15} strokeWidth={2} />
            </button>

            {/* Dark / Light Mode Switch */}
            <button
              type="button"
              className="theme-mode-toggle"
              onClick={toggleTheme}
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {isDark ? (
                <Sun size={16} strokeWidth={2.2} className="toggle-icon-sun" />
              ) : (
                <Moon size={16} strokeWidth={2.2} className="toggle-icon-moon" />
              )}
            </button>

            {/* User chip */}
            {!isHr ? (
              <button
                type="button"
                className="header-user-chip header-user-chip-clickable"
                onClick={() => setShowProfileModal(true)}
                title="View My Profile Overview"
                aria-label="Open Employee Profile Overview"
              >
                <UserAvatar user={displayUser} initials={initials} className="chip-avatar" />
                <div>
                  <div className="chip-name">{displayUser?.name?.split(' ')[0] || 'User'}</div>
                  <div className="chip-role">Employee</div>
                </div>
              </button>
            ) : (
              <div className="header-user-chip">
                <UserAvatar user={displayUser} initials={initials} className="chip-avatar" />
                <div>
                  <div className="chip-name">{user?.company_slug === 'viyana' ? 'Viyana' : (user?.company_name || 'Worexa')}</div>
                  <div className="chip-role">{companyAdminLabel}</div>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Notification center */}
        {showNotifs && (
          <NotificationCenter
            panelRef={notifPanelRef}
            notifications={notifications}
            unreadCount={notifCount}
            isHr={isHr}
            onMarkRead={handleMarkRead}
            onMarkAllRead={handleMarkAllRead}
            onDismissOne={handleDeleteNotification}
            onClearAll={handleClearNotifications}
            onApproveLateCheckin={handleApproveLateCheckin}
            onRejectLateCheckin={handleRejectLateCheckin}
            onClose={() => setShowNotifs(false)}
          />
        )}

        <div className="main-body">
          {children}
        </div>
      </main>

      <NotificationSettingsModal isOpen={showSettingsModal} onClose={() => setShowSettingsModal(false)} />
      {!isHr && (
        <EmployeeProfileOverviewModal
          isOpen={showProfileModal}
          user={displayUser}
          onClose={() => setShowProfileModal(false)}
        />
      )}
    </div>
  )
}
