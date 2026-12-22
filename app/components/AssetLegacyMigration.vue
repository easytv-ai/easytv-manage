<script setup lang="ts">
import { adminAssetApi, formatUnix, type LegacyMigrationReport, type LegacyMigrationStatus, type RetentionPolicy } from '~/api/creative'

const props = defineProps<{ policy: RetentionPolicy, dirty: boolean, disabled: boolean }>()
const emit = defineEmits<{ busy: [value: boolean], registered: [] }>()
const { t } = useI18n()
const { isSuperAdmin } = useAdminAccess()
const { notify } = useNotifyToast()
const label = (key: string) => t('asset.migration.' + key)
const status = shallowRef<LegacyMigrationStatus>()
const legacyProjects = computed(() => {
  const count = status.value?.legacy_projects
  if (status.value?.auto_project_enrollment === true && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
    return count
  return undefined
})
const last = shallowRef<LegacyMigrationReport>()
const trial = shallowRef<LegacyMigrationReport>()
const report = computed(() => trial.value ?? last.value)
const operation = ref<'load' | 'preview' | 'confirm'>()
const busy = computed(() => !!operation.value || props.disabled)
const confirming = ref(false)
const eligibleAssets = (r: LegacyMigrationReport) => r.eligible_generated + r.eligible_upload + r.eligible_compose
const hasCandidates = computed(() => !!trial.value && (eligibleAssets(trial.value) > 0 || trial.value.eligible_projects > 0))
const blocked = computed(() => {
  if (!isSuperAdmin.value) return 'readOnly'
  if (status.value?.enabled !== props.policy.enabled) return 'outdated'
  if (props.policy.enabled) return 'enabled'
  if (props.dirty) return 'unsaved'
  return ''
})
const canRegister = computed(() => !busy.value && !!status.value && !blocked.value && hasCandidates.value && trial.value?.revision?.length === 64)

watch(operation, value => emit('busy', !!value), { flush: 'sync' })
watch(() => props.policy, refresh, { immediate: true })

function validReport(r?: LegacyMigrationReport): r is LegacyMigrationReport {
  return !!r && typeof r.has_more === 'boolean' &&
    [r.scanned, r.protected, r.unresolved, r.eligible_generated, r.eligible_upload, r.eligible_compose,
      r.projects_scanned, r.projects_protected, r.projects_unresolved, r.eligible_projects].every(n => Number.isSafeInteger(n) && n >= 0) &&
    [r.next_asset, r.next_project].every(n => Number.isSafeInteger(n) && n >= -1) &&
    r.has_more === (r.next_asset >= 0 || r.next_project >= 0) &&
    r.scanned === eligibleAssets(r) + r.protected + r.unresolved &&
    r.projects_scanned === r.eligible_projects + r.projects_protected + r.projects_unresolved
}

async function readStatus(registered?: LegacyMigrationReport) {
  const raw = await adminAssetApi.legacyMigration()
  const data = raw?.data
  status.value = raw?.success && typeof data?.enabled === 'boolean' &&
    Number.isSafeInteger(data.pending_assets) && Number.isSafeInteger(data.pending_projects) ? data : undefined
  last.value = validReport(status.value?.last) ? status.value.last : registered
}

async function refresh() {
  if (operation.value) return
  operation.value = 'load'
  confirming.value = false
  trial.value = undefined
  try {
    await readStatus()
  }
  finally {
    operation.value = undefined
  }
}

async function preview(previous?: LegacyMigrationReport) {
  if (busy.value || !status.value || (previous && !previous.has_more)) return
  const cursor = { after_asset: previous?.next_asset ?? 0, after_project: previous?.next_project ?? 0 }
  operation.value = 'preview'
  try {
    const raw = await adminAssetApi.previewLegacyMigration(cursor)
    const data = raw?.data
    if (raw?.success && validReport(data) && data.after_asset === cursor.after_asset && data.after_project === cursor.after_project) {
      trial.value = data
    }
    else {
      notify(raw?.message || label('previewFailed'), 'error')
    }
  }
  finally {
    operation.value = undefined
  }
}

async function register() {
  if (!confirming.value || !canRegister.value || !trial.value) return
  operation.value = 'confirm'
  try {
    const raw = await adminAssetApi.confirmLegacyMigration(trial.value)
    // 超时或批次变化时先读取登记结果，不能直接重复提交原试算。
    trial.value = undefined
    confirming.value = false
    const registered = raw?.success && validReport(raw.data) ? raw.data : undefined
    if (registered) {
      emit('registered')
      notify(label('success'))
    }
    else {
      notify(raw?.message || label('registrationFailed'), 'error')
    }
    await readStatus(registered)
  }
  finally {
    operation.value = undefined
  }
}
</script>

<template>
  <section aria-labelledby="asset-migration-heading" :aria-busy="!!operation" class="space-y-4 rounded-xl border border-default p-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-56 flex-1">
        <h3 id="asset-migration-heading" class="font-medium">{{ label('title') }}</h3>
        <p class="mt-1 text-sm text-muted">{{ label('hint') }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral" variant="outline" icon="i-lucide-refresh-cw" :aria-label="t('common.refresh')" :title="t('common.refresh')"
          :loading="operation === 'load'" :disabled="busy" @click="refresh"
        />
        <UButton variant="soft" icon="i-lucide-scan-search" :loading="operation === 'preview'" :disabled="busy || !status" @click="preview()">
          {{ label(report ? 'restart' : 'preview') }}
        </UButton>
      </div>
    </div>

    <p v-if="!status && operation !== 'load'" role="alert" class="text-sm text-error">{{ label('loadFailed') }}</p>
    <div v-if="status" class="space-y-3 rounded-lg bg-elevated/50 p-3 text-sm">
      <div v-if="legacyProjects !== undefined">
        <p class="font-medium tabular-nums">{{ t('asset.migration.legacyProjects', { projects: legacyProjects }) }}</p>
        <p class="mt-1 text-muted">{{ label('autoProjects') }}</p>
      </div>
      <div v-if="!status.enabled || status.pending_assets || status.pending_projects || legacyProjects === undefined">
        <p class="font-medium tabular-nums">
          {{ t('asset.migration.pending', { assets: status.pending_assets, projects: status.pending_projects }) }}
        </p>
        <p v-if="!status.enabled" class="mt-1 text-muted">{{ label('timing') }}</p>
      </div>
    </div>
    <p v-if="last" class="text-sm text-muted">
      {{ t('asset.migration.last', { time: formatUnix(last.created_at), assets: eligibleAssets(last), projects: last.eligible_projects }) }}
      <span v-if="isSuperAdmin && last.actor_id > 0"> · {{ t('asset.migration.actor', { id: last.actor_id }) }}</span>
    </p>
    <p v-else-if="status" class="text-sm text-muted">{{ label('noLast') }}</p>
    <template v-if="report">
      <div>
        <p class="mb-2 text-sm font-medium">{{ label(trial ? 'trialResult' : 'lastResult') }}</p>
        <div class="overflow-x-auto rounded-lg border border-default">
          <table class="w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead class="bg-elevated/50 text-muted">
              <tr>
                <th scope="col" class="px-3 py-2 text-left">{{ label('type') }}</th>
                <th scope="col" class="px-3 py-2">{{ t('asset.retention.preview_scanned') }}</th>
                <th scope="col" class="px-3 py-2">{{ label(trial ? 'eligible' : 'registered') }}</th>
                <th scope="col" class="px-3 py-2">{{ t('asset.retention.preview_protected') }}</th>
                <th scope="col" class="px-3 py-2">{{ t('asset.retention.preview_unresolved') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr>
                <th scope="row" class="px-3 py-2 text-left font-normal">{{ label('assets') }}</th>
                <td class="px-3 py-2">{{ report.scanned }}</td>
                <td class="px-3 py-2 font-semibold">{{ eligibleAssets(report) }}</td>
                <td class="px-3 py-2">{{ report.protected }}</td>
                <td class="px-3 py-2">{{ report.unresolved }}</td>
              </tr>
              <tr>
                <th scope="row" class="px-3 py-2 text-left font-normal">{{ t('asset.retention.project_days') }}</th>
                <td class="px-3 py-2">{{ report.projects_scanned }}</td>
                <td class="px-3 py-2 font-semibold">{{ report.eligible_projects }}</td>
                <td class="px-3 py-2">{{ report.projects_protected }}</td>
                <td class="px-3 py-2">{{ report.projects_unresolved }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-sm text-muted">
          {{ t('asset.migration.breakdown', { generated: report.eligible_generated, uploads: report.eligible_upload, exports: report.eligible_compose }) }}
        </p>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted">{{ label(report.has_more ? 'more' : 'end') }}</p>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="report.has_more" color="neutral" variant="outline" :disabled="busy || !status" @click="preview(report)">
            {{ label(canRegister ? 'skip' : 'next') }}
          </UButton>
          <UButton
            v-if="trial && hasCandidates && isSuperAdmin && !status?.enabled && !policy.enabled" :disabled="!canRegister" :loading="operation === 'confirm'"
            @click="confirming = true"
          >
            {{ label('register') }}
          </UButton>
        </div>
      </div>
    </template>
    <p v-if="status && blocked" class="text-sm text-muted">{{ label(blocked) }}</p>
    <ManageConfirmModal
      v-if="trial" v-model:open="confirming" tone="warning" icon="i-lucide-clipboard-check" :loading="operation === 'confirm'"
      :disabled="!canRegister" :title="label('confirmTitle')" :description="label('timing')" :confirm-text="label('confirm')" @confirm="register"
    >
      <p class="mb-2">{{ t('asset.migration.scope', { assets: eligibleAssets(trial), projects: trial.eligible_projects }) }}</p>
      <p class="text-sm text-muted">{{ label('timing') }}</p>
    </ManageConfirmModal>
  </section>
</template>
