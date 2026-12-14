<script setup lang="ts">
defineProps<{
  title: string
  price: number
  origin: number
  discount: string
  unit: string
  benefits: string[]
  badge: string
  featureLabel: string
  featureHint: string
  disabled: boolean
}>()
const featured = defineModel<boolean>('featured', { required: true })
const { t } = useI18n()
</script>

<template>
  <section class="space-y-4">
    <h3 class="editor-section">
      <UIcon name="i-lucide-eye" class="size-4 text-toned" />
      {{ t('common.preview') }}
    </h3>
    <div class="space-y-4 rounded-xl border border-blue-200 bg-default p-4 lg:p-5 dark:border-blue-900">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 class="min-w-0 text-lg font-semibold break-words text-highlighted">{{ title }}</h4>
        <UBadge v-if="featured" variant="soft" icon="i-lucide-star" :label="badge" />
      </div>
      <div class="space-y-1">
        <div class="flex flex-wrap items-baseline gap-x-1.5">
          <strong class="min-w-0 text-3xl font-semibold tracking-tight break-all text-highlighted lg:text-4xl">
            <span class="me-0.5 text-xl">¥</span>{{ price || '—' }}
          </strong>
          <span class="text-sm text-muted">{{ unit }}</span>
        </div>
        <div v-if="origin" class="flex flex-wrap items-center gap-x-2 text-sm">
          <span class="break-all text-muted" :class="{ 'line-through': discount }">¥{{ origin }}</span>
          <span v-if="discount" class="font-medium text-primary">{{ discount }}</span>
        </div>
      </div>
      <ul class="space-y-2.5 border-t border-default pt-4 text-sm text-toned">
        <li v-for="(benefit, index) in benefits" :key="index" class="flex items-start gap-2">
          <UIcon name="i-lucide-check" class="mt-0.5 size-4 shrink-0 text-primary" />
          <span class="min-w-0 break-words">{{ benefit }}</span>
        </li>
      </ul>
    </div>
    <USwitch
      v-model="featured"
      :disabled="disabled"
      :label="featureLabel"
      :description="featureHint"
      :ui="{ root: 'flex-row-reverse justify-between gap-3', label: 'cursor-pointer', description: 'mt-1 text-[13px] text-muted' }"
    />
  </section>
</template>
