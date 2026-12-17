'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { resolveAvatarUrl } from '@/lib/api/client';
import { cleanNotificationMessage } from '@/features/notifications/utils/cleanNotificationMessage';

export interface NotificationItem {
  id: string;
  title?: string;
  message?: string;
  type?: string;
  event_id?: string;
  event_type?: string;
  source_employee_id?: string;
  source_employee_name?: string;
  source_employee_avatar?: string | null;
  is_read?: boolean;
  is_cleared?: boolean;
  created_at?: string;
}

type NotificationTabKey = 'all' | 'unread' | 'requests' | 'updates';

interface NotificationCenterProps {
  panelRef: React.RefObject<HTMLDivElement | null>;
  notifications: NotificationItem[];
  unreadCount: number;
  isHr: boolean;
  onMarkRead: (notif: NotificationItem) => void;
  onMarkAllRead: () => void;
  onDismissOne: (e: React.MouseEvent, id: string) => void;
  onClearAll: () => void;
  onApproveLateCheckin: (e: React.MouseEvent, notif: NotificationItem) => void;
  onRejectLateCheckin: (e: React.MouseEvent, notif: NotificationItem) => void;
  onClose: () => void;
}

export { cleanNotificationMessage };

export function extractNotificationDecision(message?: string): string {
  return message?.match(/;decision=([^;]+)/)?.[1] || '';
}

function parseNotifTimestampMs(value?: string): number | null {
  if (!value) return null;
  const raw = String(value).trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}+05:30`
    : raw.replace(' ', 'T');
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

function formatExactNotifTime(value?: string): string {
  const ms = parseNotifTimestampMs(value);
  if (ms === null) return value ? String(value) : '';
  const d = new Date(ms);
  const diffDays = Math.floor((Date.now() - ms) / 86400000);
  const timePart = d
    .toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .replace(/\s+/g, '')
    .toLowerCase();

  if (diffDays >= 6) {
    const datePart = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
    });
    return `${datePart}, ${timePart}`;
  }

  const weekday = d.toLocaleDateString('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
  });
  return `${weekday} ${timePart}`;
}

function formatRelativeNotifTime(value?: string): string {
  const ms = parseNotifTimestampMs(value);
  if (ms === null) return '';
  const secs = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (secs < 60) return 'Just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} ${mins === 1 ? 'min' : 'mins'} ago`;
  const hours = Math.floor(secs / 3600);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(secs / 86400);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function isRequestNotification(n: NotificationItem): boolean {
  const haystack = `${n.event_type || ''} ${n.title || ''}`.toLowerCase();
  return (
    haystack.includes('leave') ||
    haystack.includes('wfh') ||
    haystack.includes('approval') ||
    haystack.includes('request') ||
    haystack.includes('break') ||
    haystack.includes('undo') ||
    haystack.includes('presence_timer') ||
    haystack.includes('auto-paused')
  );
}

