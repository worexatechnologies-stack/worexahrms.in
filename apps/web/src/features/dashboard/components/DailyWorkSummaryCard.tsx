'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check, ClipboardList, Edit3, ListTodo, Plus, Trash2, AlignLeft,
} from 'lucide-react';

interface TaskItem {
  id: string;
  category: string;
  text: string;
}

interface DailyWorkSummaryCardProps {
  initialValue?: string;
  isCheckedIn: boolean;
  saving?: boolean;
  onSave: (formattedSummary: string) => Promise<void>;
  className?: string;
}

const CATEGORIES = [
  { label: 'Task', badge: 'bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300/60 dark:border-slate-700' },
  { label: 'Feature', badge: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 border-blue-200/70 dark:border-blue-500/25' },
  { label: 'Bug Fix', badge: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 border-rose-200/70 dark:border-rose-500/25' },
  { label: 'Meeting', badge: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300 border-violet-200/70 dark:border-violet-500/25' },
  { label: 'Review', badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-500/25' },
  { label: 'Support', badge: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 border-sky-200/70 dark:border-sky-500/25' },
];

const CATEGORY_MAP = new Map(CATEGORIES.map((c) => [c.label.toLowerCase(), c]));

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseDailySummary(raw: string): TaskItem[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cleaned = line.replace(/^(?:[-•*]|\d+[.)])\s+/, '').trim();
      const catMatch = cleaned.match(/^\[([^\]]+)\]\s*(.+)$/);
      if (catMatch) {
        const matchedCat = CATEGORY_MAP.get(catMatch[1].trim().toLowerCase());
        return {
          id: makeId(),
          category: matchedCat ? matchedCat.label : 'Task',
          text: catMatch[2].trim(),
        };
      }
      return {
        id: makeId(),
        category: 'Task',
        text: cleaned,
      };
    })
    .filter((item) => item.text.length > 0);
}

function serializeDailySummary(items: TaskItem[]): string {
  return items
    .map((item) => {
      const clean = item.text.trim();
      if (!clean) return '';
      return item.category && item.category !== 'Task'
        ? `- [${item.category}] ${clean}`
        : `- ${clean}`;
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * Structured daily work summary editor allowing employees to feed tasks line-by-line
 * with optional categories or switch cleanly to freeform text while saving readable
 * plain text to `daily_task_update`.
 */
export default function DailyWorkSummaryCard({
  initialValue = '',
  isCheckedIn,
  saving = false,
  onSave,
  className = '',
}: DailyWorkSummaryCardProps) {
  const [mode, setMode] = useState<'list' | 'text'>('list');
  const [tasks, setTasks] = useState<TaskItem[]>(() => parseDailySummary(initialValue));
  const [rawText, setRawText] = useState<string>(initialValue || '');
  const [draftText, setDraftText] = useState('');
  const [draftCategory, setDraftCategory] = useState('Task');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [hasInteracted, setHasInteracted] = useState(false);

  // Sync incoming saved data until the employee begins editing locally
  useEffect(() => {
    if (!hasInteracted && initialValue) {
      setTasks(parseDailySummary(initialValue));
      setRawText(initialValue);
    }
  }, [initialValue, hasInteracted]);

  const serializedList = useMemo(() => serializeDailySummary(tasks), [tasks]);
  const currentPayload = mode === 'list' ? serializedList : rawText.trim();
  const normalizedSaved = (initialValue || '').trim();
  const isDirty = currentPayload !== normalizedSaved || Boolean(draftText.trim());
  const charCount = mode === 'list'
    ? (draftText.trim() ? serializeDailySummary([...tasks, { id: 'draft', category: draftCategory, text: draftText.trim() }]).length : serializedList.length)
    : rawText.length;

  const switchMode = (nextMode: 'list' | 'text') => {
    if (nextMode === mode) return;
    if (nextMode === 'text') {
      const base = draftText.trim()
        ? [...tasks, { id: makeId(), category: draftCategory, text: draftText.trim() }]
        : tasks;
      setTasks(base);
      setRawText(serializeDailySummary(base));
      setDraftText('');
    } else {
      setTasks(parseDailySummary(rawText));
    }
    setMode(nextMode);
  };

  const addTask = () => {
    const clean = draftText.trim();
    if (!clean || !isCheckedIn || saving) return;
    setHasInteracted(true);
    setTasks((prev) => [...prev, { id: makeId(), category: draftCategory, text: clean }]);
    setDraftText('');
  };

  const removeTask = (id: string) => {
    setHasInteracted(true);
    setTasks((prev) => prev.filter((item) => item.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setEditingValue('');
    }
  };

  const startEdit = (item: TaskItem) => {
    setEditingId(item.id);
    setEditingValue(item.text);
  };

  const commitEdit = () => {
    if (!editingId) return;
    const clean = editingValue.trim();
    setHasInteracted(true);
    if (!clean) {
      setTasks((prev) => prev.filter((item) => item.id !== editingId));
    } else {
      setTasks((prev) =>
        prev.map((item) => (item.id === editingId ? { ...item, text: clean } : item))
      );
    }
    setEditingId(null);
    setEditingValue('');
  };

  const handleSave = async () => {
    if (!isCheckedIn || saving) return;

    let payloadToSave = currentPayload;
    if (mode === 'list' && draftText.trim()) {
      const nextTasks = [...tasks, { id: makeId(), category: draftCategory, text: draftText.trim() }];
      setTasks(nextTasks);
      setDraftText('');
      payloadToSave = serializeDailySummary(nextTasks);
      setRawText(payloadToSave);
    }

    if (!payloadToSave.trim()) return;
    setHasInteracted(true);
    await onSave(payloadToSave.trim());
  };

  const canSave = isCheckedIn && !saving && Boolean(
    mode === 'list' ? (serializedList.trim() || draftText.trim()) : rawText.trim()
  );

  return (
    <section
      className={`${className} h-full bg-white dark:bg-[#0e1422] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col gap-4 self-card-surface`}
    >
      {/* Card Header */}
      <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 pb-3.5 border-b border-slate-200/80 dark:border-slate-800">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight m-0 leading-snug">
            Daily Work Summary
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-0.5 mb-0 leading-snug">
            Feed today&apos;s completed tasks, deliverables &amp; notes
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Structured vs Plain Text Switcher */}
          <div className="inline-flex items-center h-8 bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => switchMode('list')}
              className={`inline-flex items-center gap-1.5 px-2.5 h-full rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                mode === 'list'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <ListTodo size={12} />
              <span>Tasks</span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('text')}
              className={`inline-flex items-center gap-1.5 px-2.5 h-full rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                mode === 'text'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <AlignLeft size={12} />
              <span>Notes</span>
            </button>
          </div>

          <span className="inline-flex items-center h-8 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 px-3 rounded-full whitespace-nowrap">
            {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
          </span>
        </div>
      </div>

      {mode === 'list' ? (
        <>
          {/* Task Entry Composer */}
          <div className="grid grid-cols-1 sm:grid-cols-[132px_minmax(0,1fr)_auto] gap-2.5 items-center">
            <select
              value={draftCategory}
              onChange={(e) => setDraftCategory(e.target.value)}
              disabled={!isCheckedIn || saving}
              aria-label="Task category"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-slate-200 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {CATEGORIES.map((c) => (
                <option key={c.label} value={c.label}>
                  {c.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={draftText}
              onChange={(e) => {
                setHasInteracted(true);
                setDraftText(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTask();
                }
              }}
              placeholder={
                isCheckedIn
                  ? 'Add a task or milestone and press Enter...'
                  : 'Clock in first to log today’s tasks...'
              }
              maxLength={300}
              disabled={!isCheckedIn || saving}
              className="w-full min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-900 dark:text-slate-100 text-xs sm:text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            />

            <button
              type="button"
              onClick={addTask}
              disabled={!isCheckedIn || !draftText.trim() || saving}
              className="h-[42px] inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-xs px-4 rounded-xl transition-all cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus size={14} />
              <span>Add Task</span>
            </button>
          </div>

          {/* Task List / Empty State */}
          {tasks.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-7 px-5 rounded-xl bg-slate-50/80 dark:bg-slate-900/45 border border-dashed border-slate-200 dark:border-slate-800 min-h-[140px]">
              <div className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-slate-400 mb-2.5 shadow-2xs">
                <ClipboardList size={17} />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 m-0">
                No work tasks logged yet
              </p>
              <p className="text-[11px] sm:text-xs text-slate-400 dark:text-slate-500 mt-1 mb-0 max-w-[300px] leading-relaxed">
                Pick a category, enter a completed task above, and click Save Work Update.
              </p>
            </div>
          ) : (
            <div className="flex-1 space-y-2 overflow-y-auto max-h-[220px] pr-1">
              {tasks.map((item, idx) => {
                const catStyle =
                  CATEGORY_MAP.get(item.category.toLowerCase())?.badge ||
                  CATEGORIES[0].badge;
                const isEditing = editingId === item.id;

                return (
                  <div
                    key={item.id}
                    className="bg-slate-50/80 dark:bg-slate-900/55 border border-slate-200/90 dark:border-slate-800 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 group self-item-row"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="text-[11px] font-mono font-bold text-slate-400 dark:text-slate-500 w-6 text-center shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>

                      <span className={`inline-flex items-center justify-center min-w-[68px] text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border shrink-0 whitespace-nowrap ${catStyle}`}>
                        {item.category}
                      </span>

                      {isEditing ? (
                        <input
                          type="text"
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitEdit();
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                              setEditingValue('');
                            }
                          }}
                          autoFocus
                          maxLength={300}
                          className="dw-inline-edit flex-1 min-w-0 border border-blue-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none"
                        />
                      ) : (
                        <span
                          onClick={() => isCheckedIn && !saving && startEdit(item)}
                          title={isCheckedIn ? 'Click to edit task' : undefined}
                          className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 font-medium truncate cursor-text flex-1 min-w-0 leading-snug"
                        >
                          {item.text}
                        </span>
                      )}
                    </div>

                    {isCheckedIn && !saving && (
                      <div className="flex items-center gap-1 shrink-0">
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            title="Edit task"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Edit3 size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeTask(item.id)}
                          title="Remove task"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <textarea
          value={rawText}
          onChange={(event) => {
            setHasInteracted(true);
            setRawText(event.target.value);
          }}
          placeholder="What key tasks or milestones did you complete today?..."
          maxLength={2000}
          disabled={!isCheckedIn || saving}
          rows={5}
          className="flex-1 w-full min-h-[140px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-900 dark:text-slate-100 p-3.5 text-xs sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-y disabled:opacity-50 disabled:cursor-not-allowed self-textarea"
        />
      )}

      {/* Footer Meta & Save Action */}
      <div className="pt-3.5 mt-auto border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-400 dark:text-slate-500">
          <span className="font-mono tabular-nums">{charCount} / 2000 chars</span>
          <span className="text-slate-300 dark:text-slate-700">·</span>
          {!isCheckedIn ? (
            <span>Check-in required</span>
          ) : isDirty ? (
            <span className="text-amber-600 dark:text-amber-400 font-semibold">Unsaved changes</span>
          ) : normalizedSaved ? (
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Saved · Editable until 9:30 PM</span>
          ) : (
            <span>Editable until 9:30 PM</span>
          )}
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={!canSave || charCount > 2000}
          className="h-9 inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-xs sm:text-[13px] px-4 rounded-xl shadow-xs transition-all cursor-pointer shrink-0 ml-auto whitespace-nowrap"
        >
          <Check size={14} />
          <span>{saving ? 'Saving update...' : 'Save Work Update'}</span>
        </button>
      </div>
    </section>
  );
}
