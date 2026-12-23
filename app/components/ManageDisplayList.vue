<script setup lang="ts">
import type { AdminBanner } from '~/types/easytv-admin'
import { DEFAULT_WORK_COVER, resolveMediaUrl } from '~/utils/media'
import { adminDisplayApi, type BannerPayload } from '~/api/content'
import { formatUnix, isOk, parsePaged } from '~/api/creative'
import { uploadAssetFile } from '~/api/asset'
import { localInputToTs, tsToLocalInput } from '~/utils/datetime-input'

const props = defineProps<{ placement: 'home' | 'login' }>()
const { t } = useI18n()
const isLogin = props.placement === 'login'
const api = adminDisplayApi(props.placement)
const copy = (key: string) => t(`${isLogin ? 'loginShowcase' : 'banner'}.${key}`)
const languages = [
  { value: 'zh', label: '简体中文' },
  { value: 'zh-tw', label: '繁體中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
  { value: 'fr', label: 'Français' },
  { value: 'ru', label: 'Русский' },
  { value: 'vi', label: 'Tiếng Việt' },
]
const languageItems = computed(() => [{ value: '__all__', label: t('loginShowcase.allLanguages') }, ...languages])
function languageLabel(locale: string) {
  return languages.find(item => item.value === locale)?.label ?? t('loginShowcase.allLanguages')
}

// 新建 Banner 时按钮文案的缺省值：这是要入库的数据，固定值，不随界面语言变。
const DEFAULT_CTA = '立即观看'
useHead({ title: () => copy('pageTitle') })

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
const form = reactive({ title: '', locale: '__all__', subtitle: '', tag: '', cover: '', videoUrl: '', linkUrl: '', cta: '', sortOrder: 0, startsAt: '', endsAt: '' })
const errors = reactive({ title: '', linkUrl: '', range: '' })
const saving = ref(false)
const uploadingCover = ref(false)
const uploadingVideo = ref(false)
const coverFile = ref<File | null>(null)
const videoFile = ref<File | null>(null)
const COVER_MAX_BYTES = 8 * 1024 * 1024
const VIDEO_MAX_BYTES = 50 * 1024 * 1024
const COVER_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif']
const VIDEO_EXTS = ['.mp4', '.webm']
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
type DisplayRecord = BannerPayload & { id: number, title: string, created_at: number }
const raws = new Map<number, BannerPayload>()

function toRow(item: DisplayRecord): AdminBanner {
  raws.set(item.id, item)
  return {
    id: item.id,
    locale: item.locale || '',
    videoUrl: resolveMediaUrl(item.video_url),
    title: item.title,
    cover: resolveMediaUrl(item.cover_url),
    linkUrl: item.link_url || '',
    sortOrder: Number(item.sort_order) || 0,
    status: item.status === 2 ? 2 : 1,
    createdAt: formatUnix(item.created_at),
  }
}

const fetchList = useClientListFetch(async () => {
  beginListLoad()
  try {
    const raw = await api.list({
      page: page.value,
      page_size: pageSize.value,
      keyword: applied.value.title || undefined,
      status: applied.value.status === '__all__' ? undefined : applied.value.status,
    })
    const parsed = parsePaged<DisplayRecord>(raw)
    raws.clear()
    if (!parsed) {
      rows.value = []
      total.value = 0
      notify(raw?.message ?? copy('loadFail'), 'error')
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
  Object.assign(form, { title: '', locale: '__all__', subtitle: '', tag: '', cover: '', videoUrl: '', linkUrl: '', cta: DEFAULT_CTA, sortOrder: rows.value.length, startsAt: '', endsAt: '' })
  Object.assign(errors, { title: '', linkUrl: '', range: '' })
  formOpen.value = true
}
function openEdit(item: AdminBanner) {
  editing.value = item
  resetMedia()
  const raw: BannerPayload = raws.get(item.id) ?? {}
  Object.assign(form, {
    title: item.title,
    locale: item.locale || '__all__',
    subtitle: raw.subtitle ?? '',
    tag: raw.tag ?? '',
    cover: raw.cover_url ?? '',
    videoUrl: raw.video_url ?? '',
    linkUrl: item.linkUrl,
    cta: raw.cta ?? '',
    sortOrder: item.sortOrder,
    startsAt: tsToLocalInput(Number(raw.starts_at) || 0),
    endsAt: tsToLocalInput(Number(raw.ends_at) || 0),
  })
  Object.assign(errors, { title: '', linkUrl: '', range: '' })
  formOpen.value = true
}
function validate() {
  if (isLogin && !form.cover.trim() && !form.videoUrl.trim()) {
    notify(t('loginShowcase.mediaRequired'), 'error')
    return false
  }
  errors.title = form.title.trim() ? '' : t('banner.titleRequired')
  const link = form.linkUrl.trim()
  errors.linkUrl = !link || /^https?:\/\/.+/i.test(link) || link.startsWith('/') ? '' : t('banner.linkInvalid')
  const starts = localInputToTs(form.startsAt)
  const ends = localInputToTs(form.endsAt)
  errors.range = (form.startsAt && starts <= 0) || (form.endsAt && ends <= 0)
    ? t('banner.timeInvalid')
    : starts && ends && ends <= starts ? t('banner.rangeInvalid') : ''
  return !errors.title && !errors.linkUrl && !errors.range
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
  catch (error) {
    if (ticket !== coverTicket)
      return
    coverFile.value = null
    notify(error instanceof Error && error.message ? error.message : t('common.uploadFail'), 'error')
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
  catch (error) {
    if (ticket !== videoTicket)
      return
    videoFile.value = null
    notify(error instanceof Error && error.message ? error.message : t('common.uploadFail'), 'error')
  }
  finally {
    if (ticket === videoTicket)
      uploadingVideo.value = false
  }
}
async function submit() {
  if (saving.value || uploadingCover.value || uploadingVideo.value || !validate())
    return
  saving.value = true
  try {
    const payload = {
      title: form.title.trim(),
      ...(isLogin
        ? { locale: form.locale === '__all__' ? '' : form.locale }
        : {
            subtitle: form.subtitle.trim(),
            tag: form.tag.trim(),
            link_url: form.linkUrl.trim(),
            cta: form.cta.trim(),
          }),
      cover_url: form.cover.trim(),
      video_url: form.videoUrl.trim(),
      sort_order: Number(form.sortOrder) || 0,
      starts_at: localInputToTs(form.startsAt),
      ends_at: localInputToTs(form.endsAt),
    }
    const raw = editing.value
      ? await api.update(editing.value.id, payload)
      : await api.create({ ...payload, status: 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.saveFail'), 'error')
      return
    }
    notify(editing.value ? copy('updated') : copy('created'))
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
      ? await api.remove(item.id)
      : await api.update(item.id, { status: item.status === 1 ? 2 : 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(confirmAction.value === 'delete' ? copy('deleted') : (item.status === 1 ? copy('offShelf') : copy('onShelf')))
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
    <ManagePageHeader :page-title="copy('title')" :page-description="copy('description')">
      <template #actions>
        <UButton type="button" icon="i-lucide-plus" @click="openCreate">{{ copy('create') }}</UButton>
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
      <UEmpty v-else-if="pageRows.length === 0" icon="i-lucide-images" :title="copy('empty')" :description="copy('emptyDesc')" class="min-h-72" />
      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th class="min-w-0 w-full px-4 py-3 text-left">{{ t('common.title') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ isLogin ? t('loginShowcase.language') : t('common.jumpLink') }}</th>
                <th v-if="isLogin" class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.sort') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
                <th class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-zinc-50 px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr v-for="item in pageRows" :key="item.id" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                <td class="max-w-0 w-full px-4 py-3 text-left">
                  <div class="flex min-w-0 items-center gap-3">
                    <div :class="isLogin ? 'h-20 w-16' : 'h-16 w-28'" class="shrink-0 overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700">
                      <video v-if="isLogin && !item.cover && item.videoUrl" :src="item.videoUrl" muted playsinline preload="metadata" class="h-full w-full object-cover" />
                      <img v-else :src="item.cover || DEFAULT_WORK_COVER" alt="" class="h-full w-full object-cover">
                    </div>
                    <div class="min-w-0 truncate font-medium" :title="item.title">{{ item.title }}</div>
                  </div>
                </td>
                <td v-if="isLogin" class="whitespace-nowrap px-4 py-3">{{ languageLabel(item.locale) }}</td>
                <td v-if="isLogin" class="whitespace-nowrap px-4 py-3">{{ item.sortOrder }}</td>
                <td v-else class="w-[1%] whitespace-nowrap px-4 py-3">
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

    <ManageEditorModal
      v-model:open="formOpen"
      :title="editing ? copy('editTitle') : copy('createTitle')"
      icon="i-lucide-panels-top-left"
      :record="editing"
      :saving="saving"
      :uploading="uploadingCover || uploadingVideo"
      @save="submit"
    >
      <UFormField :label="t('common.title')" required :error="errors.title || undefined">
        <UInput v-model="form.title" maxlength="40" :placeholder="copy('titlePh')" class="w-full" />
      </UFormField>
      <UFormField v-if="isLogin" :label="t('loginShowcase.language')" :help="t('loginShowcase.languageHelp')">
        <ManageSelect v-model="form.locale" :items="languageItems" value-key="value" class="w-full" />
      </UFormField>
      <template v-else>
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
        <UFormField :label="t('common.jumpLink')" :hint="t('banner.linkHint')" :error="errors.linkUrl || undefined">
          <UInput v-model="form.linkUrl" icon="i-lucide-link" placeholder="/showcase" class="w-full" />
        </UFormField>
      </template>
      <section class="space-y-4 border-t border-default pt-4">
        <h3 class="editor-section">
          <UIcon name="i-lucide-calendar-clock" class="size-4 text-toned" />
          {{ t('editor.display') }}
        </h3>
        <div class="grid gap-4 lg:grid-cols-2">
          <UFormField :label="t('common.startTime')" :help="t('banner.startsAtHelp')" :error="errors.range || undefined">
            <UInput v-model="form.startsAt" type="datetime-local" :disabled="saving" class="w-full" />
          </UFormField>
          <UFormField :label="t('common.endTime')" :help="t('banner.endsAtHelp')">
            <UInput v-model="form.endsAt" type="datetime-local" :disabled="saving" class="w-full" />
          </UFormField>
        </div>
        <UFormField :label="t('common.sort')" :hint="t('banner.weightHint')">
          <UInput v-model="form.sortOrder" type="number" class="w-full" />
        </UFormField>
      </section>
      <template #side>
        <ManageMediaField
          :portrait="isLogin"
          v-model="form.cover"
          :label="t('common.cover')"
          :file="coverFile"
          :uploading="uploadingCover"
          :disabled="saving || uploadingCover"
          :description="copy('coverHint')"
          :placeholder="t('common.pasteUrl')"
          @select="onCoverFile"
          @clear="clearCover"
        />
        <ManageMediaField
          :portrait="isLogin"
          v-model="form.videoUrl"
          video
          muted
          :label="t('common.video')"
          :file="videoFile"
          :uploading="uploadingVideo"
          :disabled="saving || uploadingVideo"
          :upload-label="t('banner.videoUploadLabel')"
          :description="copy('videoHint')"
          :placeholder="t('banner.videoUrlPh')"
          @select="onVideoFile"
          @clear="clearVideo"
        />
      </template>
    </ManageEditorModal>

    <ManageConfirmModal
      v-model:open="confirmOpen"
      :title="confirmAction === 'delete' ? copy('confirmDelete') : t('common.confirmStatusNamed', { action: confirmItem?.status === 1 ? t('common.takeDown') : t('common.putOn'), kind: isLogin ? t('loginShowcase.kind') : t('common.kindBanner') })"
      :tone="confirmAction === 'delete' ? 'error' : confirmItem?.status === 1 ? 'warning' : 'success'"
      :loading="confirming"
      @confirm="confirm"
    >
      {{ t('common.confirmNamed', { action: confirmAction === 'delete' ? t('common.delete') : (confirmItem?.status === 1 ? t('common.takeDown') : t('common.putOn')), name: confirmItem?.title }) }}
    </ManageConfirmModal>
  </div>
</template>
