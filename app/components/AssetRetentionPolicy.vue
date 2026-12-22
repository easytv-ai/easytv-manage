<script setup lang="ts">
import { storageSize } from '~/utils/storage-size'
import { adminAssetApi, formatUnix, type RetentionPolicy } from '~/api/creative'
import AssetLegacyMigration from '~/components/AssetLegacyMigration.vue'

type Response = {
  policy: RetentionPolicy
  automatic_available: boolean
  purge_disabled: boolean
  manual_project_purge_disabled?: boolean
  queue_consumer_available?: boolean
  auto_after?: number
}
type Preview = { scanned: number, eligible: number, protected: number, unresolved: number, bytes: number, expiring: number, limited: boolean }
const fields = [
  ['generated_days', 1, 3650],
  ['upload_days', 1, 3650],
  ['compose_days', 1, 3650],
  ['project_days', 1, 3650],
  ['media_days', 7, 3650],
  ['grace_days', 30, 3650],
  ['notice_days', 1, 30],
  ['scan_minutes', 5, 1440],
] as const
const { t } = useI18n()
const label = (key: string) => t('asset.retention.' + key)
const { isSuperAdmin } = useAdminAccess()
const { notify } = useNotifyToast()
const loading = ref(false)
const saving = ref(false)
const confirming = ref(false)
const previewing = ref(false)
const policy = ref<Response>()
const draft = ref<RetentionPolicy>()
const noticeUntil = computed(() => {
  const start = policy.value?.auto_after
  return policy.value?.policy.enabled && start && start * 1000 > Date.now() ? formatUnix(start) : ''
})
const preview = ref<Preview>()
const migrating = ref(false)
const policyBusy = computed(() => loading.value || saving.value || previewing.value)
const busy = computed(() => policyBusy.value || migrating.value)
const changed = computed(() => fields.filter(([key]) => draft.value?.[key] !== policy.value?.policy[key]))
const toggleChanged = computed(() => policy.value?.policy.enabled !== draft.value?.enabled)
const dirty = computed(() => changed.value.length > 0 || toggleChanged.value)
const canSave = computed(() => {
  const p = draft.value
  return p && isSuperAdmin.value && !busy.value && dirty.value &&
    fields.every(([key, min, max]) => Number.isInteger(p[key]) && p[key] >= min && p[key] <= max)
})

function read(raw: { success: boolean, data: Response } | undefined) {
  if (!raw?.success || !raw.data?.policy) return false
  policy.value = raw.data
  draft.value = { ...raw.data.policy }
  preview.value = undefined
  return true
}
async function load() {
  if (busy.value) return
  loading.value = true
  try {
    if (!read(await adminAssetApi.policy())) notify(t('asset.audit.error'), 'error')
  }
  finally {
    loading.value = false
  }
}
async function save() {
  if (!confirming.value || !canSave.value || !draft.value) return
  saving.value = true
  try {
    const raw = await adminAssetApi.savePolicy(draft.value)
    if (!read(raw)) {
      notify(raw?.message || label('saveFailed'), 'error')
      return
    }
    notify(label('updated'))
  }
  finally {
    saving.value = false
    confirming.value = false
  }
}
async function simulate() {
  if (busy.value) return
  previewing.value = true
  preview.value = undefined
  try {
    const raw = await adminAssetApi.previewCleanup()
    if (raw?.success && Number.isFinite(raw.data?.scanned)) preview.value = raw.data
    else notify(raw?.message || label('simulateFailed'), 'error')
  }
  finally {
    previewing.value = false
  }
}
onMounted(load)
</script>

