<script setup lang="ts">
import { adminAssetApi, formatUnix, parsePaged } from '~/api/creative'
import AssetReconciliation from '~/components/AssetReconciliation.vue'
import AssetStorageActivity from '~/components/AssetStorageActivity.vue'
import AssetStorageOverview from '~/components/AssetStorageOverview.vue'
import AssetReferences from '~/components/AssetReferences.vue'
import AssetRetentionPolicy from '~/components/AssetRetentionPolicy.vue'
import { storageSize } from '~/utils/storage-size'
import type { AdminAssetItem } from '~/types/easytv-admin'
import { downloadBlob } from '~/utils/datetime-input'
import { resolveMediaUrl } from '~/utils/media'

const { t, te } = useI18n()
const label = (key: string) => te('asset.retention.' + key) ? t('asset.retention.' + key) : key
const referenceItem = ref<AdminAssetItem>()
const referencesOpen = ref(false)

function openReferences(item: AdminAssetItem) {
  referenceItem.value = item
  referencesOpen.value = true
}
useHead({ title: () => t('asset.pageTitle') })
definePageMeta({ layout: 'console' })

const { notify } = useNotifyToast()
const tab = ref('items')
const tabs = computed(() => [
  { value: 'items', label: label('items') },
  { value: 'overview', label: label('overview') },
  { value: 'policy', label: label('policy') },
  { value: 'activity', label: t('asset.activity.title') },
  { value: 'audit', label: t('asset.audit.title') },
])

const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const rows = ref<AdminAssetItem[]>([])
const DRAFT_DEFAULT = { title: '', type: '__all__', source: '__all__', user: '' }
const draft = reactive({ ...DRAFT_DEFAULT })
const applied = ref({ ...draft })
const previewOpen = ref(false)
const previewItem = ref<AdminAssetItem | null>(null)
const previewMediaRef = ref<HTMLVideoElement | HTMLAudioElement | null>(null)
const downloadingId = ref<number | null>(null)

/** 与旧模板兼容：filtered/pageRows 直接指向服务端当前页 */
const pageRows = computed(() => rows.value)
const typeLabels = computed<Record<string, string>>(() => ({
  video: t('common.video'),
  image: t('common.image'),
  audio: t('common.audio'),
  text: t('common.text'),
  other: t('common.file'),
}))
const typeItems = computed(() => [
  { label: t('common.allTypes'), value: '__all__' },
  { label: t('common.video'), value: 'video' },
  { label: t('common.image'), value: 'image' },
  { label: t('common.audio'), value: 'audio' },
])
const sourceItems = computed(() => ['__all__', 'generated', 'upload', 'compose', 'media', 'import'].map(value => ({
  label: value === '__all__' ? label('sources') : label(value),
  value,
})))

