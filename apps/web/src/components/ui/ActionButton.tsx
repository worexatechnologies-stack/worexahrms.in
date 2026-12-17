'use client';

import React from 'react';

interface ActionButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children?: React.ReactNode;
  icon?: React.ReactNode;
  variant?: string;
  size?: string;
  iconOnly?: boolean;
  className?: string;
}

export default function ActionButton({
  children,
  icon,
  variant = 'secondary',
  size = 'sm',
  iconOnly = false,
  className = '',
  ...props
}: ActionButtonProps) {
  const classes = [
    'btn',
    size === 'sm' ? 'btn-sm' : '',
    iconOnly ? 'btn-icon' : '',
    `btn-${variant}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button className={classes} type="button" {...props}>
      {icon}
      {!iconOnly && children}
    </button>
  );
}
