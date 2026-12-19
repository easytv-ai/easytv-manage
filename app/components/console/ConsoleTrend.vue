<script setup lang="ts">
type Metric = 'money' | 'tasks' | 'users'
type Day = { day: string } & Record<Metric, number>
const props = defineProps<{ days: Day[] }>()
const { t, locale } = useI18n()
const metrics = [
  { id: 'money', key: 'legendIncome' },
  { id: 'tasks', key: 'legendGen' },
  { id: 'users', key: 'legendUsers' },
] as const
const metric = ref<Metric>('money')
const hovered = ref<number>()
const ceiling = computed(() => {
  const max = Math.max(0, ...props.days.map(day => day[metric.value]))
  const step = metric.value === 'money' ? 0.01 : 1
  const unit = Math.max(step, 10 ** Math.floor(Math.log10(max / 4)))
  return Math.max(1, Math.ceil(max / (4 * unit))) * 4 * unit
})
const points = computed(() => props.days.map((day, index) => ({
  x: props.days.length === 1 ? 50 : index * 100 / (props.days.length - 1),
  y: 100 - day[metric.value] * 100 / ceiling.value,
  day: day.day,
  value: day[metric.value],
})))
const path = computed(() => points.value.map(p => p.x + ',' + p.y).join(' '))
const selected = computed(() => points.value[hovered.value ?? points.value.length - 1])
function format(value: number) {
  return (metric.value === 'money' ? '¥' : '') + value.toLocaleString(locale.value, { maximumFractionDigits: 2 })
}
</script>

<template>
  <section class="console-panel flex flex-col p-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-semibold">{{ t('dashboard.trend') }} <span class="ml-1 text-xs font-normal text-muted">{{ t('dashboard.last14') }}</span></h2>
      <div class="flex rounded-lg bg-muted p-1 text-xs">
        <button
          v-for="m in metrics"
          :key="m.id"
          type="button"
          class="min-h-7 rounded-md px-2 sm:px-3"
          :aria-pressed="metric === m.id"
          :class="metric === m.id ? 'bg-default font-semibold text-primary shadow-sm' : 'text-muted'"
          @click="metric = m.id"
        >
          {{ t('dashboard.' + m.key) }}
        </button>
      </div>
    </div>
    <template v-if="selected">
      <p class="mt-2 flex items-center gap-2 text-sm tabular-nums">
        <span class="text-muted">{{ selected.day }}</span>
        <strong class="text-primary">{{ format(selected.value) }}</strong>
      </p>
      <div class="mt-5 mr-4 mb-7 flex min-h-40 flex-1 gap-3 text-[11px] text-muted tabular-nums">
        <div class="flex flex-col justify-between text-right">
          <span v-for="i in 5" :key="i" class="relative h-0 -translate-y-2">{{ format((5 - i) * ceiling / 4) }}</span>
        </div>
        <div class="relative min-w-0 flex-1" @mouseleave="hovered = undefined" @focusout="hovered = undefined">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" class="absolute size-full overflow-visible text-primary">
            <defs>
              <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="currentColor" stop-opacity=".22" />
                <stop offset="100%" stop-color="currentColor" stop-opacity=".02" />
              </linearGradient>
            </defs>
            <line v-for="i in 5" :key="i" x1="0" x2="100" :y1="(i - 1) * 25" :y2="(i - 1) * 25" stroke="var(--ui-border)" stroke-dasharray="4 4" vector-effect="non-scaling-stroke" />
            <polygon :points="'0,100 ' + path + ' 100,100'" fill="url(#trend-fill)" />
            <polyline :points="path" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
          </svg>
          <div v-for="(p, i) in points" :key="p.day" class="absolute inset-y-0" :style="{ left: p.x + '%' }">
            <span v-if="(i % 3 === 0 && i < points.length - 2) || i === points.length - 1" class="absolute top-full mt-2 -translate-x-1/2 whitespace-nowrap" :class="{ 'hidden sm:block': i % 6 !== 0 && i !== points.length - 1 }">{{ p.day }}</span>
            <span v-if="selected === p" class="absolute inset-y-0 border-l border-dashed border-primary/50">
              <span class="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-default bg-primary" :style="{ top: p.y + '%' }" />
            </span>
          </div>
          <button
            v-for="(p, i) in points"
            :key="i"
            type="button"
            class="absolute inset-y-0"
            :style="{ left: (i ? p.x - 50 / (points.length - 1) : 0) + '%', right: (i === points.length - 1 ? 0 : 100 - p.x - 50 / (points.length - 1)) + '%' }"
            :aria-label="p.day + ' ' + format(p.value)"
            @pointerenter="hovered = i"
            @click="hovered = i"
            @focus="hovered = i"
          />
        </div>
      </div>
    </template>
    <p v-else class="m-auto py-12 text-sm text-muted">{{ t('dashboard.funnelEmpty') }}</p>
  </section>
</template>
