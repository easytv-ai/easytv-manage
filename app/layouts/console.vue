<script setup lang="ts">
import ConsoleSidebarNav from '~/components/console/ConsoleSidebarNav.vue'
import {
  CONSOLE_ADMIN_NAV_GROUPS,
  filterConsoleNavGroups,
} from '~/utils/consoleAdminNav'
import { resolveOfficialSiteUrl } from '~/utils/officialSite'

const route = useRoute()
const localePath = useLocalePath()
const { t } = useI18n()
const { ready: authReady } = useAuthGate()
const { isSuperAdmin } = useAdminAccess()

const officialSiteUrl = computed(() => resolveOfficialSiteUrl())

const mobileNavOpen = ref(false)
const expandedGroups = ref(new Set<string>())
const main = ref<HTMLElement>()

watch(() => route.path, () => {
  mobileNavOpen.value = false
  main.value?.scrollTo(0, 0)
})

const navGroups = computed(() => filterConsoleNavGroups(CONSOLE_ADMIN_NAV_GROUPS, isSuperAdmin.value))
const activeGroup = computed(() => navGroups.value.find(group =>
  group.links.some(item => localePath(item.to) === route.path)))
const activeItem = computed(() => activeGroup.value?.links.find(item => localePath(item.to) === route.path))
</script>

<template>
  <div
    v-if="!authReady"
    class="flex min-h-screen items-center justify-center bg-zinc-100 text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400"
  >
    <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" aria-hidden="true" />
    <span class="sr-only">{{ t('nav.login') }}…</span>
  </div>
  <div v-else class="console-shell fixed inset-0 flex overflow-hidden bg-muted text-highlighted">
    <aside
      class="hidden h-full w-[12.5rem] shrink-0 flex-col overflow-hidden border-r border-default bg-default lg:flex"
      :aria-label="t('console.nav.sidebarAria')"
    >
      <NuxtLink
        :to="localePath('/dashboard')"
        class="flex h-[50px] shrink-0 items-center gap-2 border-b border-default px-3 text-sm font-semibold"
        :title="t('console.nav.backToHome')"
      >
        <img src="/favicon.svg" alt="" width="24" height="24">
        {{ t('nav.console') }}
      </NuxtLink>
      <ConsoleSidebarNav v-model:expanded="expandedGroups" :groups="navGroups" />
    </aside>

    <USlideover
      v-model:open="mobileNavOpen"
      side="left"
      :title="t('nav.console')"
      :ui="{ content: 'max-w-xs w-[min(100vw,19rem)]', body: 'flex min-h-0 flex-1 flex-col overflow-hidden p-0 sm:p-0' }"
    >
      <template #body>
        <ConsoleSidebarNav v-model:expanded="expandedGroups" :groups="navGroups" @navigate="mobileNavOpen = false" />
      </template>
    </USlideover>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header class="z-20 flex h-[50px] shrink-0 items-center gap-1 border-b border-default bg-default px-3 sm:gap-3 sm:px-4">
        <UButton
          variant="ghost"
          color="neutral"
          icon="i-lucide-menu"
          class="lg:hidden"
          :aria-label="t('console.nav.openMenu')"
          @click="mobileNavOpen = true"
        />
        <div class="flex min-w-0 flex-1 items-center gap-2 text-sm">
          <template v-if="activeGroup && !activeGroup.direct">
            <span class="hidden shrink-0 text-muted md:inline">{{ t(activeGroup.titleKey) }}</span>
            <UIcon name="i-lucide-chevron-right" class="hidden size-4 shrink-0 text-dimmed md:block" />
          </template>
          <span v-if="activeItem" class="truncate font-medium">{{ t(activeItem.labelKey) }}</span>
        </div>
        <UButton
          :to="officialSiteUrl"
          target="_blank"
          rel="noopener"
          variant="ghost"
          color="neutral"
          trailing-icon="i-lucide-arrow-up-right"
          class="hidden sm:inline-flex"
        >
          {{ t('nav.officialSite') }}
        </UButton>
        <ThemeToggle />
        <SiteLocaleSwitcher />
        <div class="mx-1 h-5 w-px bg-accented" aria-hidden="true" />
        <SiteManageUserMenu />
      </header>
      <main ref="main" class="min-h-0 flex-1 overflow-auto overscroll-contain p-4">
        <slot />
      </main>
    </div>
  </div>
</template>
