import React from 'react';
import { Modal } from './Modal';
import { cn } from '../../utils/format';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onCancel} title={title} size="sm">
      <p className="text-sm text-on-surface-variant">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-outline-variant bg-surface px-3.5 py-1.5 text-sm font-medium text-on-surface hover:bg-surface-low"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={cn(
            'rounded px-3.5 py-1.5 text-sm font-medium text-white',
            danger ? 'bg-error hover:bg-error/90' : 'bg-primary hover:bg-primary-container'
          )}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function StatusBadge({
  label,
  variant = 'neutral',
}: {
  label: string;
  variant?: 'success' | 'danger' | 'warning' | 'neutral';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        variant === 'success' && 'bg-secondary-container text-on-secondary-container',
        variant === 'danger' && 'bg-error-container text-on-error-container',
        variant === 'warning' && 'bg-warning-container text-warning',
        variant === 'neutral' && 'bg-surface-low text-on-surface-variant'
      )}
    >
      {label}
    </span>
  );
}
