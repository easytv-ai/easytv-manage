<script setup lang="ts">
import { stats as statsApi } from '~/api/stats'
import { adminWithdrawApi } from '~/api/withdraw'
import { adminUgcApi } from '~/api/ugc'
import { adminReportApi, adminSkillApi, adminWorkApi, isOk } from '~/api/creative'
import { adminPartnerApi } from '~/api/partner'

const { t } = useI18n()
useHead({ title: () => t('dashboard.pageTitle') })
definePageMeta({ layout: 'console' })

const localePath = useLocalePath()
const { notify } = useNotifyToast()

type ChannelPaid = {
  paid_today: number
  money_today: number
  paid_month: number
  money_month: number
}
type ChannelRecharge = {
  count_today: number
  money_today: number
  count_month: number
  money_month: number
}
type Stats = {
  users: { total: number, today: number, members: number }
  content: { works_published: number, projects: number, canvases: number, assets: number, skills: number }
  tasks: { total: number, today: number, running: number, succeeded: number, failed: number }
  points: { consumed_today: number, consumed_month: number, granted_month: number }
  orders: {
    paid_today: number
    money_today: number
    paid_month: number
    money_month: number
    pending: number
    refunded_month: number
    refunded_money_month: number
    wechat?: ChannelPaid
    alipay?: ChannelPaid
  }
  recharge?: { wechat?: ChannelRecharge, alipay?: ChannelRecharge }
  daily: { day: string, users: number, tasks: number, money: number }[]
}

/** 增长漏斗：GET /admin/stats/funnel */
type FunnelDay = { day: string, register: number, first_task: number, first_video: number, first_work: number, pay_success: number }
type FunnelSource = { source: string, aff_code: string, bonus_code: string, register: number, paid: number, amount: number }
type FunnelData = { from: number, to: number, days: FunnelDay[], by_source: FunnelSource[] }

function emptyPaid(): ChannelPaid {
  return { paid_today: 0, money_today: 0, paid_month: 0, money_month: 0 }
}
function emptyRecharge(): ChannelRecharge {
  return { count_today: 0, money_today: 0, count_month: 0, money_month: 0 }
}

const loading = ref(true)
const data = ref<Stats | null>(null)

async function fetchStats() {
  loading.value = true
  try {
    const raw = await statsApi.overview()
    if (!isOk(raw) || !raw.data?.users) {
      notify(raw?.message ?? t('dashboard.loadFail'), 'error')
      return
    }
    data.value = raw.data as Stats
  }
  finally {
    loading.value = false
  }
}

const sample = { page: 1, page_size: 1 }
const pending = { ...sample, status: 0 }
const queues = [
  { label: 'communityAudit.tabWork', icon: 'i-lucide-clapperboard', to: { path: '/community-audit', query: { type: 'work', status: '0' } }, load: () => adminWorkApi.list({ ...sample, review_status: 0 }) },
  { label: 'communityAudit.tabReport', icon: 'i-lucide-flag', to: { path: '/community-audit', query: { type: 'report', status: '0' } }, load: () => adminReportApi.list(pending) },
  { label: 'console.nav.ugc', icon: 'i-lucide-video', to: { path: '/ugc' }, load: () => adminUgcApi.list(pending) },
  { label: 'console.nav.skill', icon: 'i-lucide-blocks', to: { path: '/skill', query: { tab: 'pending' } }, load: () => adminSkillApi.list({ ...sample, source: 'user', review_status: 1 }) },
  { label: 'console.nav.partner', icon: 'i-lucide-handshake', to: { path: '/partner' }, load: () => adminPartnerApi.list(pending) },
  { label: 'console.nav.withdraw', icon: 'i-lucide-wallet', to: { path: '/withdraw' }, load: () => adminWithdrawApi.list(pending) },
]
const counts = ref<Record<string, number | null>>({})
const refreshing = ref(false)

