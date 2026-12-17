'use client';

import React from 'react';
import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'next/navigation'
import {
  useGetEmployeesQuery,
  useCreateEmployeeMutation,
  useUpdateEmployeeMutation,
  useDeleteEmployeeMutation,
  useGetDepartmentsQuery,
  useGetDashboardQuery,
} from '@/hooks/api'
import { useVisibilityPolling } from '@/hooks/useVisibilityPolling'
import { useToast, useAuth } from '@/App'
import { Plus, RefreshCw, Edit2, Trash2, X, Search, Mail, Phone, MapPin, Briefcase, Calendar, CalendarDays, ChevronLeft, ChevronRight, User, LayoutGrid, List, Camera, UploadCloud, Loader2, Image as ImageIcon, Eye, EyeOff, Key, Users, Building2, Filter, MoreVertical, Clock3, Coffee } from 'lucide-react'
import { resolveAvatarUrl } from '@/lib/api/client'
import DataTable from '@/components/tables/DataTable'
import StatusBadge from '@/components/ui/StatusBadge'
import ActionButton from '@/components/ui/ActionButton'
import ConfirmModal from '@/components/ui/ConfirmModal'
import EmployeeActionMenu from '@/features/employees/components/EmployeeActionMenu'
import EmployeeDetailsModal from '@/features/employees/components/EmployeeDetailsModal'
import DirectoryApprovalQueuesPanel, { DirectoryQueueKey } from '@/features/employees/components/DirectoryApprovalQueuesPanel'

const defaultForm = {
  employee_code: '', name: '', email: '', phone: '',
  department: '', designation: '', joining_date: '', date_of_birth: '',
  employment_type: 'full_time', basic_salary: '', status: 'active',
  branch: '', password: '',
  personal_profile: { preferred_name: '', gender: '', pronouns: '', nationality: '', marital_status: '', blood_group: '', personal_email: '', alternate_phone: '', address_line_1: '', address_line_2: '', city: '', state: '', postal_code: '', country: 'India' },
  emergency_contact: { name: '', relationship: '', phone: '', email: '' },
  employment_details: { team: '', manager_name: '', work_location: '', work_mode: 'hybrid', probation_end_date: '', confirmation_date: '', notice_period_days: '', shift: '', timezone: 'Asia/Kolkata' },
  compensation_details: { currency: 'INR', pay_frequency: 'monthly', bank_account_name: '', bank_account: '', bank_ifsc: '', pan_number: '', uan: '', variable_pay: '' },
  it_profile: { github: '', linkedin: '', skills: '', certifications: '', laptop_asset_tag: '', laptop_model: '', operating_system: '', tools_access: '', security_training_date: '' },
}

function buildFormData(form, photo, isEdit) {
  const fd = new FormData()
  Object.entries(form).forEach(([k, v]) => {
    if (isEdit && k === 'password' && !v) return
    if (v === null || v === undefined || v === '') return
    fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
  })
  if (photo) fd.append('profile_image', photo)
  if (isEdit) fd.append('_method', 'PUT')
  return fd
}

const profileSections = [
  { key: 'personal_profile', title: 'Personal & address details', fields: [
    ['preferred_name', 'Preferred name'], ['gender', 'Gender'], ['pronouns', 'Pronouns'], ['nationality', 'Nationality'],
    ['marital_status', 'Marital status'], ['blood_group', 'Blood group'], ['personal_email', 'Personal email', 'email'],
    ['alternate_phone', 'Alternate phone', 'tel'], ['address_line_1', 'Address line 1'], ['address_line_2', 'Address line 2'],
    ['city', 'City'], ['state', 'State / region'], ['postal_code', 'Postal code'], ['country', 'Country'],
  ] },
  { key: 'emergency_contact', title: 'Emergency contact', fields: [
    ['name', 'Contact name'], ['relationship', 'Relationship'], ['phone', 'Contact phone', 'tel'], ['email', 'Contact email', 'email'],
  ] },
  { key: 'employment_details', title: 'Team & work setup', fields: [
    ['team', 'Squad / team'], ['manager_name', 'Reporting manager'], ['work_location', 'Work location'], ['work_mode', 'Work mode'],
    ['probation_end_date', 'Probation end', 'date'], ['confirmation_date', 'Confirmation date', 'date'],
    ['notice_period_days', 'Notice period (days)', 'number'], ['shift', 'Shift'], ['timezone', 'Time zone'],
  ] },
  { key: 'compensation_details', title: 'Payroll & statutory details · HR only', fields: [
    ['currency', 'Currency'], ['pay_frequency', 'Pay frequency'], ['variable_pay', 'Annual variable pay', 'number'],
    ['bank_account_name', 'Bank account holder'], ['bank_account', 'Bank account number'], ['bank_ifsc', 'IFSC / routing code'],
    ['pan_number', 'PAN / tax ID'], ['uan', 'UAN / pension ID'],
  ] },
  { key: 'it_profile', title: 'Engineering profile & equipment', fields: [
    ['github', 'GitHub profile', 'url'], ['linkedin', 'LinkedIn profile', 'url'], ['skills', 'Skills / tech stack'],
    ['certifications', 'Certifications'], ['laptop_asset_tag', 'Laptop asset tag'], ['laptop_model', 'Laptop model'],
    ['operating_system', 'Operating system'], ['tools_access', 'Assigned tools / access'], ['security_training_date', 'Security training date', 'date'],
  ] },
]

