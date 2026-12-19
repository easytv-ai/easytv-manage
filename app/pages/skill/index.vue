<script setup lang="ts">
import { adminCategoryApi, adminSkillApi, formatUnix, isOk, parsePaged } from '~/api/creative'
import { uploadAssetFile } from '~/api/asset'
import type { AdminSkill } from '~/types/easytv-admin'
import { DEFAULT_WORK_COVER, resolveMediaUrl } from '~/utils/media'

const { t } = useI18n()
useHead({ title: () => t('skill.pageTitle') })
definePageMeta({ layout: 'console' })

const { notify } = useNotifyToast()

const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const rows = ref<AdminSkill[]>([])
const draft = reactive({ title: '', category: '__all__', status: '__all__', source: '__all__', reviewStatus: '__all__' })
const applied = ref({ ...draft })
/** all 模板管理；pending 待审核队列（固定 source=user + review_status=1） */
const tab = ref<'all' | 'pending'>(useRoute().query.tab === 'pending' ? 'pending' : 'all')
const tabItems = computed(() => [
  { label: t('skill.review.tabAll'), value: 'all' },
  { label: t('skill.review.tabPending'), value: 'pending' },
])
const formOpen = ref(false)
const editing = ref<AdminSkill | null>(null)
const form = reactive({ title: '', authorName: '', category: '', cover: '', description: '', guide: '', videoUrl: '', sortOrder: 0 })
/** 这条技能原先只有提示词模板。保存时清掉模板，正文改记在技能指令里。 */
const clearLegacyPrompt = ref(false)
const errors = reactive({ title: '', authorName: '', category: '', description: '', guide: '' })
const saving = ref(false)
const uploadingCover = ref(false)
const uploadingVideo = ref(false)
const uploading = computed(() => uploadingCover.value || uploadingVideo.value)
const coverFile = ref<File | null>(null)
const videoFile = ref<File | null>(null)
const COVER_MAX_BYTES = 8 * 1024 * 1024
const VIDEO_MAX_BYTES = 50 * 1024 * 1024
const COVER_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif']
const VIDEO_EXTS = ['.mp4', '.webm']
let mediaTicket = 0
const confirmOpen = ref(false)
const confirmAction = ref<'status' | 'delete' | 'unpublish'>('status')
const confirmItem = ref<AdminSkill | null>(null)
const confirming = ref(false)

// ---- 审核 ----
const reviewStatusItems = computed(() => [
  { label: t('skill.review.allStatus'), value: '__all__' },
  { label: t('skill.review.status0'), value: '0' },
  { label: t('skill.review.status1'), value: '1' },
  { label: t('skill.review.status2'), value: '2' },
  { label: t('skill.review.status3'), value: '3' },
])
const reviewBadgeColor = (rs: number) => rs === 2 ? 'success' : rs === 1 ? 'warning' : rs === 3 ? 'error' : 'neutral'
/** 原始行保留给审核抽屉（prompt / video_url / author 等） */
const rawItems = new Map<number, Record<string, any>>()
const drawerOpen = ref(false)
const drawerSkill = ref<Record<string, any> | null>(null)
const rejectOpen = ref(false)
type ReviewTarget = Pick<AdminSkill, 'id' | 'title' | 'reviewToken'>
const rejectItem = ref<ReviewTarget | null>(null)
const rejectRemark = ref('')
const rejectError = ref('')
const rejecting = ref(false)

const skillCategories = ref<string[]>([])
const categoryOptions = computed(() => skillCategories.value.map(name => ({ label: name, value: name })))
const categoryItems = computed(() => [
  { label: t('common.allCategories'), value: '__all__' },
  ...categoryOptions.value,
])
const formCategoryItems = computed(() => {
  const current = editing.value?.category
  if (current && !skillCategories.value.includes(current))
    return [{ label: current, value: current }, ...categoryOptions.value]
  return categoryOptions.value
})
const statusItems = computed(() => [
  { label: t('common.allStatus'), value: '__all__' },
  { label: t('common.onShelf'), value: '1' },
  { label: t('common.offShelf'), value: '2' },
])
const sourceItems = computed(() => [
  { label: t('common.allSources'), value: '__all__' },
  { label: t('common.official'), value: 'official' },
  { label: t('common.userPrivate'), value: 'user' },
])

