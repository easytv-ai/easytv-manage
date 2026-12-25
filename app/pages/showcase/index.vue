<script setup lang="ts">
import { adminCategoryApi, adminWorkApi, formatUnix, isOk, parsePaged } from '~/api/creative'
import { uploadAssetFile } from '~/api/asset'
import type { AdminShowcase } from '~/types/easytv-admin'
import { workStatusLabel } from '~/utils/work-status'
import { DEFAULT_WORK_COVER, resolveMediaUrl } from '~/utils/media'

const { t } = useI18n()
useHead({ title: () => t('showcase.pageTitle') })
definePageMeta({ layout: 'console' })

const { notify } = useNotifyToast()

const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const rows = ref<AdminShowcase[]>([])
const modes = ['manual', 'auto', 'blocked'] as const
const mode = ref<typeof modes[number]>('manual')
const modeTabs = computed(() => modes.map(value => ({ value, label: t(`showcase.${value}`) })))
const pendingId = ref(0)
const defaultFilters = { title: '', category: '__all__', status: '1' }
const draft = reactive({ ...defaultFilters })
const applied = ref({ ...draft })
const formOpen = ref(false)
const editing = ref<AdminShowcase | null>(null)
const form = reactive({ title: '', category: '', cover: '', sortOrder: 0 })
const errors = reactive({ title: '' })
const saving = ref(false)
const uploading = ref(false)
const coverFile = ref<File | null>(null)
const COVER_MAX_BYTES = 8 * 1024 * 1024
const COVER_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif']
let coverTicket = 0
const confirmOpen = ref(false)
const confirmAction = ref<'status' | 'delete' | 'batch-status' | 'batch-remove'>('status')
const confirmItem = ref<AdminShowcase | null>(null)
const confirming = ref(false)
const batchIds = ref<number[]>([])

/** 成片分类（后台「内容分类」维护） */
const categories = ref<string[]>([])
const categoryItems = computed(() => [
  { label: t('common.allCategories'), value: '__all__' },
  ...categories.value.map(name => ({ label: name, value: name })),
])
const formCategoryItems = computed(() => {
  const list = categories.value.map(name => ({ label: name, value: name }))
  if (form.category && !categories.value.includes(form.category))
    list.unshift({ label: form.category, value: form.category })
  return list
})
const statusItems = computed(() => [
  { label: t('common.allStatus'), value: '__all__' },
  { label: t('common.onShelf'), value: '1' },
  { label: t('common.offShelf'), value: '2' },
  { label: t('common.pendingReview'), value: '3' },
])

const pageRows = computed(() => rows.value)
const { selected, selectedSet, allSelected, someSelected, toggleAll, toggleOne, clearSelection } = useRowSelection(pageRows)
const selectedRows = computed(() => pageRows.value.filter(item => selectedSet.value.has(item.id)))
const selectedOnShelf = computed(() => selectedRows.value.filter(item => item.status === 1))
/** 接口原始字段，编辑回填用 */
const raws = new Map<number, any>()

function toRow(item: any): AdminShowcase {
  raws.set(item.id, item)
  return {
    id: item.id,
    title: item.title,
    authorName: item.author?.nickname || `#${item.user_id}`,
    recommendation: item.recommendation,
    category: item.category || '',
    cover: resolveMediaUrl(item.cover_url) || DEFAULT_WORK_COVER,
    likes: Number(item.like_count) || 0,
    status: item.status,
    sortOrder: Number(item.sort_order) || 0,
    createdAt: formatUnix(item.published_at || item.created_at),
  }
}

async function loadCategories() {
  const raw = await adminCategoryApi.list({ scope: 'work', status: 1 })
  const parsed = parsePaged(raw)
  if (parsed)
    categories.value = parsed.items.map((item: any) => String(item.name))
}