function toRow(item: any): AdminAssetItem {
  const projectGroupId = Number(item.project_group_id ?? item.project_id) || 0
  const trashedProject = Boolean(item.trashed_project)
  // 旧生成记录的项目可能只能从任务或画布查到。旧接口没有此字段时，回退到项目分组。
  const projectRetained = item.project_retained ?? (projectGroupId > 0)
  const projectProtected = (trashedProject || (projectRetained && (!item.source_removed_at || item.source_remove_reason === 'expired'))) &&
    item.status !== 2 && !item.purpose &&
    ['generated', 'upload', 'compose', 'import'].includes(item.source)
  const draftHeld = Boolean(item.draft_held)
  return {
    id: item.id,
    teamId: Number(item.team_id) || 0,
    projectId: Number(item.source_project_id || item.project_id || item.origin_project_id) || 0,
    projectName: item.origin_project_name || '',
    projectGroupId,
    projectProtected,
    draftHeld,
    expiryPaused: Boolean(item.expiry_paused),
    size: Number(item.size) || 0,
    source: item.purpose === 'auxiliary' ? 'auxiliary' : item.source || 'other',
    references: Number(item.references) || 0,
    expiresAt: projectProtected || draftHeld ? '' : formatUnix(item.source_expires_at),
    recycleAfter: formatUnix(item.source_removed_at ? (item.review_after ?? item.recycle_after) : item.recycle_after),
    fileState: item.file_state || 'unverified',
    removalReason: item.source_remove_reason || '',
    trashedProject,
    title: item.name,
    ownerName: item.owner_name || `#${item.user_id}`,
    userId: Number(item.user_id) || 0,
    type: item.type,
    inactive: item.status === 2,
    sourceRemovedAt: item.source_removed_at > 0 ? formatUnix(item.source_removed_at) : '',
    inLibrary: Boolean(item.library_category),
    createdAt: formatUnix(item.created_at),
    url: resolveMediaUrl(item.url),
    cover: resolveMediaUrl(item.cover_url),
    mime: item.mime || '',
  }
}
const thumbBroken = reactive<Record<number, boolean>>({})
function thumbUrl(item: AdminAssetItem) {
  if (thumbBroken[item.id])
    return ''
  if (item.type === 'image')
    return item.url
  if (item.type === 'video')
    return item.cover
  return ''
}
function objectKey(url: string) {
  const value = String(url || '').trim()
  if (!value)
    return ''
  try {
    return new URL(value).pathname.replace(/^\//, '') || value
  }
  catch {
    return value.replace(/^https?:\/\/[^/]+\//, '')
  }
}
function LIST_FN() {
  return adminAssetApi.list({
    page: page.value,
    page_size: pageSize.value,
    keyword: applied.value.title || undefined,
    source: applied.value.source === '__all__' ? undefined : applied.value.source,
    user_id: Number(applied.value.user) || undefined,
    type: applied.value.type === '__all__' ? undefined : applied.value.type,
  })
}

const fetchList = useClientListFetch(async () => {
  beginListLoad()
  try {
    const raw = await LIST_FN()
    const parsed = parsePaged(raw)
    if (!parsed) {
      rows.value = []
      total.value = 0
      notify(raw?.message ?? t('asset.loadFail'), 'error')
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

onMounted(() => void fetchList())
watch([page, pageSize], ([, size], [, prevSize]) => {
  if (size !== prevSize)
    page.value = 1
  void fetchList(`${page.value}-${pageSize.value}`)
})

function search() {
  if (draft.user && (!Number.isSafeInteger(Number(draft.user)) || Number(draft.user) <= 0)) {
    notify(t('asset.activity.invalid'), 'error')
    return
  }
  applied.value = { ...draft }
  page.value = 1
  void fetchList(`s-${Date.now()}`)
}
function reset() {
  Object.assign(draft, DRAFT_DEFAULT)
  search()
}
function openPreview(item: AdminAssetItem) {
  if (!item.url) {
    notify(t('common.noFilePreview'), 'error')
    return
  }
  previewItem.value = item
  previewOpen.value = true
}
watch(previewOpen, (open) => {
  if (open)
    return
  previewMediaRef.value?.pause()
})
async function downloadAsset(item: AdminAssetItem | null) {
  if (!item?.url) {
    notify(t('common.noFileDownload'), 'error')
    return
  }
  if (downloadingId.value === item.id)
    return
  downloadingId.value = item.id
  try {
    const res = await fetch(item.url)
    if (!res.ok)
      throw new Error('download failed')
    downloadBlob(await res.blob(), item.title || 'asset')
    notify(t('common.downloadStarted'))
  }
  catch {
    const a = document.createElement('a')
    a.href = item.url
    a.download = item.title || 'asset'
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }
  finally {
    downloadingId.value = null
  }
}
</script>

<template>
  <div class="console-container">
    <ManagePageHeader :page-title="t('asset.title')" :page-description="t('asset.description')" />

    <div class="mb-4 overflow-x-auto">
      <UTabs v-model="tab" :items="tabs" :content="false" class="w-max min-w-full sm:min-w-0" />
    </div>
    <AssetStorageOverview v-if="tab === 'overview'" />
    <AssetRetentionPolicy v-else-if="tab === 'policy'" />
    <AssetStorageActivity v-else-if="tab === 'activity'" />
    <AssetReconciliation v-else-if="tab === 'audit'" />
    <ManageFilterBar v-else @search="search" @reset="reset">
        <ManageFilterField :label="t('common.name')">
          <UInput icon="i-lucide-search" v-model="draft.title" :placeholder="t('asset.namePh')" class="w-full" @keyup.enter="search" />
        </ManageFilterField>
        <ManageFilterField :label="t('common.type')">
          <ManageSelect v-model="draft.type" :items="typeItems" value-key="value" class="w-full" />
        </ManageFilterField>
        <ManageFilterField :label="label('source')">
          <ManageSelect v-model="draft.source" :items="sourceItems" value-key="value" class="w-full" />
        </ManageFilterField>
        <ManageFilterField :label="t('asset.activity.user')">
          <UInput v-model="draft.user" inputmode="numeric" class="w-full" />
        </ManageFilterField>
    </ManageFilterBar>

    <div v-if="tab === 'items'" class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div v-if="loading && !listReady" class="flex min-h-72 flex-col items-center justify-center gap-3 text-zinc-500">
        <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" />
        <span class="text-sm">{{ t('common.loading') }}</span>
      </div>
      <UEmpty v-else-if="pageRows.length === 0" icon="i-lucide-image" :title="t('asset.empty')" :description="t('asset.emptyDesc')" class="min-h-72" />
      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th class="min-w-0 w-full px-4 py-3 text-left">{{ t('common.name') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.user') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.type') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ label('source') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ label('retained') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.createTime') }}</th>
                <th class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-zinc-50 px-4 py-3 text-left shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr v-for="item in pageRows" :key="item.id" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                <td class="max-w-0 w-full px-4 py-3 text-left">
                  <div class="flex min-w-0 items-center gap-3">
                    <button
                      type="button"
                      class="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-zinc-100 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700"
                      :disabled="!item.url"
                      @click="openPreview(item)"
                    >
                      <img
                        v-if="thumbUrl(item)"
                        :src="thumbUrl(item)"
                        alt=""
                        class="h-full w-full object-cover"
                        @error="thumbBroken[item.id] = true"
                      >
                      <UIcon
                        v-else
                        :name="item.type === 'video' ? 'i-lucide-clapperboard' : item.type === 'audio' ? 'i-lucide-audio-lines' : 'i-lucide-image'"
                        class="size-4 text-zinc-400"
                      />
                    </button>
                    <div class="min-w-0">
                      <div class="truncate font-medium" :title="item.title">{{ item.title }}</div>
                      <div class="truncate font-mono text-xs text-zinc-400" :title="objectKey(item.url)">#{{ item.id }} · {{ storageSize(item.size) }}</div>
                    </div>
                  </div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <div>{{ item.ownerName }}</div>
                  <div class="font-mono text-xs text-zinc-400">#{{ item.userId || '-' }}</div>
                  <div class="text-xs text-zinc-500">{{ item.teamId ? t('asset.activity.team') + ' #' + item.teamId : label('personal') }}</div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 text-zinc-500">{{ typeLabels[item.type] || item.type }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  {{ label(item.source) }}
                  <div class="max-w-48 truncate text-xs text-zinc-500" :title="item.projectName">
                    <template v-if="item.projectId">{{ item.projectName || label('project') }} #{{ item.projectId }}</template>
                    <template v-else>{{ label(item.projectProtected ? 'project' : 'unassigned') }}</template>
                  </div>
                  <span v-if="item.trashedProject" class="text-xs text-muted">{{ label(item.projectGroupId === -1 ? 'followTrash' : 'projectInTrash') }}</span>
                  <span v-else-if="item.projectId && !item.projectGroupId && !item.projectProtected" class="text-xs text-muted">{{ label('archived') }}</span>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UBadge v-if="item.inactive" color="neutral" variant="subtle">{{ t('asset.inactive') }}</UBadge>
                  <div v-else class="flex flex-col items-start gap-1">
                    <UBadge v-if="item.sourceRemovedAt" color="neutral" variant="subtle" :title="item.sourceRemovedAt">{{ item.removalReason === 'expired' ? label('expired') : t('asset.sourceRemoved') }}</UBadge>
                    <UBadge v-else color="success" variant="subtle">{{ t('common.normal') }}</UBadge>
                    <UBadge v-if="item.inLibrary" color="info" variant="subtle">{{ t('asset.inLibrary') }}</UBadge>
                  </div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <template v-if="item.projectProtected || item.draftHeld || item.references || (item.inLibrary && !item.inactive)">
                    <div v-if="item.inLibrary && !item.inactive">{{ label('saved') }}</div>
                    <div v-if="item.projectProtected">{{ label(item.trashedProject ? 'recoveryHold' : item.sourceRemovedAt ? 'expiredHold' : 'projectHold') }}</div>
                    <div v-if="item.draftHeld">{{ label('draftHold') }}</div>
                    <div v-if="item.references">{{ t('asset.retention.inUse', { n: item.references }) }}</div>
                  </template>
                  <div v-else-if="item.expiryPaused">{{ label('expiryPaused') }}</div>
                  <div v-else-if="item.recycleAfter && (item.sourceRemovedAt || item.source === 'media' || item.source === 'auxiliary')">{{ label('review') }} {{ item.recycleAfter }}</div>
                  <div v-else-if="item.expiresAt && !item.sourceRemovedAt">{{ label('expires') }} {{ item.expiresAt }}</div>
                  <div v-else>—</div>
                  <div class="text-xs text-zinc-500">{{ label(item.fileState) }}</div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 text-zinc-500">{{ item.createdAt }}</td>
                <td class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-4 py-3 text-left shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                  <div class="flex w-max flex-nowrap gap-1">
                    <UButton type="button" size="sm" variant="ghost" @click="openReferences(item)">{{ label('refs') }}</UButton>
                    <UButton type="button" size="sm" variant="soft" :disabled="!item.url" @click="openPreview(item)">{{ t('common.preview') }}</UButton>
                    <UButton type="button" size="sm" variant="soft" :loading="downloadingId === item.id" :disabled="!item.url || downloadingId === item.id" @click="downloadAsset(item)">
                      {{ downloadingId === item.id ? t('common.downloading') : t('common.download') }}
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

    <AssetReferences v-if="referenceItem && referencesOpen" v-model:open="referencesOpen" :asset="referenceItem" />
    <UModal v-model:open="previewOpen" :title="previewItem?.title || t('common.preview')" :ui="{ content: 'w-[min(96vw,52rem)]', footer: 'justify-end gap-2' }">
      <template #body>
        <div v-if="previewItem?.url" class="overflow-hidden">
          <video
            v-if="previewItem.type === 'video'"
            :key="previewItem.id"
            ref="previewMediaRef"
            :src="previewItem.url"
            controls
            playsinline
            class="max-h-[70vh] w-full rounded-lg bg-black"
          />
          <img
            v-else-if="previewItem.type === 'image'"
            :src="previewItem.url"
            :alt="previewItem.title"
            class="mx-auto max-h-[70vh] w-auto max-w-full rounded-lg"
          >
          <audio
            v-else-if="previewItem.type === 'audio'"
            :key="previewItem.id"
            ref="previewMediaRef"
            :src="previewItem.url"
            controls
            class="w-full"
          />
          <p v-else class="text-sm text-zinc-500">{{ t('common.noPreview') }}</p>
        </div>
      </template>
      <template #footer>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          :loading="previewItem ? downloadingId === previewItem.id : false"
          :disabled="!previewItem?.url || (previewItem ? downloadingId === previewItem.id : true)"
          @click="() => { void downloadAsset(previewItem) }"
        >
          <UIcon name="i-lucide-download" class="size-4" />
          {{ previewItem && downloadingId === previewItem.id ? t('common.downloading') : t('common.downloadOrigin') }}
        </UButton>
      </template>
    </UModal>
  </div>
</template>