const pageRows = computed(() => rows.value)

/** 原始 cover_url 保留，编辑回填用 */
const rawCovers = new Map<number, string>()

function toRow(item: any): AdminSkill {
  rawCovers.set(item.id, item.cover_url || '')
  rawItems.set(item.id, item)
  return {
    id: item.id,
    title: item.title,
    authorName: item.author_name || '',
    category: item.category || '',
    cover: resolveMediaUrl(item.cover_url) || DEFAULT_WORK_COVER,
    uses: Number(item.uses) || 0,
    graphNodes: Number(item.graph_nodes) || 0,
    status: item.status === 2 ? 2 : 1,
    createdAt: formatUnix(item.created_at),
    userId: Number(item.user_id) || 0,
    reviewStatus: Number(item.review_status) || 0,
    reviewRemark: item.review_remark || '',
    reviewToken: item.review_token || '',
    isPublished: item.is_published ?? Number(item.review_status) === 2,
    pendingVersionId: Number(item.pending_version_id) || 0,
    publishedVersionId: Number(item.published_version_id) || 0,
    revenueShare: Number(item.revenue_share) || 0,
    callsTotal: Number(item.calls_total) || 0,
    revenueTotal: Number(item.revenue_total) || 0,
  }
}

const fetchList = useClientListFetch(async () => {
  beginListLoad()
  try {
    const pending = tab.value === 'pending'
    const raw = await adminSkillApi.list({
      page: page.value,
      page_size: pageSize.value,
      keyword: applied.value.title || undefined,
      category: applied.value.category === '__all__' ? undefined : applied.value.category,
      status: pending || applied.value.status === '__all__' ? undefined : applied.value.status,
      source: pending ? 'user' : (applied.value.source === 'official' || applied.value.source === 'user' ? applied.value.source : undefined),
      review_status: pending ? 1 : (applied.value.reviewStatus === '__all__' ? undefined : applied.value.reviewStatus),
    })
    const parsed = parsePaged(raw)
    if (!parsed) {
      rows.value = []
      total.value = 0
      notify(raw?.message ?? t('skill.loadFail'), 'error')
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

async function loadCategories() {
  try {
    const raw = await adminCategoryApi.list({ scope: 'skill', status: 1 })
    const parsed = parsePaged<{ name: string }>(raw)
    if (!parsed) {
      notify(raw?.message || t('category.loadFail'), 'error')
      return
    }
    skillCategories.value = parsed.items.map(item => item.name)
  }
  catch {
    notify(t('category.loadFail'), 'error')
  }
}

onMounted(() => {
  void loadCategories()
  void fetchList()
})
watch([page, pageSize], ([, size], [, prevSize]) => {
  if (size !== prevSize)
    page.value = 1
  void fetchList(`${page.value}-${pageSize.value}`)
})

function search() {
  applied.value = { title: draft.title.trim(), category: draft.category, status: draft.status, source: draft.source, reviewStatus: draft.reviewStatus }
  page.value = 1
  void fetchList(`s-${Date.now()}`)
}
function reset() {
  Object.assign(draft, { title: '', category: '__all__', status: '__all__', source: '__all__', reviewStatus: '__all__' })
  search()
}
watch(tab, () => {
  page.value = 1
  void fetchList(`t-${tab.value}-${Date.now()}`)
})
function openReview(item: AdminSkill) {
  drawerSkill.value = rawItems.get(item.id) ?? null
  drawerOpen.value = !!drawerSkill.value
}
async function quickApprove(item: AdminSkill) {
  if (!item.reviewToken) {
    notify(t('skill.review.refresh'), 'error')
    return
  }
  const raw = await adminSkillApi.review(item.id, { action: 'approve', review_token: item.reviewToken })
  if (!isOk(raw)) {
    notify(raw?.message ?? t('common.saveFail'), 'error')
    return
  }
  notify(raw?.message || t('skill.review.approved'))
  await fetchList(`r-${Date.now()}`)
}
function openReject(target: ReviewTarget) {
  if (!target.reviewToken) {
    notify(t('skill.review.refresh'), 'error')
    return
  }
  // 固定打开驳回框时的审核批次，刷新列表不能让旧对话框处理新提交。
  rejectItem.value = { id: target.id, title: target.title, reviewToken: target.reviewToken }
  rejectRemark.value = ''
  rejectError.value = ''
  rejectOpen.value = true
}
async function submitReject() {
  if (!rejectItem.value || rejecting.value)
    return
  const remark = rejectRemark.value.trim()
  if (!remark) {
    rejectError.value = t('skill.review.remarkRequired')
    return
  }
  rejectError.value = ''
  rejecting.value = true
  try {
    const raw = await adminSkillApi.review(rejectItem.value.id, { action: 'reject', review_token: rejectItem.value.reviewToken, remark })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.saveFail'), 'error')
      return
    }
    notify(raw?.message || t('skill.review.rejected'))
    rejectOpen.value = false
    drawerOpen.value = false
    await fetchList(`r-${Date.now()}`)
  }
  finally {
    rejecting.value = false
  }
}
function requestUnpublish(target: Pick<AdminSkill, 'id' | 'title' | 'publishedVersionId' | 'pendingVersionId'>) {
  const row = rows.value.find(item => item.id === target.id)
  if (!row || row.publishedVersionId !== target.publishedVersionId || row.pendingVersionId !== target.pendingVersionId) {
    notify(t('common.opFail'), 'error')
    return
  }
  drawerOpen.value = false
  requestConfirm(row, 'unpublish')
}
function isPrivate(item: AdminSkill) {
  return item.userId > 0
}

/** 官方看上下架；用户技能只有审过才算进广场，创建时 status=1 不等于广场已上架。 */
function shelfLabel(item: AdminSkill) {
  if (!isPrivate(item))
    return item.status === 1 ? t('common.onShelf') : t('common.offShelf')
  if (item.isPublished)
    return t('common.onShelf')
  if (item.status === 2)
    return t('common.offShelf')
  return t('skill.notInPlaza')
}

function shelfColor(item: AdminSkill) {
  if (!isPrivate(item))
    return item.status === 1 ? 'success' : 'neutral'
  if (item.isPublished)
    return 'success'
  if (item.status === 2)
    return 'neutral'
  return 'neutral'
}
function resetMedia() {
  mediaTicket += 1
  uploadingCover.value = false
  uploadingVideo.value = false
  coverFile.value = null
  videoFile.value = null
}
function openCreate() {
  editing.value = null
  resetMedia()
  clearLegacyPrompt.value = false
  Object.assign(form, { title: '', authorName: '', category: skillCategories.value[0] ?? '', cover: '', description: '', guide: '', videoUrl: '', sortOrder: 0 })
  Object.assign(errors, { title: '', authorName: '', category: '', description: '', guide: '' })
  formOpen.value = true
}
function openEdit(item: AdminSkill) {
  if (isPrivate(item)) {
    notify(t('skill.privateNoEdit'), 'error')
    return
  }
  editing.value = item
  resetMedia()
  const raw = rawItems.get(item.id) ?? {}
  clearLegacyPrompt.value = !String(raw.guide || '').trim() && Boolean(String(raw.prompt || '').trim())
  Object.assign(form, {
    title: item.title,
    authorName: item.authorName,
    category: item.category,
    cover: rawCovers.get(item.id) ?? '',
    description: raw.description ?? '',
    guide: raw.guide || raw.prompt || '',
    videoUrl: raw.video_url ?? '',
    sortOrder: Number(raw.sort_order) || 0,
  })
  Object.assign(errors, { title: '', authorName: '', category: '', description: '', guide: '' })
  formOpen.value = true
}
function validate() {
  errors.title = form.title.trim() ? '' : t('skill.titleRequired')
  errors.authorName = form.authorName.trim() ? '' : t('common.nameRequired')
  errors.category = form.category ? '' : t('skill.categoryRequired')
  errors.description = form.description.trim() ? '' : t('skill.descriptionRequired')
  errors.guide = form.guide.trim() ? '' : t('skill.guideRequired')
  return !errors.title && !errors.authorName && !errors.category && !errors.description && !errors.guide
}
function clearCover() {
  if (uploading.value)
    return
  coverFile.value = null
  form.cover = ''
}
function clearVideo() {
  if (uploading.value || saving.value)
    return
  videoFile.value = null
  form.videoUrl = ''
}
async function onCoverFile(value: File | File[] | null | undefined) {
  if (uploading.value || saving.value)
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
    notify(t('skill.coverTooLarge'), 'error')
    return
  }
  const ticket = mediaTicket
  uploadingCover.value = true
  try {
    const url = await uploadAssetFile(file)
    if (ticket !== mediaTicket)
      return
    form.cover = url
    coverFile.value = null
    notify(t('common.coverUploaded'))
  }
  catch (error: any) {
    if (ticket !== mediaTicket)
      return
    coverFile.value = null
    notify(error?.message || t('common.uploadFail'), 'error')
  }
  finally {
    if (ticket === mediaTicket)
      uploadingCover.value = false
  }
}
async function onVideoFile(value: File | File[] | null | undefined) {
  if (uploading.value || saving.value)
    return
  const file = Array.isArray(value) ? (value[0] ?? null) : (value ?? null)
  videoFile.value = file
  if (!file)
    return
  const ext = `.${(file.name.split('.').pop() || '').toLowerCase()}`
  if (!VIDEO_EXTS.includes(ext)) {
    videoFile.value = null
    notify(t('skill.videoTypeInvalid'), 'error')
    return
  }
  if (file.size > VIDEO_MAX_BYTES) {
    videoFile.value = null
    notify(t('skill.videoTooLarge'), 'error')
    return
  }
  const ticket = mediaTicket
  uploadingVideo.value = true
  try {
    const url = await uploadAssetFile(file)
    if (ticket !== mediaTicket)
      return
    form.videoUrl = url
    videoFile.value = null
    notify(t('skill.videoUploaded'))
  }
  catch (error: unknown) {
    if (ticket !== mediaTicket)
      return
    videoFile.value = null
    notify((error instanceof Error && error.message) || t('common.uploadFail'), 'error')
  }
  finally {
    if (ticket === mediaTicket)
      uploadingVideo.value = false
  }
}
async function submit() {
  if (saving.value || uploading.value || !validate())
    return
  saving.value = true
  try {
    const payload = {
      title: form.title.trim(),
      author_name: form.authorName.trim(),
      category: form.category,
      cover_url: form.cover.trim(),
      description: form.description.trim(),
      guide: form.guide.trim(),
      video_url: form.videoUrl.trim(),
      sort_order: Number(form.sortOrder) || 0,
      ...(clearLegacyPrompt.value ? { prompt: '' } : {}),
    }
    const raw = editing.value
      ? await adminSkillApi.update(editing.value.id, payload)
      : await adminSkillApi.create({ ...payload, status: 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.saveFail'), 'error')
      return
    }
    notify(editing.value ? t('skill.updated') : t('skill.created'))
    formOpen.value = false
    await fetchList(`f-${Date.now()}`)
  }
  finally {
    saving.value = false
  }
}
function requestConfirm(item: AdminSkill, action: 'status' | 'delete' | 'unpublish') {
  if (isPrivate(item) && action === 'delete') {
    notify(t('skill.privateNoDelete'), 'error')
    return
  }
  if (isPrivate(item) && action === 'status' && item.status !== 1) {
    notify(t('skill.privateNoRepublish'), 'error')
    return
  }
  confirmItem.value = item
  confirmAction.value = action
  confirmOpen.value = true
}
async function confirm() {
  if (!confirmItem.value)
    return
  confirming.value = true
  try {
    const item = confirmItem.value
    if (confirmAction.value !== 'delete' && isPrivate(item) && item.status !== 1) {
      notify(t('skill.privateNoRepublish'), 'error')
      return
    }
    const raw = confirmAction.value === 'delete'
      ? await adminSkillApi.remove(item.id)
      : confirmAction.value === 'unpublish'
        ? await adminSkillApi.review(item.id, {
            action: 'unpublish',
            published_version_id: item.publishedVersionId,
            pending_version_id: item.pendingVersionId,
          })
        : await adminSkillApi.update(item.id, { status: item.status === 1 ? 2 : 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(confirmAction.value === 'delete' ? t('skill.deleted') : confirmAction.value === 'unpublish' ? t('skill.review.unpublished') : (item.status === 1 ? t('skill.offShelf') : t('skill.onShelf')))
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
    <ManagePageHeader :page-title="t('skill.title')" :page-description="t('skill.description')">
      <template #actions>
        <UButton type="button" icon="i-lucide-plus" @click="openCreate">{{ t('skill.create') }}</UButton>
      </template>
    </ManagePageHeader>

    <UTabs v-model="tab" :items="tabItems" :content="false" class="mb-4 w-full sm:w-80" />

    <ManageFilterBar @search="search" @reset="reset">
        <ManageFilterField :label="t('common.name')">
          <UInput icon="i-lucide-search" v-model="draft.title" :placeholder="t('skill.titleRequired')" class="w-full" @keyup.enter="search" />
        </ManageFilterField>
        <ManageFilterField v-if="tab === 'all'" :label="t('common.source')">
          <ManageSelect v-model="draft.source" :items="sourceItems" value-key="value" class="w-full" />
        </ManageFilterField>
        <ManageFilterField :label="t('common.category')">
          <ManageSelect v-model="draft.category" :items="categoryItems" value-key="value" class="w-full" />
        </ManageFilterField>
        <ManageFilterField v-if="tab === 'all'" :label="t('common.status')">
          <ManageSelect v-model="draft.status" :items="statusItems" value-key="value" class="w-full" />
        </ManageFilterField>
        <ManageFilterField v-if="tab === 'all'" :label="t('skill.review.status')">
          <ManageSelect v-model="draft.reviewStatus" :items="reviewStatusItems" value-key="value" class="w-full" />
        </ManageFilterField>
    </ManageFilterBar>

    <div class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div v-if="loading && !listReady" class="flex min-h-72 flex-col items-center justify-center gap-3 text-zinc-500">
        <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" />
        <span class="text-sm">{{ t('common.loading') }}</span>
      </div>
      <UEmpty
        v-else-if="pageRows.length === 0"
        icon="i-lucide-sparkles"
        :title="t('skill.empty')"
        :description="t('skill.emptyDesc')"
        class="min-h-72"
      />
      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th class="min-w-0 w-full px-4 py-3 text-left">{{ t('common.name') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('skill.colSource') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('skill.colAuthor') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.category') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.uses') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('skill.nodeCount') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('skill.review.status') }}</th>
                <th class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-zinc-50 px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr v-for="item in pageRows" :key="item.id" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                <td class="max-w-0 w-full px-4 py-3 text-left">
                  <div class="flex min-w-0 items-center gap-3">
                    <div class="h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700">
                      <img :src="item.cover || DEFAULT_WORK_COVER" alt="" class="h-full w-full object-cover">
                    </div>
                    <div class="min-w-0 truncate font-medium" :title="item.title">{{ item.title }}</div>
                  </div>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UBadge :color="isPrivate(item) ? 'warning' : 'primary'" variant="subtle">{{ isPrivate(item) ? t('common.userPrivate') : t('common.official') }}</UBadge>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">{{ isPrivate(item) ? (item.authorName || `#${item.userId}`) : item.authorName }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">{{ item.category }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 tabular-nums">{{ item.uses.toLocaleString() }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 tabular-nums">{{ item.graphNodes > 0 ? item.graphNodes : '—' }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UBadge :color="shelfColor(item)" variant="subtle">{{ shelfLabel(item) }}</UBadge>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <template v-if="isPrivate(item)">
                    <UBadge :color="reviewBadgeColor(item.reviewStatus)" variant="subtle">{{ t(`skill.review.status${item.reviewStatus}`) }}</UBadge>
                    <div v-if="item.pendingVersionId" class="mt-1 text-xs text-zinc-500">{{ t('skill.review.pendingVersion', { id: item.pendingVersionId }) }}</div>
                    <div v-if="item.isPublished" class="mt-1 text-xs text-green-600">{{ item.publishedVersionId ? t('skill.review.liveVersion', { id: item.publishedVersionId }) : t('skill.review.status2') }}</div>
                    <div v-if="item.reviewStatus === 3 && item.reviewRemark" class="mt-0.5 max-w-40 truncate text-xs text-zinc-400" :title="item.reviewRemark">{{ item.reviewRemark }}</div>
                  </template>
                  <span v-else class="text-zinc-400">—</span>
                </td>
                <td class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                  <div v-if="isPrivate(item)" class="flex w-max flex-nowrap gap-1">
                    <UButton type="button" size="sm" variant="soft" @click="openReview(item)">{{ t('common.detail') }}</UButton>
                    <UButton v-if="item.reviewStatus === 1" type="button" size="sm" variant="soft" color="success" @click="quickApprove(item)">{{ t('skill.review.approve') }}</UButton>
                    <UButton v-if="item.reviewStatus === 1" type="button" size="sm" variant="soft" color="error" @click="openReject(item)">{{ t('skill.review.reject') }}</UButton>
                    <UButton v-if="item.isPublished" type="button" size="sm" variant="soft" color="warning" @click="requestConfirm(item, 'unpublish')">{{ t('skill.review.unpublish') }}</UButton>
                  </div>
                  <div v-else class="flex w-max flex-nowrap gap-1">
                    <UButton type="button" size="sm" variant="soft" @click="openEdit(item)">{{ t('common.edit') }}</UButton>
                    <UButton
                      type="button"
                      size="sm"
                      variant="soft"
                      :color="item.status === 1 ? 'warning' : 'success'"
                      @click="requestConfirm(item, 'status')"
                    >
                      {{ item.status === 1 ? t('common.takeDown') : t('common.putOn') }}
                    </UButton>
                    <UButton type="button" size="sm" variant="soft" color="error" @click="requestConfirm(item, 'delete')">{{ t('common.delete') }}</UButton>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ConsoleTablePagination v-model:page="page" v-model:page-size="pageSize" :total="total" />
      </template>
    </div>

    <ManageEditorModal
      v-model:open="formOpen"
      :title="editing ? t('skill.editTitle') : t('skill.createTitle')"
      icon="i-lucide-sparkles"
      :record="editing"
      :saving="saving"
      :uploading="uploading"
      @save="submit"
    >
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField :label="t('skill.name')" required :error="errors.title || undefined">
          <UInput v-model="form.title" maxlength="80" :placeholder="t('skill.titlePh')" class="w-full" />
        </UFormField>
        <UFormField :label="t('skill.colAuthor')" required :error="errors.authorName || undefined">
          <UInput v-model="form.authorName" maxlength="32" :placeholder="t('common.nameRequired')" class="w-full" />
        </UFormField>
        <UFormField :label="t('common.category')" required :error="errors.category || undefined">
          <ManageSelect v-model="form.category" :items="formCategoryItems" value-key="value" class="w-full" />
        </UFormField>
        <UFormField :label="t('common.sort')" :hint="t('common.sortHintDesc')">
          <UInputNumber v-model="form.sortOrder" :step="1" :precision="0" :disabled="saving" class="w-full" />
        </UFormField>
      </div>
      <UFormField :label="t('skill.summary')" required :hint="`${form.description.length} / 500`" :error="errors.description || undefined">
        <UTextarea v-model="form.description" :rows="3" maxlength="500" :placeholder="t('skill.summaryPh')" class="w-full" />
      </UFormField>
      <UFormField :label="t('skill.guide')" required :hint="`${form.guide.length} / 30000`" :error="errors.guide || undefined" :help="t('skill.guideHelp')">
        <UTextarea v-model="form.guide" :rows="9" maxlength="30000" :placeholder="t('skill.guidePh')" class="w-full" />
      </UFormField>
      <template #side>
        <ManageMediaField
          v-model="form.cover"
          :label="t('common.cover')"
          :file="coverFile"
          :uploading="uploadingCover"
          :disabled="saving || uploading"
          :description="t('skill.coverUploadHint')"
          :help="t('skill.coverHint')"
          @select="onCoverFile"
          @clear="clearCover"
        />
        <ManageMediaField
          v-model="form.videoUrl"
          video
          :label="t('skill.video')"
          :file="videoFile"
          :uploading="uploadingVideo"
          :disabled="saving || uploading"
          :upload-label="t('skill.videoUploadLabel')"
          :description="t('skill.videoUploadHint')"
          :placeholder="t('skill.videoPh')"
          :help="t('skill.videoHelp')"
          @select="onVideoFile"
          @clear="clearVideo"
        />
      </template>
    </ManageEditorModal>

    <ManageConfirmModal
      v-model:open="confirmOpen"
      :title="confirmAction === 'delete' ? t('skill.confirmDelete') : confirmAction === 'unpublish' ? t('skill.review.confirmUnpublish') : t('common.confirmStatusNamed', { action: confirmItem?.status === 1 ? t('common.takeDown') : t('common.putOn'), kind: t('common.kindSkill') })"
      :tone="confirmAction === 'delete' ? 'error' : confirmAction === 'unpublish' || confirmItem?.status === 1 ? 'warning' : 'success'"
      :loading="confirming"
      @confirm="confirm"
    >
      <template v-if="confirmAction === 'unpublish'">{{ t('skill.review.confirmUnpublishBody', { title: confirmItem?.title ?? '' }) }}</template>
      <template v-else>{{ t('common.confirmNamed', { action: confirmAction === 'delete' ? t('common.delete') : (confirmItem?.status === 1 ? t('common.takeDown') : t('common.putOn')), name: confirmItem?.title }) }}</template>
    </ManageConfirmModal>

    <UModal
      v-model:open="rejectOpen"
      :description="rejectItem?.title"
      :ui="{ content: 'manage-editor max-w-[30rem]', title: 'flex items-center gap-2.5 text-lg', footer: 'justify-end gap-2' }"
    >
      <template #title>
        <UIcon name="i-lucide-message-square-warning" class="size-5 text-error" />
        {{ t('skill.review.rejectTitle') }}
      </template>
      <template #body>
        <UFormField :label="t('skill.review.rejectReason')" :hint="`${rejectRemark.length} / 255`" required :error="rejectError || undefined">
          <UTextarea v-model="rejectRemark" :rows="4" maxlength="255" :placeholder="t('skill.review.rejectReasonPh')" class="w-full" />
        </UFormField>
      </template>
      <template #footer>
        <UButton type="button" color="neutral" variant="outline" class="h-11 px-4 sm:h-10" :disabled="rejecting" @click="rejectOpen = false">{{ t('common.cancel') }}</UButton>
        <UButton type="button" color="error" class="h-11 px-5 sm:h-10" :loading="rejecting" :disabled="rejecting" @click="submitReject">{{ rejecting ? t('common.processing') : t('skill.review.reject') }}</UButton>
      </template>
    </UModal>

    <SkillReviewDrawer
      v-model:open="drawerOpen"
      :skill="drawerSkill"
      @reviewed="() => fetchList(`d-${Date.now()}`)"
      @reject="openReject"
      @unpublish="requestUnpublish"
    />
  </div>
</template>
