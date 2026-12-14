<script setup lang="ts">
import type { PublishStatus } from '~/types/easytv-admin'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  title: string
  icon: string
  record?: { id: number, status: PublishStatus } | null
  saving: boolean
  uploading?: boolean
  compact?: boolean
}>()
const emit = defineEmits<{ save: [] }>()
const { t } = useI18n()
const busy = computed(() => props.saving || props.uploading)
const fields = useTemplateRef('fields')

async function save() {
  emit('save')
  await nextTick()
  const invalid = fields.value?.querySelector<HTMLElement>('[aria-invalid="true"]')
  invalid?.focus({ preventScroll: true })
  invalid?.scrollIntoView({ block: 'center' })
}
</script>

<template>
  <UModal
    v-model:open="open"
    :dismissible="!saving"
    :close="{ disabled: saving }"
    :ui="{
      content: ['manage-editor max-w-[calc(100vw-1rem)] shadow-md sm:max-w-[calc(100vw-3rem)]', compact ? 'w-[54rem]' : 'w-[64rem]'],
      header: 'min-h-0 py-3.5 ps-4 pe-14 sm:ps-6 sm:py-4 shrink-0',
      title: 'flex items-center gap-2.5 text-lg sm:text-xl',
      close: 'top-2.5 end-3 sm:top-3.5 sm:end-5',
      body: 'min-h-0 p-0 sm:p-0 overscroll-contain',
      footer: 'shrink-0 gap-2 bg-default px-4 py-3 sm:px-6 sm:py-4',
    }"
  >
    <template #title>
      <UIcon :name="icon" class="size-5 shrink-0 text-primary" />
      {{ title }}
      <span v-if="record" class="truncate text-sm font-normal tabular-nums text-muted">#{{ record.id }}</span>
    </template>

    <template #body>
      <div ref="fields" class="grid md:grid-cols-[minmax(0,1fr)_38%]">
        <div class="min-w-0 space-y-4 p-4 sm:p-6">
          <slot />
        </div>
        <div class="min-w-0 space-y-5 border-t border-default bg-blue-50/50 p-4 md:border-s md:border-t-0 lg:p-6 dark:bg-zinc-900">
          <slot name="side" />
        </div>
      </div>
    </template>

    <template #footer>
      <div class="me-auto flex min-w-0 items-center gap-2 text-sm text-toned" role="status">
        <template v-if="uploading">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          <span class="truncate">{{ t('common.uploading') }}</span>
        </template>
        <template v-else-if="record">
          <span class="size-2 shrink-0 rounded-full" :class="record.status === 1 ? 'bg-emerald-500' : 'bg-zinc-400'" />
          <span class="truncate">{{ record.status === 1 ? t('common.onShelf') : t('common.offShelf') }}</span>
        </template>
      </div>
      <UButton type="button" color="neutral" variant="outline" class="h-11 justify-center rounded-lg px-4 sm:h-10" :disabled="busy" @click="open = false">
        {{ t('common.cancel') }}
      </UButton>
      <UButton type="button" icon="i-lucide-check" class="h-11 justify-center rounded-lg px-5 sm:h-10" :loading="saving" :disabled="busy" @click="save">
        {{ saving ? t('common.saving') : t('common.save') }}
      </UButton>
    </template>
  </UModal>
</template>

<style>
.manage-editor {
  --ui-primary: var(--color-blue-600);
  --ui-text-muted: #606978;
  --ui-text-dimmed: #67717f;
  --ui-radius: 0.3333rem;
  font-variant-numeric: tabular-nums;
}

.dark .manage-editor {
  --ui-primary: var(--color-blue-400);
  --ui-text-muted: #b4b4bb;
  --ui-text-dimmed: #a8aab2;
}

.manage-editor [data-slot="close"]:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 1px;
}

.manage-editor [data-slot="labelWrapper"] {
  flex-wrap: wrap;
  gap: 2px 8px;
}

.manage-editor [data-slot="labelWrapper"] label {
  color: var(--ui-text-highlighted);
}

.manage-editor [data-slot="labelWrapper"] + [data-slot="container"] {
  margin-top: 6px;
}

.manage-editor :is([data-slot="hint"], [data-slot="help"], [data-slot="error"]) {
  font-size: 0.8125rem;
  line-height: 1.125rem;
}

.manage-editor :is([data-slot="help"], [data-slot="error"]) {
  margin-top: 4px;
}

.manage-editor :is(input:not([type="file"]), button[role="combobox"], textarea) {
  min-width: 0;
  min-height: 40px;
  border-radius: 9px;
}

.manage-editor textarea {
  line-height: 1.6;
  padding-block: 10px;
}

.manage-editor .editor-section {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 1rem;
  font-weight: 600;
  color: var(--ui-text-highlighted);
}

@media (max-width: 639px) {
  .manage-editor :is(input:not([type="file"]), button[role="combobox"]) {
    min-height: 44px;
  }
}
</style>
