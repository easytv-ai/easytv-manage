<script setup lang="ts">
import { adminIndustryApi, type Industry } from '~/api/industry'
import { adminCategoryApi, isOk, parsePaged } from '~/api/creative'
import { uploadAssetFile } from '~/api/asset'
import http from '~/api/http'
import { resolveMediaUrl } from '~/utils/media'

definePageMeta({ layout: 'console' })
const { t } = useI18n()
useHead({ title: () => t('console.nav.industry') })
const { notify } = useNotifyToast()
const rows = ref<Industry[]>([])
const loading = ref(true)
const failed = ref(false)
const saving = ref(false)
const uploading = ref(false)
const open = ref(false)
const icons = ['sparkles', 'clapperboard', 'shopping-bag', 'aperture', 'music', 'gamepad-2', 'film', 'video', 'palette']
const inputs = ['image', 'script', 'audio', 'video']
const tools = ['remake', 'canvas', 'edit']
const categoryFields = [
  { scope: 'skill', key: 'skill_category' },
  { scope: 'work', key: 'work_category' },
] as const
const skills = ref<{ id: number, title: string }[]>([])
const names = reactive<Record<number, string>>({})
const keyword = ref('')
const categories = reactive<{ work: string[], skill: string[] }>({ work: [], skill: [] })
const models = ref<string[]>([])
const form = ref<Industry>(blank())
function blank(): Industry {
  return {
    id: 0, name: '', title: '', icon: 'sparkles', background: '', input_kind: 'image',
    placeholder: '', text_model: '', guide: '', ratio: '', skill_ids: [], skill_category: '',
    work_category: '', tools: [...tools], sort_order: (rows.value.at(-1)?.sort_order ?? 0) + 10, status: 2,
  }
}

async function load() {
  loading.value = true
  const result = parsePaged<Industry>(await adminIndustryApi.list())
  failed.value = !result
  if (result)
    rows.value = result.items
  loading.value = false
}

async function options() {
  await Promise.all((['work', 'skill'] as const).map(async (scope) => {
    const raw = await adminCategoryApi.list({ scope, status: 1 })
    categories[scope] = parsePaged<{ name: string }>(raw)?.items.map(row => row.name) ?? []
  }))
  const res = await http.get('/generation/models')
  if (res?.success)
    models.value = res.data.filter((m: { type: string }) => m.type === 'text').map((m: { model: string }) => m.model)
}

let ticket = 0
async function searchSkills() {
  const id = ++ticket
  const raw = await http.get('/skill', { keyword: keyword.value.trim() || undefined, page_size: 20 })
  if (id !== ticket)
    return
  skills.value = parsePaged<{ id: number, title: string }>(raw)?.items ?? []
  for (const item of skills.value)
    names[item.id] = item.title
}

function edit(row?: Industry) {
  form.value = row
    ? { ...blank(), ...row, skill_ids: [...(row.skill_ids ?? [])], tools: [...(row.tools ?? [])] }
    : blank()
  keyword.value = ''
  skills.value = []
  open.value = true
  void searchSkills()
  Object.assign(names, row?.skill_names)
}

function choices(values: string[], current: string) {
  return [
    { label: t('industry.default'), value: '__none' },
    ...[...new Set([...values, current])].filter(Boolean).map(value => ({ label: value, value })),
  ]
}
function optional(value: unknown) {
  return value === '__none' ? '' : String(value)
}
function move<T>(list: T[], index: number) {
  if (index > 0)
    list.splice(index - 1, 0, ...list.splice(index, 1))
}
async function upload(files: File | File[] | null | undefined) {
  const file = Array.isArray(files) ? files[0] : files
  if (!file || uploading.value)
    return
  if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type))
    return notify(t('common.imageTypeOnly'), 'error')
  if (file.size > 8 * 1024 * 1024)
    return notify(t('common.imageTooLarge', { n: 8 }), 'error')
  uploading.value = true
  try {
    form.value.background = await uploadAssetFile(file)
  }
  catch {
    notify(t('common.uploadFail'), 'error')
  }
  finally {
    uploading.value = false
  }
}
async function save() {
  if (saving.value || uploading.value || !form.value.name.trim())
    return
  saving.value = true
  try {
    const result = await adminIndustryApi.save(form.value)
    if (!isOk(result)) {
      notify(result?.message || t('common.saveFail'), 'error')
      return
    }
    open.value = false
    notify(t('industry.saved'))
    await load()
  }
  finally {
    saving.value = false
  }
}
onMounted(() => {
  void load()
  void options()
})
</script>

