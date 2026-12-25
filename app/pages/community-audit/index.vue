<script setup lang="ts">
import { useConsoleTabs, useTabListFetch } from '~/composables/useConsoleTabs'
import { adminCommentApi, adminReportApi, adminWorkApi, formatUnix, isOk, parsePaged } from '~/api/creative'
import { resolveMediaUrl } from '~/utils/media'
import type { AdminAudit } from '~/types/easytv-admin'

const { t } = useI18n()
useHead({ title: () => t('communityAudit.pageTitle') })
definePageMeta({ layout: 'console' })

const { notify } = useNotifyToast()
const runtimeConfig = useRuntimeConfig()
const siteUrl = String((runtimeConfig.public as any).studioUrl || '').replace(/\/$/, '')

const { tab, selectTab } = useConsoleTabs(['work', 'comment', 'report'], 'type')
const page = ref(1)
const pageSize = ref(10)
const total = ref(0)
const rows = ref<AdminAudit[]>([])
const preview = ref<AdminAudit | null>(null)
function defaultFilters() {
  return { keyword: '', status: tab.value === 'comment' ? '__all__' : '0', target: '__all__' }
}
const draft = reactive(defaultFilters())
const applied = ref({ ...draft })
type ConfirmAction = 'pass' | 'reject' | 'hide' | 'restore' | 'delete'
const confirmOpen = ref(false)
const confirmAction = ref<ConfirmAction>('pass')
const confirmAudit = ref<AdminAudit | null>(null)
const confirmRemark = ref('')
const confirming = ref(false)

const tabs = computed(() => [
  { label: t('communityAudit.tabWork'), value: 'work' },
  { label: t('communityAudit.manageComments'), value: 'comment' },
  { label: t('communityAudit.tabReport'), value: 'report' },
])
const isReport = computed(() => tab.value === 'report')
const isComment = computed(() => tab.value === 'comment')
const targetItems = computed(() => [
  { label: t('common.allTypes'), value: '__all__' },
  { label: t('communityAudit.work'), value: 'work' },
  { label: t('communityAudit.tabComment'), value: 'comment' },
])
const reviewStatusItems = computed(() => [
  { label: t('common.allStatus'), value: '__all__' },
  { label: isReport.value ? t('communityAudit.pending') : t('common.pendingReview'), value: '0' },
  { label: isReport.value ? t('communityAudit.statusUpheld') : t('communityAudit.passed'), value: '1' },
  { label: t('communityAudit.statusRejected'), value: '2' },
])
const commentStatusItems = computed(() => [
  { label: t('common.allStatus'), value: '__all__' },
  { label: t('common.normal'), value: '1' },
  { label: t('communityAudit.hidden'), value: '2' },
])
const statusItems = computed(() => isComment.value ? commentStatusItems.value : reviewStatusItems.value)
const pageRows = computed(() => rows.value)

/** 评论行：status 1 正常 → AuditStatus 1；2 已隐藏 → 2 */
function commentToRow(item: any): AdminAudit {
  return {
    id: item.id,
    type: 'comment',
    content: item.content || '',
    authorName: item.author?.nickname || `#${item.user_id}`,
    targetTitle: item.work_title || `${t('communityAudit.work')} #${item.work_id}`,
    reason: item.parent_id ? t('communityAudit.reply') : t('communityAudit.topComment'),
    status: item.status === 2 ? 2 : 1,
    createdAt: formatUnix(item.created_at),
    workId: Number(item.work_id) || 0,
    remark: item.remark || '',
    commentId: item.id,
  }
}

const isCommentAction = computed(() => ['hide', 'restore', 'delete'].includes(confirmAction.value))
const showRemark = computed(() => confirmAction.value !== 'delete')

