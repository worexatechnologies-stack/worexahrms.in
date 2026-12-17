'use client';

import React from 'react';
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useGetWFHRequestsQuery, useDecideWFHRequestMutation, useGetWFHLiveStatusQuery, useForceStopWFHMutation, useDecideSleepModeMutation } from '@/hooks/api'
import { useAuth, useToast } from '@/App'
import {
  Calendar,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Moon,
  Play,
  RefreshCw,
  StopCircle,
  User,
  X,
  XCircle,
} from 'lucide-react'

const PER_PAGE = 20

function formatDaysLabel(days: number) {
  const n = Number(days) || 0
  return `${n} Day${n === 1 ? '' : 's'}`
}

function EmployeeAvatar({ name, size = 32 }: any) {
  const initials = name?.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?'
  const hue = (name?.charCodeAt(0) || 0) * 13 % 360
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: `hsl(${hue}, 65%, 55%)`,
      color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontWeight: 700, fontSize: size * 0.35,
      fontFamily: 'Outfit, sans-serif', flexShrink: 0,
      border: '2px solid var(--border)',
    }}>
      {initials}
    </div>
  )
}

export default function HrWFH() {
  const { user } = useAuth()
  const isHr = user?.role === 'hr'
  const [selectedWFH, setSelectedWFH] = useState<any>(null)
  const [selectedTimeline, setSelectedTimeline] = useState<any>(null)
  const [activeTab, setActiveTab] = useState('requests')
  const [statusFilter, setStatusFilter] = useState('pending')
  const [page,         setPage]         = useState(1)
  const [decidingId,   setDecidingId]   = useState<string | null>(null)
  const [stopConfirm, setStopConfirm]   = useState<any>(null) // { employee_id, employee_name }
  const [stopReason, setStopReason]     = useState('')
  const { toast } = useToast()

  // ----- RTK Query Hooks -----
  const { data: wfhRes, isFetching: loading, refetch: load } = useGetWFHRequestsQuery({
    page,
    per_page: PER_PAGE,
    ...(statusFilter !== 'all' ? { status: statusFilter } : {})
  }, { skip: activeTab !== 'requests', pollingInterval: 30000, refetchOnFocus: true, refetchOnReconnect: true })

  const { data: pendingRes, refetch: refetchPending } = useGetWFHRequestsQuery({
    page: 1,
    per_page: 1,
    status: 'pending'
  }, { skip: activeTab !== 'requests', pollingInterval: 30000, refetchOnFocus: true, refetchOnReconnect: true })

  const { data: liveRes, isFetching: liveLoading, refetch: refetchLive } = useGetWFHLiveStatusQuery(undefined, {
    skip: activeTab !== 'live-monitor',
    pollingInterval: activeTab === 'live-monitor' ? 15000 : 0,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })

  useEffect(() => {
    const onChanged = () => {
      if (activeTab === 'requests') {
        void load()
        void refetchPending()
      } else {
        void refetchLive()
      }
    }
    window.addEventListener('attendance-changed', onChanged)
    return () => window.removeEventListener('attendance-changed', onChanged)
  }, [activeTab, load, refetchPending, refetchLive])

  const [decideWFHRequest] = useDecideWFHRequestMutation()
  const [forceStopWFH, { isLoading: forceStopLoading }] = useForceStopWFHMutation()
  const [decideSleepMode, { isLoading: decideSleepLoading }] = useDecideSleepModeMutation()

  const d = wfhRes?.data
  const requests = d?.wfh_requests || d || []
  const pagination = d?.pagination || null
  const pendingCount = pendingRes?.data?.pagination?.total ?? 0

  const liveStatusList = liveRes?.data?.live_status || []

  const changeFilter = (s) => {
    setStatusFilter(s)
    setPage(1)
  }

  const updateStatus = async (id: string, status: 'approved' | 'rejected') => {
    if (!isHr) return
    setDecidingId(id)
    try {
      await decideWFHRequest({ id, status }).unwrap()
      toast('WFH request ' + status + '.', 'success')
      if (selectedWFH?.id === id) setSelectedWFH(null)
      window.dispatchEvent(new Event('attendance-changed'))
    } catch (e: any) {
      toast(e?.data?.message || e?.message || 'Failed to update.', 'error')
    } finally {
      setDecidingId(null)
    }
  }

  const handleForceStop = async () => {
    if (!stopConfirm) return
    try {
      await forceStopWFH({ employee_id: stopConfirm.employee_id, reason: stopReason.trim() || 'Stopped by HR' }).unwrap()
      toast(`${stopConfirm.employee_name}'s WFH session stopped.`, 'success')
      setStopConfirm(null)
      setStopReason('')
      window.dispatchEvent(new Event('attendance-changed'))
      refetchLive()
    } catch (e: any) {
      toast(e.data?.message || 'Failed to stop WFH session.', 'error')
    }
  }

  const handleDecideSleepMode = async (employeeId, employeeName, status) => {
    try {
      await decideSleepMode({ employee_id: employeeId, status }).unwrap()
      toast(`Sleep mode ${status} for ${employeeName}.`, 'success')
      window.dispatchEvent(new Event('attendance-changed'))
      refetchLive()
    } catch (e: any) {
      toast(e.data?.message || `Failed to ${status} sleep mode.`, 'error')
    }
  }

  const totalPages = pagination ? Math.ceil(pagination.total / PER_PAGE) : 1

  return (
    <>
      <style>{`
        @keyframes pulse-dot {
          0% { transform: scale(0.95); opacity: 0.6; }
          50% { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(0.95); opacity: 0.6; }
        }
        .hr-wfh-action-btn {
          display: inline-flex; align-items: center; gap: 5px;
          padding: 5px 10px; border-radius: 6px; font-size: 11px;
          font-weight: 600; border: 1px solid transparent;
          cursor: pointer; transition: all 0.2s ease;
          white-space: nowrap;
        }
        .hr-wfh-action-btn:disabled {
          opacity: 0.5; cursor: not-allowed;
        }
        .hr-wfh-action-btn.pause-btn {
          background: var(--warning-soft, rgba(245,158,11,0.12));
          color: var(--warning, #f59e0b);
          border-color: var(--warning, #f59e0b);
        }
        .hr-wfh-action-btn.pause-btn:hover:not(:disabled) {
          background: var(--warning, #f59e0b);
          color: #fff;
        }
        .hr-wfh-action-btn.resume-btn {
          background: var(--success-soft, rgba(16,185,129,0.12));
          color: var(--success, #10b981);
          border-color: var(--success, #10b981);
        }
        .hr-wfh-action-btn.resume-btn:hover:not(:disabled) {
          background: var(--success, #10b981);
          color: #fff;
        }
        .hr-wfh-action-btn.stop-btn {
          background: var(--danger-soft, rgba(239,68,68,0.12));
          color: var(--danger, #ef4444);
          border-color: var(--danger, #ef4444);
        }
        .hr-wfh-action-btn.stop-btn:hover:not(:disabled) {
          background: var(--danger, #ef4444);
          color: #fff;
        }
        .hr-wfh-timer-badge {
          display: inline-flex; align-items: center; gap: 4px;
          padding: 2px 8px; border-radius: 12px; font-size: 10px;
          font-weight: 600; letter-spacing: 0.03em;
        }
      `}</style>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: 20, gap: 16 }}>
        <button
          className="btn"
          onClick={() => setActiveTab('requests')}
          style={{
            background: 'transparent',
            border: 'none',
            borderBottom: activeTab === 'requests' ? '3px solid var(--primary)' : '3px solid transparent',
            borderRadius: 0,
            color: activeTab === 'requests' ? 'var(--text-primary)' : 'var(--text-muted)',
            fontWeight: 600,
            padding: '10px 16px',
            boxShadow: 'none',
            cursor: 'pointer'
          }}
        >
          Requests Management
        </button>
        <button
          className="btn"
          onClick={() => setActiveTab('live-monitor')}
          style={{
            background: 'transparent',
            border: 'none',
            borderBottom: activeTab === 'live-monitor' ? '3px solid var(--primary)' : '3px solid transparent',
            borderRadius: 0,
            color: activeTab === 'live-monitor' ? 'var(--text-primary)' : 'var(--text-muted)',
            fontWeight: 600,
            padding: '10px 16px',
            boxShadow: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            cursor: 'pointer'
          }}
        >
          <span style={{ display: 'inline-block', width: 8, height: 8, background: 'var(--success)', borderRadius: '50%', animation: 'pulse-dot 1.8s infinite ease-in-out' }} />
          Live WFH Monitor
        </button>
      </div>

      {activeTab === 'requests' ? (
        <>
          <div className="search-bar" style={{ gap: 12 }}>
            <button className="btn btn-secondary" onClick={() => load()}>
              <RefreshCw size={14}/> Refresh
            </button>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['pending', 'approved', 'rejected', 'cancelled', 'all'].map(s => (
                <button
                  key={s}
                  type="button"
                  className={`btn btn-sm ${statusFilter === s ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => changeFilter(s)}
                  style={{ textTransform: 'capitalize' }}
                >
                  {s}
                </button>
              ))}
            </div>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)', marginLeft: 'auto' }}>
              {pagination ? `${pagination.total} requests` : `${requests.length} requests`}
            </span>
            <span className="status-badge status-pending" style={{ marginLeft: 8 }}>
              {pendingCount} pending
            </span>
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {loading && requests.length === 0 ? (
              <div className="loading-container"><div className="spinner" /></div>
            ) : requests.length === 0 ? (
              <div className="table-empty"><div className="empty-icon">-</div><p>No Work From Home requests found.</p></div>
            ) : (
              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Branch</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Days</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requests.map(r => (
                      <tr key={r.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <EmployeeAvatar name={r.employee_name} size={32} />
                            <div>
                              <div style={{ fontWeight: 500 }}>{r.employee_name}</div>
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{r.employee_code}</div>
                            </div>
                          </div>
                        </td>
                        <td>{r.branch || '-'}</td>
                        <td>{r.start_date}</td>
                        <td>{r.end_date}</td>
                        <td>
                          <strong>{formatDaysLabel(r.working_days ?? 0)}</strong>
                          {Number(r.calendar_days ?? 0) > Number(r.working_days ?? 0) && (
                            <span className="block text-[11px] text-slate-400">{r.calendar_days} cal</span>
                          )}
                        </td>
                        <td
                          title="Click to view full details"
                          onClick={() => setSelectedWFH(r)}
                          style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer', color: 'var(--primary)' }}
                        >
                          {r.reason}
                        </td>
                        <td><span className={`status-badge status-${r.status}`}>{r.status}</span></td>
                        <td>
                          {isHr && r.status === 'pending' ? (
                            <div className="table-actions">
                              <button
                                type="button"
                                className="btn btn-sm btn-success"
                                disabled={decidingId === r.id}
                                onClick={() => void updateStatus(r.id, 'approved')}
                              >
                                <CheckCircle size={13}/> Approve
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                disabled={decidingId === r.id}
                                onClick={() => void updateStatus(r.id, 'rejected')}
                              >
                                <XCircle size={13}/> Reject
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                              {r.status === 'pending' ? 'View Only' : 'Decided'}
                            </span>
                          )}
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
        </>
      ) : (
        <>
          <div className="search-bar" style={{ gap: 12 }}>
            <button className="btn btn-secondary" onClick={() => refetchLive()}>
              <RefreshCw size={14}/> Refresh
            </button>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)', marginLeft: 'auto' }}>
              {liveStatusList.length} employees active on WFH today
            </span>
          </div>

          {liveLoading ? (
            <div className="loading-container"><div className="spinner" /></div>
          ) : liveStatusList.length === 0 ? (
            <div className="table-empty"><div className="empty-icon">-</div><p>No employees are currently on approved Work From Home today.</p></div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
              {liveStatusList.map(item => {
                const statusColor = item.latest_status === 'active' ? 'var(--success)' : 
                                    item.latest_status === 'away' ? 'var(--danger)' :
                                    (item.latest_status === 'meeting' || item.latest_status === 'sleep') ? 'var(--warning)' : 'var(--text-muted)';
                const isCheckedIn = !!item.is_checked_in
                const isCheckedOut = !!item.is_checked_out
                const canStop = isCheckedIn && !isCheckedOut

                return (
                  <div key={item.employee_id} className="card animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 14, borderTop: `4px solid ${statusColor}`, background: item.latest_status === 'away' ? 'var(--danger-soft)' : 'var(--bg-card)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                        <EmployeeAvatar name={item.employee_name} size={36} />
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 14 }}>{item.employee_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.employee_code} · {item.branch || 'HO'}</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ display: 'inline-block', width: 8, height: 8, background: statusColor, borderRadius: '50%', animation: item.latest_status === 'active' ? 'pulse-dot 1.8s infinite ease-in-out' : 'none' }} />
                        <span className={`status-badge status-${item.latest_status}`} style={{ fontSize: 11, textTransform: 'capitalize', padding: '2px 6px' }}>{item.latest_status}</span>
                      </div>
                    </div>

                    {/* Timer State Badge */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {isCheckedOut ? (
                        <span className="hr-wfh-timer-badge" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>
                          <StopCircle size={10} /> Checked Out
                        </span>
                      ) : isCheckedIn && item.timer_paused ? (
                        <span className="hr-wfh-timer-badge" style={{ background: 'var(--warning-soft, rgba(245,158,11,0.12))', color: 'var(--warning, #d97706)', border: '1px solid var(--warning, #f59e0b)' }}>
                          <Clock size={10} /> Timer Paused
                        </span>
                      ) : isCheckedIn ? (
                        <span className="hr-wfh-timer-badge" style={{ background: 'var(--success-soft, rgba(16,185,129,0.12))', color: 'var(--success, #10b981)', border: '1px solid var(--success, #10b981)' }}>
                          <Play size={10} /> Timer Running
                        </span>
                      ) : (
                        <span className="hr-wfh-timer-badge" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                          <Clock size={10} /> Not Checked In
                        </span>
                      )}
                      {item.check_in_time && (
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>In: {item.check_in_time}</span>
                      )}
                      {isCheckedOut && item.check_out_time && (
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Out: {item.check_out_time}</span>
                      )}
                    </div>
                    {isCheckedIn && !isCheckedOut && item.timer_paused && item.pause_reason && (
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {item.pause_reason}
                      </div>
                    )}
                    {/* Sleep Mode Pending Approval Alert */}
                    {item.sleep_request && item.sleep_request.status === 'pending' && (
                      <div style={{ background: 'var(--warning-soft, rgba(245,158,11,0.12))', border: '1px solid var(--warning, #f59e0b)', borderRadius: 8, padding: '8px 12px', fontSize: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--warning, #f59e0b)', marginBottom: 4 }}>
                          <Moon size={14} /> Sleep Mode Requested
                        </div>
                        <div style={{ color: 'var(--text-primary)', marginBottom: 8, fontStyle: 'italic' }}>
                          "{item.sleep_request.reason}"
                        </div>
                        {isHr && (
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-success"
                              disabled={decideSleepLoading}
                              onClick={() => handleDecideSleepMode(item.employee_id, item.employee_name, 'approved')}
                              style={{ padding: '3px 8px', fontSize: 11 }}
                            >
                              <CheckCircle size={12} /> Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={decideSleepLoading}
                              onClick={() => handleDecideSleepMode(item.employee_id, item.employee_name, 'rejected')}
                              style={{ padding: '3px 8px', fontSize: 11 }}
                            >
                              <XCircle size={12} /> Reject
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <div style={{ background: item.latest_status === 'away' ? 'rgba(255,255,255,0.4)' : 'var(--bg-input)', padding: '10px 12px', borderRadius: 8, fontSize: 13, flex: 1 }}>
                      <div style={{ fontWeight: 600, color: item.latest_status === 'away' ? 'var(--danger)' : 'var(--text-muted)', fontSize: 10, textTransform: 'uppercase', marginBottom: 4, letterSpacing: '0.05em' }}>{item.latest_status === 'away' ? 'Warning' : 'Working On'}</div>
                      <div style={{ color: item.latest_status === 'away' ? 'var(--danger)' : 'var(--text-primary)', wordBreak: 'break-word', minHeight: 36, lineHeight: '1.4' }}>{item.latest_custom_status}</div>
                    </div>

                    {/* HR Action Buttons: Stop */}
                    {isHr && isCheckedIn && !isCheckedOut && canStop && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                        <button
                          className="hr-wfh-action-btn stop-btn"
                          disabled={forceStopLoading}
                          onClick={() => { setStopConfirm({ employee_id: item.employee_id || item.user_id || item.id, employee_name: item.employee_name }); setStopReason('') }}
                        >
                          <StopCircle size={12} /> Stop
                        </button>
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--text-muted)', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                      <span>Updated: {item.last_updated || 'No updates today'}</span>
                      <button className="btn btn-sm btn-secondary" onClick={() => setSelectedTimeline({ employee_name: item.employee_name, timeline: item.timeline || [] })}>Timeline Logs</button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* Force Stop Confirmation Modal */}
      {isHr && stopConfirm && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Force Stop WFH"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => !forceStopLoading && setStopConfirm(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-32px)]"
          >
            <div className="px-6 py-4 bg-rose-50/70 dark:bg-rose-950/30 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <StopCircle size={17} />
                </span>
                <h2 className="text-base font-extrabold text-rose-700 dark:text-rose-300 m-0">
                  Force Stop WFH
                </h2>
              </div>
              <button
                type="button"
                onClick={() => !forceStopLoading && setStopConfirm(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-700 dark:text-slate-200 m-0 leading-relaxed">
                Are you sure you want to force-stop <strong>{stopConfirm.employee_name}</strong>&apos;s WFH session? This will finalize worked hours and check them out immediately.
              </p>
              <div className="form-group m-0">
                <label className="form-label" htmlFor="stop-reason">Reason (optional)</label>
                <textarea
                  className="form-textarea"
                  id="stop-reason"
                  value={stopReason}
                  onChange={e => setStopReason(e.target.value)}
                  placeholder="e.g. End of working hours, policy violation..."
                  rows={3}
                />
              </div>
            </div>
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
              <button type="button" className="btn btn-secondary" onClick={() => setStopConfirm(null)} disabled={forceStopLoading}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={handleForceStop} disabled={forceStopLoading} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <StopCircle size={14} /> {forceStopLoading ? 'Stopping...' : 'Force Stop'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Detail modal (aligned with Leave Request Details) */}
      {selectedWFH && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Work From Home Details"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setSelectedWFH(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-32px)]"
          >
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200/80 dark:border-cyan-800/70 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                  <FileText size={17} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
                    Work From Home Details
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 m-0 leading-snug">
                    {selectedWFH.created_at ? `Submitted ${selectedWFH.created_at}` : 'Employee remote work application'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWFH(null)}
                aria-label="Close details"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <User size={12} /> Employee
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {selectedWFH.employee_name}
                    {selectedWFH.employee_code ? ` (${selectedWFH.employee_code})` : ''}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Branch
                  </span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {selectedWFH.branch || '—'}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Calendar size={12} /> Date Range
                  </span>
                  <span className="text-sm font-semibold font-mono text-slate-900 dark:text-white tabular-nums">
                    {selectedWFH.start_date === selectedWFH.end_date
                      ? selectedWFH.start_date
                      : `${selectedWFH.start_date} → ${selectedWFH.end_date}`}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex flex-col justify-between gap-1 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Clock size={12} /> Working Days
                  </span>
                  <div>
                    <span className="text-sm font-bold text-slate-900 dark:text-white block">
                      {formatDaysLabel(selectedWFH.working_days ?? 0)}
                    </span>
                    {Number(selectedWFH.calendar_days ?? 0) > Number(selectedWFH.working_days ?? 0) && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        {selectedWFH.calendar_days} calendar days total
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-2 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Status
                  </span>
                  <span className={`status-badge status-${selectedWFH.status}`}>{selectedWFH.status}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 p-4 space-y-2">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Reason
                </span>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words max-h-40 overflow-y-auto m-0">
                  {selectedWFH.reason}
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
              <button type="button" className="btn btn-secondary" onClick={() => setSelectedWFH(null)}>Close</button>
              {isHr && selectedWFH.status === 'pending' && (
                <>
                  <button
                    type="button"
                    className="btn btn-success"
                    disabled={decidingId === selectedWFH.id}
                    onClick={() => void updateStatus(selectedWFH.id, 'approved')}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={decidingId === selectedWFH.id}
                    onClick={() => void updateStatus(selectedWFH.id, 'rejected')}
                  >
                    Reject
                  </button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Timeline Modal */}
      {selectedTimeline && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Employee WFH Timeline"
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setSelectedTimeline(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-32px)]"
          >
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight m-0">
                {selectedTimeline.employee_name}&apos;s Timeline
              </h2>
              <button
                type="button"
                onClick={() => setSelectedTimeline(null)}
                aria-label="Close timeline"
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto">
              <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {selectedTimeline.timeline.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: 13, fontStyle: 'italic', textAlign: 'center', padding: 20 }}>
                    No updates submitted today.
                  </div>
                ) : (
                  selectedTimeline.timeline.map((log, index) => (
                    <div key={log.id} style={{ display: 'flex', gap: 12, position: 'relative', paddingLeft: 20 }}>
                      {index < selectedTimeline.timeline.length - 1 && (
                        <div style={{ position: 'absolute', left: 7, top: 12, bottom: -18, width: 2, background: 'var(--border)' }} />
                      )}
                      <div style={{
                        position: 'absolute', left: 3, top: 5, width: 10, height: 10, borderRadius: '50%',
                        background: log.status === 'active' ? 'var(--success)' : (log.status === 'meeting' ? 'var(--warning)' : 'var(--text-muted)')
                      }} />
                      <div style={{ flex: 1, background: 'var(--bg-input)', padding: '8px 12px', borderRadius: 8, fontSize: 13 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                          <span className={`status-badge status-${log.status}`} style={{ textTransform: 'capitalize', fontSize: 10, padding: '1px 5px' }}>{log.status}</span>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>{log.created_at}</span>
                        </div>
                        <div style={{ color: 'var(--text-primary)', wordBreak: 'break-word' }}>{log.custom_status}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end shrink-0">
              <button type="button" className="btn btn-secondary" onClick={() => setSelectedTimeline(null)}>Close</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
