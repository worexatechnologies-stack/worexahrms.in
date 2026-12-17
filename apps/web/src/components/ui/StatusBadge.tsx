'use client';

import React from 'react';

interface StatusBadgeProps {
  status?: string;
  children?: React.ReactNode;
  className?: string;
}

export default function StatusBadge({ status, children, className = '' }: StatusBadgeProps) {
  const normalized = String(status || 'info')
    .toLowerCase()
    .replace(/\s+/g, '_');
  return (
    <span className={`status-badge status-${normalized} ${className}`.trim()}>
      {children || String(status || 'info').replace(/_/g, ' ')}
    </span>
  );
}