function reportToRow(item: any): AdminAudit {
  const isCommentReport = item.target_type === 'comment'
  return {
    id: item.id,
    type: 'report',
    content: item.content || t('communityAudit.noReportNote'),
    authorName: item.reporter_name || `#${item.user_id}`,
    targetTitle: isCommentReport
      ? `${t('communityAudit.tabComment')}：${String(item.comment_content || '').slice(0, 40) || `#${item.comment_id}`}`
      : (item.work_title || `${t('communityAudit.work')} #${item.work_id}`),
    reason: item.reason || '',
    status: item.status === 1 ? 1 : item.status === 2 ? 2 : 0,
    createdAt: formatUnix(item.created_at),
    workId: Number(item.work_id) || 0,
    remark: item.remark || '',
    targetType: isCommentReport ? 'comment' : 'work',
    commentId: Number(item.comment_id) || 0,
  }
}

function workToRow(item: any): AdminAudit {
  return {
    id: item.id,
    type: 'work',
    content: item.description || t('communityAudit.noDescription'),
    authorName: item.author?.nickname || `#${item.user_id}`,
    targetTitle: item.title,
    reason: item.category || '—',
    status: item.review_status === 1 ? 1 : item.review_status === 2 ? 2 : 0,
    createdAt: formatUnix(item.updated_at || item.created_at),
    videoUrl: resolveMediaUrl(item.video_url),
    coverUrl: resolveMediaUrl(item.cover_url),
    reviewToken: item.review_token,
    workId: item.id,
    remark: item.remark || '',
  }
}

const { loading, listReady, markListReady, fetchList } = useTabListFetch(tab, async (current) => {
  const status = applied.value.status === '__all__' ? undefined : Number(applied.value.status)
  const query = { page: page.value, page_size: pageSize.value, keyword: applied.value.keyword || undefined }
  const target = applied.value.target
  const raw = isReport.value
    ? await adminReportApi.list({ ...query, status, target_type: target === 'work' || target === 'comment' ? target : undefined })
    : isComment.value
      ? await adminCommentApi.list({ ...query, status })
      : await adminWorkApi.list({ ...query, review_status: status ?? 'all' })
  if (!current())
    return
  const parsed = parsePaged(raw)
  if (!parsed) {
    rows.value = []
    total.value = 0
    notify(raw?.message ?? t('communityAudit.loadFail'), 'error')
    return
  }
  rows.value = parsed.items.map(isReport.value ? reportToRow : isComment.value ? commentToRow : workToRow)
  total.value = parsed.total
  markListReady()
})

onMounted(() => void fetchList())
watch([page, pageSize], ([, size], [, prevSize]) => {
  if (size !== prevSize && page.value !== 1) {
    page.value = 1
    return
  }
  void fetchList()
})

watch(tab, () => {
  preview.value = null
  confirmOpen.value = false
  rows.value = []
  total.value = 0
  reset()
})

function search() {
  applied.value = { ...draft, keyword: draft.keyword.trim() }
  if (page.value === 1)
    void fetchList()
  else
    page.value = 1
}

function reset() {
  Object.assign(draft, defaultFilters())
  search()
}

function requestConfirm(audit: AdminAudit, action: ConfirmAction) {
  confirmAudit.value = audit
  confirmAction.value = action
  confirmRemark.value = ''
  confirmOpen.value = true
}

function confirmTitle() {
  if (confirmAction.value === 'hide')
    return t('communityAudit.confirmHide')
  if (confirmAction.value === 'restore')
    return t('communityAudit.confirmRestore')
  if (confirmAction.value === 'delete')
    return t('communityAudit.confirmDelete')
  if (confirmAction.value === 'pass')
    return confirmAudit.value?.type !== 'report'
      ? t('communityAudit.confirmPass')
      : confirmAudit.value.targetType === 'comment' ? t('communityAudit.confirmUpholdComment') : t('communityAudit.confirmUpholdWork')
  return t('communityAudit.confirmReject')
}

function confirmColor() {
  if (confirmAction.value === 'restore')
    return 'success'
  if (confirmAction.value === 'hide')
    return 'warning'
  if (confirmAction.value === 'pass')
    return confirmAudit.value?.type === 'report' ? 'error' : 'success'
  return 'error'
}

function remarkHint() {
  if (confirmAction.value === 'hide')
    return t('communityAudit.remarkHintHide')
  if (confirmAction.value === 'restore')
    return t('communityAudit.remarkHintOptional')
  return t('communityAudit.remarkHintReview')
}

