<script setup lang="ts">
import type { ConsoleNavGroup } from '~/utils/consoleAdminNav'

const props = defineProps<{ groups: ConsoleNavGroup[] }>()
const emit = defineEmits<{ navigate: [] }>()
const route = useRoute()
const localePath = useLocalePath()
const { t } = useI18n()
const query = ref('')
const expanded = defineModel<Set<string>>('expanded', { required: true })
const searchClosed = ref(new Set<string>())
const nav = ref<HTMLElement>()
const panelId = useId()

function isActive(path: string) {
  return route.path === localePath(path)
}

const current = computed(() => props.groups.find(group => group.links.some(link => isActive(link.to)))?.titleKey)
const keyword = computed(() => query.value.trim().toLowerCase())
const results = computed(() => {
  if (!keyword.value)
    return props.groups
  const matches = (s: string) => s.toLowerCase().includes(keyword.value)
  return props.groups.map(group => ({
    ...group,
    links: group.links.filter(link => matches(t(group.titleKey)) || matches(t(link.labelKey)) || matches(link.to)),
  })).filter(group => group.links.length)
})

function isOpen(key: string) {
  return keyword.value ? !searchClosed.value.has(key) : expanded.value.has(key)
}

function toggle(key: string) {
  const keys = keyword.value ? searchClosed.value : expanded.value
  if (keys.has(key))
    keys.delete(key)
  else
    keys.add(key)
}

function revealPage(path: string) {
  nextTick(() => {
    const links = nav.value?.querySelectorAll<HTMLAnchorElement>('a[href]')
    const link = Array.from(links ?? []).find(item => item.pathname === path)
    link?.scrollIntoView({ block: 'nearest' })
  })
}

watch(keyword, value => {
  searchClosed.value.clear()
  if (value)
    nav.value?.scrollTo(0, 0)
})

function reset() {
  query.value = ''
  revealPage(route.path)
}

// 外部导航只补开目标分组，不关闭用户手动展开的其它分组。
let menuTarget: string | undefined
watch([() => route.path, current], ([path, key]) => {
  if (path !== menuTarget) {
    query.value = ''
    if (key)
      expanded.value.add(key)
    revealPage(path)
  }
  menuTarget = undefined
}, { immediate: true })

function onNavigate(path: string, groupKey: string, event?: MouseEvent) {
  if (event && (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey))
    return

  menuTarget = route.path === path ? undefined : path
  expanded.value.add(groupKey)
  if (query.value) {
    query.value = ''
    revealPage(path)
  }
  emit('navigate')
}

function openFirst() {
  const group = results.value.find(group => group.direct || isOpen(group.titleKey))
  const first = group?.links[0]
  if (keyword.value && group && first && !first.disabled) {
    const path = localePath(first.to)
    onNavigate(path, group.titleKey)
    void navigateTo(path)
  }
}
</script>

<template>
  <nav ref="nav" class="sidebar-nav min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain py-2.5 pr-2" :aria-label="t('console.nav.sidebarAria')">
    <p v-if="!results.length" class="py-5 text-center text-sm text-muted" role="status">{{ t('console.nav.noResult') }}</p>
    <div v-else class="text-[13px] text-highlighted">
      <template v-for="group in results" :key="group.titleKey">
        <button
          v-if="!group.direct"
          type="button"
          class="sidebar-row sidebar-group"
          :aria-expanded="isOpen(group.titleKey)"
          :aria-controls="isOpen(group.titleKey) ? panelId + group.titleKey : undefined"
          :aria-label="t(group.titleKey)"
          :title="t(group.titleKey)"
          @click="toggle(group.titleKey)"
        >
          <UIcon :name="group.icon" class="size-4 shrink-0 text-toned" />
          <span class="group-label truncate">{{ t(group.titleKey) }}</span>
          <UIcon
            name="i-lucide-chevron-down"
            class="group-arrow ml-auto size-3.5 shrink-0 text-muted"
            :class="{ 'rotate-180': isOpen(group.titleKey) }"
          />
        </button>
        <div
          v-if="group.direct || isOpen(group.titleKey)"
          :id="group.direct ? undefined : panelId + group.titleKey"
          :class="group.direct ? 'contents' : 'sidebar-pages'"
          :role="group.direct ? undefined : 'group'"
          :aria-label="group.direct ? undefined : t(group.titleKey)"
        >
          <NuxtLink
            v-for="item in group.links"
            :key="item.to"
            :to="item.disabled ? undefined : localePath(item.to)"
            :prefetch="false"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            :aria-disabled="item.disabled"
            :aria-label="t(item.labelKey)"
            :title="t(item.labelKey)"
            class="sidebar-row aria-disabled:pointer-events-none aria-disabled:opacity-50"
            :class="group.direct ? 'sidebar-group' : 'sidebar-link'"
            @click="!item.disabled && onNavigate(localePath(item.to), group.titleKey, $event)"
          >
            <UIcon v-if="group.direct" :name="group.icon" class="size-4 shrink-0" />
            <span class="truncate" :class="{ 'group-label': group.direct }">{{ t(item.labelKey) }}</span>
          </NuxtLink>
        </div>
      </template>
    </div>
  </nav>
  <div class="shrink-0 border-t border-default px-2 py-1.5">
    <UInput
      v-model="query"
      class="w-full"
      variant="ghost"
      icon="i-lucide-search"
      :aria-label="t('console.nav.search')"
      :placeholder="t('console.nav.search')"
      @keydown.esc="reset"
      @keydown.enter.prevent="openFirst"
    >
      <template v-if="query" #trailing>
        <UButton color="neutral" variant="link" size="xs" icon="i-lucide-x" :aria-label="t('common.reset')" @click="reset" />
      </template>
    </UInput>
  </div>
</template>

<style scoped>
.sidebar-nav {
  scrollbar-width: thin;
  scrollbar-color: var(--ui-border-accented) transparent;
}

.sidebar-row {
  display: flex;
  align-items: center;
  width: 100%;
  height: 36px;
  gap: 8px;
  padding-inline: 8px 12px;
  border-radius: 0 6px 6px 0;
  cursor: pointer;
}

.sidebar-row:hover { background: var(--ui-bg-muted); }
.sidebar-row:focus-visible { outline: 2px solid var(--ui-primary); outline-offset: -2px; }

.sidebar-pages { position: relative; }
.sidebar-pages::before {
  content: '';
  position: absolute;
  inset: 4px auto 4px 16px;
  width: 1px;
  background: var(--ui-border);
  pointer-events: none;
}

.sidebar-link {
  height: 38px;
  padding-left: 36px;
}

.sidebar-row[aria-current="page"] {
  position: relative;
  background: #edf4ff;
  color: #2166c9;
}

.dark .sidebar-row[aria-current="page"] {
  background: #192e50;
  color: #91beff;
}

.sidebar-row[aria-current="page"]::after {
  content: '';
  position: absolute;
  left: 0;
  height: 55%;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: #4386ed;
}
</style>