let listRequest = 0
const fetchList = useClientListFetch(async () => {
  const request = ++listRequest
  beginListLoad()
  try {
    const raw = await adminWorkApi.list({
      page: page.value,
      page_size: pageSize.value,
      featured: mode.value === 'manual' ? 1 : 0,
      recommend_blocked: mode.value === 'blocked' ? 1 : 0,
      keyword: applied.value.title || undefined,
      category: applied.value.category === '__all__' ? undefined : applied.value.category,
      status: applied.value.status === '__all__' ? undefined : applied.value.status,
    })
    if (request !== listRequest)
      return
    const parsed = parsePaged(raw)
    if (!parsed) {
      rows.value = []
      total.value = 0
      notify(raw?.message ?? t('showcase.loadFail'), 'error')
      return
    }
    total.value = parsed.total
    const lastPage = Math.max(1, Math.ceil(parsed.total / pageSize.value))
    if (page.value > lastPage) {
      page.value = lastPage
      return
    }
    raws.clear()
    rows.value = parsed.items.map(toRow)
    markListReady()
  }
  finally {
    if (request === listRequest)
      loading.value = false
  }
})

onMounted(() => {
  void loadCategories()
  void fetchList()
})
watch([page, pageSize], ([, size], [, prevSize]) => {
  if (size !== prevSize)
    page.value = 1
  void fetchList(`${page.value}-${pageSize.value}-${listRequest}`)
})

function search() {
  applied.value = { title: draft.title.trim(), category: draft.category, status: draft.status }
  if (page.value !== 1)
    page.value = 1
  else
    void fetchList(`s-${listRequest}`)
}

function reset() {
  Object.assign(draft, defaultFilters)
  search()
}

function switchMode(value: string | number) {
  const next = modes.find(key => key === value)
  if (!next || next === mode.value)
    return
  mode.value = next
  clearSelection()
  rows.value = []
  total.value = 0
  reset()
}

async function changeRecommendation(item: AdminShowcase, action: 'stop' | 'resume' | 'promote') {
  if (pendingId.value)
    return
  pendingId.value = item.id
  try {
    const raw = await adminWorkApi.update(item.id, action === 'promote'
      ? { featured: 1 }
      : { recommend_blocked: action === 'stop' })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(t('showcase.updated'))
    clearSelection()
    await fetchList(`r-${Date.now()}`)
  }
  finally {
    pendingId.value = 0
  }
}

// ---- 加入精选：从已发布作品里挑 ----
const PICK_PAGE_SIZE = 18
const pickOpen = ref(false)
const pickLoading = ref(false)
const pickLoadingMore = ref(false)
const pickKeyword = ref('')
const pickCategory = ref('__all__')
const pickRows = ref<AdminShowcase[]>([])
const pickTotal = ref(0)
const pickedIds = ref<number[]>([])
const picking = ref<number | null>(null)
const pickScrollEl = ref<HTMLElement | null>(null)
const pickSentinel = ref<HTMLElement | null>(null)

/** 已加入的作品不再属于 featured=0 结果集，分页偏移要按「列表里还没加入的条数」算 */
const pickUnpickedCount = computed(() => pickRows.value.length - pickedIds.value.length)
const pickHasMore = computed(() => pickUnpickedCount.value < pickTotal.value)

async function fetchPickPage(pageNo: number) {
  const raw = await adminWorkApi.list({
    page: pageNo,
    page_size: PICK_PAGE_SIZE,
    status: 1,
    featured: 0,
    recommend_blocked: 0,
    keyword: pickKeyword.value.trim() || undefined,
    category: pickCategory.value === '__all__' ? undefined : pickCategory.value,
  })
  const parsed = parsePaged(raw)
  if (!parsed)
    notify(raw?.message ?? t('showcase.workLoadFail'), 'error')
  return parsed
}

async function loadPick() {
  pickLoading.value = true
  pickedIds.value = []
  try {
    const parsed = await fetchPickPage(1)
    pickRows.value = parsed ? parsed.items.map(toRow) : []
    pickTotal.value = parsed?.total ?? 0
    pickScrollEl.value?.scrollTo({ top: 0 })
  }
  finally {
    pickLoading.value = false
  }
}

