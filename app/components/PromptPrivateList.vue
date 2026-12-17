<script setup lang="ts">
import { resolveMediaUrl } from '~/utils/media'
import { adminUserPromptApi, formatUnix, isOk, parsePaged } from '~/api/creative'

type PrivatePrompt = {
  id: number
  user_id: number
  author_nickname: string
  title: string
  tags: string[]
  category?: string
  cover_url?: string
  result_url?: string
  created_at: number
  updated_at: number
}

const { t } = useI18n()
const { notify } = useNotifyToast()
const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const rows = ref<PrivatePrompt[]>([])
const draft = reactive({ keyword: '', tag: '', userId: '' })
const applied = ref({ ...draft })
const drawerOpen = ref(false)
const selected = ref<PrivatePrompt>()
const content = ref('')
const detailLoading = ref(false)
let listSeq = 0
let detailSeq = 0

function author(item: PrivatePrompt) {
  return item.author_nickname ? `${item.author_nickname} #${item.user_id}` : `#${item.user_id}`
}

const fetchList = useClientListFetch(async () => {
  const seq = ++listSeq
  beginListLoad()
  const { keyword, tag, userId } = applied.value
  const raw = await adminUserPromptApi.list({
    page: page.value,
    page_size: pageSize.value,
    keyword: keyword || undefined,
    tag: tag || undefined,
    user_id: userId ? Number(userId) : undefined,
  })
  if (seq !== listSeq)
    return
  const data = parsePaged<PrivatePrompt>(raw)
  if (!data) {
    rows.value = []
    total.value = 0
    loading.value = false
    notify(raw?.message || t('prompt.loadFail'), 'error')
    return
  }
  if (page.value > 1 && !data.items.length) {
    page.value = Math.max(1, Math.ceil(data.total / pageSize.value))
    return
  }
  rows.value = data.items
  total.value = data.total
  markListReady()
})

onMounted(() => void fetchList())
watch(pageSize, () => { page.value = 1 }, { flush: 'sync' })
watch([page, pageSize, applied], () => void fetchList(String(listSeq + 1)))

function search() {
  const userId = draft.userId.trim()
  if (userId && (!/^[1-9]\d*$/.test(userId) || !Number.isSafeInteger(Number(userId)))) {
    notify(t('prompt.invalidUserId'), 'error')
    return
  }
  page.value = 1
  applied.value = { keyword: draft.keyword.trim(), tag: draft.tag.trim(), userId }
}

function reset() {
  Object.assign(draft, { keyword: '', tag: '', userId: '' })
  search()
}

async function openDetail(item: PrivatePrompt) {
  const seq = ++detailSeq
  selected.value = item
  content.value = ''
  drawerOpen.value = true
  detailLoading.value = true
  const raw = await adminUserPromptApi.get(item.id)
  if (seq !== detailSeq)
    return
  detailLoading.value = false
  if (!isOk(raw) || raw.data?.id !== item.id || raw.data.user_id !== item.user_id) {
    drawerOpen.value = false
    notify(raw?.message || t('prompt.loadFail'), 'error')
    return
  }
  selected.value = {
    ...item,
    title: raw.data.title,
    tags: raw.data.tags,
    updated_at: raw.data.updated_at,
    category: raw.data.category,
    cover_url: raw.data.cover_url,
    result_url: raw.data.result_url,
  }
  content.value = raw.data.content
}

watch(drawerOpen, (open) => {
  if (!open) {
    detailSeq++
    content.value = ''
    selected.value = undefined
  }
})
onBeforeUnmount(() => {
  listSeq++
  detailSeq++
})
</script>