function EmployeeExtraFields({ form, onChange }: any) {
  return <div className="employee-extra-fields">{profileSections.map(section => <details className="employee-extra-section" key={section.key}>
    <summary>{section.title}<span>{section.fields.length} fields</span></summary>
    <div className="employee-extra-grid">{section.fields.map(([key, label, type = 'text']) => <label className="employee-extra-field" key={key}>
      <span>{label}</span><input type={type} value={form[section.key]?.[key] ?? ''} onChange={e => onChange(section.key, key, e.target.value)} />
    </label>)}</div>
  </details>)}</div>
}

// Format join date cleanly like "17 Oct, 2020"
function formatJoinedDate(dateStr?: string | null) {
  if (!dateStr) return '—'
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return String(dateStr)
    const day = d.toLocaleDateString('en-GB', { day: '2-digit' })
    const month = d.toLocaleDateString('en-US', { month: 'short' })
    const year = d.getFullYear()
    return `${day} ${month}, ${year}`
  } catch {
    return String(dateStr)
  }
}

/** Compact three-dot card menu for Employee Directory cards. */
function EmployeeCardMenu({
  isOpen,
  onToggle,
  onClose,
  onView,
  onEdit,
  onPhoto,
  onDelete,
}: {
  isOpen: boolean
  onToggle: () => void
  onClose: () => void
  onView: () => void
  onEdit: () => void
  onPhoto: () => void
  onDelete: () => void
}) {
  return (
    <div className="relative" onClick={e => e.stopPropagation()}>
      <button
        type="button"
        onClick={onToggle}
        aria-label="Employee actions"
        aria-expanded={isOpen}
        className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <MoreVertical size={15} />
      </button>

      {isOpen && (
        <div
          role="menu"
          className="absolute right-0 top-8 z-30 w-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] shadow-lg py-1.5 text-xs"
        >
          {[
            { label: 'View Profile', Icon: Eye, onClick: onView, danger: false },
            { label: 'Edit Employee', Icon: Edit2, onClick: onEdit, danger: false },
            { label: 'Update Photo', Icon: Camera, onClick: onPhoto, danger: false },
            { label: 'Delete', Icon: Trash2, onClick: onDelete, danger: true },
          ].map(({ label, Icon, onClick, danger }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                onClose()
                onClick()
              }}
              className={`w-full px-3 py-2 flex items-center gap-2 text-left font-medium transition-colors cursor-pointer ${
                danger
                  ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon size={13} className="shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Compress an image File to a target max KB using Canvas
async function compressImage(file, maxKB = 200) {
  return new Promise((resolve, reject) => {
    const maxBytes = maxKB * 1024
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = (ev) => {
      const img = new Image()
      img.onerror = () => resolve(file) // can't decode, send original
      img.onload = () => {
        // Resize to max 400×400 keeping aspect ratio
        let { width, height } = img
        const maxDim = 400
        if (width > maxDim || height > maxDim) {
          if (width >= height) { height = Math.round(height * maxDim / width); width = maxDim }
          else                 { width  = Math.round(width  * maxDim / height); height = maxDim }
        }

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) { resolve(file); return }
        ctx.drawImage(img, 0, 0, width, height)

        // Reduce quality until under maxBytes
        let quality = 0.85
        const tryCompress = () => {
          canvas.toBlob((blob) => {
            if (!blob) { resolve(file); return }
            if (blob.size <= maxBytes || quality <= 0.3) {
              const compressed = new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' })
              resolve(compressed)
            } else {
              quality -= 0.1
              tryCompress()
            }
          }, 'image/jpeg', quality)
        }
        tryCompress()
      }
      img.src = String(ev.target?.result || '')
    }
    reader.readAsDataURL(file)
  })
}

function getEmployeeInitials(name?: string | null) {
  return (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?'
}

function Avatar({ emp, size = 52 }: any) {
  const imageSource = resolveAvatarUrl(emp?.profile_image)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [imageSource])

  if (imageSource && !imgFailed) {
    return (
      <img
        src={imageSource}
        alt={emp?.name || 'Employee'}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          border: '3px solid var(--bg-card)',
          display: 'block',
          flexShrink: 0,
        }}
        onError={() => setImgFailed(true)}
      />
    )
  }

  const initials = getEmployeeInitials(emp?.name)
  const hue = ((emp?.name?.charCodeAt(0) || 0) * 23 + (emp?.name?.charCodeAt(1) || 0) * 7) % 360
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: `linear-gradient(135deg, hsl(${hue}, 70%, 50%), hsl(${(hue + 45) % 360}, 75%, 40%))`,
      color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontWeight: 800, fontSize: size * 0.36,
      fontFamily: 'Outfit, sans-serif', flexShrink: 0,
      border: '3px solid var(--bg-card)',
      letterSpacing: '0.04em'
    }}>
      {initials}
    </div>
  )
}

const EMP_TYPE_LABELS = { full_time: 'Full Time', part_time: 'Part Time', contract: 'Contract', intern: 'Intern' }

export default function Employees() {
  const { user } = useAuth()
  const searchParams = useSearchParams()
  const paramSearch = searchParams?.get('search') || ''
  const paramDept = searchParams?.get('department') || ''
  const paramEmp = searchParams?.get('emp') || ''
  const handledEmpParamRef = useRef<string>('')
  const isViyana = user?.company_slug === 'viyana'
  const [showModal,  setShowModal]  = useState(false)
  const [editing,    setEditing]    = useState<any>(null)
  const [form,       setForm]       = useState(defaultForm)
  const [photo,      setPhoto]      = useState<any>(null)
  const [photoPreview, setPhotoPreview] = useState('')
  const [photoModalEmp, setPhotoModalEmp] = useState<any>(null)
  const [photoModalFile, setPhotoModalFile] = useState<any>(null)
  const [photoModalPreview, setPhotoModalPreview] = useState('')
  const [photoModalRemove, setPhotoModalRemove] = useState(false)
  const [photoModalSaving, setPhotoModalSaving] = useState(false)
  const [selectedDetailsEmp, setSelectedDetailsEmp] = useState<any>(null)
  const [openMenuEmpId, setOpenMenuEmpId] = useState<string | null>(null)

  useEffect(() => {
    if (!openMenuEmpId) return
    const close = () => setOpenMenuEmpId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [openMenuEmpId])
  const [search,     setSearch]     = useState(paramSearch)
  const [statusFilter, setStatusFilter] = useState(paramEmp ? 'all' : 'active')
  const [submitting, setSubmitting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<any>(null)
  const [page,       setPage]       = useState(1)
  const [debouncedSearch, setDebouncedSearch] = useState(paramSearch)
  const [viewMode, setViewMode] = useState('grid')
  const [showNewPwd, setShowNewPwd] = useState(false)
  const { toast } = useToast()
  const PER_PAGE = 12

  const photoFileInputRef = useRef<any>(null)

  useEffect(() => {
    if (paramSearch) {
      setSearch(paramSearch)
      setDebouncedSearch(paramSearch)
      setPage(1)
    }
    if (paramDept) {
      setSelectedDept(paramDept)
      setPage(1)
    }
    if (paramEmp) {
      setStatusFilter('all')
    }
  }, [paramSearch, paramDept, paramEmp])

  useEffect(() => {
    if (showModal || photoModalEmp || deleteTarget || selectedDetailsEmp) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [showModal, photoModalEmp, deleteTarget, selectedDetailsEmp])

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(1) }, 300)
    return () => clearTimeout(t)
  }, [search])

  const [selectedDept, setSelectedDept] = useState(paramDept || 'all')
  const [employmentTypeFilter, setEmploymentTypeFilter] = useState('all')
  const [activeQueue, setActiveQueue] = useState<DirectoryQueueKey | null>(null)
  const deptSelectRef = useRef<HTMLSelectElement | null>(null)
  const [unlockedCreds, setUnlockedCreds] = useState<Record<string, boolean>>({})
  const unlockCred = (key: string) =>
    setUnlockedCreds((prev) => (prev[key] ? prev : { ...prev, [key]: true }))

  const queuePollingMs = useVisibilityPolling(10000, 45000)

  // ----- RTK Query Hooks -----
  const { data: employeesRes, isFetching: loading, refetch: load } = useGetEmployeesQuery({
    page,
    per_page: PER_PAGE,
    status: statusFilter === 'all' ? '' : statusFilter,
    department: selectedDept === 'all' ? '' : selectedDept,
    employment_type: employmentTypeFilter === 'all' ? '' : employmentTypeFilter,
    search: debouncedSearch
  })

  const {
    data: dashboardRes,
    isFetching: dashboardFetching,
    refetch: refetchQueues,
  } = useGetDashboardQuery({ range: 'day' }, {
    pollingInterval: queuePollingMs,
    refetchOnFocus: true,
  })
  
  const [createEmployee] = useCreateEmployeeMutation()
  const [updateEmployee] = useUpdateEmployeeMutation()
  const [deleteEmployee] = useDeleteEmployeeMutation()

  // Dynamic departments from DB
  const { data: deptRes } = useGetDepartmentsQuery()
  const departments = (deptRes?.data ?? (Array.isArray(deptRes) ? deptRes : []))

  const d = employeesRes?.data
  const employees = d?.employees ?? (Array.isArray(d) ? d : [])

  useEffect(() => {
    if (!paramEmp || handledEmpParamRef.current === paramEmp) return
    const match = employees.find((e) => String(e.id) === String(paramEmp))
    if (match) {
      handledEmpParamRef.current = paramEmp
      setSelectedDetailsEmp(match)
    }
  }, [paramEmp, employees])
  const pagination = d?.pagination ?? null
  const summary = d?.summary ?? null

  const totalEmployeesCount = summary?.total ?? (pagination ? pagination.total : employees.length)
  const queueStats = dashboardRes?.data ?? {}
  const pendingLeaves: any[] = Array.isArray(queueStats.pending_leave_requests)
    ? queueStats.pending_leave_requests
    : []
  const pendingLates: any[] = Array.isArray(queueStats.pending_late_approvals)
    ? queueStats.pending_late_approvals
    : []
  const pendingBreaks: any[] = Array.isArray(queueStats.pending_break_requests)
    ? queueStats.pending_break_requests
    : []

  const isAllViewActive = statusFilter === 'all' && selectedDept === 'all' && employmentTypeFilter === 'all' && !debouncedSearch && !activeQueue

  const openCreate = () => {
    setEditing(null)
    setForm(defaultForm)
    setPhoto(null)
    setPhotoPreview('')
    setShowNewPwd(false)
    setUnlockedCreds({})
    setShowModal(true)
  }

  const openPhotoModal = (emp) => {
    setPhotoModalEmp(emp)
    setPhotoModalFile(null)
    setPhotoModalRemove(false)
    setPhotoModalPreview(resolveAvatarUrl(emp.profile_image))
  }

  const openEdit = (emp) => {
    setEditing(emp)
    setShowNewPwd(false)
    setUnlockedCreds({})
    setForm({
      employee_code: emp.employee_code || '', name: emp.name || '',
      email: emp.email || '', phone: emp.phone || '',
      department: emp.department || '', designation: emp.designation || '',
      joining_date: emp.joining_date || '', date_of_birth: emp.date_of_birth || '',
      employment_type: emp.employment_type || 'full_time',
      basic_salary: emp.basic_salary != null && emp.basic_salary !== '' ? String(emp.basic_salary) : '',
      status: emp.status || 'active',
      branch: emp.branch || '', password: '',
      personal_profile: { ...defaultForm.personal_profile, ...(emp.personal_profile || {}) },
      emergency_contact: { ...defaultForm.emergency_contact, ...(emp.emergency_contact || {}) },
      employment_details: { ...defaultForm.employment_details, ...(emp.employment_details || {}) },
      compensation_details: { ...defaultForm.compensation_details, ...(emp.compensation_details || {}) },
      it_profile: { ...defaultForm.it_profile, ...(emp.it_profile || {}) },
    })
    setPhoto(null)
    setPhotoPreview(resolveAvatarUrl(emp.profile_image))
    setShowModal(true)
  }

  const handlePhoto = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    // Show original file as preview immediately
    setPhotoPreview(URL.createObjectURL(file))

    // Client-side compress to ≤200KB using Canvas before upload
    // This handles cases where server-side GD fails or is unavailable
    try {
      const compressed = await compressImage(file, 200)
      setPhoto(compressed)
    } catch {
      // Fallback: use original file
      setPhoto(file)
    }
  }

  const handlePhotoModal = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    setPhotoModalRemove(false)
    setPhotoModalPreview(URL.createObjectURL(file))

    try {
      const compressed = await compressImage(file, 200)
      setPhotoModalFile(compressed)
    } catch {
      setPhotoModalFile(file)
    }
  }

  const handleRemoveModalPhoto = () => {
    setPhotoModalFile(null)
    setPhotoModalPreview('')
    setPhotoModalRemove(true)
  }

  const savePhotoModal = async () => {
    if (!photoModalEmp) return
    if (!photoModalFile && !photoModalRemove) return

    setPhotoModalSaving(true)
    try {
      const fd = new FormData()
      fd.append('_method', 'PUT')
      if (photoModalFile) {
        fd.append('profile_image', photoModalFile)
      }
      if (photoModalRemove) {
        fd.append('remove_profile_image', '1')
      }
      await updateEmployee({ id: photoModalEmp.id, data: fd }).unwrap()
      toast('Employee photo updated.', 'success')
      setPhotoModalEmp(null)
      setPhotoModalFile(null)
      setPhotoModalPreview('')
      setPhotoModalRemove(false)
      load()
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to update photo.', 'error')
    } finally {
      setPhotoModalSaving(false)
    }
  }



  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.employee_code) return toast('Employee ID is required.', 'error')
    if (!form.name)          return toast('Full name is required.', 'error')
    if (!form.email)         return toast('Email is required.', 'error')
    if (!form.joining_date)  return toast('Joining date is required.', 'error')
    setSubmitting(true)
    try {
      const fd = buildFormData(form, photo, !!editing)
      if (editing) {
        await updateEmployee({ id: editing.id, data: fd }).unwrap()
      } else {
        await createEmployee(fd).unwrap()
      }
      toast(editing ? 'Employee updated.' : 'Employee created.', 'success')
      setShowModal(false)
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Failed to save.', 'error')
    } finally { setSubmitting(false) }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteEmployee(deleteTarget.id).unwrap()
      toast('Employee deleted.', 'success')
      setDeleteTarget(null)
    } catch (err: any) {
      toast(err.data?.message || err.message || 'Delete failed.', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const f = (k, v) => setForm(p => ({ ...p, [k]: v }))
  const profileField = (group, key, value) => setForm(p => ({ ...p, [group]: { ...(p[group] || {}), [key]: value } }))
  const totalPages = pagination ? Math.ceil(pagination.total / PER_PAGE) : 1
  const employeeColumns = [
    {
      key: 'employee_code',
      label: 'Employee ID',
      render: (_, emp) => <span className="employee-id-cell">{emp.employee_code || '-'}</span>
    },
    {
      key: 'name',
      label: 'Employee',
      render: (_, emp) => (
        <div
          className="employee-name-cell"
          onClick={() => setSelectedDetailsEmp(emp)}
          style={{ cursor: 'pointer' }}
          title="Click to view full employee details"
        >
          <Avatar emp={emp} size={38} />
          <div className="employee-name-meta">
            <strong>{emp.name}</strong>
            <span>{emp.email || '-'}</span>
          </div>
        </div>
      )
    },
    { key: 'designation', label: 'Role', render: (_, emp) => emp.designation || '-' },
    ...(!isViyana ? [{ key: 'department', label: 'Department', render: (_, emp) => emp.department || '-' }] : []),
    { key: 'branch', label: 'Branch', render: (_, emp) => emp.branch || '-' },
    {
      key: 'status',
      label: 'Status',
      render: (_, emp) => <StatusBadge status={emp.status} />
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (_, emp) => (
        <EmployeeActionMenu employee={emp} onEdit={openEdit} onDelete={setDeleteTarget} />
      )
    }
  ]

  const applyDirectoryPreset = (opts: { status?: string; dept?: string; empType?: string; clearSearch?: boolean }) => {
    if (opts.status !== undefined) setStatusFilter(opts.status)
    if (opts.dept !== undefined) setSelectedDept(opts.dept)
    if (opts.empType !== undefined) setEmploymentTypeFilter(opts.empType)
    if (opts.clearSearch) setSearch('')
    setPage(1)
  }

  const handleKpiKeyDown = (e: React.KeyboardEvent, action: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      action()
    }
  }

  return (
    <>
      {/* ── Executive KPI Overview & HR Queues ── */}
      <div className="emp-overview-kpis animate-fade-in">
        <div
          role="button"
          tabIndex={0}
          className={`emp-kpi-card ${isAllViewActive ? 'ring-2 ring-blue-500/40 border-blue-400 dark:border-blue-600' : ''}`}
          onClick={() => {
            setActiveQueue(null)
            applyDirectoryPreset({ status: 'all', dept: 'all', empType: 'all', clearSearch: true })
          }}
          onKeyDown={e => handleKpiKeyDown(e, () => {
            setActiveQueue(null)
            applyDirectoryPreset({ status: 'all', dept: 'all', empType: 'all', clearSearch: true })
          })}
          title="Click to view all registered employees"
        >
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon navy"><Users size={20} /></div>
            <span className="emp-kpi-badge border border-slate-200 dark:border-slate-700">Staff Count</span>
          </div>
          <div className="emp-kpi-value">{totalEmployeesCount}</div>
          <div className="emp-kpi-label">Total Registered Employees</div>
        </div>

        <div
          role="button"
          tabIndex={0}
          className={`emp-kpi-card ${activeQueue === 'leave' ? 'ring-2 ring-emerald-500/50 border-emerald-400 dark:border-emerald-600' : ''}`}
          onClick={() => setActiveQueue(prev => (prev === 'leave' ? null : 'leave'))}
          onKeyDown={e => handleKpiKeyDown(e, () => setActiveQueue(prev => (prev === 'leave' ? null : 'leave')))}
          title="Click to open Leave Requests Queue and approve or reject requests"
        >
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon green"><CalendarDays size={20} /></div>
            <span
              className={`emp-kpi-badge ${
                pendingLeaves.length > 0
                  ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
              }`}
            >
              {pendingLeaves.length > 0 ? `${pendingLeaves.length} Pending` : 'All Clear'}
            </span>
          </div>
          <div className="emp-kpi-value">{pendingLeaves.length}</div>
          <div className="emp-kpi-label">Leave Requests Queue</div>
        </div>

        <div
          role="button"
          tabIndex={0}
          className={`emp-kpi-card ${activeQueue === 'late' ? 'ring-2 ring-amber-500/50 border-amber-400 dark:border-amber-600' : ''}`}
          onClick={() => setActiveQueue(prev => (prev === 'late' ? null : 'late'))}
          onKeyDown={e => handleKpiKeyDown(e, () => setActiveQueue(prev => (prev === 'late' ? null : 'late')))}
          title="Click to open Late Check-in Queue and review arrival waivers"
        >
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon purple"><Clock3 size={20} /></div>
            <span
              className={`emp-kpi-badge ${
                pendingLates.length > 0
                  ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                  : 'border border-slate-200 dark:border-slate-700'
              }`}
            >
              {pendingLates.length > 0 ? `${pendingLates.length} Pending` : 'All Clear'}
            </span>
          </div>
          <div className="emp-kpi-value">{pendingLates.length}</div>
          <div className="emp-kpi-label">Late Check-in Queue</div>
        </div>

        <div
          role="button"
          tabIndex={0}
          className={`emp-kpi-card ${activeQueue === 'break' ? 'ring-2 ring-cyan-500/50 border-cyan-400 dark:border-cyan-600' : ''}`}
          onClick={() => setActiveQueue(prev => (prev === 'break' ? null : 'break'))}
          onKeyDown={e => handleKpiKeyDown(e, () => setActiveQueue(prev => (prev === 'break' ? null : 'break')))}
          title="Click to open Break & Overtime Queue and approve or reject requests"
        >
          <div className="emp-kpi-top">
            <div className="emp-kpi-icon cyan"><Coffee size={20} /></div>
            <span
              className={`emp-kpi-badge ${
                pendingBreaks.length > 0
                  ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                  : 'border border-slate-200 dark:border-slate-700'
              }`}
            >
              {pendingBreaks.length > 0 ? `${pendingBreaks.length} Pending` : 'All Clear'}
            </span>
          </div>
          <div className="emp-kpi-value">{pendingBreaks.length}</div>
          <div className="emp-kpi-label">Break &amp; Overtime Queue</div>
        </div>
      </div>

      <DirectoryApprovalQueuesPanel
        activeQueue={activeQueue}
        onChangeQueue={setActiveQueue}
        pendingLeaves={pendingLeaves}
        pendingLates={pendingLates}
        pendingBreaks={pendingBreaks}
        isFetchingDashboard={dashboardFetching}
        onRefresh={refetchQueues}
      />

      {/* ── Toolbar ── */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5 sm:p-4 shadow-xs mb-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 min-w-0">
          <div className="flex-1 min-w-[200px]">
            <div className="input-icon-wrap relative">
              <Search size={15} className="input-icon" />
              <input
                type="text"
                className="form-input form-input-icon pr-9"
                placeholder="Search name, email, code…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape' && search) setSearch('')
                }}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear employee search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {!isViyana && departments.length > 0 && (
            <div className="w-full sm:w-[190px] shrink-0">
              <select
                ref={deptSelectRef}
                className="form-input cursor-pointer"
                value={selectedDept}
                onChange={e => { setSelectedDept(e.target.value); setPage(1) }}
                title="Filter by department"
              >
                <option value="all">All Departments</option>
                {departments.map(dept => {
                  const name = typeof dept === 'string' ? dept : dept.name
                  return <option key={name} value={name}>{name}</option>
                })}
              </select>
            </div>
          )}

          <div className="w-full sm:w-[155px] shrink-0">
            <select
              className="form-input cursor-pointer"
              value={employmentTypeFilter}
              onChange={e => { setEmploymentTypeFilter(e.target.value); setPage(1) }}
              title="Filter by employment type"
            >
              <option value="all">All Types</option>
              <option value="full_time">Full Time</option>
              <option value="part_time">Part Time</option>
              <option value="contract">Contract</option>
              <option value="intern">Intern</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Status filter tabs */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 h-[42px]">
            {['active', 'inactive', 'all'].map(s => (
              <button
                key={s}
                type="button"
                onClick={() => { setStatusFilter(s); setPage(1) }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  statusFilter === s
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* View Mode Toggle: Grid vs Table list */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 h-[42px]">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Grid View"
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="List View"
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <List size={15} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => load()}
            aria-label="Refresh employees"
            title="Refresh employees"
            className="inline-flex items-center justify-center w-[42px] h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <RefreshCw size={15} />
          </button>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-1.5 h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={15} /> Add Employee
          </button>

          <span className="inline-flex items-center h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
            {pagination ? pagination.total : employees.length} employees
          </span>
        </div>
      </div>

      {/* ── Employee List ── */}
      {loading && employees.length === 0 ? (
        <div className="loading-container"><div className="spinner" /></div>
      ) : employees.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center py-14 px-6 shadow-xs">
          <User size={40} className="mx-auto text-slate-400 mb-3" />
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400 m-0">{search ? 'No matches found.' : 'No employees yet.'}</p>
          <button type="button" className="mt-4 inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer" onClick={openCreate}>
            <Plus size={14} /> Add First Employee
          </button>
        </div>
      ) : (
        <>
          {/* List Table View */}
          {viewMode === 'table' ? (
            <div className="employee-table-card rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden shadow-xs animate-fade-in">
              <DataTable
                columns={employeeColumns}
                rows={employees}
                loading={loading}
                empty="No employees found"
                className="employee-management-table"
                onRowClick={emp => setSelectedDetailsEmp(emp)}
              />
            </div>
          ) : (
            /* Clean Worexa Directory Card Grid View */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4 animate-fade-in">
              {employees.map((emp) => {
                const isActive = (emp.status || 'active') === 'active'
                return (
                  <article
                    key={emp.id}
                    onClick={() => setSelectedDetailsEmp(emp)}
                    title="Click to view full employee details"
                    className="group relative rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 p-4 shadow-2xs hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700/70 hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between gap-3.5 cursor-pointer min-w-0"
                  >
                    {/* Top Row: Subtle Code + Action Kebab */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 truncate">
                        #{emp.employee_code || 'EMP'}
                      </span>
                      <EmployeeCardMenu
                        isOpen={openMenuEmpId === emp.id}
                        onToggle={() => setOpenMenuEmpId(prev => (prev === emp.id ? null : emp.id))}
                        onClose={() => setOpenMenuEmpId(null)}
                        onView={() => setSelectedDetailsEmp(emp)}
                        onEdit={() => openEdit(emp)}
                        onPhoto={() => openPhotoModal(emp)}
                        onDelete={() => setDeleteTarget(emp)}
                      />
                    </div>

                    {/* Centered Identity Section */}
                    <div className="flex flex-col items-center text-center min-w-0 -mt-1">
                      <div className="rounded-full ring-2 ring-slate-100 dark:ring-slate-800 shadow-xs">
                        <Avatar emp={emp} size={64} />
                      </div>

                      <h3
                        title={emp.name}
                        className="mt-2.5 text-[15px] font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate w-full m-0"
                      >
                        {emp.name}
                      </h3>

                      <p
                        title={emp.designation || 'Team Member'}
                        className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400 truncate w-full m-0"
                      >
                        {emp.designation || 'Team Member'}
                      </p>

                      <span
                        className={`mt-2.5 inline-flex items-center justify-center px-3 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                          isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25'
                            : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                        }`}
                      >
                        {isActive ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </div>

                    {/* Contact Details & Department/Joining Sections */}
                    <div className="flex flex-col gap-2.5 min-w-0 mt-auto" onClick={e => e.stopPropagation()}>
                      {/* Contact Info Box */}
                      <div className="rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 space-y-2 min-w-0">
                        <div className="flex items-center gap-2 text-xs min-w-0">
                          <Mail size={13} className="text-slate-400 dark:text-slate-500 shrink-0" />
                          {emp.email ? (
                            <a
                              href={`mailto:${emp.email}`}
                              onClick={e => e.stopPropagation()}
                              title={emp.email}
                              className="text-slate-700 dark:text-slate-200 font-medium truncate hover:text-blue-600 dark:hover:text-blue-400 no-underline"
                            >
                              {emp.email}
                            </a>
                          ) : (
                            <span className="text-slate-400 truncate">No email registered</span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-xs min-w-0">
                          <Phone size={13} className="text-slate-400 dark:text-slate-500 shrink-0" />
                          {emp.phone ? (
                            <a
                              href={`tel:${emp.phone}`}
                              onClick={e => e.stopPropagation()}
                              title={emp.phone}
                              className="text-slate-700 dark:text-slate-200 font-medium truncate hover:text-blue-600 dark:hover:text-blue-400 no-underline"
                            >
                              {emp.phone}
                            </a>
                          ) : (
                            <span className="text-slate-400 truncate">No phone registered</span>
                          )}
                        </div>
                      </div>

                      {/* Department & Date of Joining Box (Worexa Soft Blue Tint) */}
                      <div className="rounded-xl bg-blue-50/75 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 px-3 py-2.5 space-y-2 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">
                            {isViyana ? 'Branch' : 'Department'}
                          </span>
                          <strong
                            title={isViyana ? (emp.branch || 'Headquarters') : (emp.department || 'General')}
                            className="text-slate-900 dark:text-slate-100 font-bold truncate text-right"
                          >
                            {isViyana ? (emp.branch || 'Headquarters') : (emp.department || 'General')}
                          </strong>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">
                            Date of Joining
                          </span>
                          <strong className="text-slate-900 dark:text-slate-100 font-bold whitespace-nowrap text-right">
                            {formatJoinedDate(emp.joining_date)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          {/* Pagination */}
          {pagination && totalPages > 1 && (
            <div className="mt-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 sm:px-5 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300">
                Page <strong className="text-slate-900 dark:text-white">{page}</strong> of{' '}
                <strong className="text-slate-900 dark:text-white">{totalPages}</strong> ·{' '}
                <strong className="text-blue-600 dark:text-blue-400">{pagination.total}</strong> employees
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 cursor-pointer"
                  onClick={() => setPage(1)}
                  disabled={page === 1}
                  aria-label="First page"
                >
                  «
                </button>
                <button
                  type="button"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-45 cursor-pointer"
                  onClick={() => setPage(page - 1)}
                  disabled={page === 1}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="h-8 min-w-[34px] inline-flex items-center justify-center px-2.5 text-xs font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800/60 rounded-lg">
                  {page}
                </span>
                <button
                  type="button"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-45 cursor-pointer"
                  onClick={() => setPage(page + 1)}
                  disabled={page >= totalPages}
                  aria-label="Next page"
                >
                  <ChevronRight size={14} />
                </button>
                <button
                  type="button"
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 cursor-pointer"
                  onClick={() => setPage(totalPages)}
                  disabled={page >= totalPages}
                  aria-label="Last page"
                >
                  »
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Create / Edit Modal ── */}
      {showModal && typeof document !== 'undefined' && createPortal(
        <div onClick={() => !submitting && setShowModal(false)} style={{
          position: 'fixed', inset: 0, top: 0, left: 0, right: 0, bottom: 0,
          width: '100vw', height: '100vh',
          background: 'rgba(15,23,42,0.65)',
          backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 999999, padding: '20px', boxSizing: 'border-box', overflowY: 'auto',
        }}>
          <div onClick={e => e.stopPropagation()} style={{
            position: 'relative', width: '100%', maxWidth: '700px',
            background: 'var(--bg-card)', color: 'var(--text)', borderRadius: '18px',
            boxShadow: '0 25px 60px -15px rgba(15,23,42,0.35)',
            border: '1px solid var(--border)', display: 'flex',
            flexDirection: 'column', overflow: 'hidden',
            maxHeight: 'calc(100vh - 40px)',
          }}>
            <div className="modal-header">
              <h2>{editing ? 'Edit Employee' : 'Add Employee'}</h2>
              <button className="modal-close" onClick={() => !submitting && setShowModal(false)} aria-label="Close modal"><X size={18} /></button>
            </div>

            <form onSubmit={handleSubmit} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <div className="modal-body" style={{ flex: 1, overflowY: 'auto', padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-code">Employee ID *</label>
                    <input type="text" className="form-input" id="emp-code" value={form.employee_code}
                      onChange={e => f('employee_code', e.target.value.toUpperCase())}
                      placeholder="EMP001" required />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-name">Full Name *</label>
                    <input type="text" className="form-input" id="emp-name" value={form.name}
                      onChange={e => f('name', e.target.value.toUpperCase())}
                      placeholder="JOHN DOE" required />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-email">Email *</label>
                    <input type="email" name="directory_employee_email" autoComplete="off" data-lpignore="true" data-1p-ignore="true" readOnly={!unlockedCreds.email} onFocus={() => unlockCred('email')} onPointerDown={() => unlockCred('email')} className="form-input" id="emp-email" value={form.email}
                      onChange={e => f('email', e.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-phone">Phone</label>
                    <input type="tel" className="form-input" id="emp-phone" value={form.phone}
                      onChange={e => f('phone', e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label className="form-label" htmlFor="emp-password" style={{ margin: 0 }}>
                      {editing ? 'Change Password' : 'Password *'}
                    </label>
                    {editing && (
                      <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        Leave blank to retain current employee password, or enter a new password to reset it.
                      </span>
                    )}

                    <div style={{ position: 'relative' }}>
                      <input
                        type={showNewPwd ? 'text' : 'password'}
                        name="directory_employee_password"
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        readOnly={!unlockedCreds.password}
                        onFocus={() => unlockCred('password')}
                        onPointerDown={() => unlockCred('password')}
                        className="form-input"
                        id="emp-password"
                        value={form.password}
                        onChange={e => f('password', e.target.value)}
                        placeholder={editing ? 'New password (blank = keep existing)' : 'Set login password'}
                        required={!editing}
                        style={{ paddingRight: '40px' }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPwd(p => !p)}
                        style={{
                          position: 'absolute',
                          right: 10,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: 'var(--text-muted)',
                          display: 'flex',
                          alignItems: 'center',
                          padding: 4,
                        }}
                        title={showNewPwd ? 'Hide password' : 'Show password'}
                        aria-label={showNewPwd ? 'Hide password' : 'Show password'}
                      >
                        {showNewPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-status">Status</label>
                    <select className="form-select" id="emp-status" value={form.status} onChange={e => f('status', e.target.value)}>
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  {!isViyana && (
                    <div className="form-group">
                      <label className="form-label" htmlFor="emp-department">Department</label>
                      <select className="form-select" id="emp-department" value={form.department} onChange={e => f('department', e.target.value)}>
                        <option value="">Select Department</option>
                        {departments.map(d => (
                          <option key={d.id} value={d.name}>{d.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-branch">Branch</label>
                    <input type="text" className="form-input" id="emp-branch" value={form.branch} onChange={e => f('branch', e.target.value)} placeholder="e.g. Main, Downtown" />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-designation">Designation</label>
                    <input type="text" className="form-input" id="emp-designation" value={form.designation} onChange={e => f('designation', e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-employment-type">Employment Type</label>
                    <select className="form-select" id="emp-employment-type" value={form.employment_type} onChange={e => f('employment_type', e.target.value)}>
                      <option value="full_time">Full Time</option>
                      <option value="part_time">Part Time</option>
                      <option value="contract">Contract</option>
                      <option value="intern">Intern</option>
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-joining-date">Joining Date *</label>
                    <input type="date" className="form-input" id="emp-joining-date" value={form.joining_date}
                      onChange={e => f('joining_date', e.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-date-of-birth">Date of Birth</label>
                    <input type="date" className="form-input" id="emp-date-of-birth" value={form.date_of_birth}
                      onChange={e => f('date_of_birth', e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-basic-salary">Basic Monthly Salary (₹)</label>
                    <input type="number" step="0.01" min="0" className="form-input" id="emp-basic-salary" value={form.basic_salary}
                      onChange={e => f('basic_salary', e.target.value)} placeholder="e.g. 50000" />
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4, display: 'block' }}>
                      Auto-used when generating monthly payroll payslips.
                    </span>
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="emp-profile-photo">Profile Photo</label>
                    <input type="file" id="emp-profile-photo" accept="image/*" onChange={handlePhoto} />
                    {photoPreview && (
                      <img src={photoPreview} alt="" style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover', marginTop: 8, border: '2px solid var(--border)' }} />
                    )}
                  </div>
                </div>
                <EmployeeExtraFields form={form} onChange={profileField} />
              </div>
              <div className="modal-footer" style={{ flexShrink: 0, padding: '16px 24px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)} disabled={submitting}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Saving…' : editing ? 'Update Employee' : 'Create Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ── Employee Photo Modal ── */}
      {photoModalEmp && typeof document !== 'undefined' && createPortal(
        <div style={{ position: 'fixed', inset: 0, top: 0, left: 0, right: 0, bottom: 0, width: '100vw', height: '100vh', background: 'rgba(15,23,42,0.65)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '20px', boxSizing: 'border-box', overflowY: 'auto' }} onClick={() => !photoModalSaving && setPhotoModalEmp(null)}>
          <div className="photo-upload-modal" onClick={e => e.stopPropagation()} style={{
            position: 'relative', width: '100%', maxWidth: '480px',
            background: 'var(--bg-card)', color: 'var(--text)', borderRadius: '18px',
            boxShadow: '0 25px 60px -15px rgba(15,23,42,0.4)',
            border: '1px solid var(--border)', display: 'flex',
            flexDirection: 'column', overflow: 'hidden',
          }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 10,
                  background: 'var(--primary-soft)', color: 'var(--primary)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <Camera size={18} />
                </div>
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Employee Profile Photo</h2>
                  <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '2px 0 0 0' }}>
                    {photoModalEmp.name} {photoModalEmp.employee_code ? `(${photoModalEmp.employee_code})` : ''}
                  </p>
                </div>
              </div>
              <button className="modal-close" onClick={() => !photoModalSaving && setPhotoModalEmp(null)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ padding: '22px 24px' }}>
              <div className="photo-modal-body-content">
                {/* Avatar Preview */}
                <div className="photo-modal-avatar-section">
                  <div className="photo-modal-avatar-frame">
                    {photoModalPreview ? (
                      <img src={photoModalPreview} alt={photoModalEmp.name} className="photo-modal-avatar-img" />
                    ) : (
                      <div className="photo-modal-avatar-fallback">
                        {photoModalEmp.name ? photoModalEmp.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() : <User size={48} />}
                      </div>
                    )}
                  </div>

                  {photoModalPreview && (
                    <button
                      type="button"
                      className="photo-remove-btn"
                      onClick={handleRemoveModalPhoto}
                      disabled={photoModalSaving}
                    >
                      <Trash2 size={13} /> Remove Photo
                    </button>
                  )}
                </div>

                {/* Upload Dropzone */}
                <input
                  type="file"
                  ref={photoFileInputRef}
                  accept="image/*"
                  onChange={handlePhotoModal}
                  style={{ display: 'none' }}
                />

                <div
                  className="photo-upload-dropzone"
                  onClick={() => photoFileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => e.key === 'Enter' && photoFileInputRef.current?.click()}
                >
                  <div className="photo-upload-icon-circle">
                    <UploadCloud size={22} />
                  </div>
                  <div className="photo-upload-text">
                    <strong>Click to upload new photo</strong>
                    <span>Supports JPG, PNG, WEBP (Max 5MB)</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="modal-footer" style={{ borderTop: '1px solid var(--border)', padding: '14px 24px', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => !photoModalSaving && setPhotoModalEmp(null)}
                disabled={photoModalSaving}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                type="button"
                onClick={savePhotoModal}
                disabled={photoModalSaving || (!photoModalFile && !photoModalRemove)}
                style={{ minWidth: 120 }}
              >
                {photoModalSaving ? (
                  <>
                    <Loader2 size={15} className="spin" /> Saving…
                  </>
                ) : (
                  'Save Changes'
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Employee Full Profile Details Modal ── */}
      <EmployeeDetailsModal
        isOpen={!!selectedDetailsEmp}
        employee={selectedDetailsEmp}
        onClose={() => setSelectedDetailsEmp(null)}
        onEdit={(emp) => {
          setSelectedDetailsEmp(null)
          openEdit(emp)
        }}
        onUpdatePhoto={(emp) => {
          setSelectedDetailsEmp(null)
          openPhotoModal(emp)
        }}
      />

      {deleteTarget && (
        <ConfirmModal
          title="Delete employee"
          message={`Delete ${deleteTarget.name} (${deleteTarget.employee_code})? This cannot be undone.`}
          confirmLabel="Delete"
          destructive
          loading={deleting}
          onConfirm={handleDelete}
          onClose={() => !deleting && setDeleteTarget(null)}
        />
      )}
    </>
  )
}
