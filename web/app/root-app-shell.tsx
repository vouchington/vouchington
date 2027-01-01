import { TurnstileAlwaysApproveProvider } from '@/hooks/use-turnstile-always-approve'
import { ContentLimitsProvider } from '@/components/content-limits/content-limits-provider'
import type { ContentLimitsResponse } from '@/lib/content-limits'
import { StrictMode, type ReactNode } from 'react'
import { AppSidebar } from '@/components/app-sidebar'
import { SidebarSiteFooter } from '@/components/sidebar-site-footer'
import { HydrationMarker } from '@/components/hydration-marker'
import { StaleMetadataCleanup } from '@/components/stale-metadata-cleanup'
import { Navbar } from '@/components/navbar'
import { StaffMfaBanner } from '@/components/auth/staff-mfa-banner'
import { SuspensionBanner } from '@/components/moderation/notices/suspension-banner'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/lib/auth/auth-provider'
import { AsideProvider } from '@/lib/aside-provider'
import { SignedInMessagesSidebarProvider } from '@/lib/messages-sidebar-provider'
import { NavIntentProvider } from '@/lib/navigation/intents/nav-intent-provider'
import type { NavIntentOverride } from '@/lib/navigation/intents/nav-intent-context'
import { PodcastPlayerProvider } from '@/lib/podcast-player/context'
import { PodcastPlayerSpacer } from '@/lib/podcast-player/spacer'
import { BusyButtonFocus } from '@/lib/focus/busy-button-focus'
import { FeedStyleProvider } from '@/lib/preferences/feed-style-context'
import { ListStyleProvider } from '@/lib/preferences/list-style-context'
import { SettingsSync } from '@/lib/preferences/settings-sync'
import { ThemeProvider } from '@/lib/preferences/theme-context'
import { RuntimePublicConfigProvider } from '@/lib/runtime-public-config-provider'
import { ErrorMessages } from '@/lib/i18n/error-messages'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { VoteStoreProvider } from '@/lib/votes/vote-store-provider'
import { FeatureFlagsProvider } from '@/lib/feature-flags/context'
import type { RuntimePublicConfig } from '@/lib/runtime-public-config'
import type { FeatureFlags } from '@/lib/feature-flags/shared'
import type { User } from '@/types/user'
import {
  toClientAuthUser,
  toProfileMenuUser,
  toSuspensionNotice,
} from '@/lib/auth/client-auth-user'
import { EmailVerificationRecoveryProvider } from '@/lib/email-verification-recovery'
import { UiMessagesHydrator } from '@/lib/i18n/ui-messages-hydrator'
import { LocalizedRouteBoundary } from '@/lib/i18n/localized-route-boundary'
import type { EnCatalog } from '@ts-shared/ui-messages'

interface RootAppShellProps {
  alwaysApprove: boolean
  contentLimits: ContentLimitsResponse | null
  currentUser: User | null
  globalFeatureFlags: FeatureFlags
  isStandaloneLandingPage: boolean
  catalogPathname: string
  mainContent: ReactNode
  navIntentOverride: NavIntentOverride | null
  runtimePublicConfig: RuntimePublicConfig
  uiLocale: string
  uiMessages: EnCatalog
}

export function RootAppShell({
  alwaysApprove,
  contentLimits,
  currentUser,
  globalFeatureFlags,
  isStandaloneLandingPage,
  catalogPathname,
  mainContent,
  navIntentOverride,
  runtimePublicConfig,
  uiLocale,
  uiMessages,
}: RootAppShellProps) {
  const clientAuthUser = currentUser ? toClientAuthUser(currentUser) : null
  const profileMenuUser = currentUser ? toProfileMenuUser(currentUser) : null
  const suspensionNotice = currentUser ? toSuspensionNotice(currentUser) : null
  return (
    <StrictMode>
      <UiMessagesHydrator
        locale={uiLocale}
        catalog={uiMessages}
      >
        <HydrationMarker />
        <StaleMetadataCleanup />
        <BusyButtonFocus />
        <RuntimePublicConfigProvider config={runtimePublicConfig}>
          <TurnstileAlwaysApproveProvider value={alwaysApprove}>
            <ContentLimitsProvider limits={contentLimits}>
              <ThemeProvider>
                <TooltipProvider delayDuration={0}>
                  <ListStyleProvider>
                    <FeedStyleProvider>
                      <UiLocaleProvider uiLocale={uiLocale}>
                        <ErrorMessages />
                        <FeatureFlagsProvider globalFlags={globalFeatureFlags}>
                          <AuthProvider initialUser={clientAuthUser}>
                            <SettingsSync />
                            <EmailVerificationRecoveryProvider>
                              <VoteStoreProvider>
                                {isStandaloneLandingPage ? (
                                  <div className='min-h-svh bg-background'>
                                    <LocalizedRouteBoundary
                                      initialCatalog={uiMessages}
                                      initialLocale={uiLocale}
                                      catalogPathname={catalogPathname}
                                    >
                                      {mainContent}
                                    </LocalizedRouteBoundary>
                                  </div>
                                ) : (
                                  <NavIntentProvider initialOverride={navIntentOverride}>
                                    <AsideProvider>
                                      <SignedInMessagesSidebarProvider>
                                        <SidebarProvider defaultOpen>
                                          <div className='flex min-h-svh w-full'>
                                            <AppSidebar siteFooter={<SidebarSiteFooter />} />
                                            <SidebarInset className='min-w-0 flex-1 flex-col'>
                                              <PodcastPlayerProvider>
                                                <Navbar profileMenuUser={profileMenuUser} />
                                                <SuspensionBanner notice={suspensionNotice} />
                                                <StaffMfaBanner
                                                  required={
                                                    currentUser?.staff_mfa_required === true
                                                  }
                                                />
                                                <LocalizedRouteBoundary
                                                  initialCatalog={uiMessages}
                                                  initialLocale={uiLocale}
                                                  catalogPathname={catalogPathname}
                                                >
                                                  {mainContent}
                                                </LocalizedRouteBoundary>
                                                <PodcastPlayerSpacer />
                                              </PodcastPlayerProvider>
                                            </SidebarInset>
                                          </div>
                                        </SidebarProvider>
                                      </SignedInMessagesSidebarProvider>
                                    </AsideProvider>
                                  </NavIntentProvider>
                                )}
                              </VoteStoreProvider>
                            </EmailVerificationRecoveryProvider>
                          </AuthProvider>
                        </FeatureFlagsProvider>
                      </UiLocaleProvider>
                    </FeedStyleProvider>
                  </ListStyleProvider>
                </TooltipProvider>
                <Toaster />
              </ThemeProvider>
            </ContentLimitsProvider>
          </TurnstileAlwaysApproveProvider>
        </RuntimePublicConfigProvider>
      </UiMessagesHydrator>
    </StrictMode>
  )
}