<template>
  <ManageFilterBar @search="search" @reset="reset">
    <ManageFilterField :label="t('common.keyword')">
      <UInput v-model="draft.keyword" icon="i-lucide-search" :placeholder="t('common.title')" class="w-full" @keyup.enter="search" />
    </ManageFilterField>
    <ManageFilterField :label="t('common.tag')">
      <UInput v-model="draft.tag" :placeholder="t('prompt.tagPh')" class="w-full" @keyup.enter="search" />
    </ManageFilterField>
    <ManageFilterField :label="t('common.userId')">
      <UInput v-model="draft.userId" inputmode="numeric" :placeholder="t('common.userId')" class="w-full" @keyup.enter="search" />
    </ManageFilterField>
  </ManageFilterBar>

  <div class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
    <div v-if="loading && !listReady" class="flex min-h-72 flex-col items-center justify-center gap-3 text-zinc-500">
      <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" />
      <span class="text-sm">{{ t('common.loading') }}</span>
    </div>
    <UEmpty v-else-if="!rows.length" icon="i-lucide-quote" :title="t('prompt.empty')" class="min-h-72" />
    <template v-else>
      <div class="overflow-x-auto">
        <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
          <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
            <tr>
              <th class="px-4 py-3">{{ t('common.title') }}</th>
              <th class="whitespace-nowrap px-4 py-3">{{ t('common.author') }}</th>
              <th class="whitespace-nowrap px-4 py-3">{{ t('common.tag') }}</th>
              <th class="whitespace-nowrap px-4 py-3">{{ t('common.createTime') }}</th>
              <th class="whitespace-nowrap px-4 py-3">{{ t('prompt.updateTime') }}</th>
              <th class="sticky right-0 bg-zinc-50 px-4 py-3 whitespace-nowrap dark:bg-zinc-900">{{ t('common.actions') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
            <tr v-for="item in rows" :key="item.id" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
              <td class="w-full min-w-48 max-w-0 truncate px-4 py-3 font-medium" :title="item.title">{{ item.title }}</td>
              <td class="max-w-52 truncate px-4 py-3" :title="author(item)">{{ author(item) }}</td>
              <td class="px-4 py-3">
                <div class="flex min-w-36 flex-wrap gap-1">
                  <UBadge v-for="tag in item.tags" :key="tag" color="neutral" variant="subtle">{{ tag }}</UBadge>
                </div>
              </td>
              <td class="whitespace-nowrap px-4 py-3 text-xs text-zinc-500">{{ formatUnix(item.created_at) }}</td>
              <td class="whitespace-nowrap px-4 py-3 text-xs text-zinc-500">{{ formatUnix(item.updated_at) }}</td>
              <td class="sticky right-0 bg-white px-4 py-3 group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900">
                <UButton type="button" size="sm" variant="soft" @click="openDetail(item)">{{ t('common.detail') }}</UButton>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <ConsoleTablePagination v-model:page="page" v-model:page-size="pageSize" :total="total" />
    </template>
  </div>

  <USlideover
    v-model:open="drawerOpen"
    :title="selected?.title || t('common.detail')"
    :description="selected ? author(selected) : undefined"
    :ui="{ content: 'w-[min(96vw,40rem)] max-w-none', title: 'break-all' }"
  >
    <template #body>
      <div v-if="detailLoading" role="status">{{ t('common.loading') }}</div>
      <div v-else-if="selected" class="space-y-5">
        <div class="flex flex-wrap gap-2">
          <UBadge color="warning" variant="subtle">{{ t('common.userPrivate') }}</UBadge>
          <UBadge v-if="selected.category" color="neutral" variant="outline">{{ selected.category }}</UBadge>
          <UBadge v-for="tag in selected.tags" :key="tag" color="neutral" variant="subtle">{{ tag }}</UBadge>
        </div>
        <div v-if="selected.cover_url || selected.result_url" class="grid gap-4 sm:grid-cols-2">
          <figure v-if="selected.cover_url">
            <figcaption class="mb-2 text-sm font-semibold">{{ t('prompt.coverField') }}</figcaption>
            <img :src="resolveMediaUrl(selected.cover_url)" :alt="t('prompt.coverField')" referrerpolicy="no-referrer" class="max-h-80 w-full rounded-lg bg-elevated object-contain">
          </figure>
          <figure v-if="selected.result_url">
            <figcaption class="mb-2 text-sm font-semibold">{{ t('prompt.effectField') }}</figcaption>
            <img :src="resolveMediaUrl(selected.result_url)" :alt="t('prompt.effectField')" referrerpolicy="no-referrer" class="max-h-80 w-full rounded-lg bg-elevated object-contain">
          </figure>
        </div>
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt class="text-zinc-500">{{ t('common.createTime') }}</dt>
          <dd>{{ formatUnix(selected.created_at) }}</dd>
          <dt class="text-zinc-500">{{ t('prompt.updateTime') }}</dt>
          <dd>{{ formatUnix(selected.updated_at) }}</dd>
        </dl>
        <div>
          <h3 class="mb-2 text-sm font-semibold">{{ t('prompt.contentLabel') }}</h3>
          <p class="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere dark:border-zinc-800 dark:bg-zinc-900" dir="auto">{{ content }}</p>
        </div>
      </div>
    </template>
  </USlideover>
</template>
