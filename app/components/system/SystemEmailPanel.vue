<script setup lang="ts">
import settingApi from '~/api/setting'
import { isApiSuccess } from '~/utils/admin-user'
import { diffSettingEntries, parseSettingMap, toSettingValue } from '~/utils/admin-setting'

/**
 * 邮件发信配置：注册 / 重置密码 / 绑定邮箱的验证码，以及作品通知和生命周期提醒都走这里。
 * 后端下发的是实际生效值（env 基线 + 后台覆盖），密钥只回 ******** 表示已配置；留空提交保持原值。
 */
type Provider = 'smtp' | 'resend' | 'cloudflare'
type SecretKey = 'SMTPToken' | 'ResendApiKey' | 'CloudflareEmailApiToken'

const { t } = useI18n()
const { notify } = useNotifyToast()

const form = reactive({
  enabled: false,
  provider: 'smtp' as Provider,
  from: '',
  smtpHost: '',
  smtpPort: '465',
  smtpUser: '',
  smtpPass: '',
  resendKey: '',
  cfAccountId: '',
  cfToken: '',
})
const secretSet = reactive<Record<SecretKey, boolean>>({
  SMTPToken: false,
  ResendApiKey: false,
  CloudflareEmailApiToken: false,
})
const errors = reactive({ from: '', smtpHost: '', smtpPort: '', secret: '', cfAccountId: '', testTo: '' })
const loading = ref(true)
const saving = ref(false)
const testing = ref(false)
const testTo = ref('')
let snapshot: { key: string, value: unknown }[] = []

const providerItems = computed(() => [
  { label: 'SMTP', value: 'smtp' },
  { label: 'Resend', value: 'resend' },
  { label: 'Cloudflare Email Sending', value: 'cloudflare' },
])

const emailRe = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
/** 发件人可写成「EasyTV <noreply@example.com>」，取尖括号里的地址校验 */
function senderAddress(raw: string) {
  const text = raw.trim()
  const match = text.match(/<([^<>]+)>\s*$/)
  return (match?.[1] ?? text).trim()
}

function entries() {
  return [
    { key: 'EmailProvider', value: form.provider },
    { key: 'SMTPFrom', value: form.from.trim() },
    { key: 'SMTPServer', value: form.smtpHost.trim() },
    { key: 'SMTPPort', value: form.smtpPort.trim() },
    { key: 'SMTPAccount', value: form.smtpUser.trim() },
    { key: 'CloudflareEmailAccountId', value: form.cfAccountId.trim() },
    // 开关放最后写：先把通道配好再打开，避免中途有一瞬间「已开启但配置是旧的」
    { key: 'EmailVerificationEnabled', value: form.enabled },
  ]
}

function secretEntries() {
  const list: { key: string, value: unknown }[] = []
  if (form.smtpPass.trim())
    list.push({ key: 'SMTPToken', value: form.smtpPass.trim() })
  if (form.resendKey.trim())
    list.push({ key: 'ResendApiKey', value: form.resendKey.trim() })
  if (form.cfToken.trim())
    list.push({ key: 'CloudflareEmailApiToken', value: form.cfToken.trim() })
  return list
}

async function load(opts?: { silent?: boolean }) {
  if (!opts?.silent)
    loading.value = true
  try {
    const map = parseSettingMap(await settingApi.list())
    if (!map) {
      notify(t('system.loadFail'), 'error')
      return
    }
    const provider = String(map.EmailProvider ?? '').toLowerCase()
    form.enabled = map.EmailVerificationEnabled === true || map.EmailVerificationEnabled === 'true'
    form.provider = provider === 'resend' || provider === 'cloudflare' ? provider : 'smtp'
    form.from = String(map.SMTPFrom ?? '')
    form.smtpHost = String(map.SMTPServer ?? '')
    form.smtpPort = String(map.SMTPPort || '465')
    form.smtpUser = String(map.SMTPAccount ?? '')
    form.cfAccountId = String(map.CloudflareEmailAccountId ?? '')
    form.smtpPass = ''
    form.resendKey = ''
    form.cfToken = ''
    for (const key of Object.keys(secretSet) as SecretKey[])
      secretSet[key] = Boolean(String(map[key] ?? '').trim())
    snapshot = entries()
  }
  catch {
    notify(t('system.loadFail'), 'error')
  }
  finally {
    loading.value = false
  }
}