<template>
  <section aria-live="polite" class="space-y-4">
    <div class="flex gap-3">
      <p class="flex-1 text-sm text-muted">{{ label('policyHint') }}</p>
      <UButton variant="soft" icon="i-lucide-refresh-cw" :disabled="busy" :loading="loading" @click="load">{{ t('common.refresh') }}</UButton>
    </div>
    <div v-if="loading && !policy" class="grid min-h-48 place-items-center text-muted">{{ t('common.loading') }}</div>
    <UEmpty v-else-if="!draft || !policy" icon="i-lucide-alert-circle" :title="t('asset.audit.error')" />
    <template v-else>
      <div class="rounded-xl border border-default p-5">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <USwitch v-model="draft.enabled" :disabled="busy || !isSuperAdmin" :label="label('automatic')" />
          <span class="text-sm text-muted">
            {{ label('revision') }} {{ policy.policy.revision }}
            <template v-if="policy.policy.created_at"> · #{{ policy.policy.actor_id }} · {{ formatUnix(policy.policy.created_at) }}</template>
          </span>
        </div>
        <div class="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <UBadge :color="policy.policy.enabled ? 'success' : 'neutral'" variant="subtle">
            {{ label(policy.policy.enabled ? 'expiryOn' : 'expiryOff') }}
          </UBadge>
          <UBadge v-if="policy.queue_consumer_available != null" :color="policy.queue_consumer_available ? 'success' : 'warning'" variant="subtle">
            {{ label(policy.queue_consumer_available ? 'queueOn' : 'queueOff') }}
          </UBadge>
          <span v-if="noticeUntil" class="text-muted">{{ t('asset.retention.noticeUntil', { time: noticeUntil }) }}</span>
        </div>
        <UAlert
          v-if="!policy.automatic_available || policy.purge_disabled"
          class="mb-4" color="warning" variant="soft" icon="i-lucide-pause"
          :title="label(policy.purge_disabled ? 'pausedAll' : 'pausedAuto')"
          :description="label('pausedHint')"
        />
        <UAlert
          v-if="policy.manual_project_purge_disabled" class="mb-4" color="warning" variant="soft"
          icon="i-lucide-pause" :title="label('manualPaused')"
        />
        <form @submit.prevent="canSave && (confirming = true)">
          <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <UFormField v-for="[key, min, max] in fields" :key="key" :label="label(key)" :hint="min + '–' + max">
              <UInput v-model.number="draft[key]" class="w-full" required type="number" :min="min" :max="max" :step="1" :disabled="busy || !isSuperAdmin" />
            </UFormField>
          </div>
          <dl class="mt-4 grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
            <dt class="font-medium">{{ label('sourcePolicy') }}</dt>
            <dd class="text-muted">{{ label('sourcePolicyHint') }}</dd>
            <dt class="font-medium">{{ label('project_days') }}</dt>
            <dd class="text-muted">{{ label('projectHint') }}</dd>
            <dt class="font-medium">{{ label('manualRemoval') }}</dt>
            <dd class="text-muted">{{ label('manualRemovalHint') }}</dd>
            <dt class="font-medium">{{ label('switchScope') }}</dt>
            <dd class="text-muted">{{ label('switchHint') }}</dd>
          </dl>
          <div class="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p class="max-w-3xl text-sm text-muted">{{ label('effective') }}</p>
            <UButton v-if="isSuperAdmin" type="submit" :disabled="!canSave" :loading="saving">{{ t('common.save') }}</UButton>
          </div>
        </form>
      </div>
      <AssetLegacyMigration
        :policy="policy.policy" :dirty="dirty" :disabled="policyBusy"
        @busy="migrating = $event" @registered="preview = undefined"
      />
      <div class="rounded-xl border border-default p-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="font-medium">{{ label('simulate') }}</h3>
            <p class="mt-1 text-sm text-muted">{{ label('simulateHint') }}</p>
          </div>
          <UButton variant="soft" icon="i-lucide-calculator" :loading="previewing" :disabled="busy" @click="simulate">{{ label('start') }}</UButton>
        </div>
        <template v-if="preview">
          <dl class="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-6">
            <div v-for="key in (['scanned', 'expiring', 'eligible', 'protected', 'unresolved', 'bytes'] as const)" :key="key">
              <dt class="text-sm text-muted">{{ label('preview_' + key) }}</dt>
              <dd class="mt-1 text-lg font-semibold tabular-nums">{{ key === 'bytes' ? storageSize(preview.bytes) : preview[key].toLocaleString() }}</dd>
            </div>
          </dl>
          <p v-if="preview.limited" class="mt-3 text-sm text-warning">{{ label('limited') }}</p>
        </template>
      </div>
      <ManageConfirmModal
        v-model:open="confirming" tone="warning" icon="i-lucide-shield-alert" :loading="saving"
        :disabled="!canSave"
        :title="label('confirm')" :description="label('effective')" :confirm-text="t('common.save')" @confirm="save"
      >
        <ul class="mb-3 space-y-1">
          <li v-if="toggleChanged">{{ label('automatic') }} · {{ label(draft.enabled ? 'on' : 'off') }}</li>
          <li v-for="[key] in changed" :key="key">{{ label(key) }} · {{ policy.policy[key] }} → {{ draft[key] }}</li>
        </ul>
        <p v-if="toggleChanged && draft.enabled" class="mb-3 text-sm">{{ t('asset.migration.activation') }}</p>
        <p v-if="toggleChanged && !draft.enabled" class="mb-3 text-sm">{{ label('switchHint') }}</p>
        <p class="mb-3 text-sm text-muted">{{ label('sourcePolicyHint') }}</p>
        <p class="text-sm text-muted">{{ label('effective') }}</p>
      </ManageConfirmModal>
    </template>
  </section>
</template>