async function confirm() {
  if (!confirmAudit.value)
    return
  confirming.value = true
  try {
    const audit = confirmAudit.value
    const remark = confirmRemark.value.trim()
    if (audit.type === 'comment') {
      const raw = confirmAction.value === 'delete'
        ? await adminCommentApi.remove(audit.id)
        : await adminCommentApi.setStatus(audit.id, confirmAction.value === 'hide' ? 2 : 1, remark)
      if (!isOk(raw)) {
        notify(raw?.message ?? t('common.opFail'), 'error')
        return
      }
      notify(confirmAction.value === 'delete' ? t('communityAudit.commentDeleted') : confirmAction.value === 'hide' ? t('communityAudit.commentHidden') : t('communityAudit.commentRestored'))
    }
    else {
      const result = confirmAction.value === 'pass' ? 1 : 2
      const raw = audit.type === 'report'
        ? await adminReportApi.setStatus(audit.id, result, remark)
        : await adminWorkApi.review(audit.id, result, audit.reviewToken || '', remark)
      if (!isOk(raw)) {
        notify(raw?.message ?? t('common.opFail'), 'error')
        return
      }
      if (audit.type === 'report')
        notify(confirmAction.value === 'pass' ? (audit.targetType === 'comment' ? t('communityAudit.reportCommentHidden') : t('communityAudit.reportWorkDown')) : t('communityAudit.reportRejected'))
      else
        notify(confirmAction.value === 'pass' ? t('communityAudit.workPassed') : t('communityAudit.workRejected'))
    }
    confirmOpen.value = false
    await fetchList()
  }
  finally {
    confirming.value = false
  }
}

function passLabel(audit: AdminAudit | null) {
  if (audit?.type !== 'report')
    return t('common.pass')
  return audit.targetType === 'comment' ? t('communityAudit.upholdComment') : t('communityAudit.upholdWork')
}

function statusLabel(audit: AdminAudit) {
  if (audit.type === 'comment')
    return audit.status === 2 ? t('communityAudit.hidden') : t('common.normal')
  if (audit.status === 1)
    return audit.type === 'report' ? t('communityAudit.statusUpheld') : t('communityAudit.passed')
  if (audit.status === 2)
    return t('communityAudit.statusRejected')
  return audit.type === 'report' ? t('communityAudit.pending') : t('common.pendingReview')
}

function statusColor(status: AdminAudit['status']) {
  if (status === 1)
    return 'success'
  if (status === 2)
    return 'error'
  return 'warning'
}

function watchUrl(audit: AdminAudit) {
  return `${siteUrl}/watch/${audit.workId}`
}
</script>