function validate() {
  errors.from = ''
  errors.smtpHost = ''
  errors.smtpPort = ''
  errors.secret = ''
  errors.cfAccountId = ''
  const from = form.from.trim()
  if (from && !emailRe.test(senderAddress(from)))
    errors.from = t('system.emailFromInvalid')
  const port = Number(form.smtpPort.trim())
  if (form.provider === 'smtp' && form.smtpPort.trim() && !(Number.isInteger(port) && port > 0 && port <= 65535))
    errors.smtpPort = t('system.emailPortInvalid')
  // 没打开开关时允许只存一半，方便分几次配
  if (form.enabled) {
    if (!from && !(form.provider === 'smtp' && form.smtpUser.trim()))
      errors.from = t('system.fieldRequired', { field: t('system.emailFrom') })
    if (form.provider === 'smtp' && !form.smtpHost.trim())
      errors.smtpHost = t('system.fieldRequired', { field: t('system.emailSmtpHost') })
    if (form.provider === 'resend' && !form.resendKey.trim() && !secretSet.ResendApiKey)
      errors.secret = t('system.fieldRequired', { field: t('system.emailResendKey') })
    if (form.provider === 'cloudflare') {
      if (!form.cfAccountId.trim())
        errors.cfAccountId = t('system.fieldRequired', { field: t('system.emailCfAccountId') })
      if (!form.cfToken.trim() && !secretSet.CloudflareEmailApiToken)
        errors.secret = t('system.fieldRequired', { field: t('system.emailCfToken') })
    }
  }
  return !errors.from && !errors.smtpHost && !errors.smtpPort && !errors.secret && !errors.cfAccountId
}

async function save() {
  if (!validate())
    return false
  const changed = [...secretEntries(), ...diffSettingEntries(entries(), snapshot)]
  if (!changed.length) {
    notify(t('system.noChange'), 'warning')
    return true
  }
  saving.value = true
  try {
    for (const item of changed) {
      const res = await settingApi.update(item.key, { value: toSettingValue(item.value) })
      if (!isApiSuccess(res)) {
        notify(res?.message ?? t('system.saveFail'), 'error')
        return false
      }
    }
    notify(t('system.emailSaveOk'))
    await load({ silent: true })
    return true
  }
  catch {
    notify(t('system.saveFail'), 'error')
    return false
  }
  finally {
    saving.value = false
  }
}