async function loadMorePick() {
  if (pickLoading.value || pickLoadingMore.value || !pickHasMore.value)
    return
  pickLoadingMore.value = true
  try {
    const parsed = await fetchPickPage(Math.floor(pickUnpickedCount.value / PICK_PAGE_SIZE) + 1)
    if (!parsed)
      return
    const seen = new Set(pickRows.value.map(row => row.id))
    const fresh = parsed.items.map(toRow).filter(row => !seen.has(row.id))
    pickRows.value.push(...fresh)
    pickTotal.value = fresh.length ? parsed.total : pickUnpickedCount.value
    if (!fresh.length)
      return
  }
  finally {
    pickLoadingMore.value = false
  }
  await nextTick()
  if (isPickSentinelNear())
    void loadMorePick()
}

function isPickSentinelNear() {
  const el = pickSentinel.value
  const root = pickScrollEl.value
  if (!el || !root)
    return false
  return el.getBoundingClientRect().top - root.getBoundingClientRect().bottom < 160
}

let pickObserver: IntersectionObserver | null = null
watch(pickSentinel, (el) => {
  pickObserver?.disconnect()
  if (!el)
    return
  pickObserver = new IntersectionObserver((entries) => {
    if (entries[0]?.isIntersecting)
      void loadMorePick()
  }, { root: pickScrollEl.value as any, rootMargin: '160px' })
  pickObserver.observe(el as any)
})
onBeforeUnmount(() => pickObserver?.disconnect())

function clearPickKeyword() {
  pickKeyword.value = ''
  void loadPick()
}

function openPick() {
  // 作者可能已在其他窗口重新上架，打开候选时也同步当前精选页。
  void fetchList(`pick-${listRequest}`)
  pickKeyword.value = ''
  pickCategory.value = '__all__'
  pickOpen.value = true
  void loadPick()
}

function isPicked(item: AdminShowcase) {
  return pickedIds.value.includes(item.id)
}