<template>
  <div class="console-container">
    <ManagePageHeader :page-title="t('communityAudit.title')" :page-description="t('communityAudit.description')" />

    <div class="mb-4 overflow-x-auto">
      <UTabs
        :model-value="tab"
        :items="tabs"
        :content="false"
        class="w-max min-w-full sm:min-w-80"
        @update:model-value="selectTab"
      />
    </div>

    <ManageFilterBar @search="search" @reset="reset">
        <ManageFilterField :label="t('common.keyword')">
          <UInput icon="i-lucide-search" v-model="draft.keyword" :placeholder="isComment ? t('communityAudit.colComment') : isReport ? t('communityAudit.reportSearch') : t('communityAudit.colTitle')" class="w-full" @keyup.enter="search" />
        </ManageFilterField>
        <ManageFilterField v-if="isReport" :label="t('communityAudit.colTarget')">
          <ManageSelect v-model="draft.target" :items="targetItems" value-key="value" class="w-full" />
        </ManageFilterField>
        <ManageFilterField :label="t('common.status')" :value="draft.status">
          <ManageSelect v-model="draft.status" :items="statusItems" value-key="value" class="w-full" />
        </ManageFilterField>
    </ManageFilterBar>

    <div class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div v-if="loading && !listReady" class="flex min-h-72 flex-col items-center justify-center gap-3 text-zinc-500">
        <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" />
        <span class="text-sm">{{ t('common.loading') }}</span>
      </div>
      <UEmpty
        v-else-if="pageRows.length === 0"
        icon="i-lucide-shield-check"
        :title="isReport ? t('communityAudit.emptyReport') : isComment ? t('communityAudit.emptyComment') : t('communityAudit.emptyWork')"
        :description="t('communityAudit.emptyDesc')"
        class="min-h-72"
      />
      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th class="min-w-0 w-full px-4 py-3 text-left">{{ isReport ? t('communityAudit.colReason') : isComment ? t('communityAudit.colComment') : t('skill.review.descriptionLabel') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ isReport ? t('communityAudit.colReporter') : isComment ? t('communityAudit.colAuthor') : t('communityAudit.colOwner') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ isReport ? t('communityAudit.colTarget') : isComment ? t('communityAudit.colWork') : t('communityAudit.work') }}</th>
                <th v-if="isReport" class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.type') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ isReport ? t('common.reason') : isComment ? t('communityAudit.colLevel') : t('common.category') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ t('common.status') }}</th>
                <th class="w-[1%] whitespace-nowrap px-4 py-3">{{ isReport || isComment ? t('communityAudit.submittedAt') : t('communityAudit.updatedAt') }}</th>
                <th class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-zinc-50 px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
              <tr v-for="audit in pageRows" :key="`${audit.type}-${audit.id}`" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                <td class="max-w-0 w-full px-4 py-3">
                  <p class="truncate" :title="audit.content">{{ audit.content }}</p>
                  <p v-if="audit.remark" class="mt-1 truncate text-xs text-zinc-400" :title="audit.remark">{{ t('common.remark') }}：{{ audit.remark }}</p>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">{{ audit.authorName }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <button v-if="audit.type === 'work'" type="button" class="inline-flex max-w-64 items-center gap-2 text-primary hover:underline" @click="preview = audit">
                    <UIcon name="i-lucide-circle-play" class="size-4 shrink-0" />
                    <span class="truncate">{{ audit.targetTitle }}</span>
                  </button>
                  <a v-else :href="watchUrl(audit)" target="_blank" rel="noopener" class="text-primary hover:underline">{{ audit.targetTitle }}</a>
                </td>
                <td v-if="isReport" class="w-[1%] whitespace-nowrap px-4 py-3">{{ audit.targetType === 'comment' ? t('communityAudit.tabComment') : t('communityAudit.work') }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">{{ audit.reason }}</td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3">
                  <UBadge :color="statusColor(audit.status)" variant="subtle">
                    {{ statusLabel(audit) }}
                  </UBadge>
                </td>
                <td class="w-[1%] whitespace-nowrap px-4 py-3 text-zinc-500">{{ audit.createdAt }}</td>
                <td class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-4 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                  <div v-if="audit.type === 'comment'" class="flex w-max flex-nowrap gap-1">
                    <UButton v-if="audit.status !== 2" type="button" size="sm" variant="soft" color="warning" :disabled="confirming" @click="requestConfirm(audit, 'hide')">{{ t('common.hide') }}</UButton>
                    <UButton v-else type="button" size="sm" variant="soft" color="success" :disabled="confirming" @click="requestConfirm(audit, 'restore')">{{ t('common.restore') }}</UButton>
                    <UButton type="button" size="sm" variant="soft" color="error" :disabled="confirming" @click="requestConfirm(audit, 'delete')">{{ t('common.delete') }}</UButton>
                  </div>
                  <div v-else-if="audit.status === 0" class="flex w-max flex-nowrap gap-1">
                    <UButton type="button" size="sm" variant="soft" :color="isReport ? 'error' : 'success'" :disabled="audit.type === 'work' && (!audit.videoUrl || !audit.reviewToken)" @click="requestConfirm(audit, 'pass')">
                      {{ passLabel(audit) }}
                    </UButton>
                    <UButton type="button" size="sm" variant="soft" :color="isReport ? 'neutral' : 'error'" @click="requestConfirm(audit, 'reject')">
                      {{ t('common.reject') }}
                    </UButton>
                  </div>
                  <span v-else class="text-zinc-400">{{ t('communityAudit.processed') }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ConsoleTablePagination
          v-model:page="page"
          v-model:page-size="pageSize"
          :total="total"
        />
      </template>
    </div>

    <UModal :open="!!preview" :title="preview?.targetTitle" :ui="{ content: 'w-[min(96vw,48rem)]' }" @update:open="open => { if (!open) preview = null }">
      <template #body>
        <div v-if="preview" class="space-y-3">
          <video v-if="preview.videoUrl" :src="preview.videoUrl" :poster="preview.coverUrl" class="max-h-[55vh] w-full rounded-lg bg-black" controls playsinline preload="metadata" />
          <p v-else>{{ t('communityAudit.missingVideo') }}</p>
          <p class="whitespace-pre-wrap break-words text-sm">{{ preview.content }}</p>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="confirmOpen"
      :title="confirmTitle()"
      :ui="{ content: 'w-[min(96vw,30rem)]', footer: 'justify-end gap-2' }"
    >
      <template #body>
        <div class="space-y-4">
          <div class="text-sm text-zinc-600 dark:text-zinc-300">
            <p>
              <template v-if="isCommentAction">
                <template v-if="confirmAction === 'hide'">{{ t('communityAudit.hideBody', { name: confirmAudit?.authorName }) }}</template>
                <template v-else-if="confirmAction === 'restore'">{{ t('communityAudit.restoreBody', { name: confirmAudit?.authorName }) }}</template>
                <template v-else>{{ t('communityAudit.deleteBody', { name: confirmAudit?.authorName }) }}</template>
              </template>
              <template v-else-if="confirmAudit?.type === 'report'">
                <template v-if="confirmAction === 'pass' && confirmAudit?.targetType === 'comment'">{{ t('communityAudit.passCommentBody', { name: confirmAudit?.authorName }) }}</template>
                <template v-else-if="confirmAction === 'pass'">{{ t('communityAudit.passWorkBody', { name: confirmAudit?.authorName, title: confirmAudit?.targetTitle }) }}</template>
                <template v-else>{{ confirmAudit?.targetType === 'comment' ? t('communityAudit.rejectCommentBody', { name: confirmAudit?.authorName }) : t('communityAudit.rejectWorkBody', { name: confirmAudit?.authorName }) }}</template>
              </template>
              <template v-else>
                <template v-if="confirmAction === 'pass'">{{ t('communityAudit.passReviewBody', { name: confirmAudit?.authorName, title: confirmAudit?.targetTitle }) }}</template>
                <template v-else>{{ t('communityAudit.rejectReviewBody', { title: confirmAudit?.targetTitle }) }}</template>
              </template>
            </p>
            <p v-if="isCommentAction && confirmAudit?.content" class="mt-2 line-clamp-3 rounded-md bg-zinc-50 px-3 py-2 text-xs text-zinc-500 dark:bg-zinc-900">{{ confirmAudit.content }}</p>
          </div>
          <template v-if="confirmAudit?.type === 'work'">
            <video v-if="confirmAudit.videoUrl" :src="confirmAudit.videoUrl" :poster="confirmAudit.coverUrl" controls playsinline preload="metadata" class="max-h-[40vh] w-full rounded-lg bg-black" />
            <p class="whitespace-pre-wrap break-words text-sm">{{ confirmAudit.content }}</p>
          </template>
          <UFormField v-if="showRemark" :label="t('communityAudit.remarkLabel')" :hint="remarkHint()">
            <UInput v-model="confirmRemark" maxlength="255" :placeholder="t('communityAudit.rejectRemarkPh')" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <UButton type="button" color="neutral" variant="outline" :disabled="confirming" @click="() => { confirmOpen = false }">
          {{ t('common.cancel') }}
        </UButton>
        <UButton
          type="button"
          :color="confirmColor()"
          :loading="confirming"
          :disabled="confirming"
          @click="confirm"
        >
          {{ confirming ? t('common.processing') : t('common.confirm') }}
        </UButton>
      </template>
    </UModal>
  </div>
</template>
