import { SettingsNav } from './settings-nav'

interface SettingsPageHeaderProps {
  description?: string
  title: string
}

/**
 * Page title, description, then the settings tabs. The title always sits above the tabs;
 * `SettingsNav` renders nothing on routes outside the settings tab groups.
 */
export function SettingsPageHeader({ description, title }: SettingsPageHeaderProps) {
  return (
    <div
      className='space-y-4'
      data-pw='settings-page-header'
    >
      {/* Room for the floating aside toggle, which hangs over the column's top right. */}
      <div className='pr-12'>
        <h1
          className='text-2xl font-bold text-foreground'
          data-pw='settings-page-header-title'
        >
          {title}
        </h1>
        {description ? (
          <p
            className='mt-1 text-sm text-muted-foreground'
            data-pw='settings-page-header-description'
          >
            {description}
          </p>
        ) : null}
      </div>
      <SettingsNav />
    </div>
  )
}