async function loadCount(key: string, load: () => Promise<unknown>) {
  try {
    const raw = await load() as { success?: boolean, data?: { total?: number } }
    counts.value[key] = raw?.success && typeof raw.data?.total === 'number' ? raw.data.total : null
  }
  catch {
    counts.value[key] = null
  }
}

async function refresh() {
  if (refreshing.value)
    return
  refreshing.value = true
  counts.value = {}
  try {
    await Promise.all([
      fetchStats(),
      loadFunnel(),
      loadCount('approved', () => adminPartnerApi.list({ ...sample, status: 1 })),
      ...queues.map(q => loadCount(q.label, q.load)),
    ])
  }
  finally {
    refreshing.value = false
  }
}

onMounted(refresh)
useRefreshOnTabVisible(refresh)

function dateInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const funnelLoading = ref(false)
const funnel = ref<FunnelData | null>(null)
const funnelForm = reactive({
  from: dateInput(new Date(Date.now() - 13 * 86400 * 1000)),
  to: dateInput(new Date()),
  source: '',
})

async function loadFunnel() {
  if (funnelLoading.value)
    return
  funnelLoading.value = true
  try {
    const from = Math.floor(Date.parse(`${funnelForm.from}T00:00:00`) / 1000)
    const to = Math.floor(Date.parse(`${funnelForm.to}T23:59:59`) / 1000)
    const query: { from?: number, to?: number, source?: string } = {}
    if (Number.isFinite(from) && from > 0)
      query.from = from
    if (Number.isFinite(to) && to > 0)
      query.to = to
    if (funnelForm.source.trim())
      query.source = funnelForm.source.trim()
    const raw = await statsApi.funnel(query)
    if (!isOk(raw) || !raw.data?.days) {
      notify(raw?.message ?? t('dashboard.funnelLoadFail'), 'error')
      return
    }
    funnel.value = raw.data as FunnelData
  }
  finally {
    funnelLoading.value = false
  }
}

const FUNNEL_STEPS = ['register', 'first_task', 'first_video', 'first_work', 'pay_success'] as const
type FunnelStep = typeof FUNNEL_STEPS[number]

/** 漏斗汇总：每步人数与相对上一步的转化率 */
const funnelSteps = computed(() => {
  const days = funnel.value?.days ?? []
  const sum = (k: FunnelStep) => days.reduce((acc, d) => acc + (Number(d[k]) || 0), 0)
  let prev = 0
  return FUNNEL_STEPS.map((key, i) => {
    const value = sum(key)
    const rate = i === 0 ? null : prev > 0 ? Math.round((value / prev) * 1000) / 10 : 0
    prev = value
    return { key, value, rate }
  })
})

const pct = (v: number | null) => v == null ? '' : `${v}%`
const sourceName = (s: FunnelSource) => s.source || s.aff_code || s.bonus_code ? [s.source, s.aff_code, s.bonus_code].filter(Boolean).join(' · ') : t('dashboard.funnelDirect')

