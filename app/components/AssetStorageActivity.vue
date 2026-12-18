<script setup lang="ts">
import { adminAssetApi, formatUnix, parsePaged } from '~/api/creative'

const states = ['purged', 'unverified', 'protected', 'waiting', 'purge_pending', 'purge_hold', 'registered'] as const
type State = typeof states[number]
type Entry = {
  asset_id: number
  file_id: number
  user_id: number
  team_id: number
  status: State
  slot: string
  provider: string
  size: number
  reason: string
  occurred_at: number
  review_after: number
  retryable: boolean
  retry_at: number
}
type Report = { retry_enabled: boolean, items: Entry[], total: number, counts: Record<State, number>, released_bytes: number }
const colors = {
  purged: 'success', unverified: 'warning', protected: 'info', waiting: 'neutral',
  purge_pending: 'info', purge_hold: 'error', registered: 'success',
} as const
const { t, te } = useI18n()
const label = (key: string) => t('asset.activity.' + key)
const reason = (code: string) => label(te('asset.activity.reasons.' + code) ? 'reasons.' + code : 'reasons.unknown')
const page = ref(1)
const pageSize = ref(20)
const status = ref<State | 'all'>('all')
const report = ref<Report>()
const loading = ref(true)
const draft = reactive({ id: '', user: '' })
const filter = ref<{ id?: number, user_id?: number }>({})
const invalid = ref(false)
let sequence = 0
const stateItems = computed(() => ['all', ...states].map(value => ({
  label: label(value) + (value === 'all' || !report.value ? '' : ' (' + report.value.counts[value as State].toLocaleString() + ')'),
  value,
})))

const limit = 20
const selected = ref<Entry[]>([])
const targets = ref<Entry[]>([])
const confirming = ref(false)
const submitting = ref(false)
const feedback = ref('')
const failed = ref(false)
const eligible = computed(() => report.value?.items.filter(row => row.retryable) ?? [])
const allSelected = computed(() => selected.value.length > 0 && selected.value.length === Math.min(limit, eligible.value.length))
const targetId = (row: Entry) => row.status === 'unverified' ? row.asset_id : row.file_id
const identifier = (row: Entry) => (row.status === 'unverified' ? label('asset') : t('asset.audit.file')) + ' #' + targetId(row)

function toggle(row: Entry, checked: boolean) {
  if (!checked) selected.value = selected.value.filter(item => item !== row)
  else if (row.retryable && selected.value.length < limit && !selected.value.includes(row)) selected.value.push(row)
}

function confirmRetry(rows: Entry[]) {
  if (!report.value?.retry_enabled || submitting.value || loading.value || !rows.length || rows.length > limit || rows.some(row => !eligible.value.includes(row))) return
  targets.value = [...rows]
  confirming.value = true
}

async function submitRetry() {
  if (!confirming.value || submitting.value || !targets.value.length) return
  submitting.value = true
  failed.value = false
  feedback.value = ''
  try {
    const raw = await adminAssetApi.retryStorageActivity(targets.value.map(row => ({
      status: row.status, id: targetId(row), reason: row.reason, occurred_at: row.occurred_at,
    })))
    const data = raw?.data
    if (!raw?.success || !Number.isInteger(data?.queued) || !Number.isInteger(data?.skipped)) throw new Error()
    feedback.value = data.paused ? label('retry.paused') : t('asset.activity.retry.result', { queued: data.queued, skipped: data.skipped })
  }
  catch {
    failed.value = true
    feedback.value = label('retry.error')
  }
  finally {
    confirming.value = false
    await load()
    submitting.value = false
  }
}

