'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { PublicSettings } from '@/lib/settings'

const SettingsContext = createContext<PublicSettings | null>(null)

/** Public store settings (contact, announcement, availability...) for client components. */
export function SettingsProvider({ settings, children }: { settings: PublicSettings; children: ReactNode }) {
  return <SettingsContext.Provider value={settings}>{children}</SettingsContext.Provider>
}

export function useSettings(): PublicSettings {
  const value = useContext(SettingsContext)
  if (!value) throw new Error('useSettings must be used inside <SettingsProvider>')
  return value
}