function getInitials(name?: string): string {
  if (!name) return '';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function MiniTypeGlyph({ type, isRequest }: { type?: string; isRequest: boolean }) {
  if (type === 'success') return <Check size={9} strokeWidth={3} />;
  if (type === 'error') return <X size={9} strokeWidth={3} />;
  if (type === 'warning') return <AlertTriangle size={9} strokeWidth={2.6} />;
  if (isRequest) return <CalendarClock size={9} strokeWidth={2.5} />;
  return <Bell size={9} strokeWidth={2.5} />;
}

function MainTypeIcon({ type }: { type?: string }) {
  if (type === 'success') return <CheckCircle2 size={18} strokeWidth={2} />;
  if (type === 'error') return <XCircle size={18} strokeWidth={2} />;
  if (type === 'warning') return <AlertTriangle size={18} strokeWidth={2} />;
  return <Info size={18} strokeWidth={2} />;
}

function NotificationAvatar({ notif }: { notif: NotificationItem }) {
  const [imgFailed, setImgFailed] = useState(false);
  const avatarUrl = notif.source_employee_avatar
    ? resolveAvatarUrl(notif.source_employee_avatar)
    : '';
  const initials = getInitials(notif.source_employee_name);
  const tone = notif.type || 'info';
  const isReq = isRequestNotification(notif);

  return (
    <div className="notif-avatar-wrap">
      {avatarUrl && !imgFailed ? (
        <img
          src={avatarUrl}
          alt={notif.source_employee_name || 'Employee'}
          className="notif-avatar-img"
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
        />
      ) : initials ? (
        <span className={`notif-avatar-initials notif-tone-${tone}`}>{initials}</span>
      ) : (
        <span className={`notif-avatar-fallback notif-tone-${tone}`}>
          <MainTypeIcon type={tone} />
        </span>
      )}
      <span className={`notif-avatar-badge notif-badge-tone-${tone}`} aria-hidden="true">
        <MiniTypeGlyph type={tone} isRequest={isReq} />
      </span>
    </div>
  );
}

export default function NotificationCenter({
  panelRef,
  notifications,
  unreadCount,
  isHr,
  onMarkRead,
  onMarkAllRead,
  onDismissOne,
  onClearAll,
  onApproveLateCheckin,
  onRejectLateCheckin,
  onClose,
}: NotificationCenterProps) {
  const [activeTab, setActiveTab] = useState<NotificationTabKey>('all');

  const counts = useMemo(() => {
    let unread = 0;
    let requests = 0;
    let updates = 0;
    for (const n of notifications) {
      if (!n.is_read) unread += 1;
      if (isRequestNotification(n)) requests += 1;
      else updates += 1;
    }
    return {
      all: notifications.length,
      unread: Math.max(unread, activeTab === 'unread' ? unread : unreadCount || unread),
      requests,
      updates,
      listUnread: unread,
    };
  }, [notifications, unreadCount, activeTab]);

  const filteredNotifications = useMemo(() => {
    if (activeTab === 'unread') return notifications.filter((n) => !n.is_read);
    if (activeTab === 'requests') return notifications.filter((n) => isRequestNotification(n));
    if (activeTab === 'updates') return notifications.filter((n) => !isRequestNotification(n));
    return notifications;
  }, [notifications, activeTab]);

  const tabs: Array<{ key: NotificationTabKey; label: string; count: number }> = [
    { key: 'all', label: 'View all', count: counts.all },
    { key: 'unread', label: 'Unread', count: counts.listUnread },
    { key: 'requests', label: 'Requests', count: counts.requests },
    { key: 'updates', label: 'Updates', count: counts.updates },
  ];

  const hasAnyUnread = counts.listUnread > 0 || unreadCount > 0;

  return (
    <section
      className="notif-dropdown"
      ref={panelRef}
      role="dialog"
      aria-label="Your notifications"
    >
      <div className="notif-dropdown-top">
        <div className="notif-dropdown-header">
          <h2 className="notif-header-title">Your notifications</h2>
          <div className="notif-header-actions">
            <button
              type="button"
              className="notif-mark-all-btn"
              onClick={onMarkAllRead}
              disabled={!hasAnyUnread}
              title={hasAnyUnread ? 'Mark all notifications as read' : 'All notifications read'}
            >
              <CheckCheck size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>Mark all as read</span>
            </button>
            <button
              type="button"
              className="notif-close-icon-btn"
              onClick={onClose}
              title="Close notifications"
              aria-label="Close notifications"
            >
              <X size={16} strokeWidth={2.1} />
            </button>
          </div>
        </div>

        <div className="notif-tabs-wrap">
          <div className="notif-tabs-track" role="tablist" aria-label="Filter notifications">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`notif-tab ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.key)}
                >
                  <span className="notif-tab-label">{tab.label}</span>
                  <span className="notif-tab-count">{tab.count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="notif-dropdown-content">
        {filteredNotifications.length === 0 ? (
          <div className="notif-empty">
            <div className="notif-empty-icon-wrap">
              <Bell size={22} />
            </div>
            <div className="notif-empty-title">
              {activeTab === 'all' ? 'No notifications yet' : `No ${activeTab} notifications`}
            </div>
            <div className="notif-empty-desc">
              {activeTab === 'all'
                ? "You're all caught up with your workspace updates."
                : 'Try switching tabs or check back later for new updates.'}
            </div>
          </div>
        ) : (
          filteredNotifications.map((n) => {
            const cleanMsg = cleanNotificationMessage(n.message);
            const decision = extractNotificationDecision(n.message);
            const isDecided = decision === 'approved' || decision === 'rejected';
            const unread = !n.is_read;
            const exactTime = formatExactNotifTime(n.created_at);
            const relativeTime = formatRelativeNotifTime(n.created_at);
            const isLateCheckinApproval = isHr && n.title === 'Late Check-In Approval';
            const actorName = n.source_employee_name?.trim() || '';
            const titleText = n.title?.trim() || 'Notification';
            const showActorPrefix =
              Boolean(actorName) &&
              !titleText.toLowerCase().includes(actorName.toLowerCase());

            return (
              <div
                key={n.id}
                className={`notif-item ${unread ? 'unread' : ''}`}
                onClick={() => onMarkRead(n)}
              >
                <NotificationAvatar notif={n} />

                <div className="notif-item-body">
                  <div className="notif-item-top">
                    <div className="notif-headline">
                      {showActorPrefix ? (
                        <>
                          <strong className="notif-actor">{actorName}</strong>{' '}
                          <span className="notif-headline-sep">·</span>{' '}
                          <strong className="notif-subject">{titleText}</strong>
                        </>
                      ) : (
                        <strong className="notif-subject">{titleText}</strong>
                      )}
                    </div>
                    <div className="notif-item-top-right">
                      {unread && (
                        <span
                          className="notif-unread-dot-inline"
                          title="Unread"
                          aria-label="Unread notification"
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => onDismissOne(e, n.id)}
                        className="notif-dismiss-inline"
                        title="Dismiss notification"
                        aria-label="Dismiss notification"
                      >
                        <X size={13} strokeWidth={2.2} />
                      </button>
                    </div>
                  </div>

                  {(exactTime || relativeTime) && (
                    <div className="notif-meta-row">
                      <span className="notif-exact-time">{exactTime}</span>
                      {relativeTime && (
                        <span className="notif-relative-time">{relativeTime}</span>
                      )}
                    </div>
                  )}

                  {cleanMsg && <div className="notif-message-box">{cleanMsg}</div>}

                  {isLateCheckinApproval && (
                    <div className="notif-action-row">
                      {Number((n as any).request_number) > 0 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60">
                          Request {(n as any).request_number}/{(n as any).monthly_limit || 3}
                        </span>
                      )}
                      {isDecided ? (
                        <span
                          className={`notif-decision-pill ${
                            decision === 'approved' ? 'is-approved' : 'is-rejected'
                          }`}
                        >
                          {decision === 'approved' ? 'Approved' : 'Rejected'}
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="notif-btn-decline"
                            onClick={(e) => onRejectLateCheckin(e, n)}
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            className="notif-btn-accept"
                            onClick={(e) => onApproveLateCheckin(e, n)}
                          >
                            Approve
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {notifications.length > 0 && (
        <div className="notif-dropdown-footer">
          <span className="notif-footer-meta">
            Showing {filteredNotifications.length} of {notifications.length}
          </span>
          <button
            type="button"
            className="notif-clear-all-btn"
            onClick={onClearAll}
          >
            Clear all
          </button>
        </div>
      )}
    </section>
  );
}
