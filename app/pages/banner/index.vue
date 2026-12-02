<script setup lang="ts">
import type { AdminBanner } from '~/types/easytv-admin'
import { DEFAULT_WORK_COVER, resolveMediaUrl } from '~/utils/media'
import { adminBannerApi } from '~/api/content'
import { formatUnix, isOk, parsePaged } from '~/api/creative'
import { uploadAssetFile } from '~/api/asset'

const { t } = useI18n()
// 新建 Banner 时按钮文案的缺省值：这是要入库的数据，固定值，不随界面语言变。
const DEFAULT_CTA = '立即观看'
useHead({ title: () => t('banner.pageTitle') })
definePageMeta({ layout: 'console' })

const { notify } = useNotifyToast()

const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const rows = ref<AdminBanner[]>([])
const draft = reactive({ title: '', status: '__all__' })
const applied = ref({ ...draft })
const formOpen = ref(false)
const editing = ref<AdminBanner | null>(null)
const form = reactive({ title: '', subtitle: '', tag: '', cover: '', videoUrl: '', linkUrl: '', cta: '', sortOrder: 0 })
const errors = reactive({ title: '', linkUrl: '' })
const saving = ref(false)
const uploadingCover = ref(false)
const uploadingVideo = ref(false)
const coverFile = ref<File | null>(null)
const videoFile = ref<File | null>(null)
const COVER_MAX_BYTES = 8 * 1024 * 1024
const VIDEO_MAX_BYTES = 50 * 1024 * 1024
const COVER_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif']
const VIDEO_EXTS = ['.mp4', '.webm']
const coverPreview = computed(() => form.cover.trim() ? resolveMediaUrl(form.cover) : '')
const videoPreview = computed(() => form.videoUrl.trim() ? resolveMediaUrl(form.videoUrl) : '')
let coverTicket = 0
let videoTicket = 0
const confirmOpen = ref(false)
const confirmAction = ref<'status' | 'delete'>('status')
const confirmItem = ref<AdminBanner | null>(null)
const confirming = ref(false)

const statusItems = computed(() => [
  { label: t('common.allStatus'), value: '__all__' },
  { label: t('common.onShelf'), value: '1' },
  { label: t('common.offShelf'), value: '2' },
])

const pageRows = computed(() => rows.value)
/** 接口原始字段，编辑回填用 */
const raws = new Map<number, any>()

function toRow(item: any): AdminBanner {
  raws.set(item.id, item)
  return {
    id: item.id,
    title: item.title,
    cover: resolveMediaUrl(item.cover_url) || DEFAULT_WORK_COVER,
    linkUrl: item.link_url || '',
    sortOrder: Number(item.sort_order) || 0,
    status: item.status === 2 ? 2 : 1,
    createdAt: formatUnix(item.created_at),
  }
}

