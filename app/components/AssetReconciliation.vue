<script setup lang="ts">
import { adminAssetApi, formatUnix, parsePaged } from '~/api/creative'

type Issue = {
  id: number
  reason: string
  provider: string
  size: number
  state: string
  created_at: number
  owner_type?: string
  owner_id?: number
}
const counts = ['uploading', 'unverified', 'unresolved', 'unbound', 'purge_pending', 'purge_hold', 'legacy_queue'] as const
type Report = Record<typeof counts[number], number> & { items: Issue[], total: number }
const { t, te } = useI18n()
const page = ref(1)
const pageSize = ref(20)
const report = ref<Report>()
const loading = ref(false)
let sequence = 0

function label(value: string) {
  return value && te('asset.audit.' + value) ? t('asset.audit.' + value) : value || '—'
}

async function load() {
  const request = ++sequence
  loading.value = true
  try {
    const raw = await adminAssetApi.reconciliation({ page: page.value, page_size: pageSize.value })
    if (request !== sequence)
      return
    const parsed = parsePaged<Issue>(raw)
    // 旧版报告缺少文件清理状态，仍需展示已有计数和分页。
    const data = { purge_pending: 0, purge_hold: 0, ...raw?.data }
    report.value = parsed && counts.every(key => Number.isFinite(data[key]))
      ? { ...data, ...parsed }
      : undefined
  }
  catch {
    if (request === sequence)
      report.value = undefined
  }
  finally {
    if (request === sequence)
      loading.value = false
  }
}

onMounted(load)
watch([page, pageSize], ([, size], [, previous]) => {
  if (size !== previous && page.value !== 1) {
    page.value = 1
    return
  }
  void load()
})
</script>

<template>
  <section aria-live="polite" :aria-busy="loading">
    <div class="mb-4 flex items-center justify-between gap-3">
      <p class="text-sm text-zinc-500">{{ t('asset.audit.hint') }}</p>
      <UButton variant="soft" icon="i-lucide-refresh-cw" :loading="loading" @click="load">{{ t('common.refresh') }}</UButton>
    </div>
    <div v-if="loading" class="grid min-h-48 place-items-center text-sm text-zinc-500">{{ t('common.loading') }}</div>
    <UEmpty v-else-if="!report" icon="i-lucide-alert-circle" :title="t('asset.audit.error')" class="min-h-48" />
    <template v-else>
      <dl class="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <div v-for="key in counts" :key="key" class="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <dt class="text-xs text-zinc-500">{{ label(key) }}</dt>
          <dd class="mt-1 text-xl font-semibold tabular-nums">{{ report[key].toLocaleString() }}</dd>
        </div>
      </dl>
      <div class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <UEmpty v-if="!report.items.length" icon="i-lucide-list-checks" :title="t('asset.audit.empty')" class="min-h-48" />
        <div v-else class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-left text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-xs text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th v-for="key in ['record', 'reason', 'owner', 'provider', 'size']" :key="key" class="whitespace-nowrap px-4 py-3">{{ label(key) }}</th>
                <th class="whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
                <th class="whitespace-nowrap px-4 py-3">{{ t('common.createTime') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr v-for="row in report.items" :key="row.reason + '-' + row.id" class="whitespace-nowrap">
                <td class="px-4 py-3">{{ label(row.reason === 'unresolved' ? 'reference' : 'file') }} #{{ row.id }}</td>
                <td class="px-4 py-3"><UBadge :color="row.reason === 'purge_pending' ? 'info' : 'warning'" variant="subtle">{{ label(row.reason) }}</UBadge></td>
                <td class="px-4 py-3">{{ row.owner_type || '—' }}<span v-if="row.owner_id"> #{{ row.owner_id }}</span></td>
                <td class="px-4 py-3">{{ row.provider || '—' }}</td>
                <td class="px-4 py-3 tabular-nums">{{ row.size > 0 ? row.size.toLocaleString() + ' B' : '—' }}</td>
                <td class="px-4 py-3">{{ label(row.state) }}</td>
                <td class="px-4 py-3">{{ formatUnix(row.created_at) || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ConsoleTablePagination v-if="report.total" v-model:page="page" v-model:page-size="pageSize" :total="report.total" />
      </div>
    </template>
  </section>
</template>
