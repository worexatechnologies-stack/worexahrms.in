'use client';

import React from 'react'
import { DEFAULT_REQUIRED_WORK_SECONDS } from '@hrms/shared'
import {
  Clock3, Hourglass, Zap, Coffee, CalendarDays, Calendar,
  ChevronRight, Play, ArrowRight, CheckCircle2, Lock
} from 'lucide-react'

function formatTimer(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainingSeconds = total % 60
  return [hours, minutes, remainingSeconds].map(v => String(v).padStart(2, '0')).join(':')
}

/**
 * AttendanceShiftHub
 * 
 * Unified Attendance & Shift Performance Command Center.
 * Combines clock-in/out controls, live productive work timer, 
 * radial activity rings, 7-day attendance trends, and key shift metrics
 * into a single, cohesive White & Blue enterprise experience.
 */
export default function AttendanceShiftHub({
  today = {},
  fmtTime = ((t: any) => t) as any,
  isWfh = false,
  isViyana = false,
  workingHours = '00:00:00',
  liveNetSecs = 0,
  shiftProgressPercent = 0,
  shiftTargetSecs = DEFAULT_REQUIRED_WORK_SECONDS, // 8 hours
  estCheckoutTime = null,
  activeBreak = false,
  manualBreakSecs = 0,
  pendingLeaves = 0,
  upcomingHolidays = [],
  prepareCheckin = (() => {}) as any,
  checkingIn = false,
  setShowCheckoutModal = (() => {}) as any,
  checkingOut = false,
  setShowBreakModal = (() => {}) as any,
  setBreakMinutes = (() => {}) as any,
  setBreakReason = (() => {}) as any,
  requestingBreak = false,
  onEndBreak = (() => {}) as any,
  endingBreak = false,
  activeBreakSession = null as any,
  attendanceSettings = null as any,
  pendingEarlyCheckout = null as any,
  onOpenEarlyCheckoutModal = (() => {}) as any,
  lateQuota = null as { limit: number; used: number; remaining: number; requested_today?: boolean; has_pending_today?: boolean } | null,
  navigate = (() => {}) as any,
}: any) {
  const isCheckedIn = Boolean(today?.check_in)
  const isCheckedOut = Boolean(today?.check_out)
  const isActiveShift = isCheckedIn && !isCheckedOut
  const checkoutUnlocked = isViyana || liveNetSecs >= shiftTargetSecs
  const timerPaused = activeBreak

  const shiftProgressRatio = isCheckedIn ? Math.min(1, Math.max(0.02, liveNetSecs / shiftTargetSecs)) : 0
  const remainingSecs = Math.max(0, shiftTargetSecs - liveNetSecs)
  const remainingFormatted = formatTimer(remainingSecs)

  const totalTrackedSecs = liveNetSecs + (manualBreakSecs || 0)
  const focusRatio = totalTrackedSecs > 0 ? Math.min(1, Math.max(0.1, liveNetSecs / totalTrackedSecs)) : 1
  const focusPercent = Math.round(focusRatio * 100)

  // SVG Geometry for Radial Activity Ring Gauge
  // Outer Ring: Shift Hours Worked (Royal Blue #2563eb)
  const r1 = 96
  const c1 = 2 * Math.PI * r1 // ~603.185
  const offset1 = c1 * (1 - shiftProgressRatio)

  // Inner Ring: Active Focus Ratio (Sky Blue #0ea5e9)
  const r2 = 78
  const c2 = 2 * Math.PI * r2 // ~490.088
  const offset2 = c2 * (1 - (timerPaused ? 0.35 : focusRatio))

  const upcomingHolidaysCount = Array.isArray(upcomingHolidays) ? upcomingHolidays.length : 0

  return (
    <section className="w-full bg-white dark:bg-[#0e1422] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs relative overflow-hidden transition-all self-card-surface">
      
      {/* ─── TWO-PANEL BALANCED BODY ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 relative z-10 items-stretch">
        
        {/* LEFT PANEL: Live Shift Timer, Progress, Controls & 3 Metric Tiles (7 cols) */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-4">
          
          {/* Main Work Timer Hero Card */}
          <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 rounded-xl p-5 sm:p-6 relative overflow-hidden transition-all duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                {isActiveShift && (
                  <span className={`w-2 h-2 rounded-full ${activeBreak ? 'bg-amber-500' : 'bg-blue-600'} ${!timerPaused ? 'animate-pulse' : ''} flex-shrink-0`} title={activeBreak ? 'Break Session Active' : 'Active Working Session'} />
                )}
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {activeBreak ? 'Productive Work Time (On Break)' : 'Productive Work Time'}
                </span>
              </div>

              {isActiveShift && (
                <div className="flex items-center gap-2">
                  {activeBreak && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 font-bold text-xs border border-amber-500/20 uppercase tracking-wider">
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-500"></span>
                      </span>
                      ON BREAK
                    </span>
                  )}
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 font-mono text-xs font-semibold border border-blue-200/60 dark:border-blue-900/50">
                    <span>{shiftProgressPercent}%</span>
                    <span className="text-slate-400 dark:text-slate-500 font-normal">of 8h shift</span>
                  </div>
                </div>
              )}
            </div>

            {/* Big Live Digital Clock */}
            <div className="my-1 flex items-baseline gap-3 flex-wrap">
              <div className={`text-4xl sm:text-5xl font-mono font-bold tracking-tight tabular-nums transition-colors duration-200 ${
                activeBreak
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
              }`}>
                {workingHours}
              </div>
              {activeBreak && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20 border tracking-wider uppercase font-mono">
                  ON BREAK
                </span>
              )}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {activeBreak
                ? 'Break session active. Your work timer will automatically resume when your break ends.'
                : isActiveShift
                  ? `${remainingFormatted} remaining until your 8-hour standard shift target.`
                  : isCheckedOut
                    ? 'Your attendance has been finalized for today. Thank you for your work!'
                    : 'Clock in to activate your productive workday timer and biometric log.'}
            </p>

            {/* Linear Progress Bar */}
            {isActiveShift && (
              <div className="w-full bg-slate-200/80 dark:bg-slate-800 h-2 rounded-full overflow-hidden mt-4 relative">
                <div 
                  className={`h-full rounded-full transition-all duration-500 ease-out ${
                    activeBreak
                      ? 'bg-amber-500'
                      : 'bg-blue-600'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(2, shiftProgressPercent))}%` }}
                />
              </div>
            )}
          </div>

          {/* ACTIVE BREAK INLINE COMMAND BANNER */}
          {!isViyana && activeBreak && (
            <div className="w-full bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs transition-all">
              <div className="flex items-center gap-3 relative z-10">
                <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
                  <Coffee size={18} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {today.active_activity_type === 'lunch'
                        ? 'Lunch Break in Progress'
                        : activeBreakSession?.break_type === 'evening'
                          ? 'Tea / Evening Break in Progress'
                          : 'Break in Progress'}
                    </span>
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-500"></span>
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block mt-0.5">
                    {(() => {
                      const rawEnd =
                        activeBreakSession?.expected_end_at ||
                        (today.active_activity_type === 'lunch'
                          ? attendanceSettings?.lunch_end
                          : activeBreakSession?.break_type === 'evening'
                            ? attendanceSettings?.evening_end
                            : '');
                      const formattedEnd = rawEnd ? fmtTime(rawEnd) : '';
                      return formattedEnd && formattedEnd !== '—'
                        ? `Work timer is paused · Automatically resumes at ${formattedEnd} IST`
                        : 'Work timer is paused · Automatically resumes when the allocated break time ends';
                    })()}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onEndBreak}
                  disabled={endingBreak}
                  className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 active:scale-98 disabled:opacity-60 text-white font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs transition-all cursor-pointer shrink-0"
                  title="End your active break now and resume your work timer"
                >
                  <Play size={13} fill="currentColor" />
                  <span>{endingBreak ? 'Ending Break...' : 'End Break'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex items-center gap-3 flex-wrap">
            {!isCheckedIn && (
              <button
                type="button"
                onClick={prepareCheckin}
                disabled={checkingIn}
                className="inline-flex items-center gap-2.5 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white font-bold text-sm px-6 py-3 rounded-xl shadow-xs transition-all cursor-pointer relative"
              >
                <Play size={16} fill="currentColor" />
                <span className="tracking-wide">{checkingIn ? 'Clocking in...' : 'Clock In Now'}</span>
              </button>
            )}

            {!isCheckedIn && !isViyana && lateQuota && (
              <div
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold ${
                  Number(lateQuota.remaining ?? 0) <= 0
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300'
                    : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
                title={`Late clock-in HR approval tokens this month (${lateQuota.used}/${lateQuota.limit} used)`}
              >
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  {Array.from({ length: Number(lateQuota.limit || 3) }, (_, idx) => {
                    const active = idx < Number(lateQuota.remaining ?? 0)
                    return (
                      <span
                        key={idx}
                        className={`w-2 h-2 rounded-full ${
                          active
                            ? 'bg-emerald-500'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      />
                    )
                  })}
                </span>
                <span>
                  {lateQuota.has_pending_today
                    ? `Approval pending (${lateQuota.used}/${lateQuota.limit} used)`
                    : `${lateQuota.remaining}/${lateQuota.limit} late request tokens`}
                </span>
              </div>
            )}

            {isActiveShift && (
              checkoutUnlocked ? (
                <button
                  type="button"
                  onClick={() => setShowCheckoutModal(true)}
                  disabled={checkingOut}
                  className="inline-flex items-center gap-2 bg-rose-600 hover:bg-rose-700 active:scale-98 text-white font-bold text-sm px-6 py-2.5 rounded-xl shadow-xs transition-all cursor-pointer relative"
                >
                  <span className="tracking-wide">{checkingOut ? 'Checking out...' : 'Check Out'}</span>
                  <ArrowRight size={18} className="stroke-[2.5] transition-transform duration-200 group-hover:translate-x-1" />
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled
                    title={`Check-out window opens automatically after you complete 8 hours of work (${remainingFormatted} remaining)`}
                    className="inline-flex items-center gap-2 bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl cursor-not-allowed"
                  >
                    <Lock size={15} className="shrink-0" />
                    <span>Check Out Locked · {remainingFormatted} left</span>
                  </button>
                  {pendingEarlyCheckout ? (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold">
                      <Clock3 size={14} className="shrink-0" />
                      <span>Early Check-Out Pending HR</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenEarlyCheckoutModal}
                      className="inline-flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl transition-colors cursor-pointer"
                    >
                      <Clock3 size={14} />
                      <span>Request Early Check-Out</span>
                    </button>
                  )}
                </div>
              )
            )}

            {isCheckedOut && (
              <div className="inline-flex items-center gap-2 bg-slate-100/90 dark:bg-white/5 text-slate-700 dark:text-slate-200 font-bold text-sm px-5 py-2.5 rounded-xl border border-slate-200/90 dark:border-white/10 relative">
                <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                <span className="tracking-wide">Shift Completed</span>
              </div>
            )}

            {isActiveShift && !isViyana && !activeBreak && (
              <button
                type="button"
                onClick={() => {
                  setBreakMinutes(15)
                  setBreakReason('')
                  setShowBreakModal(true)
                }}
                disabled={requestingBreak}
                className="inline-flex items-center gap-2 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 text-blue-700 dark:text-blue-400 border border-blue-200/80 dark:border-blue-500/20 font-bold text-sm px-5 py-2.5 rounded-xl transition-all cursor-pointer"
              >
                <Coffee size={15} />
                <span>Take a Break</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/attendance')}
              className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 font-bold text-xs sm:text-sm px-3 py-2 rounded-lg transition-colors ml-auto cursor-pointer"
            >
              <span>View Full Timesheet</span>
              <ChevronRight size={15} />
            </button>
          </div>

          {/* 3 User-Friendly Metric Tiles */}
          <div className="grid grid-cols-3 gap-3 pt-2">
            
            {/* Tile 1: Worked */}
            <div className="bg-slate-50 dark:bg-slate-900/60 rounded-xl p-3 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-1">
                <Clock3 size={13} />
                <span>Worked</span>
              </div>
              <div className="text-sm sm:text-base font-mono font-bold text-slate-900 dark:text-white truncate">
                {workingHours}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                {shiftProgressPercent}% of 8h
              </span>
            </div>

            {/* Tile 2: Remaining */}
            <div className="bg-slate-50 dark:bg-slate-900/60 rounded-xl p-3 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                <Hourglass size={13} />
                <span>Time Left</span>
              </div>
              <div className="text-sm sm:text-base font-mono font-bold text-slate-900 dark:text-white truncate">
                {remainingFormatted}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                To 8 Hours
              </span>
            </div>

            {/* Tile 3: Focus */}
            <div className="bg-slate-50 dark:bg-slate-900/60 rounded-xl p-3 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-1">
                <Zap size={13} />
                <span>Focus</span>
              </div>
              <div className="text-sm sm:text-base font-mono font-bold text-slate-900 dark:text-white truncate">
                {focusPercent}%
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5 truncate">
                {manualBreakSecs > 0 ? `${Math.round(manualBreakSecs / 60)}m Break` : '100% Active'}
              </span>
            </div>

          </div>

        </div>

        {/* RIGHT PANEL: Graphical Visualizer & Quick Links (5 cols) */}
        <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-4">
          
          {/* Subheader */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Shift Ring Gauge
            </span>
            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 font-mono">
              {shiftProgressPercent}% Completed
            </span>
          </div>

          {/* VISUALIZER VIEW: RADIAL RING GAUGE */}
          <div className="flex flex-col items-center justify-center my-auto py-2">
              
              {/* Circular SVG Rings */}
              <div className="relative w-52 h-52 sm:w-56 sm:h-56 flex items-center justify-center select-none">
                <svg 
                  viewBox="0 0 240 240" 
                  className="w-full h-full transform -rotate-90 drop-shadow-xs"
                >
                  {/* Outer Track (Royal Blue background) */}
                  <circle
                    cx="120"
                    cy="120"
                    r={r1}
                    stroke="rgba(37, 99, 235, 0.12)"
                    strokeWidth="13"
                    fill="none"
                  />
                  {/* Inner Track (Sky Blue background) */}
                  <circle
                    cx="120"
                    cy="120"
                    r={r2}
                    stroke="rgba(14, 165, 233, 0.12)"
                    strokeWidth="10"
                    fill="none"
                  />

                  {/* Outer Progress Arc: Shift Target Progress */}
                  <circle
                    cx="120"
                    cy="120"
                    r={r1}
                    stroke="#2563eb"
                    strokeWidth="13"
                    fill="none"
                    strokeDasharray={c1}
                    strokeDashoffset={offset1}
                    strokeLinecap="round"
                    className="transition-all duration-700 ease-out"
                  />

                  {/* Inner Progress Arc: Active Focus Ratio */}
                  <circle
                    cx="120"
                    cy="120"
                    r={r2}
                    stroke="#0ea5e9"
                    strokeWidth="10"
                    fill="none"
                    strokeDasharray={c2}
                    strokeDashoffset={offset2}
                    strokeLinecap="round"
                    className="transition-all duration-700 ease-out"
                  />
                </svg>

                {/* Center Content of Ring: Clear Pacing Display */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-2 pointer-events-none">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Shift Pacing
                  </span>
                  <div className="text-3xl sm:text-4xl font-mono font-extrabold text-slate-900 dark:text-white tracking-tight leading-none my-1">
                    {shiftProgressPercent}%
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    of 8h Goal
                  </span>
                  {estCheckoutTime && (
                    <span className="inline-block text-[10px] text-blue-700 dark:text-blue-300 font-mono font-semibold px-2 py-0.5 bg-blue-50 dark:bg-blue-500/10 rounded-md border border-blue-100 dark:border-blue-500/20 mt-1">
                      Wrap: {estCheckoutTime}
                    </span>
                  )}
                </div>
              </div>

              {/* Color-Coded Ring Legend */}
              <div className="flex items-center justify-center gap-4 mt-3 text-xs font-semibold">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                  <span className="text-slate-600 dark:text-slate-400">Shift Goal ({shiftProgressPercent}%)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                  <span className="text-slate-600 dark:text-slate-400">Focus ({focusPercent}%)</span>
                </div>
              </div>

            </div>

          {/* Quick Context Strip: Leaves & Holidays */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200/70 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => navigate('/leaves')}
              className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 font-semibold transition-colors cursor-pointer"
            >
              <CalendarDays size={14} className="text-blue-600 dark:text-blue-400" />
              <span>{pendingLeaves} Pending Leaves</span>
              <ChevronRight size={13} className="text-slate-400" />
            </button>

            {!isViyana && (
              <button
                type="button"
                onClick={() => navigate('/holidays')}
                className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 font-semibold transition-colors cursor-pointer"
              >
                <Calendar size={14} className="text-sky-600 dark:text-sky-400" />
                <span>{upcomingHolidaysCount} Upcoming Holidays</span>
                <ChevronRight size={13} className="text-slate-400" />
              </button>
            )}
          </div>

        </div>

      </div>

    </section>
  )
}

