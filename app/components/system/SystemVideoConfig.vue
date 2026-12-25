<script setup lang="ts">
import mediaApi, { type VideoConfig, type VideoConfigPatch } from '~/api/media'
import { isApiSuccess } from '~/utils/admin-user'

const { t } = useI18n()
const { notify } = useNotifyToast()
const config = ref<VideoConfig>()
const loading = ref(false)
const saving = ref(false)
const form = reactive({
  multipart: false,
  ims: false,
  region: '',
  keyId: '',
  secret: '',
  useEnv: false,
})

const keyHint = computed(() => {
  if (config.value?.stored_keys)
    return config.value.has_keys ? 'storedKeys' : 'unreadableKeys'
  return config.value?.has_keys ? 'envKeys' : 'noKeys'
})
const keyPlaceholder = computed(() => config.value?.has_keys && !form.useEnv
  ? t('system.videoConfig.configuredPh')
  : undefined)
const dependencies = computed(() => [
  { name: 'OSS', ready: config.value?.oss_ready },
])

function apply(data: VideoConfig) {
  config.value = data
  Object.assign(form, {
    multipart: data.multipart_enabled,
    ims: data.ims_enabled,
    region: data.ims_region,
    keyId: '',
    secret: '',
    useEnv: false,
  })
}

async function refreshStatus() {
  loading.value = true
  try {
    const res = await mediaApi.videoConfig()
    if (!isApiSuccess(res) || !res?.data)
      return
    if (config.value) {
      // 保存下方的工具路径时只刷新依赖状态，保留这里尚未提交的编辑。
      const { oss_ready } = res.data
      Object.assign(config.value, { oss_ready })
    }
    else {
      apply(res.data)
    }
  }
  finally {
    loading.value = false
  }
}

async function save() {
  const previous = config.value
  if (!previous || saving.value)
    return
  const patch: VideoConfigPatch = {}
  if (form.multipart !== previous.multipart_enabled)
    patch.multipart_enabled = form.multipart
  if (form.ims !== previous.ims_enabled)
    patch.ims_enabled = form.ims
  if (form.region.trim() !== previous.ims_region)
    patch.ims_region = form.region.trim()
  if (form.useEnv) {
    patch.use_env_keys = true
  }
  else if (form.keyId.trim() || form.secret.trim()) {
    if (!form.keyId.trim() || !form.secret.trim()) {
      notify(t('system.videoConfig.pairRequired'), 'warning')
      return
    }
    patch.access_key_id = form.keyId.trim()
    patch.access_key_secret = form.secret.trim()
  }
  if (!Object.keys(patch).length) {
    notify(t('system.noChange'), 'warning')
    return
  }
  saving.value = true
  try {
    const res = await mediaApi.updateVideoConfig(patch)
    if (!isApiSuccess(res) || !res?.data) {
      notify(res?.message || t('system.saveFail'), 'error')
      return
    }
    apply(res.data)
    notify(t('system.mediaSaveOk'))
  }
  finally {
    saving.value = false
  }
}

defineExpose({ refreshStatus })
onMounted(refreshStatus)
</script>

<template>
  <SettingsSectionCard
    :title="t('system.videoConfig.title')"
    :description="t('system.videoConfig.description')"
  >
    <div v-if="!config" class="flex items-center gap-3 text-sm text-muted">
      <template v-if="loading">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
        {{ t('common.loading') }}
      </template>
      <template v-else>
        {{ t('system.loadFail') }}
        <UButton color="neutral" variant="outline" size="sm" @click="refreshStatus">
          {{ t('system.videoConfig.retry') }}
        </UButton>
      </template>
    </div>
    <div v-else class="space-y-4">
      <div class="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <span v-for="item in dependencies" :key="item.name" class="inline-flex items-center gap-1.5">
          <UIcon
            :name="item.ready ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
            :class="item.ready ? 'text-success' : 'text-warning'"
            class="size-4"
          />
          {{ item.name }} {{ t(item.ready ? 'system.videoConfig.ready' : 'system.videoConfig.missing') }}
        </span>
      </div>
      <p v-if="config.isolated" class="text-sm text-warning">
        {{ t('system.videoConfig.isolated') }}
      </p>
      <USwitch
        v-model="form.multipart"
        :disabled="saving"
        :label="t('system.videoConfig.multipart')"
        :description="t('system.videoConfig.multipartHint')"
      />
      <USwitch
        v-model="form.ims"
        :disabled="saving"
        :label="t('system.videoConfig.ims')"
        :description="t('system.videoConfig.imsHint')"
      />
      <p v-if="config.ims_enabled && !config.worker_enabled" class="text-sm text-warning">
        {{ t('system.videoConfig.workerOff') }}
      </p>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <UFormField :label="t('system.videoConfig.region')" :help="t('system.videoConfig.regionHint')">
          <UInput v-model="form.region" :disabled="saving" class="w-full" placeholder="cn-hangzhou" />
        </UFormField>
        <UFormField label="IMS AccessKey ID">
          <UInput
            v-model="form.keyId"
            type="password"
            autocomplete="new-password"
            class="w-full"
            :placeholder="keyPlaceholder"
            :disabled="saving || form.useEnv || !config.can_store_keys"
          />
        </UFormField>
        <UFormField label="IMS AccessKey Secret">
          <UInput
            v-model="form.secret"
            type="password"
            autocomplete="new-password"
            class="w-full"
            :placeholder="keyPlaceholder"
            :disabled="saving || form.useEnv || !config.can_store_keys"
          />
        </UFormField>
      </div>
      <p class="text-sm text-muted">
        {{ t(`system.videoConfig.${keyHint}`) }} {{ t('system.videoConfig.pairHint') }}
      </p>
      <p v-if="!config.can_store_keys" class="text-sm text-warning">
        {{ t('system.videoConfig.cryptoHint') }}
      </p>
      <UCheckbox v-if="config.stored_keys" v-model="form.useEnv" :disabled="saving" :label="t('system.videoConfig.useEnv')" />
      <UButton type="button" :loading="saving" :disabled="saving || loading" @click="save">
        {{ saving ? t('common.saving') : t('system.videoConfig.save') }}
      </UButton>
    </div>
  </SettingsSectionCard>
</template>
