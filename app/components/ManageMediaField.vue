<script setup lang="ts">
import { resolveMediaUrl } from '~/utils/media'

const url = defineModel<string>({ required: true })
const props = defineProps<{
  label: string
  file: File | null
  uploading: boolean
  disabled: boolean
  description: string
  portrait?: boolean
  video?: boolean
  uploadLabel?: string
  placeholder?: string
  help?: string
  muted?: boolean
}>()
const emit = defineEmits<{
  select: [file: File | File[] | null | undefined]
  clear: []
}>()
const { t } = useI18n()
const preview = computed(() => resolveMediaUrl(url.value))
const failed = ref(false)
watch(preview, () => { failed.value = false })
const accept = computed(() => props.video
  ? '.mp4,.webm,video/mp4,video/webm'
  : '.jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif')
</script>

<template>
  <section class="space-y-2">
    <div class="flex min-h-8 flex-wrap items-center justify-between gap-x-2">
      <h3 class="editor-section">
        <UIcon :name="video ? 'i-lucide-film' : 'i-lucide-image'" class="size-4 text-toned" />
        {{ label }}
      </h3>
      <div v-if="preview" class="flex items-center gap-1">
        <UFileUpload
          variant="button"
          :model-value="file"
          :accept="accept"
          :disabled="disabled"
          :preview="false"
          reset
          :ui="{ base: 'min-h-11 border-0 bg-transparent p-0 sm:min-h-8', wrapper: 'px-2 py-1.5' }"
          @update:model-value="emit('select', $event)"
        >
          <template #leading>
            <span class="flex items-center gap-1 text-sm font-medium text-primary">
              <UIcon name="i-lucide-refresh-cw" class="size-3.5" />
              {{ t('editor.replace') }}
            </span>
          </template>
        </UFileUpload>
        <UButton type="button" class="min-h-11 sm:min-h-8" size="sm" color="neutral" variant="ghost" :disabled="disabled" @click="emit('clear')">
          {{ t('common.clear') }}
        </UButton>
      </div>
    </div>
    <div v-if="preview" class="relative flex items-center justify-center overflow-hidden rounded-xl bg-zinc-950" :class="portrait ? 'mx-auto aspect-[4/5] w-full max-w-56' : 'aspect-video'">
      <p v-if="failed" class="px-4 text-center text-sm text-zinc-200">{{ t('editor.previewFailed') }}</p>
      <video v-else-if="video" :key="preview" :src="preview" :muted="muted" controls playsinline preload="metadata" class="size-full" :class="{ 'object-cover': portrait }" @error="failed = true" />
      <img v-else :key="preview" :src="preview" :alt="label" class="size-full object-cover" @error="failed = true">
      <span v-if="uploading" class="absolute inset-0 flex items-center justify-center bg-black/60 text-sm text-white">{{ t('common.uploading') }}</span>
    </div>
    <UFileUpload
      v-else
      :model-value="file"
      :accept="accept"
      :label="uploading ? t('common.uploading') : uploadLabel || t('common.uploadCover')"
      :description="description"
      :disabled="disabled"
      :preview="false"
      reset
      :ui="{
        base: 'aspect-video min-h-36 rounded-xl border-dashed border-accented p-2 hover:border-primary hover:bg-blue-50 dark:hover:bg-zinc-800',
        wrapper: 'px-2 py-1',
        label: 'text-balance',
        description: 'text-xs leading-5 text-balance',
      }"
      @update:model-value="emit('select', $event)"
    >
      <template #leading>
        <UIcon v-if="uploading" name="i-lucide-loader-circle" class="size-6 animate-spin text-primary" />
        <UIcon v-else name="i-lucide-cloud-upload" class="size-6 text-primary" />
      </template>
    </UFileUpload>
    <UInput v-if="placeholder" v-model="url" icon="i-lucide-link" :aria-label="label" :placeholder="placeholder" :disabled="disabled" maxlength="1000" class="w-full" />
    <p v-if="help" class="text-[13px] leading-5 text-muted">{{ help }}</p>
  </section>
</template>
