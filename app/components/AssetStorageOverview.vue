<script setup lang="ts">
import { adminAssetApi } from '~/api/creative'
import { storageSize as bytes } from '~/utils/storage-size'

type Day = { day: string, added: number, released: number }
type Overview = {
  files: number
  bytes: number
  library_bytes: number
  protected_bytes: number
  pending_bytes: number
  held: number
  unverified: number
  by_type: Record<string, number>
  by_source: Record<string, number>
  days: Day[]
  scope?: { user_id: number, team_id: number, files: number, bytes: number }
}

const { t } = useI18n()
const label = (key: string) => t('asset.retention.' + key)
const report = ref<Overview>()
const days = ref(30)
const loading = ref(false)
const filter = ref<{ user_id?: number, team_id?: number }>({})
const scope = ref('user_id')
const scopeId = ref('')
const invalid = ref(false)
const scopes = computed(() => [
  { label: t('asset.activity.user'), value: 'user_id' },
  { label: t('asset.activity.team'), value: 'team_id' },
])
const today = computed(() => report.value?.days.at(-1))
const selected = ref<Day>()
const focused = computed(() => selected.value ?? today.value)
const scale = computed(() => Math.max(1, ...report.value?.days.flatMap(d => [d.added, d.released]) ?? []))
const metrics = computed(() => {
  const r = report.value
  const day = today.value
  if (!r || !day) return []
  return [
    [label('physical'), bytes(r.bytes)],
    [label('todayAdd'), bytes(day.added)],
    [label('todayRelease'), bytes(day.released)],
    [label('todayNet'), bytes(day.added - day.released)],
    [label('inLibrary'), bytes(r.library_bytes)],
    [label('protected'), bytes(r.protected_bytes)],
    [label('pending'), bytes(r.pending_bytes)],
    [label('unconfirmed'), r.unverified.toLocaleString() + ' / ' + r.held.toLocaleString()],
  ]
})

let sequence = 0
async function load() {
  const request = ++sequence
  loading.value = true
  const raw = await adminAssetApi.overview({ days: days.value, ...filter.value })
  if (request !== sequence) return
  selected.value = undefined
  report.value = raw?.success && raw.data?.days?.length === days.value ? raw.data : undefined
  loading.value = false
}
function inspect() {
  const id = Number(scopeId.value)
  invalid.value = !Number.isSafeInteger(id) || id < 1
  if (invalid.value) return
  filter.value = { [scope.value]: id }
  void load()
}
onMounted(load)
watch(days, load)
</script>

<template>
  <section aria-live="polite" :aria-busy="loading" class="space-y-4">
    <div class="flex items-center justify-between gap-3">
      <p class="text-sm text-muted">{{ label('countHint') }}</p>
      <UButton variant="soft" icon="i-lucide-refresh-cw" :loading="loading" @click="load">{{ t('common.refresh') }}</UButton>
    </div>
    <div v-if="loading && !report" class="grid min-h-48 place-items-center text-muted">{{ t('common.loading') }}</div>
    <UEmpty v-else-if="!report" icon="i-lucide-alert-circle" :title="t('asset.audit.error')" />
    <template v-else>
      <dl class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div v-for="[title, value] in metrics" :key="title" class="rounded-xl border border-default p-4">
          <dt class="text-sm text-muted">{{ title }}</dt>
          <dd class="mt-2 text-xl font-semibold tabular-nums">{{ value }}</dd>
        </div>
      </dl>
      <div class="rounded-xl border border-default p-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h3 class="font-medium">{{ label('trend') }}</h3>
          <div class="flex gap-1">
            <UButton v-for="n in [7, 30, 90]" :key="n" size="xs" :variant="days === n ? 'soft' : 'ghost'" :aria-pressed="days === n" @click="days = n">
              {{ t('asset.retention.days', { n }) }}
            </UButton>
          </div>
        </div>
        <div v-if="focused" class="my-3 flex flex-wrap gap-4 text-sm tabular-nums">
          <span>{{ focused.day }}</span>
          <span class="text-blue-600 dark:text-blue-400">{{ label('added') }} {{ bytes(focused.added) }}</span>
          <span class="text-emerald-600 dark:text-emerald-400">{{ label('released') }} {{ bytes(focused.released) }}</span>
        </div>
        <div class="overflow-x-auto">
          <div class="flex h-36 items-end border-b border-default" :style="{ minWidth: report.days.length * 9 + 'px' }" @mouseleave="selected = undefined">
            <button
              v-for="d in report.days" :key="d.day" type="button"
              class="flex h-full flex-1 items-end justify-center hover:bg-elevated focus-visible:outline-primary"
              :aria-label="d.day + ', ' + label('added') + ' ' + bytes(d.added) + ', ' + label('released') + ' ' + bytes(d.released)"
              @mouseenter="selected = d" @focus="selected = d" @click="selected = d"
            >
              <span class="w-1/3 max-w-6 rounded-t-sm bg-blue-500" :style="{ height: (d.added ? Math.max(1, d.added * 100 / scale) : 0) + '%' }" />
              <span class="w-1/3 max-w-6 rounded-t-sm bg-emerald-500" :style="{ height: (d.released ? Math.max(1, d.released * 100 / scale) : 0) + '%' }" />
            </button>
          </div>
        </div>
        <div class="mt-1 flex justify-between text-xs text-muted"><span>{{ report.days[0]?.day }}</span><span>{{ today?.day }}</span></div>
      </div>
      <div class="grid gap-4 lg:grid-cols-2">
        <div v-for="field in (['by_source', 'by_type'] as const)" :key="field" class="rounded-xl border border-default p-4">
          <h3 class="mb-3 font-medium">{{ label(field) }}</h3>
          <p v-if="!report.files" class="text-sm text-muted">{{ t('asset.empty') }}</p>
          <div v-for="(value, key) in report[field]" :key="key" class="my-2 grid grid-cols-[1fr_2fr_1fr] items-center gap-3 text-sm">
            <span>{{ label(key) }}</span>
            <div class="h-1.5 rounded-full bg-elevated"><div class="h-full rounded-full bg-primary" :style="{ width: (report.bytes ? 100 * value / report.bytes : 0) + '%' }" /></div>
            <span class="text-right tabular-nums">{{ bytes(value) }}</span>
          </div>
        </div>
      </div>
      <div class="rounded-xl border border-default p-4">
        <h3 class="font-medium">{{ label('scope') }}</h3>
        <p class="my-2 text-sm text-muted">{{ label('scopeHint') }}</p>
        <form class="flex flex-wrap items-center gap-2" @submit.prevent="inspect">
          <ManageSelect v-model="scope" :items="scopes" value-key="value" />
          <UInput v-model="scopeId" inputmode="numeric" placeholder="ID" required />
          <UButton type="submit" :loading="loading">{{ t('common.search') }}</UButton>
          <span v-if="invalid" class="text-sm text-error">{{ t('asset.activity.invalid') }}</span>
          <span v-else-if="report.scope" class="text-sm tabular-nums">
            {{ report.scope.team_id ? t('asset.activity.team') : t('asset.activity.user') }} #{{ report.scope.team_id || report.scope.user_id }}
            · {{ t('asset.retention.files', { n: report.scope.files }) }} · {{ bytes(report.scope.bytes) }}
          </span>
        </form>
      </div>
    </template>
  </section>
</template>
