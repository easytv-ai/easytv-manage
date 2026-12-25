<script setup lang="ts">
const props = defineProps<{ raw?: string, cap: number, expanded?: boolean }>()
const { t } = useI18n()
const pricing = computed(() => {
  try {
    return JSON.parse(props.raw || '{}') as {
      tiers?: { when?: string, rates: Record<string, number> }[]
      peak?: number
      peak_hours?: string
      workday?: boolean
      audio_exclusive?: boolean
      discount?: number
      group_ratio?: number
      expression?: string
      currency?: string
      usd_rate?: number
    }
  }
  catch {
    return {}
  }
})
const dimensions = ['p', 'c', 'cr', 'cc', 'cc1h', 'cc12h', 'ai', 'ao', 'img', 'img_o']
const amount = (n: number) => Number((n * 0.04).toFixed(9))
</script>

<template>
  <details v-if="pricing.tiers?.length" class="text-xs leading-5 tabular-nums" :open="expanded">
    <summary class="cursor-pointer text-primary whitespace-nowrap">
      <template v-for="key in ['p', 'c', 'ai', 'ao']" :key="key">
        <span v-if="pricing.tiers[0]?.rates[key] != null" class="mr-2">{{ t('tokenBilling.' + key) }} {{ pricing.tiers[0]?.rates[key] }}</span>
      </template>
      <span class="block text-muted">{{ t('tokenBilling.cap', { n: cap }) }}</span>
    </summary>
    <div class="mt-2 min-w-52 space-y-2 whitespace-normal text-left text-default">
      <div>{{ t('tokenBilling.unit') }} · {{ t('tokenBilling.reference') }}</div>
      <div v-for="(tier, index) of pricing.tiers" :key="index">
        <div v-if="pricing.tiers.length > 1" class="text-muted">{{ tier.when || t('tokenBilling.other') }}</div>
        <template v-for="key in dimensions" :key="key">
          <div v-if="tier.rates[key] != null" class="flex justify-between gap-3">
            <span>{{ t('tokenBilling.' + key) }}</span>
            <span>¥{{ amount(tier.rates[key]!) }} · {{ tier.rates[key] }} {{ t('modelPrice.points') }}</span>
          </div>
        </template>
      </div>
      <div class="text-muted">{{ pricing.currency }} · {{ t('tokenBilling.factor', { d: pricing.discount, g: pricing.group_ratio }) }}</div>
      <div v-if="pricing.peak">{{ pricing.workday ? t('tokenBilling.workday') : t('tokenBilling.daily') }} {{ pricing.peak_hours }} ×{{ pricing.peak }} (UTC+8)</div>
      <div v-if="pricing.audio_exclusive">{{ t('tokenBilling.exclusive') }}</div>
      <div v-if="expanded">{{ t('tokenBilling.note') }}</div>
      <details v-if="expanded && pricing.expression">
        <summary class="cursor-pointer">{{ t('modelPrice.billingExpr') }}</summary>
        <pre class="mt-1 whitespace-pre-wrap break-all">{{ pricing.expression }}</pre>
      </details>
    </div>
  </details>
  <span v-else>{{ t('tokenBilling.cap', { n: cap }) }}</span>
</template>
