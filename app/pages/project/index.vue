<script setup lang="ts">
import { adminProjectApi, formatUnix, isOk, parsePaged } from '~/api/creative'
import type { AdminProject } from '~/types/easytv-admin'

const { t } = useI18n()
useHead({ title: () => t('project.pageTitle') })
definePageMeta({ layout: 'console' })

const { notify } = useNotifyToast()

const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const rows = ref<AdminProject[]>([])
const DRAFT_DEFAULT = { title: '', status: '__all__' }
const draft = reactive({ ...DRAFT_DEFAULT })
const applied = ref({ ...draft })
const confirmOpen = ref(false)
const confirmItem = ref<AdminProject | null>(null)
const confirming = ref(false)
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval>

const statusItems = computed(() => [
  { label: t('common.allStatus'), value: '__all__' },
  { label: t('common.normal'), value: '1' },
  { label: t('common.trash'), value: '2' },
])
function toRow(item: any): AdminProject {
  return {
    id: item.id,
    title: item.name,
    ownerName: item.owner_name || `#${item.user_id}`,
    status: item.status === 2 ? 2 : 1,
    trashExpiresAt: Number.isSafeInteger(item.trash_expires_at) && item.trash_expires_at > 0 ? item.trash_expires_at : undefined,
    trashAssets: item.trash_assets === true,
    createdAt: formatUnix(item.created_at),
  }
}
function retentionLabel(expiresAt?: number) {
  if (!expiresAt) return t('project.unscheduled')
  const days = Math.ceil((expiresAt * 1000 - now.value) / 86_400_000)
  return days > 0 ? t('project.remaining', { days }) : t('project.due')
}

const fetchList = useClientListFetch(async () => {
  beginListLoad()
  try {
    const raw = await adminProjectApi.list({
      page: page.value,
      page_size: pageSize.value,
      keyword: applied.value.title || undefined,
      status: applied.value.status === '__all__' ? undefined : applied.value.status,
    })
    const parsed = parsePaged(raw)
    if (!parsed) {
      rows.value = []
      total.value = 0
      notify(raw?.message ?? t('project.loadFail'), 'error')
      return
    }
    rows.value = parsed.items.map(toRow)
    total.value = parsed.total
    markListReady()
  }
  finally {
    loading.value = false
  }
})

onMounted(() => {
  void fetchList()
  clock = setInterval(() => { now.value = Date.now() }, 60_000)
})
onBeforeUnmount(() => clearInterval(clock))
watch([page, pageSize], ([, size], [, prevSize]) => {
  if (size !== prevSize)
    page.value = 1
  void fetchList(`${page.value}-${pageSize.value}`)
})

function search() {
  applied.value = { ...draft }
  page.value = 1
  void fetchList(`s-${Date.now()}`)
}
function reset() {
  Object.assign(draft, DRAFT_DEFAULT)
  search()
}
function requestConfirm(item: AdminProject) {
  confirmItem.value = item
  confirmOpen.value = true
}
async function confirm() {
  if (!confirmOpen.value || !confirmItem.value || confirming.value)
    return
  confirming.value = true
  try {
    const item = confirmItem.value
    const raw = await adminProjectApi.setStatus(item.id, item.status === 1 ? 2 : 1)
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(item.status === 1 ? t('project.trashed') : t('project.restored'))
    confirmOpen.value = false
    await fetchList(`c-${Date.now()}`)
  }
  finally {
    confirming.value = false
  }
}
</script>

<template>
  <div class="console-container">
    <ManagePageHeader :page-title="t('project.title')" :page-description="t('project.description')" />

    <ManageFilterBar @search="search" @reset="reset">
        <ManageFilterField :label="t('common.name')">
          <UInput icon="i-lucide-search" v-model="draft.title" :placeholder="t('project.namePh')" class="w-full" @keyup.enter="search" />
        </ManageFilterField>
        <ManageFilterField :label="t('common.status')">
          <ManageSelect v-model="draft.status" :items="statusItems" value-key="value" class="w-full" />
        </ManageFilterField>
    </ManageFilterBar>

    <div class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div v-if="loading && !listReady" class="flex min-h-72 flex-col items-center justify-center gap-3 text-zinc-500">
        <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" />
        <span class="text-sm">{{ t('common.loading') }}</span>
      </div>
      <UEmpty v-else-if="rows.length === 0" icon="i-lucide-folder" :title="t('project.empty')" :description="t('project.emptyDesc')" class="min-h-72" />
      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th class="min-w-0 w-full px-4 py-3 text-left">{{ t('common.name') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.owner') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('project.id') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.createTime') }}</th>
                <th class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-zinc-50 px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr v-for="item in rows" :key="item.id" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                <td class="max-w-0 w-full px-4 py-3 text-left font-medium">
                  <div class="truncate" :title="item.title">{{ item.title }}</div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">{{ item.ownerName }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 tabular-nums">#{{ item.id }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UBadge :color="item.status === 1 ? 'success' : 'neutral'" variant="subtle">{{ item.status === 1 ? t('common.normal') : t('common.trash') }}</UBadge>
                  <div v-if="item.status === 2" class="mt-1 text-xs text-muted tabular-nums">
                    <div>{{ t(item.trashAssets ? 'project.follow' : 'project.keep') }}</div>
                    {{ retentionLabel(item.trashExpiresAt) }}
                    <div v-if="item.trashExpiresAt">{{ formatUnix(item.trashExpiresAt) }}</div>
                  </div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 text-zinc-500">{{ item.createdAt }}</td>
                <td class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                  <div class="flex w-max flex-nowrap gap-1">
                    <UButton type="button" size="sm" variant="soft" :color="item.status === 1 ? 'warning' : 'success'" @click="requestConfirm(item)">
                      {{ item.status === 1 ? t('common.moveToTrash') : t('common.restore') }}
                    </UButton>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ConsoleTablePagination v-model:page="page" v-model:page-size="pageSize" :total="total" />
      </template>
    </div>

    <ManageConfirmModal
      v-model:open="confirmOpen"
      :title="confirmItem?.status === 1 ? t('project.confirmTrash') : t('project.confirmRestore')"
      :tone="confirmItem?.status === 1 ? 'warning' : 'success'"
      :icon="confirmItem?.status === 1 ? 'i-lucide-archive' : ''"
      :loading="confirming"
      @confirm="confirm"
    >
      {{ t('common.confirmNamed', { action: confirmItem?.status === 1 ? t('common.moveToTrash') : t('common.restore'), name: confirmItem?.title + ' #' + confirmItem?.id }) }}
      <p class="mt-2 text-sm text-muted">{{ t(confirmItem?.status === 1 ? 'project.keepHint' : 'project.restoreHint') }}</p>
    </ManageConfirmModal>
  </div>
</template>