const fetchList = useClientListFetch(async () => {
  beginListLoad()
  try {
    const raw = await adminBannerApi.list({
      page: page.value,
      page_size: pageSize.value,
      keyword: applied.value.title || undefined,
      status: applied.value.status === '__all__' ? undefined : applied.value.status,
    })
    const parsed = parsePaged(raw)
    if (!parsed) {
      rows.value = []
      total.value = 0
      notify(raw?.message ?? t('banner.loadFail'), 'error')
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
  applied.value = { title: draft.title.trim(), status: draft.status }
  page.value = 1
  void fetchList(`s-${Date.now()}`)
}
function reset() {
  Object.assign(draft, { title: '', status: '__all__' })
  search()
}
function resetMedia() {
  coverTicket += 1
  videoTicket += 1
  coverFile.value = null
  videoFile.value = null
  uploadingCover.value = false
  uploadingVideo.value = false
}
function fileExt(file: File) {
  return `.${(file.name.split('.').pop() || '').toLowerCase()}`
}
function openCreate() {
  editing.value = null
  resetMedia()
  Object.assign(form, { title: '', subtitle: '', tag: '', cover: '', videoUrl: '', linkUrl: '', cta: DEFAULT_CTA, sortOrder: rows.value.length })
  Object.assign(errors, { title: '', linkUrl: '' })
  formOpen.value = true
}
function openEdit(item: AdminBanner) {
  editing.value = item
  resetMedia()
  const raw = raws.get(item.id) ?? {}
  Object.assign(form, {
    title: item.title,
    subtitle: raw.subtitle ?? '',
    tag: raw.tag ?? '',
    cover: raw.cover_url ?? '',
    videoUrl: raw.video_url ?? '',
    linkUrl: item.linkUrl,
    cta: raw.cta ?? '',
    sortOrder: item.sortOrder,
  })
  Object.assign(errors, { title: '', linkUrl: '' })
  formOpen.value = true
}
function validate() {
  errors.title = form.title.trim() ? '' : t('banner.titleRequired')
  const link = form.linkUrl.trim()
  errors.linkUrl = !link || /^https?:\/\/.+/i.test(link) || link.startsWith('/') ? '' : t('banner.linkInvalid')
  return !errors.title && !errors.linkUrl
}
function clearCover() {
  if (uploadingCover.value)
    return
  coverTicket += 1
  coverFile.value = null
  form.cover = ''
}
function clearVideo() {
  if (uploadingVideo.value)
    return
  videoTicket += 1
  videoFile.value = null
  form.videoUrl = ''
}
async function onCoverFile(value: File | File[] | null | undefined) {
  const file = Array.isArray(value) ? (value[0] ?? null) : (value ?? null)
  coverFile.value = file
  if (!file)
    return
  if (!COVER_EXTS.includes(fileExt(file))) {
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
  uploadingCover.value = true
  try {
    const url = await uploadAssetFile(file)
    if (ticket !== coverTicket)
      return
    form.cover = url
    coverFile.value = null
    notify(t('common.coverUploaded'))
  }
  catch (error: any) {
    if (ticket !== coverTicket)
      return
    coverFile.value = null
    notify(error?.message || t('common.uploadFail'), 'error')
  }
  finally {
    if (ticket === coverTicket)
      uploadingCover.value = false
  }
}
async function onVideoFile(value: File | File[] | null | undefined) {
  const file = Array.isArray(value) ? (value[0] ?? null) : (value ?? null)
  videoFile.value = file
  if (!file)
    return
  if (!VIDEO_EXTS.includes(fileExt(file))) {
    videoFile.value = null
    notify(t('banner.videoTypeInvalid'), 'error')
    return
  }
  if (file.size > VIDEO_MAX_BYTES) {
    videoFile.value = null
    notify(t('banner.videoTooLarge'), 'error')
    return
  }
  const ticket = ++videoTicket
  uploadingVideo.value = true
  try {
    const url = await uploadAssetFile(file)
    if (ticket !== videoTicket)
      return
    form.videoUrl = url
    videoFile.value = null
    notify(t('banner.videoUploaded'))
  }
  catch (error: any) {
    if (ticket !== videoTicket)
      return
    videoFile.value = null
    notify(error?.message || t('common.uploadFail'), 'error')
  }
  finally {
    if (ticket === videoTicket)
      uploadingVideo.value = false
  }
}
async function submit() {
  if (uploadingCover.value || uploadingVideo.value || !validate())
    return
  saving.value = true
  try {
    const payload = {
      title: form.title.trim(),
      subtitle: form.subtitle.trim(),
      tag: form.tag.trim(),
      cover_url: form.cover.trim(),
      video_url: form.videoUrl.trim(),
      link_url: form.linkUrl.trim(),
      cta: form.cta.trim(),
      sort_order: Number(form.sortOrder) || 0,
    }
    const raw = editing.value
      ? await adminBannerApi.update(editing.value.id, payload)
      : await adminBannerApi.create({ ...payload, status: 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.saveFail'), 'error')
      return
    }
    notify(editing.value ? t('banner.updated') : t('banner.created'))
    formOpen.value = false
    await fetchList(`f-${Date.now()}`)
  }
  finally {
    saving.value = false
  }
}
function requestConfirm(item: AdminBanner, action: 'status' | 'delete') {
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
    const raw = confirmAction.value === 'delete'
      ? await adminBannerApi.remove(item.id)
      : await adminBannerApi.update(item.id, { status: item.status === 1 ? 2 : 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(confirmAction.value === 'delete' ? t('banner.deleted') : (item.status === 1 ? t('banner.offShelf') : t('banner.onShelf')))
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
    <ManagePageHeader :page-title="t('banner.title')" :page-description="t('banner.description')">
      <template #actions>
        <UButton type="button" icon="i-lucide-plus" @click="openCreate">{{ t('banner.create') }}</UButton>
      </template>
    </ManagePageHeader>

    <ManageFilterBar @search="search" @reset="reset">
        <ManageFilterField :label="t('common.title')">
          <UInput icon="i-lucide-search" v-model="draft.title" :placeholder="t('banner.titleRequired')" class="w-full" @keyup.enter="search" />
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
      <UEmpty v-else-if="pageRows.length === 0" icon="i-lucide-images" :title="t('banner.empty')" :description="t('banner.emptyDesc')" class="min-h-72" />
      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th class="min-w-0 w-full px-4 py-3 text-left">{{ t('common.title') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.jumpLink') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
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
                  <a
                    v-if="item.linkUrl"
                    :href="item.linkUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="block max-w-xs truncate font-mono text-xs text-zinc-400 hover:underline"
                    :title="item.linkUrl"
                  >
                    {{ item.linkUrl }}
                  </a>
                  <span v-else class="text-xs text-zinc-400">—</span>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UBadge :color="item.status === 1 ? 'success' : 'neutral'" variant="subtle">{{ item.status === 1 ? t('common.onShelf') : t('common.offShelf') }}</UBadge>
                </td>
                <td class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                  <div class="flex w-max flex-nowrap gap-1">
                    <UButton type="button" size="sm" variant="soft" @click="openEdit(item)">{{ t('common.edit') }}</UButton>
                    <UButton type="button" size="sm" variant="soft" :color="item.status === 1 ? 'warning' : 'success'" @click="requestConfirm(item, 'status')">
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

    <UModal v-model:open="formOpen" :title="editing ? t('banner.editTitle') : t('banner.createTitle')" :ui="{ content: 'w-[min(96vw,40rem)]', footer: 'justify-end gap-2' }">
      <template #body>
        <div class="space-y-5">
          <UFormField :label="t('common.title')" required :error="errors.title || undefined">
            <UInput v-model="form.title" maxlength="40" :placeholder="t('banner.titlePh')" class="w-full" />
          </UFormField>
          <UFormField :label="t('common.jumpLink')" :hint="t('banner.linkHint')" :error="errors.linkUrl || undefined">
            <UInput v-model="form.linkUrl" placeholder="https://studio.example.com" class="w-full" />
          </UFormField>
          <UFormField :label="t('common.subtitle')" :hint="t('banner.subtitleHint')">
            <UInput v-model="form.subtitle" maxlength="80" :placeholder="t('banner.subtitlePh')" class="w-full" />
          </UFormField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="t('common.tag')">
              <UInput v-model="form.tag" maxlength="20" :placeholder="t('banner.tagPh')" class="w-full" />
            </UFormField>
            <UFormField :label="t('common.button')">
              <UInput v-model="form.cta" maxlength="20" :placeholder="t('banner.buttonPh')" class="w-full" />
            </UFormField>
          </div>
          <UFormField :label="t('common.cover')">
            <div v-if="coverPreview" class="relative">
              <img :src="coverPreview" alt="" class="aspect-video w-full rounded-lg object-cover">
              <UButton type="button" size="sm" color="neutral" class="absolute right-2 top-2 z-10" :disabled="uploadingCover" @click="clearCover">{{ t('common.clear') }}</UButton>
            </div>
            <UFileUpload
              v-else
              :model-value="coverFile"
              accept=".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif"
              :label="uploadingCover ? t('common.uploading') : t('common.uploadCover')"
              :description="t('banner.coverHint')"
              class="w-full min-h-32"
              :disabled="uploadingCover"
              @update:model-value="onCoverFile"
            />
            <UInput v-model="form.cover" class="mt-2 w-full font-mono text-xs" :placeholder="t('common.pasteUrl')" />
          </UFormField>
          <UFormField :label="t('common.video')">
            <div v-if="videoPreview" class="relative">
              <video :src="videoPreview" class="aspect-video w-full rounded-lg bg-zinc-900 object-cover" muted playsinline controls />
              <UButton type="button" size="sm" color="neutral" class="absolute right-2 top-2 z-10" :disabled="uploadingVideo" @click="clearVideo">{{ t('common.clear') }}</UButton>
            </div>
            <UFileUpload
              v-else
              :model-value="videoFile"
              accept=".mp4,.webm,video/mp4,video/webm"
              :label="uploadingVideo ? t('common.uploading') : t('banner.videoUploadLabel')"
              :description="t('banner.videoHint')"
              class="w-full min-h-32"
              :disabled="uploadingVideo"
              @update:model-value="onVideoFile"
            />
            <UInput v-model="form.videoUrl" class="mt-2 w-full font-mono text-xs" :placeholder="t('banner.videoUrlPh')" />
          </UFormField>
          <UFormField :label="t('common.sort')" :hint="t('banner.weightHint')">
            <UInput v-model="form.sortOrder" type="number" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <UButton type="button" color="neutral" variant="outline" :disabled="saving || uploadingCover || uploadingVideo" @click="() => { formOpen = false }">{{ t('common.cancel') }}</UButton>
        <UButton type="button" :loading="saving" :disabled="saving || uploadingCover || uploadingVideo" @click="submit">{{ saving ? t('common.saving') : t('common.save') }}</UButton>
      </template>
    </UModal>

    <ManageConfirmModal
      v-model:open="confirmOpen"
      :title="confirmAction === 'delete' ? t('banner.confirmDelete') : t('common.confirmStatusNamed', { action: confirmItem?.status === 1 ? t('common.takeDown') : t('common.putOn'), kind: t('common.kindBanner') })"
      :tone="confirmAction === 'delete' ? 'error' : confirmItem?.status === 1 ? 'warning' : 'success'"
      :loading="confirming"
      @confirm="confirm"
    >
      {{ t('common.confirmNamed', { action: confirmAction === 'delete' ? t('common.delete') : (confirmItem?.status === 1 ? t('common.takeDown') : t('common.putOn')), name: confirmItem?.title }) }}
    </ManageConfirmModal>
  </div>
</template>
