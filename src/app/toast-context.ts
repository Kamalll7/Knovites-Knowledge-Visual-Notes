import { createContext, useContext } from 'react'
import type { ToastVariant } from '@/ui/components/toast'

export interface ToastInput {
  title: string
  description?: string
  variant?: ToastVariant
  durationMs?: number
  /** Shows how much time is left, for actions that expire (`docs/spec-ui-nfr.md` §8.3). */
  countdown?: boolean
  action?: {
    label: string
    altText: string
    onClick: () => void
  }
}

export interface ToastContextValue {
  notify: (toast: ToastInput) => string
  dismiss: (id: string) => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    throw new Error('useToast must be used within a ToastHost')
  }
  return ctx
}