<template>
  <div class="console-container">
    <ManagePageHeader :page-title="t('console.nav.industry')" :page-description="t('industry.description')">
      <template #actions>
        <UButton icon="i-lucide-plus" :disabled="loading || failed" @click="edit()">{{ t('common.create') }}</UButton>
      </template>
    </ManagePageHeader>
    <div v-if="loading" class="space-y-3">
      <USkeleton v-for="i in 5" :key="i" class="h-16 w-full" />
    </div>
    <UButton v-else-if="failed" color="neutral" variant="outline" icon="i-lucide-refresh-cw" @click="load">{{ t('common.loadFail') }} · {{ t('common.refresh') }}</UButton>
    <div v-else class="divide-y divide-default overflow-hidden rounded-xl border border-default bg-default">
      <div v-for="row in rows" :key="row.id" class="flex flex-wrap items-center gap-4 p-4 hover:bg-elevated/50">
        <span class="w-8 text-center text-sm tabular-nums text-muted">{{ row.sort_order }}</span>
        <img v-if="row.background" :src="resolveMediaUrl(row.background)" alt="" class="h-12 w-16 rounded-lg object-cover">
        <div v-else class="grid h-12 w-16 place-items-center rounded-lg bg-elevated"><UIcon :name="'i-lucide-' + row.icon" class="size-5" /></div>
        <div class="min-w-32 flex-1">
          <p class="font-medium">{{ row.name }}</p>
          <p class="truncate text-sm text-muted">{{ row.title || t('industry.default') }}</p>
        </div>
        <div class="hidden flex-1 text-sm text-muted lg:block">
          {{ t('industry.' + row.input_kind) }} · {{ row.work_category || t('industry.default') }}
          <p class="mt-1">{{ row.tools?.map(tool => t('industry.' + tool)).join(' · ') }}</p>
        </div>
        <UBadge :color="row.status === 1 ? 'success' : 'neutral'" variant="subtle">{{ t(row.status === 1 ? 'common.enabled' : 'common.disabled') }}</UBadge>
        <UButton variant="soft" @click="edit(row)">{{ t('common.edit') }}</UButton>
      </div>
    </div>

    <UModal v-model:open="open" :dismissible="!uploading && !saving" :close="!uploading && !saving" :title="form.name || t('console.nav.industry')" :ui="{ content: 'sm:max-w-3xl', footer: 'justify-end gap-2' }">
      <template #body>
        <div class="grid gap-5 sm:grid-cols-2">
          <UFormField :label="t('common.name')" required>
            <UInput v-model="form.name" class="w-full" maxlength="30" />
          </UFormField>
          <div class="flex items-end gap-4">
            <UFormField :label="t('common.sortOrder')"><UInputNumber v-model="form.sort_order" :min="0" :step="1" class="w-32" /></UFormField>
            <USwitch class="mb-1.5" :model-value="form.status === 1" :label="t('common.enabled')" @update:model-value="form.status = $event ? 1 : 2" />
          </div>
          <UFormField :label="t('industry.icon')" class="sm:col-span-2">
            <div class="flex flex-wrap gap-2">
              <UButton v-for="icon in icons" :key="icon" :icon="'i-lucide-' + icon" :aria-label="icon" :aria-pressed="form.icon === icon" :variant="form.icon === icon ? 'solid' : 'outline'" @click="form.icon = icon" />
            </div>
          </UFormField>
          <ManageMediaField v-model="form.background" :label="t('industry.background')" :description="t('industry.coverHint')" :placeholder="t('common.pasteUrl')" :file="null" :uploading="uploading" :disabled="saving || uploading" @select="upload" @clear="form.background = ''" />
          <div class="space-y-4">
            <UFormField :label="t('common.title')"><UInput v-model="form.title" maxlength="80" class="w-full" /></UFormField>
            <UFormField :label="t('industry.input')">
              <USelect v-model="form.input_kind" :items="inputs.map(value => ({ label: t('industry.' + value), value }))" class="w-full" />
            </UFormField>
            <UFormField :label="t('industry.placeholder')"><UTextarea v-model="form.placeholder" maxlength="200" class="w-full" /></UFormField>
          </div>
          <UFormField :label="t('industry.model')">
            <USelect :model-value="form.text_model || '__none'" :items="choices(models, form.text_model)" class="w-full" @update:model-value="form.text_model = optional($event)" />
          </UFormField>
          <UFormField :label="t('industry.ratio')">
            <USelect :model-value="form.ratio || '__none'" :items="choices(['16:9', '9:16', '1:1', '4:3', '3:4'], form.ratio)" class="w-full" @update:model-value="form.ratio = optional($event)" />
          </UFormField>
          <UFormField class="sm:col-span-2" :label="t('industry.guide')" :help="t('industry.guideHint')">
            <UTextarea v-model="form.guide" maxlength="2000" :rows="3" class="w-full" />
          </UFormField>
          <UFormField v-for="{ scope, key } in categoryFields" :key="scope" :label="t('industry.' + scope)">
            <USelect :model-value="form[key] || '__none'" :items="choices(categories[scope], form[key])" class="w-full" @update:model-value="form[key] = optional($event)" />
          </UFormField>
          <UFormField :label="t('industry.pinned')" class="sm:col-span-2" :help="t('industry.pinHint')">
            <div v-for="(id, index) in form.skill_ids" :key="id" class="mb-2 flex items-center gap-2 rounded-lg bg-elevated px-3 py-1">
              <span class="flex-1 truncate">{{ names[id] || '#' + id }}</span>
              <UButton variant="ghost" icon="i-lucide-arrow-up" :disabled="!index" :aria-label="t('industry.up')" @click="move(form.skill_ids, index)" />
              <UButton variant="ghost" icon="i-lucide-x" :aria-label="t('industry.remove')" @click="form.skill_ids.splice(index, 1)" />
            </div>
            <div v-if="form.skill_ids.length < 4" class="flex gap-2">
              <UInput v-model="keyword" :placeholder="t('industry.find')" class="flex-1" @keyup.enter="searchSkills" />
              <UButton variant="soft" @click="searchSkills">{{ t('common.search') }}</UButton>
            </div>
            <div v-if="form.skill_ids.length < 4" class="mt-2 flex max-h-24 flex-wrap gap-2 overflow-auto">
              <UButton v-for="skill in skills" :key="skill.id" color="neutral" size="xs" variant="outline" :disabled="form.skill_ids.includes(skill.id)" @click="form.skill_ids.push(skill.id)">{{ skill.title }}</UButton>
            </div>
          </UFormField>
          <UFormField class="sm:col-span-2" :label="t('industry.tools')">
            <div class="flex flex-wrap gap-2">
              <div v-for="(tool, index) in form.tools" :key="tool" class="flex items-center rounded-md bg-elevated pl-2">
                {{ t('industry.' + tool) }}
                <UButton variant="ghost" icon="i-lucide-arrow-left" :disabled="!index" :aria-label="t('industry.up')" @click="move(form.tools, index)" />
                <UButton variant="ghost" icon="i-lucide-x" :aria-label="t('industry.remove')" @click="form.tools.splice(index, 1)" />
              </div>
              <UButton v-for="tool in tools.filter(key => !form.tools.includes(key))" :key="tool" variant="outline" icon="i-lucide-plus" @click="form.tools.push(tool)">{{ t('industry.' + tool) }}</UButton>
            </div>
          </UFormField>
        </div>
      </template>
      <template #footer>
        <UButton color="neutral" variant="outline" :disabled="saving || uploading" @click="open = false">{{ t('common.cancel') }}</UButton>
        <UButton :loading="saving" :disabled="saving || uploading || !form.name.trim()" @click="save">{{ t('common.save') }}</UButton>
      </template>
    </UModal>
  </div>
</template>