function bytes(n: number) {
  if (!n) return '0 B'
  const unit = Math.min(Math.floor(Math.log(n) / Math.log(1024)), 5)
  return (n / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'][unit]
}

async function load() {
  selected.value = []
  targets.value = []
  confirming.value = false
  if (!submitting.value) feedback.value = ''
  const request = ++sequence
  loading.value = true
  try {
    const raw = await adminAssetApi.storageActivity({
      ...filter.value, status: status.value === 'all' ? undefined : status.value, page: page.value, page_size: pageSize.value,
    })
    if (request !== sequence) return
    const parsed = parsePaged<Entry>(raw)
    const data = raw?.data
    report.value = parsed && Number.isFinite(data?.released_bytes) && states.every(key => Number.isFinite(data?.counts?.[key]))
      ? { ...parsed, retry_enabled: data.retry_enabled === true, counts: data.counts, released_bytes: data.released_bytes }
      : undefined
    if (report.value && page.value > 1 && !parsed?.items.length)
      page.value = Math.max(1, Math.ceil(report.value.total / pageSize.value))
  }
  catch {
    if (request === sequence) report.value = undefined
  }
  finally {
    if (request === sequence) loading.value = false
  }
}

function apply(reset = false) {
  if (reset) {
    draft.id = ''
    draft.user = ''
    status.value = 'all'
  }
  invalid.value = [draft.id, draft.user].some(v => !!v && (!/^[1-9]\d*$/.test(v) || !Number.isSafeInteger(Number(v))))
  if (invalid.value) return
  filter.value = { id: Number(draft.id) || undefined, user_id: Number(draft.user) || undefined }
  page.value = 1
}

onMounted(load)
watch([status, pageSize, filter], () => { page.value = 1 }, { flush: 'sync' })
watch([status, pageSize, filter, page], () => { void load() })
</script>

<template>
  <section aria-live="polite" :aria-busy="loading" class="space-y-4">
    <div class="flex items-start justify-between gap-3">
      <p class="max-w-4xl text-sm leading-6 text-zinc-500">{{ label('hint') }}</p>
      <UButton icon="i-lucide-refresh-cw" color="neutral" variant="outline" :loading="loading" @click="load">{{ t('common.refresh') }}</UButton>
    </div>
    <div v-if="report" class="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <button
        v-for="key in (['purged', 'unverified', 'protected', 'purge_hold'] as const)" :key="key" type="button"
        class="rounded-xl border p-4 text-left transition-colors hover:border-primary-400 focus-visible:outline-primary-500"
        :class="status === key ? 'border-primary-500 bg-primary-50/60 dark:bg-primary-950/30' : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950'"
        :aria-pressed="status === key" @click="status = status === key ? 'all' : key"
      >
        <span class="flex items-center justify-between gap-2 text-sm text-zinc-500">
          {{ label(key === 'purged' ? 'released' : key) }}
          <UIcon :name="({ purged: 'i-lucide-hard-drive', unverified: 'i-lucide-file-question', protected: 'i-lucide-shield-check', purge_hold: 'i-lucide-circle-alert' })[key]" class="size-4" />
        </span>
        <span class="mt-2 block text-2xl font-semibold tracking-tight tabular-nums" :class="{ 'text-emerald-600 dark:text-emerald-400': key === 'purged' }">
          {{ key === 'purged' ? bytes(report.released_bytes) : report.counts[key].toLocaleString() }}
        </span>
        <span class="mt-1 block text-xs text-zinc-500">{{ key === 'purged' ? t('asset.activity.files', { n: report.counts.purged.toLocaleString() }) : label(key + 'Hint') }}</span>
      </button>
    </div>
    <form class="flex flex-wrap items-center gap-2" @submit.prevent="apply()">
      <ManageSelect v-model="status" :items="stateItems" value-key="value" :aria-label="t('common.status')" class="w-full sm:w-52" />
      <UInput v-model.trim="draft.id" inputmode="numeric" icon="i-lucide-search" :aria-label="label('id')" :placeholder="label('id')" class="w-full sm:w-52" />
      <UInput v-model.trim="draft.user" inputmode="numeric" :aria-label="label('user')" :placeholder="label('user')" class="w-full sm:w-36" />
      <UButton type="submit">{{ t('common.search') }}</UButton>
      <UButton type="button" color="neutral" variant="ghost" @click="apply(true)">{{ t('common.reset') }}</UButton>
      <span v-if="invalid" role="alert" class="text-sm text-error">{{ label('invalid') }}</span>
    </form>
    <div v-if="report && !loading" class="flex flex-wrap items-center gap-3 text-sm text-zinc-500">
      <template v-if="report.retry_enabled">
        <UButton icon="i-lucide-rotate-cw" variant="soft" :disabled="!selected.length || submitting" @click="confirmRetry(selected)">
          {{ t('asset.activity.retry.batch', { n: selected.length }) }}
        </UButton>
        <span>{{ label('retry.limit') }}</span>
      </template>
      <span v-else>{{ label('retry.paused') }}</span>
    </div>
    <p v-if="feedback" role="status" class="text-sm" :class="failed ? 'text-error' : 'text-primary'">{{ feedback }}</p>
    <div class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div v-if="loading" class="grid min-h-48 place-items-center text-sm text-zinc-500">{{ t('common.loading') }}</div>
      <UEmpty v-else-if="!report" icon="i-lucide-alert-circle" :title="t('asset.audit.error')" class="min-h-48" />
      <UEmpty v-else-if="!report.items.length" icon="i-lucide-list-checks" :title="label('empty')" class="min-h-48" />
      <div v-else class="overflow-x-auto">
        <table class="w-full divide-y divide-zinc-200 text-left text-sm dark:divide-zinc-800">
          <thead class="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
            <tr>
              <th v-if="report.retry_enabled" class="w-10 pl-4">
                <UCheckbox
                  :aria-label="label('retry.select')" :disabled="!eligible.length || submitting"
                  :model-value="allSelected ? true : selected.length ? 'indeterminate' : false"
                  @update:model-value="selected = $event === true ? eligible.slice(0, limit) : []"
                />
              </th>
              <th v-for="key in ['record', 'owner', 'status', 'reason', 'size', 'time']" :key="key" class="whitespace-nowrap px-4 py-3">{{ label(key) }}</th>
              <th class="whitespace-nowrap px-4 py-3">{{ label('retry.action') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
            <tr v-for="row in report.items" :key="[row.status, row.asset_id, row.file_id].join('-')">
              <td v-if="report.retry_enabled" class="pl-4">
                <UCheckbox
                  v-if="row.retryable" :aria-label="identifier(row)" :model-value="selected.includes(row)"
                  :disabled="submitting || (selected.length >= limit && !selected.includes(row))"
                  @update:model-value="toggle(row, $event === true)"
                />
              </td>
              <td class="whitespace-nowrap px-4 py-3">
                <div v-if="row.asset_id">{{ label('asset') }} #{{ row.asset_id }}</div>
                <div v-if="row.file_id" :class="{ 'text-xs text-zinc-500': row.asset_id }">{{ t('asset.audit.file') }} #{{ row.file_id }} {{ row.slot ? label(row.slot) : '' }}</div>
              </td>
              <td class="whitespace-nowrap px-4 py-3">
                {{ row.user_id ? label('user') + ' ' + row.user_id : '—' }}
                <div v-if="row.team_id" class="text-xs text-zinc-500">{{ label('team') }} #{{ row.team_id }}</div>
              </td>
              <td class="whitespace-nowrap px-4 py-3"><UBadge variant="subtle" :color="colors[row.status]">{{ label(row.status) }}</UBadge></td>
              <td class="min-w-56 max-w-96 px-4 py-3 leading-5">{{ reason(row.reason) }}</td>
              <td class="whitespace-nowrap px-4 py-3 tabular-nums">
                <span :title="row.size.toLocaleString() + ' B'" :class="{ 'text-emerald-600 dark:text-emerald-400': row.status === 'purged' }">{{ row.size > 0 ? bytes(row.size) : '—' }}</span>
                <div class="text-xs text-zinc-500">{{ row.provider || '—' }}</div>
              </td>
              <td class="whitespace-nowrap px-4 py-3 tabular-nums">
                {{ formatUnix(row.occurred_at) || '—' }}
                <div v-if="row.status === 'waiting' && row.review_after" class="text-xs text-zinc-500">{{ label('review') }} {{ formatUnix(row.review_after) }}</div>
              </td>
              <td class="whitespace-nowrap px-4 py-3 text-xs text-zinc-500">
                <template v-if="row.status === 'unverified' || row.status === 'purge_hold'">
                  <span v-if="row.retry_at" :title="formatUnix(row.retry_at)">{{ label('retry.queued') }}</span>
                  <UButton v-else-if="row.retryable && report.retry_enabled" size="sm" variant="ghost" :disabled="submitting" @click="confirmRetry([row])">
                    {{ label(row.status === 'unverified' ? 'retry.verify' : 'retry.cleanup') }}
                  </UButton>
                  <span v-else-if="!row.retryable">{{ label('retry.manual') }}</span>
                  <span v-else>—</span>
                </template>
                <span v-else>—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <ConsoleTablePagination v-if="report?.total" v-model:page="page" v-model:page-size="pageSize" :total="report.total" />
    </div>
    <ManageConfirmModal
      v-model:open="confirming" tone="warning" icon="i-lucide-rotate-cw" :loading="submitting"
      :title="t('asset.activity.retry.title', { n: targets.length })" :description="label('retry.description')"
      :confirm-text="label('retry.submit')" @confirm="submitRetry"
    >
      <p>{{ label('retry.description') }}</p>
      <p class="mt-2 text-sm leading-6 text-zinc-500">{{ targets.map(identifier).join(', ') }}</p>
    </ManageConfirmModal>
  </section>
</template>