/** 测试发的是「已保存」的配置，所以有改动先存再发 */
async function sendTest() {
  errors.testTo = ''
  const to = testTo.value.trim()
  if (!emailRe.test(to)) {
    errors.testTo = t('system.emailTestToInvalid')
    return
  }
  const dirty = secretEntries().length > 0 || diffSettingEntries(entries(), snapshot).length > 0
  if (dirty && !(await save()))
    return
  testing.value = true
  try {
    const res = await settingApi.sendTestEmail({ to })
    if (isApiSuccess(res))
      notify(t('system.emailTestOk', { to }))
    else
      notify(res?.message ?? t('system.emailTestFail'), 'error')
  }
  catch {
    notify(t('system.emailTestFail'), 'error')
  }
  finally {
    testing.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <SettingsSectionCard
    :title="t('system.emailTitle')"
    :description="t('system.emailDesc')"
  >
    <div class="grid gap-4 sm:grid-cols-2">
      <UFormField :help="t('system.emailEnabledHelp')">
        <template #label>
          <span class="cursor-pointer" @click="form.enabled = !form.enabled">
            {{ t('system.emailEnabled') }}
          </span>
        </template>
        <div class="inline-flex min-h-10 cursor-pointer items-center" @click="form.enabled = !form.enabled">
          <USwitch :model-value="form.enabled" :disabled="loading" @click.stop @update:model-value="form.enabled = $event" />
        </div>
      </UFormField>
      <UFormField :label="t('system.emailProvider')" :help="t('system.emailProviderHelp')">
        <ManageSelect
          v-model="form.provider"
          :items="providerItems"
          value-key="value"
          class="w-full"
        />
      </UFormField>
      <UFormField
        class="sm:col-span-2"
        :label="t('system.emailFrom')"
        :help="t('system.emailFromHelp')"
        :required="form.enabled"
        :error="errors.from || undefined"
      >
        <UInput v-model="form.from" class="w-full" placeholder="EasyTV <noreply@example.com>" autocomplete="off" />
      </UFormField>

      <template v-if="form.provider === 'smtp'">
        <UFormField
          :label="t('system.emailSmtpHost')"
          :required="form.enabled"
          :error="errors.smtpHost || undefined"
        >
          <UInput v-model="form.smtpHost" class="w-full" placeholder="smtp.example.com" autocomplete="off" />
        </UFormField>
        <UFormField
          :label="t('system.emailSmtpPort')"
          :help="t('system.emailSmtpPortHelp')"
          :error="errors.smtpPort || undefined"
        >
          <UInput v-model="form.smtpPort" class="w-full" placeholder="465" inputmode="numeric" autocomplete="off" />
        </UFormField>
        <UFormField :label="t('system.emailSmtpUser')">
          <UInput v-model="form.smtpUser" class="w-full" placeholder="noreply@example.com" autocomplete="off" />
        </UFormField>
        <UFormField :label="t('system.emailSmtpPass')" :help="t('system.emailSecretHelp')">
          <UInput
            v-model="form.smtpPass"
            type="password"
            class="w-full"
            :placeholder="secretSet.SMTPToken ? t('system.emailSecretSetPh') : t('system.smsAppKeyPh')"
            autocomplete="new-password"
          />
        </UFormField>
      </template>

      <UFormField
        v-else-if="form.provider === 'resend'"
        class="sm:col-span-2"
        :label="t('system.emailResendKey')"
        :help="t('system.emailSecretHelp')"
        :required="form.enabled"
        :error="errors.secret || undefined"
      >
        <UInput
          v-model="form.resendKey"
          type="password"
          class="w-full"
          :placeholder="secretSet.ResendApiKey ? t('system.emailSecretSetPh') : 're_…'"
          autocomplete="new-password"
        />
      </UFormField>

      <template v-else>
        <UFormField
          :label="t('system.emailCfAccountId')"
          :required="form.enabled"
          :error="errors.cfAccountId || undefined"
        >
          <UInput v-model="form.cfAccountId" class="w-full" autocomplete="off" />
        </UFormField>
        <UFormField
          :label="t('system.emailCfToken')"
          :help="t('system.emailSecretHelp')"
          :required="form.enabled"
          :error="errors.secret || undefined"
        >
          <UInput
            v-model="form.cfToken"
            type="password"
            class="w-full"
            :placeholder="secretSet.CloudflareEmailApiToken ? t('system.emailSecretSetPh') : t('system.smsAppKeyPh')"
            autocomplete="new-password"
          />
        </UFormField>
      </template>
    </div>

    <UButton
      type="button"
      :loading="saving"
      :disabled="saving || loading"
      @click="save"
    >
      {{ saving ? t('common.saving') : t('system.emailSave') }}
    </UButton>

    <div class="border-t border-zinc-200 pt-5 dark:border-zinc-800">
      <UFormField
        :label="t('system.emailTestTo')"
        :help="t('system.emailTestHelp')"
        :error="errors.testTo || undefined"
      >
        <div class="flex w-full flex-col gap-2 sm:flex-row">
          <UInput v-model="testTo" class="w-full sm:max-w-sm" placeholder="you@example.com" autocomplete="off" @keyup.enter="sendTest" />
          <UButton
            type="button"
            color="neutral"
            variant="outline"
            :loading="testing"
            :disabled="testing || saving || loading"
            @click="sendTest"
          >
            {{ t('system.emailTestSend') }}
          </UButton>
        </div>
      </UFormField>
    </div>
  </SettingsSectionCard>
</template>