const money = (v: number) => `¥${(Number(v) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
const num = (v: number) => (Number(v) || 0).toLocaleString()

const cards = computed(() => {
  const d = data.value
  if (!d)
    return []
  return [
    { title: t('dashboard.incomeToday'), value: money(d.orders.money_today), sub: t('dashboard.incomeTodaySub', { count: d.orders.paid_today, money: money(d.orders.money_month), monthCount: d.orders.paid_month }), to: { path: '/order', query: { status: 'paid' } }, icon: 'i-lucide-banknote', color: 'text-emerald-600' },
    { title: t('dashboard.genToday'), value: num(d.tasks.today), sub: t('dashboard.genTodaySub', { running: d.tasks.running, succeeded: num(d.tasks.succeeded), failed: num(d.tasks.failed) }), to: { path: '/task' }, icon: 'i-lucide-sparkles', color: 'text-blue-600' },
    { title: t('dashboard.pointsToday'), value: num(d.points.consumed_today), sub: t('dashboard.pointsTodaySub', { consumed: num(d.points.consumed_month), granted: num(d.points.granted_month) }), to: { path: '/wallet' }, icon: 'i-lucide-coins', color: 'text-amber-600' },
    { title: t('dashboard.users'), value: num(d.users.total), sub: t('dashboard.usersSub', { today: d.users.today, members: d.users.members }), to: { path: '/user' }, icon: 'i-lucide-users', color: 'text-violet-600' },
    { title: t('dashboard.works'), value: num(d.content.works_published), sub: t('dashboard.worksSub', { projects: num(d.content.projects), canvases: num(d.content.canvases), assets: num(d.content.assets), skills: num(d.content.skills) }), to: { path: '/work' }, icon: 'i-lucide-clapperboard', color: 'text-pink-600' },
    { title: t('dashboard.pendingOrders'), value: num(d.orders.pending), sub: t('console.nav.order'), to: { path: '/order', query: { status: 'pending' } }, icon: 'i-lucide-receipt', color: 'text-muted' },
    { title: t('dashboard.refundMonth'), value: money(d.orders.refunded_money_month), sub: t('dashboard.refundMonthSub', { count: d.orders.refunded_month }), to: { path: '/order', query: { status: 'refunded' } }, icon: 'i-lucide-undo-2', color: 'text-rose-600' },
    { title: t('dashboard.partners'), value: counts.value.approved == null ? '—' : num(counts.value.approved), sub: t('dashboard.partnersSub', { pending: counts.value['/partner'] ?? '—' }), to: { path: '/partner' }, icon: 'i-lucide-handshake', color: 'text-teal-600' },
  ]
})

const channels = computed(() => {
  const d = data.value
  if (!d)
    return []
  return [
    {
      key: 'wechat',
      name: t('dashboard.wechatPay'),
      icon: 'i-lucide-smartphone',
      color: 'text-emerald-600',
      order: d.orders.wechat ?? emptyPaid(),
      recharge: d.recharge?.wechat ?? emptyRecharge(),
    },
    {
      key: 'alipay',
      name: t('dashboard.alipay'),
      icon: 'i-lucide-wallet',
      color: 'text-blue-600',
      order: d.orders.alipay ?? emptyPaid(),
      recharge: d.recharge?.alipay ?? emptyRecharge(),
    },
  ]
})

</script>

<template>
  <div class="console-container">
    <ManagePageHeader :page-title="t('dashboard.title')" :page-description="t('dashboard.description')">
      <template #actions>
        <UButton type="button" variant="outline" icon="i-lucide-refresh-cw" :loading="refreshing" @click="refresh">{{ t('dashboard.refresh') }}</UButton>
      </template>
    </ManagePageHeader>

    <ConsoleSetupWizard />

    <div v-if="loading && !data" class="flex min-h-72 flex-col items-center justify-center gap-3 text-muted">
      <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" />
      <span class="text-sm">{{ t('common.loading') }}</span>
    </div>

    <UEmpty v-else-if="!data" icon="i-lucide-cloud-off" :title="t('dashboard.loadFail')" class="min-h-72" />
    <template v-else>
      <div class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <NuxtLink
          v-for="card in cards.slice(0, 4)"
          :key="card.title"
          :to="localePath(card.to)"
          class="console-panel p-3 transition hover:border-primary/50 hover:shadow-sm sm:p-5"
        >
          <div class="flex items-center justify-between text-sm text-muted">
            <span>{{ card.title }}</span>
            <span class="grid size-6 shrink-0 place-items-center sm:size-8 rounded-lg bg-current/10 dark:brightness-150" :class="card.color">
              <UIcon :name="card.icon" class="size-[18px]" />
            </span>
          </div>
          <p class="mt-2 text-xl font-semibold tracking-tight tabular-nums break-words sm:text-2xl 2xl:text-3xl">{{ card.value }}</p>
          <p class="mt-2 text-xs text-muted">{{ card.sub }}</p>
        </NuxtLink>
      </div>

      <div class="mt-5 grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <ConsoleTrend :days="data.daily ?? []" />
        <section class="console-panel px-5 py-4">
          <h2 class="mb-2 font-semibold">{{ t('dashboard.queue') }}</h2>
          <NuxtLink
            v-for="q in queues"
            :key="q.label"
            :to="localePath(q.to)"
            class="flex min-h-12 items-center gap-3 border-b border-default text-sm last:border-0 hover:text-primary"
          >
            <UIcon :name="q.icon" class="size-[17px] text-muted" />
            <span class="flex-1">{{ t(q.label) }}</span>
            <span v-if="counts[q.label] === undefined" class="h-4 w-8 animate-pulse rounded bg-accented" />
            <span v-else-if="counts[q.label] === null" class="text-xs text-muted">{{ t('dashboard.unavailable') }}</span>
            <span v-else class="font-semibold tabular-nums" :class="counts[q.label] ? 'text-primary' : 'text-muted'">{{ counts[q.label] }}</span>
            <UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed" />
          </NuxtLink>
        </section>
      </div>

      <div class="console-panel mt-5 grid grid-cols-2 gap-y-4 py-5 xl:grid-cols-4">
        <NuxtLink v-for="card in cards.slice(4)" :key="card.title" :to="localePath(card.to)" class="min-w-0 px-3 break-words hover:text-primary sm:px-5 xl:border-r xl:border-default xl:last:border-0">
          <span class="flex items-center gap-2 text-sm text-muted"><UIcon :name="card.icon" class="size-4" />{{ card.title }}</span>
          <p class="mt-1 text-xl font-semibold tabular-nums">{{ card.value }}</p>
          <p class="mt-1 text-xs text-muted">{{ card.sub }}</p>
        </NuxtLink>
      </div>

      <div class="mt-6">
        <h2 class="mb-3 text-sm font-semibold">{{ t('dashboard.channels') }}</h2>
        <div class="grid gap-4 sm:grid-cols-2">
          <NuxtLink
            v-for="ch in channels"
            :key="ch.key"
            :to="localePath({ path: '/order', query: { status: 'paid' } })"
            class="console-panel p-3 transition hover:border-primary/50 hover:shadow-sm sm:p-5"
          >
            <div class="flex items-center justify-between text-sm text-muted">
              <span>{{ ch.name }}</span>
              <UIcon :name="ch.icon" class="size-5" :class="ch.color" />
            </div>
            <p class="mt-2 text-xl font-semibold tracking-tight tabular-nums break-words sm:text-2xl 2xl:text-3xl">{{ money(ch.order.money_today) }}</p>
            <p class="mt-2 text-xs text-muted">{{ t('dashboard.channelOrder', { count: ch.order.paid_today, money: money(ch.order.money_month), monthCount: ch.order.paid_month }) }}</p>
            <p class="mt-1 text-xs text-zinc-400">{{ t('dashboard.channelRecharge', { money: money(ch.recharge.money_today), count: ch.recharge.count_today, monthMoney: money(ch.recharge.money_month), monthCount: ch.recharge.count_month }) }}</p>
          </NuxtLink>
        </div>
      </div>

      <div class="console-panel mt-5 p-5">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-sm font-semibold">{{ t('dashboard.funnelTitle') }}</h2>
            <p class="mt-0.5 text-xs text-muted">{{ t('dashboard.funnelDesc') }}</p>
          </div>
          <div class="grid w-full min-w-0 grid-cols-2 items-end gap-2 sm:flex sm:w-auto sm:flex-wrap">
            <UInput v-model="funnelForm.from" :aria-label="t('dashboard.from')" type="date" size="sm" class="min-w-0 flex-1 sm:w-36 sm:flex-none" />
            <span class="hidden pb-1.5 text-xs text-zinc-400 sm:block">–</span>
            <UInput v-model="funnelForm.to" :aria-label="t('dashboard.to')" type="date" size="sm" class="min-w-0 flex-1 sm:w-36 sm:flex-none" />
            <UInput v-model="funnelForm.source" size="sm" class="min-w-0 sm:w-36" :placeholder="t('dashboard.funnelSourcePh')" @keyup.enter="loadFunnel" />
            <UButton type="button" size="sm" :loading="funnelLoading" @click="loadFunnel">{{ t('common.search') }}</UButton>
          </div>
        </div>

        <div v-if="funnelLoading && !funnel" class="flex min-h-40 items-center justify-center text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin" />
        </div>
        <template v-else-if="funnel">
          <div class="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <div
              v-for="(step, i) in funnelSteps"
              :key="step.key"
              class="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <div class="text-xs text-muted">{{ t(`dashboard.funnelStep.${step.key}`) }}</div>
              <p class="mt-2 text-2xl font-semibold tabular-nums">{{ num(step.value) }}</p>
              <p class="mt-1 text-xs tabular-nums" :class="i === 0 ? 'text-zinc-400' : 'text-emerald-600'">
                {{ i === 0 ? t('dashboard.funnelBase') : t('dashboard.funnelRate', { rate: pct(step.rate) }) }}
              </p>
            </div>
          </div>

          <div class="mt-5 grid gap-5 xl:grid-cols-2">
            <div class="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                <thead class="bg-zinc-50 text-left text-xs font-medium text-muted dark:bg-zinc-900">
                  <tr>
                    <th class="px-3 py-2">{{ t('dashboard.funnelColDay') }}</th>
                    <th v-for="key in FUNNEL_STEPS" :key="key" class="whitespace-nowrap px-3 py-2 text-right">{{ t(`dashboard.funnelStep.${key}`) }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
                  <tr v-if="!funnel.days.length">
                    <td colspan="6" class="px-3 py-6 text-center text-zinc-400">{{ t('dashboard.funnelEmpty') }}</td>
                  </tr>
                  <tr v-for="d in funnel.days" :key="d.day" class="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                    <td class="whitespace-nowrap px-3 py-2 font-mono text-xs">{{ d.day }}</td>
                    <td v-for="key in FUNNEL_STEPS" :key="key" class="px-3 py-2 text-right tabular-nums">{{ d[key] || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                <thead class="bg-zinc-50 text-left text-xs font-medium text-muted dark:bg-zinc-900">
                  <tr>
                    <th class="px-3 py-2">{{ t('dashboard.funnelColSource') }}</th>
                    <th class="whitespace-nowrap px-3 py-2 text-right">{{ t('dashboard.funnelStep.register') }}</th>
                    <th class="whitespace-nowrap px-3 py-2 text-right">{{ t('dashboard.funnelColPaid') }}</th>
                    <th class="whitespace-nowrap px-3 py-2 text-right">{{ t('dashboard.funnelColAmount') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
                  <tr v-if="!funnel.by_source?.length">
                    <td colspan="4" class="px-3 py-6 text-center text-zinc-400">{{ t('dashboard.funnelEmpty') }}</td>
                  </tr>
                  <tr v-for="(s, i) in funnel.by_source" :key="i" class="hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                    <td class="max-w-64 truncate px-3 py-2" :title="sourceName(s)">
                      <span>{{ sourceName(s) }}</span>
                      <span v-if="s.aff_code" class="ml-1 text-xs text-zinc-400">{{ t('dashboard.funnelAff') }}</span>
                      <span v-if="s.bonus_code" class="ml-1 text-xs text-zinc-400">{{ t('dashboard.funnelBonus') }}</span>
                    </td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ num(s.register) }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ num(s.paid) }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ money(s.amount) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </template>
      </div>

    </template>
  </div>
</template>
