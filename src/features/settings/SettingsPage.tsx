import { Compass, GitBranch, Monitor, Moon, Sun } from 'lucide-react'
import { useMapOrientationPreference } from '@/app/map-preferences'
import { useTheme } from '@/app/theme-context'
import { ChoiceGroup } from '@/features/settings/ChoiceGroup'
import { ConnectionCard } from '@/features/settings/ConnectionCard'
import { ExportCard } from '@/features/settings/ExportCard'
import { LogCard } from '@/features/settings/LogCard'
import { ResetCard } from '@/features/settings/ResetCard'
import { SettingsCard } from '@/features/settings/SettingsCard'
import { StorageCard } from '@/features/settings/StorageCard'
import { en } from '@/i18n/en'

const THEMES = [
  { value: 'dark', label: en.theme.dark, icon: Moon },
  { value: 'light', label: en.theme.light, icon: Sun },
  { value: 'system', label: en.theme.system, icon: Monitor },
] as const

const LAYOUTS = [
  { value: 'radial', label: en.settings.layoutRadial, icon: Compass },
  { value: 'horizontal', label: en.settings.layoutHorizontal, icon: GitBranch },
] as const

/** Settings (`FR-SET-01`, `FR-SET-02`, `FR-SET-04`). */
export function SettingsPage() {
  const { theme, setTheme } = useTheme()
  const { orientation, setOrientation } = useMapOrientationPreference()

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {en.settings.title}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{en.settings.subtitle}</p>
      </div>

      <ConnectionCard />

      <SettingsCard
        title={en.settings.appearanceTitle}
        description={en.settings.appearanceDescription}
      >
        <ChoiceGroup label={en.theme.label} value={theme} options={THEMES} onChange={setTheme} />
        <ChoiceGroup
          label={en.settings.layoutLabel}
          value={orientation}
          options={LAYOUTS}
          onChange={setOrientation}
        />
      </SettingsCard>

      <ExportCard />
      <StorageCard />
      <LogCard />
      <ResetCard />
    </div>
  )
}