async function pick(item: AdminShowcase) {
  if (picking.value || isPicked(item))
    return
  picking.value = item.id
  try {
    const raw = await adminWorkApi.update(item.id, { featured: 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(t('showcase.addedNamed', { name: item.title }), 'success')
    pickedIds.value.push(item.id)
    pickTotal.value = Math.max(0, pickTotal.value - 1)
    await fetchList(`p-${Date.now()}`)
  }
  finally {
    picking.value = null
  }
}

function openEdit(item: AdminShowcase) {
  editing.value = item
  coverTicket += 1
  uploading.value = false
  coverFile.value = null
  const raw = raws.get(item.id) ?? {}
  Object.assign(form, { title: item.title, category: item.category, cover: raw.cover_url ?? '', sortOrder: item.sortOrder })
  errors.title = ''
  formOpen.value = true
}

function validate() {
  errors.title = form.title.trim() ? '' : t('showcase.titleRequired')
  return !errors.title
}

function clearCover() {
  if (saving.value || uploading.value)
    return
  coverFile.value = null
  form.cover = ''
}

async function onCoverFile(value: File | File[] | null | undefined) {
  if (saving.value || uploading.value)
    return
  const file = Array.isArray(value) ? (value[0] ?? null) : (value ?? null)
  coverFile.value = file
  if (!file)
    return
  const ext = `.${(file.name.split('.').pop() || '').toLowerCase()}`
  if (!COVER_EXTS.includes(ext)) {
    coverFile.value = null
    notify(t('common.imageTypeOnly'), 'error')
    return
  }
  if (file.size > COVER_MAX_BYTES) {
    coverFile.value = null
    notify(t('common.imageTooLarge', { n: 8 }), 'error')
    return
  }
  const ticket = ++coverTicket
  uploading.value = true
  try {
    const url = await uploadAssetFile(file)
    if (ticket !== coverTicket)
      return
    form.cover = url
    coverFile.value = null
    notify(t('common.coverUploaded'))
  }
  catch (error: unknown) {
    if (ticket !== coverTicket)
      return
    coverFile.value = null
    notify((error instanceof Error && error.message) || t('common.uploadFail'), 'error')
  }
  finally {
    if (ticket === coverTicket)
      uploading.value = false
  }
}

async function submit() {
  if (saving.value || uploading.value || !validate() || !editing.value)
    return
  saving.value = true
  try {
    const raw = await adminWorkApi.update(editing.value.id, {
      title: form.title.trim(),
      category: form.category,
      cover_url: form.cover.trim(),
      sort_order: Number(form.sortOrder) || 0,
    })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.saveFail'), 'error')
      return
    }
    notify(t('showcase.updated'))
    formOpen.value = false
    await fetchList(`f-${Date.now()}`)
  }
  finally {
    saving.value = false
  }
}

function requestConfirm(item: AdminShowcase, action: 'status' | 'delete') {
  confirmItem.value = item
  confirmAction.value = action
  confirmOpen.value = true
}
function requestBatch(action: 'status' | 'remove') {
  const targets = action === 'status' ? selectedOnShelf.value : selectedRows.value
  if (!targets.length || confirming.value)
    return
  batchIds.value = targets.map(item => item.id)
  confirmItem.value = null
  confirmAction.value = action === 'status' ? 'batch-status' : 'batch-remove'
  confirmOpen.value = true
}
const confirmTitle = computed(() => {
  if (confirmAction.value === 'batch-remove')
    return t('showcase.confirmBatchRemove')
  if (confirmAction.value === 'batch-status')
    return t('showcase.confirmBatchOff')
  if (confirmAction.value === 'delete')
    return t('showcase.confirmRemove')
  return t('showcase.confirmStatus', { action: confirmItem.value?.status === 1 ? t('common.takeDown') : t('communityAudit.submitReview') })
})
const confirmTone = computed(() => {
  if (confirmAction.value === 'delete' || confirmAction.value === 'batch-remove')
    return 'error' as const
  if (confirmAction.value === 'batch-status' || confirmItem.value?.status === 1)
    return 'warning' as const
  return 'success' as const
})
async function confirmBatch() {
  const ids = [...batchIds.value]
  const action = confirmAction.value
  if (!ids.length)
    return
  confirming.value = true
  try {
    const { ok, fail, failed } = await runLimited(ids, 4, async (id) => {
      const raw = action === 'batch-remove'
        ? await adminWorkApi.update(id, { featured: 0 })
        : await adminWorkApi.setStatus(id, 2)
      return isOk(raw)
    })
    if (!ok) {
      notify(t('common.batchFail'), 'error')
      return
    }
    const done = action === 'batch-remove'
      ? t('showcase.batchRemoved', { n: ok })
      : t('showcase.batchOffShelf', { n: ok })
    notify(fail ? t('common.batchPartialKept', { ok, fail }) : done, fail ? 'warning' : 'success')
    confirmOpen.value = false
    clearSelection()
    await fetchList(`b-${Date.now()}`)
    // 没成功的留着选中，方便看是哪几条、直接再点一次
    if (failed.length)
      selected.value = failed
  }
  finally {
    confirming.value = false
  }
}
async function confirm() {
  if (confirmAction.value === 'batch-remove' || confirmAction.value === 'batch-status') {
    await confirmBatch()
    return
  }
  if (!confirmItem.value)
    return
  confirming.value = true
  try {
    const item = confirmItem.value
    const raw = confirmAction.value === 'delete'
      ? await adminWorkApi.update(item.id, { featured: 0 })
      : await adminWorkApi.setStatus(item.id, item.status === 1 ? 2 : 1)
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(confirmAction.value === 'delete' ? t('showcase.removed') : (item.status === 1 ? t('showcase.offShelf') : t('communityAudit.submitted')))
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
    <ManagePageHeader :page-title="t('showcase.title')" :page-description="t(`showcase.${mode}Hint`)">
      <template #actions>
        <UButton type="button" icon="i-lucide-plus" @click="openPick">{{ t('showcase.create') }}</UButton>
      </template>
    </ManagePageHeader>

    <div class="mb-4 overflow-x-auto">
      <UTabs
        :model-value="mode"
        :items="modeTabs"
        :content="false"
        class="w-max min-w-full sm:min-w-80"
        @update:model-value="switchMode"
      />
    </div>

    <ManageFilterBar @search="search" @reset="reset">
        <ManageFilterField :label="t('showcase.colTitle')">
          <UInput icon="i-lucide-search" v-model="draft.title" :placeholder="t('showcase.filterTitlePh')" class="w-full" @keyup.enter="search" />
        </ManageFilterField>
        <ManageFilterField :label="t('common.category')">
          <ManageSelect v-model="draft.category" :items="categoryItems" value-key="value" class="w-full" />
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
      <UEmpty v-else-if="pageRows.length === 0" icon="i-lucide-film" :title="mode === 'manual' ? t('showcase.empty') : t('showcase.noMatchWork')" :description="mode === 'manual' ? t('showcase.emptyDesc') : t('showcase.tryFilter')" class="min-h-72" />
      <template v-else>
        <ManageSelectionBar v-if="selected.length" :count="selected.length" @clear="clearSelection">
          <UButton
            type="button"
            size="sm"
            variant="soft"
            color="warning"
            :disabled="!selectedOnShelf.length || confirming"
            @click="requestBatch('status')"
          >
            {{ t('showcase.batchTakeDown') }}{{ selectedOnShelf.length ? ` (${selectedOnShelf.length})` : '' }}
          </UButton>
          <UButton v-if="mode === 'manual'" type="button" size="sm" variant="soft" color="error" :disabled="confirming" @click="requestBatch('remove')">
            {{ t('showcase.batchRemove') }} ({{ selected.length }})
          </UButton>
        </ManageSelectionBar>
        <div class="showcase-list overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UCheckbox
                    :model-value="allSelected ? true : someSelected ? 'indeterminate' : false"
                    :aria-label="t('common.selectAll')"
                    @update:model-value="toggleAll"
                  />
                  <span class="compact-label">{{ t('common.selectAll') }}</span>
                </th>
                <th v-if="mode !== 'blocked'" class="w-[1%] whitespace-nowrap px-4 py-3">{{ mode === 'manual' ? t('common.sort') : t('showcase.score') }}</th>
                <th class="min-w-0 w-full px-4 py-3 text-left">{{ t('showcase.colTitle') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('showcase.authorName') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.category') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('showcase.colLikes') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
                <th class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-zinc-50 px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr v-for="item in pageRows" :key="item.id" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UCheckbox
                    :model-value="selectedSet.has(item.id)"
                    :aria-label="t('common.selectRow')"
                    @update:model-value="toggleOne(item.id, $event === true)"
                  />
                </td>
                <td v-if="mode === 'manual'" class="work-score w-[1%] whitespace-nowrap px-4 py-3 tabular-nums">
                  <span class="compact-label">{{ t('common.sort') }}</span>{{ item.sortOrder }}
                </td>
                <td v-else-if="mode === 'auto'" class="work-score w-[1%] whitespace-nowrap px-4 py-3 tabular-nums">
                  <span class="compact-label">{{ t('showcase.score') }}</span>
                  <template v-if="item.status === 1 && item.recommendation">
                    <div class="flex items-center gap-2">
                      <span class="font-medium">{{ item.recommendation.score.toFixed(2) }}</span>
                      <UBadge v-if="item.recommendation.new" size="sm" variant="subtle">{{ t('showcase.fresh') }}</UBadge>
                    </div>
                    <div class="mt-1 text-xs text-muted">{{ t('showcase.reach', { n: item.recommendation.impressions }) }}</div>
                    <div v-if="item.recommendation.home_rank" class="mt-1 text-xs text-primary">{{ t('showcase.homeRank', { n: item.recommendation.home_rank }) }}</div>
                  </template>
                  <template v-else>—</template>
                </td>
                <td class="work-title max-w-0 w-full px-4 py-3 text-left">
                  <div class="flex min-w-0 items-center gap-3">
                    <div class="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200 sm:h-16 sm:w-28 dark:bg-zinc-800 dark:ring-zinc-700">
                      <img :src="item.cover || DEFAULT_WORK_COVER" alt="" class="h-full w-full object-cover">
                    </div>
                    <div class="min-w-0">
                      <div class="truncate font-medium" :title="item.title">{{ item.title }}</div>
                      <div class="mt-0.5 font-mono text-xs text-muted">#{{ item.id }}</div>
                    </div>
                  </div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3"><div class="max-w-32 truncate" :title="item.authorName">{{ item.authorName }}</div></td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3"><div class="max-w-28 truncate" :title="item.category">{{ item.category || '—' }}</div></td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 tabular-nums"><span class="compact-label">{{ t('showcase.colLikes') }}</span>{{ item.likes.toLocaleString() }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UBadge :color="item.status === 1 ? 'success' : 'neutral'" variant="subtle">{{ t(workStatusLabel(item.status)) }}</UBadge>
                </td>
                <td class="work-actions sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                  <div class="flex w-max flex-nowrap gap-1">
                    <UButton v-if="mode === 'manual'" type="button" size="sm" variant="soft" @click="openEdit(item)">{{ t('common.edit') }}</UButton>
                    <UButton v-if="mode === 'auto' && item.status === 1" type="button" size="sm" variant="soft" :disabled="!!pendingId" @click="changeRecommendation(item, 'promote')">{{ t('showcase.joinFeatured') }}</UButton>
                    <UButton type="button" size="sm" variant="soft" color="neutral" :disabled="!!pendingId" @click="changeRecommendation(item, mode === 'blocked' ? 'resume' : 'stop')">
                      {{ mode === 'blocked' ? t('showcase.resume') : t('showcase.stop') }}
                    </UButton>
                    <UButton v-if="item.status === 1 || item.status === 2 || item.status === -1" type="button" size="sm" variant="soft" :color="item.status === 1 ? 'warning' : 'success'" @click="requestConfirm(item, 'status')">
                      {{ item.status === 1 ? t('common.takeDown') : t('communityAudit.submitReview') }}
                    </UButton>
                    <UButton v-if="mode === 'manual'" type="button" size="sm" variant="soft" color="error" @click="requestConfirm(item, 'delete')">{{ t('showcase.removeFeatured') }}</UButton>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ConsoleTablePagination v-model:page="page" v-model:page-size="pageSize" :total="total" />
      </template>
    </div>

    <UModal
      v-model:open="pickOpen"
      :description="t('showcase.pickClickHint')"
      :ui="{
        content: 'manage-editor w-[58rem] max-w-[calc(100vw-1rem)] sm:max-w-[calc(100vw-3rem)]',
        title: 'flex items-center gap-2.5 text-lg sm:text-xl',
        body: 'flex min-h-0 flex-col p-0 sm:p-0',
        footer: 'shrink-0 justify-between gap-2',
      }"
    >
      <template #title>
        <UIcon name="i-lucide-clapperboard" class="size-5 text-primary" />
        {{ t('showcase.pickTitle') }}
      </template>
      <template #body>
        <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-default bg-blue-50/50 px-4 py-3 sm:px-6 dark:bg-zinc-900">
          <UInput
            v-model="pickKeyword"
            icon="i-lucide-search"
            :placeholder="t('showcase.searchEnter')"
            class="min-w-0 basis-full sm:flex-1"
            :ui="{ trailing: 'pe-1' }"
            @keyup.enter="loadPick"
          >
            <template v-if="pickKeyword" #trailing>
              <UButton type="button" color="neutral" variant="link" size="sm" icon="i-lucide-x" :aria-label="t('showcase.clearKeyword')" @click="clearPickKeyword" />
            </template>
          </UInput>
          <ManageSelect v-model="pickCategory" :items="categoryItems" value-key="value" class="flex-1 sm:w-40 sm:flex-none" @update:model-value="loadPick" />
          <UButton type="button" class="h-11 px-4 sm:h-10" :loading="pickLoading" @click="loadPick">{{ t('common.search') }}</UButton>
        </div>

        <div ref="pickScrollEl" class="h-[min(62vh,38rem)] overflow-y-auto px-4 py-4 sm:px-6">
          <div v-if="pickLoading" class="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div v-for="n in 6" :key="n" class="overflow-hidden rounded-xl ring-1 ring-default">
              <USkeleton class="aspect-video w-full rounded-none" />
              <div class="space-y-2 p-3">
                <USkeleton class="h-4 w-3/4" />
                <USkeleton class="h-3 w-1/2" />
              </div>
            </div>
          </div>

          <UEmpty
            v-else-if="pickRows.length === 0"
            icon="i-lucide-film"
            :title="pickKeyword || pickCategory !== '__all__' ? t('showcase.noMatchWork') : t('showcase.noPickWork')"
            :description="pickKeyword || pickCategory !== '__all__' ? t('showcase.tryFilter') : t('showcase.emptyPublished')"
            class="h-full"
          />

          <template v-else>
            <div class="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <button
                v-for="item in pickRows"
                :key="item.id"
                type="button"
                class="group overflow-hidden rounded-xl bg-default text-left ring-1 transition-shadow duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed"
                :class="isPicked(item) ? 'ring-success/60' : 'ring-default hover:ring-2 hover:ring-primary/60'"
                :disabled="isPicked(item) || !!picking"
                @click="pick(item)"
              >
                <div class="relative aspect-video overflow-hidden bg-elevated">
                  <img :src="item.cover" alt="" loading="lazy" class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105">
                  <span v-if="item.category" class="absolute left-2 top-2 rounded-md bg-zinc-950/75 px-1.5 py-0.5 text-xs text-white">{{ item.category }}</span>
                  <span class="absolute bottom-2 left-2 flex items-center gap-1 rounded-md bg-zinc-950/75 px-1.5 py-0.5 text-xs tabular-nums text-white">
                    <UIcon name="i-lucide-heart" class="size-3" />{{ item.likes.toLocaleString() }}
                  </span>

                  <div v-if="picking === item.id" class="absolute inset-0 flex items-center justify-center bg-zinc-950/50 text-sm text-white">
                    <UIcon name="i-lucide-loader-circle" class="mr-1.5 size-4 animate-spin" />{{ t('showcase.adding') }}
                  </div>
                  <div v-else-if="isPicked(item)" class="absolute inset-0 flex items-center justify-center bg-success/75 text-sm font-medium text-white">
                    <UIcon name="i-lucide-circle-check" class="mr-1.5 size-5" />{{ t('showcase.addedBadge') }}
                  </div>
                  <div v-else class="absolute inset-0 flex items-center justify-center bg-zinc-950/40 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span class="flex items-center gap-1 rounded-lg bg-primary px-3.5 py-1.5 text-sm font-medium text-inverted">
                      <UIcon name="i-lucide-plus" class="size-4" />{{ t('showcase.joinFeatured') }}
                    </span>
                  </div>
                </div>
                <div class="p-3">
                  <p class="truncate text-sm font-medium text-highlighted" :title="item.title">{{ item.title }}</p>
                  <p class="mt-0.5 truncate text-xs text-muted">#{{ item.id }} · {{ item.authorName }} · {{ item.createdAt }}</p>
                </div>
              </button>
            </div>

            <div ref="pickSentinel" class="flex h-12 items-center justify-center text-xs text-muted">
              <template v-if="pickLoadingMore">
                <UIcon name="i-lucide-loader-circle" class="mr-1.5 size-4 animate-spin" />{{ t('common.loading') }}
              </template>
              <template v-else-if="!pickHasMore">{{ t('showcase.noMore') }}</template>
            </div>
          </template>
        </div>
      </template>
      <template #footer>
        <p class="text-sm text-muted">
          <template v-if="pickedIds.length">{{ t('showcase.pickedNow', { n: pickedIds.length }) }}</template>
          <template v-else>{{ t('showcase.remainPick', { n: pickTotal }) }}</template>
        </p>
        <UButton type="button" class="h-11 px-5 sm:h-10" :color="pickedIds.length ? 'primary' : 'neutral'" :variant="pickedIds.length ? 'solid' : 'outline'" @click="pickOpen = false">
          {{ pickedIds.length ? t('showcase.done') : t('common.close') }}
        </UButton>
      </template>
    </UModal>

    <ManageEditorModal
      v-model:open="formOpen"
      :title="t('showcase.editTitle')"
      icon="i-lucide-clapperboard"
      :record="editing"
      :saving="saving"
      :uploading="uploading"
      compact
      @save="submit"
    >
      <UFormField :label="t('showcase.colTitle')" required :error="errors.title || undefined">
        <UInput v-model="form.title" maxlength="40" :placeholder="t('showcase.titlePh')" class="w-full" />
      </UFormField>
      <UFormField :label="t('showcase.authorName')">
        <UInput :model-value="editing?.authorName ?? ''" icon="i-lucide-user-round" disabled class="w-full" />
      </UFormField>
      <UFormField :label="t('common.category')">
        <ManageSelect v-model="form.category" :items="formCategoryItems" value-key="value" :placeholder="t('showcase.categoryPick')" class="w-full" />
      </UFormField>
      <UFormField :label="t('showcase.colWeight')" :hint="t('showcase.weightHint')">
        <UInputNumber v-model="form.sortOrder" :min="0" class="w-full" />
      </UFormField>
      <template #side>
        <ManageMediaField
          v-model="form.cover"
          :label="t('common.cover')"
          :file="coverFile"
          :uploading="uploading"
          :disabled="saving || uploading"
          :description="t('banner.coverHint')"
          :placeholder="t('common.pasteUrl')"
          :help="t('showcase.coverHintEmpty')"
          @select="onCoverFile"
          @clear="clearCover"
        />
      </template>
    </ManageEditorModal>

    <ManageConfirmModal
      v-model:open="confirmOpen"
      :title="confirmTitle"
      :tone="confirmTone"
      :icon="confirmAction === 'delete' || confirmAction === 'batch-remove' ? 'i-lucide-star-off' : ''"
      :loading="confirming"
      @confirm="confirm"
    >
      <template v-if="confirmAction === 'batch-remove'">{{ t('showcase.confirmBatchRemoveBody', { n: batchIds.length }) }}</template>
      <template v-else-if="confirmAction === 'batch-status'">{{ t('showcase.confirmBatchOffBody', { n: batchIds.length }) }}</template>
      <template v-else-if="confirmAction === 'delete'">{{ t('showcase.removeAsk', { name: confirmItem?.title }) }}</template>
      <template v-else>{{ t('showcase.statusAsk', { action: confirmItem?.status === 1 ? t('common.takeDown') : t('communityAudit.submitReview'), name: confirmItem?.title, extra: confirmItem?.status === 1 ? t('showcase.confirmWarn') : '' }) }}</template>
    </ManageConfirmModal>
  </div>
</template>

<style scoped>
.showcase-list { container-type: inline-size; }
.compact-label { display: none; }
.showcase-list td.work-title { min-width: 18rem; }

/* 侧栏会占用桌面宽度，按列表的实际可用空间切换布局。 */
@container (width < 68rem) {
  .showcase-list :is(table, thead, tbody) { display: block; }
  .showcase-list tr {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
  }
  .showcase-list :is(td, th) {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0;
    width: auto;
    font-size: 0.8125rem;
  }
  .showcase-list th:not(:first-child) { display: none; }
  .showcase-list .compact-label { display: inline; color: var(--ui-text-muted); }
  .showcase-list td.work-title {
    order: -1;
    flex: 1 1 calc(100% - 2rem);
    min-width: 0;
    max-width: none;
    font-size: 0.875rem;
  }
  .showcase-list td:first-child { order: -2; }
  .showcase-list td.work-score {
    order: 1;
    flex-basis: 100%;
    flex-wrap: wrap;
    column-gap: 0.625rem;
  }
  .work-score > div { margin-top: 0; }
  .showcase-list td.work-actions {
    order: 2;
    position: static;
    box-shadow: none;
    max-width: 100%;
  }
  .work-actions > div { width: auto; flex-wrap: wrap; gap: 0.5rem; }
}
@container (40rem <= width < 68rem) {
  .showcase-list td.work-title { flex-basis: 18rem; }
  .showcase-list td.work-score { flex: 1 1 calc(100% - 24rem); }
  .showcase-list td.work-actions { margin-left: auto; }
}
</style>
