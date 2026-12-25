<script setup lang="ts">
import { adminModelPriceApi, type GatewaySyncIntervals, type ModelHealth, type ModelPricePayload } from '~/api/billing'
import { adminGatewayApi } from '~/api/gateway'
import mediaApi, { type AdminMediaAction } from '~/api/media'
import { formatUnix, isOk, parsePaged } from '~/api/creative'
import { CONSOLE_DEFAULT_PAGE_SIZE } from '~/utils/consoleSelectItems'
import { infersTranscription, modelEngineCoverage, transcriptionBlock } from '~/utils/media-actions'
import type { GatewayModel } from '~/utils/gateway-models'

const { t } = useI18n()
useHead({ title: () => t('modelPrice.pageTitle') })
definePageMeta({ layout: 'console' })

const { notify } = useNotifyToast()

// 加载时保留文字占位，让转圈图标居中覆盖，避免操作列变宽。
const rowActionUi = {
  base: 'relative justify-center group/action',
  leadingIcon: 'absolute',
  label: 'group-aria-busy/action:opacity-0',
}

// 网关已声明的时长和分辨率覆盖旧值，能力标签只增不减。
const syncingId = ref(0)
const syncingAll = ref(false)

type GatewaySyncResult = { id: number, model: string, changes: string[], notes?: string[], skipped?: string, error?: string }

function describeSync(result: GatewaySyncResult) {
  if (result.error)
    return result.error
  const main = result.changes?.length ? result.changes.join('；') : (result.skipped || t('modelPrice.syncNoChange'))
  return result.notes?.length ? `${main}（${result.notes.join('；')}）` : main
}

async function syncGatewayOne(item: { id: number, model: string }) {
  if (syncingId.value)
    return
  syncingId.value = item.id
  try {
    const raw = await adminModelPriceApi.syncGateway(item.id) as { success?: boolean, message?: string, data?: { result?: GatewaySyncResult } }
    if (!raw?.success) {
      notify(raw?.message ?? t('modelPrice.syncFailed'), 'error')
      return
    }
    const result = raw.data?.result
    notify(`${item.model}：${result ? describeSync(result) : t('modelPrice.syncNoChange')}`, result?.changes?.length ? 'success' : 'info')
    if (result?.changes?.length)
      await fetchAll(`s-${Date.now()}`)
  }
  finally {
    syncingId.value = 0
  }
}

async function syncGatewayAll() {
  if (syncingAll.value)
    return
  syncingAll.value = true
  try {
    const raw = await adminModelPriceApi.syncGatewayAll() as { success?: boolean, message?: string, data?: { results?: GatewaySyncResult[], updated?: number, skipped?: number, failed?: number } }
    if (!raw?.success) {
      notify(raw?.message ?? t('modelPrice.syncFailed'), 'error')
      return
    }
    const d = raw.data || {}
    const changed = (d.results || []).filter(r => r.changes?.length).map(r => `${r.model}：${r.changes.join('；')}`)
    notify(t('modelPrice.syncSummary', { updated: d.updated ?? 0, skipped: d.skipped ?? 0, failed: d.failed ?? 0 }) + (changed.length ? `\n${changed.join('\n')}` : ''), (d.updated ?? 0) > 0 ? 'success' : 'info')
    if ((d.updated ?? 0) > 0)
      await fetchAll(`s-${Date.now()}`)
  }
  finally {
    syncingAll.value = false
  }
}
const { isSuperAdmin } = useAdminAccess()

type PriceRow = {
  id: number
  model: string
  type: 'text' | 'image' | 'video' | 'audio'
  label: string
  unit: 'second' | 'image' | 'call' | 'million_chars' | 'million_seconds' | 'million_tokens'
  tokenPricing?: string
  pointsPerUnit: number
  freeEnabled: boolean
  dailyFreeQuota: number
  autoPrice: boolean | null
  autoParams: boolean
  memberPointsPerUnit: number
  status: 1 | 2
  /** 是否出现在网关拉取清单里 */
  available: boolean
  /** 促销价：0 无促销 */
  promoPointsPerUnit: number
  promoLabel: string
  promoStartsAt: number
  promoEndsAt: number
  promoActive: boolean
  /** 支持的时长秒数，逗号分隔；空串=不限 */
  durations: string
  /** 支持的分辨率，逗号分隔；空串=不限 */
  resolutions: string
  /** 1=首帧图需与输出尺寸一致 */
  frameMatch: 0 | 1
  /** 图片模型参考图输入方式：none / edits / url，空串=按模型名推断 */
  imageInput: string
  /** 媒体能力标签（API.md 23），逗号分隔；空串=按模型名推断 */
  abilities: string
  /** 参数分档倍率表（列表接口原样下发）；null=无分档 */
  priceFactors: Record<string, any> | null
}

const TYPE_LABEL = computed<Record<string, string>>(() => ({
  text: t('common.text'),
  image: t('common.image'),
  video: t('common.video'),
  audio: t('common.voice'),
}))
const UNIT_LABEL = computed<Record<string, string>>(() => ({
  million_tokens: t('tokenBilling.unit'),
  million_chars: t('common.unitMillionChars'),
  million_seconds: t('common.unitMillionSeconds'),
  second: t('common.unitSecondShort'),
  image: t('common.unitImageShort'),
  call: t('common.unitCallShort'),
}))
const typeItems = computed(() => [
  { label: t('common.text'), value: 'text' },
  { label: t('common.image'), value: 'image' },
  { label: t('common.video'), value: 'video' },
  { label: t('common.voice'), value: 'audio' },
])
const unitItems = computed(() => [
  ...(['audio', 'text'].includes(form.type) && (form.unit === 'million_tokens' || formGatewayModel.value?.tokenPricing) ? [{ label: t('tokenBilling.unit'), value: 'million_tokens' }] : []),
  ...(form.type === 'audio' ? [
    { label: t('common.unitMillionChars'), value: 'million_chars' },
    { label: t('common.unitMillionSeconds'), value: 'million_seconds' },
  ] : []),
  { label: t('common.unitSecond'), value: 'second' },
  { label: t('common.unitImage'), value: 'image' },
  { label: t('common.unitCall'), value: 'call' },
])
const filterTypeItems = computed(() => [{ label: t('common.allTypes'), value: '__all__' }, ...typeItems.value])
const statusItems = computed(() => [
  { label: t('common.allStatus'), value: '__all__' },
  { label: t('common.active'), value: '1' },
  { label: t('common.inactive'), value: '2' },
])

const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
const page = ref(1)
const pageSize = ref(CONSOLE_DEFAULT_PAGE_SIZE)
const rows = ref<PriceRow[]>([])
const { gatewayModels, gatewayKnown, fetching, importing, markGatewayExisting, pullGatewayModels, importGatewayModels } = useGatewayModels()
const draft = reactive({ keyword: '', type: '__all__', status: '__all__' })
const applied = ref({ ...draft })

type PriceSortBy = 'model' | 'type' | 'unit' | 'points_per_unit'
const DEFAULT_SORT: PriceSortBy = 'type'
const DEFAULT_ORDER: 'asc' | 'desc' = 'asc'
const sortBy = ref<PriceSortBy | null>(DEFAULT_SORT)
const sortOrder = ref<'asc' | 'desc'>(DEFAULT_ORDER)

const formOpen = ref(false)
// 编辑弹窗叠在 z-80，选择菜单默认挂到 body，不抬层级会被弹窗挡住，点了像没反应
const modalSelectUi = { content: 'relative z-[100]' }
const editing = ref<PriceRow | null>(null)
const form = reactive({
  model: '',
  type: 'video' as PriceRow['type'],
  label: '',
  unit: 'second' as PriceRow['unit'],
  pointsPerUnit: '',
  freeEnabled: false,
  dailyFreeQuota: '',
  autoPrice: false,
  autoParams: false,
  memberPointsPerUnit: '',
  promoPointsPerUnit: '',
  promoLabel: '',
  promoStartsAt: '',
  promoEndsAt: '',
  durations: '',
  resolutions: '',
  frameMatch: false,
  imageInput: 'auto',
  abilities: [] as string[],
})
const errors = reactive({ model: '', pointsPerUnit: '', dailyFreeQuota: '', promoPointsPerUnit: '', promoEndsAt: '' })
// USelect 不接受空串作选项值，「按模型名推断」用 auto 占位，提交时换回空串
// 媒体工具能力标签（API.md 23.1 白名单；顺序与后端 AllAbilities 一致）：打了标签的模型才会点亮画布上对应的按钮
const ABILITY_KEYS = ['upscale', 'remove_subtitle', 'vocal_separation', 'bgm_separation', 'matting', 'subject_remove', 'subject_modify', 'subject_replace', 'motion_capture', 'depth_extract', 'native_audio', 'video_reference', 'transcribe'] as const
const transcribeBlock = computed(() => transcriptionBlock(form.model, form.unit))
const abilityHelp = computed(() => {
  if (form.type !== 'audio')
    return t('modelPrice.abilitiesHelp')
  return t('modelPrice.' + (transcribeBlock.value || 'transcribeHelp'))
})
const abilityItems = computed(() => ABILITY_KEYS
  .filter(key => form.type === 'audio'
    ? key === 'transcribe' || key === 'vocal_separation' || key === 'bgm_separation'
    : key !== 'transcribe')
  .map(key => ({
    value: key,
    label: t('modelPrice.ability.' + key),
    disabled: key === 'transcribe' && Boolean(transcribeBlock.value),
  })))
function splitAbilities(raw: string): string[] {
  return String(raw || '').split(',').map(v => v.trim().toLowerCase()).filter(v => (ABILITY_KEYS as readonly string[]).includes(v))
}
function toggleAbility(key: string, on: boolean | 'indeterminate') {
  if (key === 'transcribe' && (form.type !== 'audio' || transcribeBlock.value))
    return
  const next = form.abilities.filter(v => v !== key)
  if (on === true)
    next.push(key)
  form.abilities = ABILITY_KEYS.filter(k => next.includes(k))
}
const imageInputItems = computed(() => [
  { label: t('modelPrice.imageInputAuto'), value: 'auto' },
  { label: t('modelPrice.imageInputEdits'), value: 'edits' },
  { label: t('modelPrice.imageInputUrl'), value: 'url' },
  { label: t('modelPrice.imageInputNone'), value: 'none' },
])

function tsToLocalInput(ts: number) {
  if (!ts)
    return ''
  const d = new Date(ts * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function localInputToTs(value: string, original?: number) {
  if (original && value === tsToLocalInput(original))
    return original
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0
}

/** 促销状态：active 促销中 / scheduled 未开始 / ended 已结束 / none 无促销 */
function promoState(item: PriceRow): 'active' | 'scheduled' | 'ended' | 'none' {
  if (!item.promoPointsPerUnit)
    return 'none'
  const now = Math.floor(Date.now() / 1000)
  if (item.promoStartsAt > 0 && now < item.promoStartsAt)
    return 'scheduled'
  if (item.promoEndsAt > 0 && now >= item.promoEndsAt)
    return 'ended'
  return 'active'
}
const saving = ref(false)

const confirmOpen = ref(false)
const confirmAction = ref<'status' | 'delete' | 'clearLabels'>('status')
const confirmItem = ref<PriceRow | null>(null)
const confirming = ref(false)
const autoLabeling = ref(false)
type AutoSyncMode = 'price' | 'params'
type AutoSyncSummary = { total: number, manual?: number, free?: number }
const autoSyncMode = ref<AutoSyncMode>('price')
const autoSyncSummary = ref<AutoSyncSummary | null>(null)
const intervalOpen = ref(false)
const intervalBusy = ref(false)
const intervalForm = ref<GatewaySyncIntervals | null>(null)
const intervalsValid = computed(() => {
  const form = intervalForm.value
  return !!form && [form.price_minutes, form.params_minutes].every(n => Number.isInteger(n) && n >= 1 && n <= 1440)
})

async function openIntervals() {
  if (!isSuperAdmin.value || intervalBusy.value)
    return
  intervalBusy.value = true
  try {
    const raw = await adminModelPriceApi.syncIntervals() as { success?: boolean, message?: string, data?: GatewaySyncIntervals }
    if (!isOk(raw) || !raw.data) {
      notify(raw?.message || t('modelPrice.loadFail'), 'error')
      return
    }
    intervalForm.value = { ...raw.data }
    intervalOpen.value = true
  }
  catch {
    notify(t('modelPrice.loadFail'), 'error')
  }
  finally {
    intervalBusy.value = false
  }
}

async function saveIntervals() {
  if (!isSuperAdmin.value || intervalBusy.value || !intervalOpen.value || !intervalForm.value || !intervalsValid.value)
    return
  intervalBusy.value = true
  try {
    const raw = await adminModelPriceApi.updateSyncIntervals(intervalForm.value)
    if (!isOk(raw)) {
      notify(raw?.message || t('common.saveFail'), 'error')
      return
    }
    intervalOpen.value = false
    notify(t('modelPrice.intervalsSaved'), 'success')
  }
  catch {
    notify(t('common.saveFail'), 'error')
  }
  finally {
    intervalBusy.value = false
  }
}

const autoSyncOpen = ref(false)
const autoSyncBusy = ref(false)
const importOpen = ref(false)
// 导入时按网关新规则重算已有模型价格（覆盖手填单价），默认关
const reprice = ref(false)
const browseOpen = ref(false)
const browseKeyword = ref('')
const browseType = ref('__all__')
const selectedModels = ref<string[]>([])

function compareRows(a: PriceRow, b: PriceRow) {
  const field = sortBy.value ?? DEFAULT_SORT
  const dir = sortBy.value ? sortOrder.value : DEFAULT_ORDER
  const av = field === 'points_per_unit' ? a.pointsPerUnit : String(a[field] ?? '')
  const bv = field === 'points_per_unit' ? b.pointsPerUnit : String(b[field] ?? '')
  let cmp = 0
  if (typeof av === 'number' && typeof bv === 'number')
    cmp = av - bv
  else
    cmp = String(av).localeCompare(String(bv), 'zh')
  if (cmp === 0)
    cmp = a.id - b.id
  return dir === 'desc' ? -cmp : cmp
}

/** 接口不支持 keyword/type/status，全量拉取后在本地筛选、排序、分页 */
const filtered = computed(() => {
  const q = applied.value.keyword.toLowerCase()
  return rows.value.filter((item) => {
    if (q && !item.model.toLowerCase().includes(q) && !item.label.toLowerCase().includes(q))
      return false
    if (applied.value.type !== '__all__' && item.type !== applied.value.type)
      return false
    if (applied.value.status !== '__all__' && item.status !== Number(applied.value.status))
      return false
    return true
  }).slice().sort(compareRows)
})
const total = computed(() => filtered.value.length)
const pageRows = computed(() => {
  const start = (page.value - 1) * pageSize.value
  return filtered.value.slice(start, start + pageSize.value)
})

/** 网关已开通但本地还没有定价行的模型（existing 以网关拉取结果为准，不拿当前页推断） */
const unpriced = computed(() => gatewayModels.value.filter(m => !m.existing))

const unpricedStats = computed(() => {
  const counts: Record<string, number> = { text: 0, image: 0, video: 0, audio: 0 }
  for (const item of unpriced.value)
    counts[item.type] = (counts[item.type] || 0) + 1
  return typeItems.value.map(item => ({ ...item, count: counts[item.value] || 0 })).filter(item => item.count > 0)
})

const abilityBoard = ref<AdminMediaAction[]>([])

async function loadAbilityBoard() {
  try {
    const raw = await mediaApi.actions()
    abilityBoard.value = isOk(raw) ? modelEngineCoverage(raw.data?.actions) : []
  }
  catch {
    abilityBoard.value = []
  }
}

const browseTypeItems = computed(() => [
  { label: `${t('common.allTypes')} ${unpriced.value.length}`, value: '__all__' },
  ...unpricedStats.value.map(item => ({ label: `${item.label} ${item.count}`, value: item.value })),
])

function openBrowse() {
  if (!browseOpen.value) {
    browseKeyword.value = ''
    browseType.value = '__all__'
    selectedModels.value = []
  }
  browseOpen.value = true
}

const filteredUnpriced = computed(() => {
  const q = browseKeyword.value.trim().toLowerCase()
  return unpriced.value.filter((item) => {
    if (browseType.value !== '__all__' && item.type !== browseType.value)
      return false
    if (q && !item.model.toLowerCase().includes(q) && !item.label.toLowerCase().includes(q))
      return false
    return true
  })
})

const selectedSet = computed(() => new Set(selectedModels.value))
const selectedUnpriced = computed(() => unpriced.value.filter(item => selectedSet.value.has(item.model)))
/** 勾了「按网关新规则重算」时会被覆盖价格的已有模型：网关给得出建议积分的才算，给不出的后端也会跳过 */
const repriceTargets = computed(() => reprice.value ? gatewayModels.value.filter(m => m.existing && m.suggestPoints > 0) : [])
const repriceTargetNames = computed(() => {
  const names = repriceTargets.value.map(m => m.model)
  return names.length > 12 ? `${names.slice(0, 12).join('、')} …` : names.join('、')
})
const filteredSelectedCount = computed(() => filteredUnpriced.value.filter(item => selectedSet.value.has(item.model)).length)
const allFilteredSelected = computed(() => filteredUnpriced.value.length > 0 && filteredSelectedCount.value === filteredUnpriced.value.length)
const someFilteredSelected = computed(() => filteredSelectedCount.value > 0 && filteredSelectedCount.value < filteredUnpriced.value.length)

function isSelected(model: string) {
  return selectedSet.value.has(model)
}

function toggleSelect(model: string, checked: boolean) {
  const next = new Set(selectedModels.value)
  if (checked)
    next.add(model)
  else
    next.delete(model)
  selectedModels.value = [...next]
}

function toggleSelectAll(checked: boolean) {
  const next = new Set(selectedModels.value)
  for (const item of filteredUnpriced.value) {
    if (checked)
      next.add(item.model)
    else
      next.delete(item.model)
  }
  selectedModels.value = [...next]
}

function requestImport() {
  if (!selectedUnpriced.value.length) {
    notify(t('modelPrice.importNeedSelect'), 'error')
    openBrowse()
    return
  }
  reprice.value = false
  importOpen.value = true
}

/** 新建时的模型下拉：未定价的网关模型优先。空模型名不能进 USelect。 */
const modelOptions = computed(() => unpriced.value
  .filter(m => !!m.model)
  .map(m => ({ label: `${m.label || m.model}（${TYPE_LABEL.value[m.type] ?? m.type}）`, value: m.model })))

function modelPickTip(label?: string) {
  const text = String(label || '')
  return text.length > 32 ? text : undefined
}

function fmtCost(yuan: number) {
  if (!yuan)
    return '—'
  return `¥${yuan >= 1 ? yuan.toFixed(2) : yuan.toFixed(4)}`
}

function toRow(item: any, availableSet: Set<string>): PriceRow {
  return {
    id: item.id,
    model: item.model,
    type: item.type,
    label: item.label || '',
    unit: item.unit || 'call',
    tokenPricing: item.token_pricing,
    pointsPerUnit: Number(item.points_per_unit) || 0,
    freeEnabled: item.free_enabled === true,
    dailyFreeQuota: Number(item.daily_free_quota) || 0,
    autoPrice: item.auto_price ?? null,
    autoParams: item.auto_params === true,
    memberPointsPerUnit: Number(item.member_points_per_unit) || 0,
    status: item.status === 2 ? 2 : 1,
    available: availableSet.has(item.model),
    promoPointsPerUnit: Number(item.promo_points_per_unit) || 0,
    promoLabel: String(item.promo_label || ''),
    durations: String(item.durations || ''),
    resolutions: String(item.resolutions || ''),
    frameMatch: Number(item.frame_match) === 1 ? 1 : 0,
    imageInput: String(item.image_input || ''),
    abilities: String(item.abilities || ''),
    promoStartsAt: Number(item.promo_starts_at) || 0,
    promoEndsAt: Number(item.promo_ends_at) || 0,
    promoActive: Boolean(item.promo_active),
    priceFactors: item.price_factors && typeof item.price_factors === 'object' ? item.price_factors : null,
  }
}

/** 用已手动拉取的网关清单回填当前页「是否开通」，不改 existing */
function syncGatewayFlags() {
  const available = new Set(gatewayModels.value.map(m => m.model))
  rows.value = rows.value.map(item => ({ ...item, available: gatewayKnown.value && available.has(item.model) }))
}

const LIST_PAGE_SIZE = 100
const LIST_MAX_PAGES = 10

/** 近 7 天模型健康（API.md 37）：按 model 索引；没数据的模型不在里面 */
const health = ref<Record<string, ModelHealth>>({})
/** 统计窗口：7 天看近况，30 天样本够、能看出「哪个模型一直在坏」 */
const healthDays = ref<7 | 30>(7)
watch(healthDays, () => { void loadHealth() })
async function loadHealth() {
  try {
    const raw: any = await adminModelPriceApi.health(healthDays.value)
    health.value = isOk(raw) && raw?.data?.models && typeof raw.data.models === 'object' ? raw.data.models : {}
  }
  catch {
    health.value = {}
  }
}
function healthTitle(item: ModelHealth) {
  const lines = (item.top_errors || []).map(e => `${e.message} ×${e.count}`)
  lines.push(t('modelPrice.healthHint'))
  return lines.join('\n')
}

const fetchAll = useClientListFetch(async () => {
  beginListLoad()
  try {
    const items: any[] = []
    let lastRaw: any
    for (let p = 1; p <= LIST_MAX_PAGES; p++) {
      lastRaw = await adminModelPriceApi.list({
        page: p,
        page_size: LIST_PAGE_SIZE,
        sort_by: DEFAULT_SORT,
        order: DEFAULT_ORDER,
      })
      const parsed = parsePaged(lastRaw)
      if (!parsed) {
        if (!items.length) {
          rows.value = []
          notify(lastRaw?.message ?? t('modelPrice.loadFail'), 'error')
          return
        }
        break
      }
      items.push(...parsed.items)
      if (!parsed.items.length || items.length >= parsed.total)
        break
    }
    rows.value = items.map((item: any) => toRow(item, new Set()))
    syncGatewayFlags()
    markListReady()
    void loadHealth()
    void loadAbilityBoard()
  }
  finally {
    loading.value = false
  }
})

/** 网关余额（API.md 38）：网关没接或不支持账单接口时为 null，卡片不显示 */
const balance = ref<{ remain_usd: number, used_usd: number, used_known: boolean, unlimited: boolean, source: string, threshold_usd: number, low: boolean } | null>(null)
/** used_known=false 时累计用量不可信，显示 — 而不是 0.00 */
const balanceUsedText = computed(() => balance.value?.used_known === false ? '—' : (balance.value?.used_usd ?? 0).toFixed(2))
async function loadBalance() {
  try {
    const raw: any = await adminGatewayApi.balance()
    balance.value = isOk(raw) && raw?.data && typeof raw.data.remain_usd === 'number' ? raw.data : null
  }
  catch {
    balance.value = null
  }
}
onMounted(() => {
  void fetchAll()
  void loadBalance()
})
watch(pageSize, (size, prev) => {
  if (size !== prev)
    page.value = 1
})
watch([total, pageSize], () => {
  const maxPage = Math.max(1, Math.ceil(total.value / pageSize.value) || 1)
  if (page.value > maxPage)
    page.value = maxPage
})

function search() {
  applied.value = { ...draft, keyword: draft.keyword.trim() }
  page.value = 1
}
function reset() {
  Object.assign(draft, { keyword: '', type: '__all__', status: '__all__' })
  search()
}

function caretClass(field: PriceSortBy, dir: 'asc' | 'desc') {
  if (sortBy.value === field && sortOrder.value === dir)
    return 'text-zinc-700 dark:text-zinc-200'
  return 'text-zinc-400 dark:text-zinc-500'
}

function toggleSort(field: PriceSortBy) {
  if (sortBy.value !== field) {
    sortBy.value = field
    sortOrder.value = 'asc'
  }
  else if (sortOrder.value === 'asc') {
    sortOrder.value = 'desc'
  }
  else {
    sortBy.value = null
  }
  page.value = 1
}

function defaultUnit(type: PriceRow['type']): PriceRow['unit'] {
  if (type === 'video')
    return 'second'
  if (type === 'image')
    return 'image'
  return 'call'
}

watch(() => form.type, (type) => {
  if (!editing.value)
    form.unit = defaultUnit(type)
}, { flush: 'sync' })

function openCreate(preset?: GatewayModel) {
  editing.value = null
  const type = preset?.type || 'video'
  Object.assign(form, {
    model: preset?.model ?? '',
    type,
    label: preset?.label ?? '',
    unit: preset?.unit || defaultUnit(type),
    pointsPerUnit: preset?.suggestPoints ? String(preset.suggestPoints) : '',
    freeEnabled: false,
    dailyFreeQuota: '',
    autoPrice: preset?.unit === 'million_tokens',
    autoParams: false,
    memberPointsPerUnit: '',
    promoPointsPerUnit: '',
    promoLabel: '',
    durations: '',
    resolutions: preset?.resolutions ?? '',
    frameMatch: false,
    imageInput: 'auto',
    abilities: [],
    promoStartsAt: '',
    promoEndsAt: '',
  })
  Object.assign(errors, { model: '', pointsPerUnit: '', dailyFreeQuota: '', promoPointsPerUnit: '', promoEndsAt: '' })
  formOpen.value = true
}

function onPickModel(value: string) {
  form.model = value
  const m = gatewayModels.value.find(item => item.model === value)
  if (m) {
    form.type = m.type
    form.unit = m.unit
    if (m.unit === 'million_tokens')
      form.autoPrice = true
    // 不预填展示名：网关只有 description，不是运营要的短名
    if (!form.pointsPerUnit && m.suggestPoints)
      form.pointsPerUnit = String(m.suggestPoints)
    // 网关分辨率倍率表推出的档位，手填过就不覆盖
    if (!form.resolutions && m.resolutions)
      form.resolutions = m.resolutions
  }
}

const formSuggestPoints = computed(() => {
  const model = form.model.trim()
  if (!model)
    return null
  const m = gatewayModels.value.find(item => item.model === model)
  return m?.suggestPoints || null
})

function applySuggest() {
  if (formSuggestPoints.value == null)
    return
  if (formGatewayModel.value)
    form.unit = formGatewayModel.value.unit
  if (form.unit === 'million_tokens')
    form.autoPrice = true
  form.pointsPerUnit = String(formSuggestPoints.value)
}

/** 表单当前模型在网关清单里的条目；手动输入的模型名可能没有 */
const formGatewayModel = computed(() => {
  const model = form.model.trim()
  return model ? gatewayModels.value.find(item => item.model === model) ?? null : null
})

/** 解析参数分档倍率表；空串 / null / 非法 JSON 都按无分档处理 */
function parseFactors(raw: unknown): Record<string, any> | null {
  if (raw && typeof raw === 'object')
    return raw as Record<string, any>
  if (typeof raw !== 'string' || !raw.trim())
    return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  }
  catch {
    return null
  }
}

const sourceFactors = computed(() => editing.value ? editing.value.priceFactors : parseFactors(formGatewayModel.value?.priceFactors))
const tierDraft = ref<Record<string, Record<string, string>>>({})
const scalarDraft = ref<Record<string, string>>({})
const imageForm = computed(() => form.type === 'image')
const videoForm = computed(() => form.type === 'video')
const billsVideoSeconds = computed(() => videoForm.value && !!sourceFactors.value?.video_input_bill_seconds)
const tierGroups = computed(() => {
  if (imageForm.value) {
    const name = form.model.toLowerCase()
    const quality = ['low', 'medium', 'high']
    if (name.includes('gpt-image-2.5'))
      quality.push('xhigh', 'max')
    const sizes = name.includes('flash-lite-image') ? ['1K'] : ['0.5K', '1K', '2K', '4K']
    const groups = []
    if (name.includes('gpt-image') || sourceFactors.value?.image_quality)
      groups.push({ key: 'image_quality', title: 'factorQuality', keys: quality })
    if (!name.includes('gpt-image') || sourceFactors.value?.image_output_tier)
      groups.push({ key: 'image_output_tier', title: 'factorImageTier', keys: sizes })
    return groups
  }
  if (!videoForm.value)
    return []
  // 计费表使用 720P 这样的标准键。按参考秒数计费时，服务端忽略参考视频倍率。
  const keys = String(form.resolutions || '').toUpperCase().split(',')
    .map(v => v.trim().replace(/^(\d+)$/, '$1P'))
    .filter(v => /^[1-9]\d*[PK]$/.test(v))
  const groups = [{ key: 'resolution', title: 'factorResolution', keys }]
  if (!billsVideoSeconds.value)
    groups.push({ key: 'video_input', title: 'factorVideoInput', keys })
  return groups
})
const scalarFields = computed(() => imageForm.value
  ? { image_input_ratio: 'factorImageInput' }
  : videoForm.value
    ? {
        ...(!billsVideoSeconds.value && { video_input_ratio: 'factorVideoInputRatio', video_input_add_seconds: 'factorVideoInputAdd' }),
        reference_image_ratio: 'factorRefImage',
        reference_image_add_seconds: 'factorRefImageAdd',
        image_input_ratio: 'factorImageInput',
        audio_output_ratio: 'factorAudioOutput',
      }
    : {})

watch([formOpen, sourceFactors, () => form.type, () => form.model], () => {
  const source = sourceFactors.value || {}
  tierDraft.value = Object.fromEntries(tierGroups.value.map(({ key }) => [key, { ...source[key] }]))
  scalarDraft.value = Object.fromEntries(Object.keys(scalarFields.value).map(key => [key, source[key] ?? '']))
}, { immediate: true })

function tierKeys(group: { key: string, keys: string[] }) {
  return [...new Set([...group.keys, ...Object.keys(tierDraft.value[group.key] || {})])]
}

const factorPayload = computed(() => {
  const result = { ...sourceFactors.value }
  for (const [name, values] of Object.entries(tierDraft.value)) {
    const entries = Object.entries(values).filter(([, value]) => String(value).trim())
    if (entries.length)
      result[name] = Object.fromEntries(entries.map(([key, value]) => [key, Number(value)]))
    else
      delete result[name]
  }
  for (const [key, value] of Object.entries(scalarDraft.value)) {
    if (String(value).trim())
      result[key] = Number(value)
    else
      delete result[key]
  }
  const changed = JSON.stringify(result) !== JSON.stringify(sourceFactors.value || {})
  if (!changed)
    return editing.value || !sourceFactors.value ? undefined : JSON.stringify(sourceFactors.value)
  return JSON.stringify({ ...result, manual: true })
})

const factorsInvalid = computed(() => [...Object.values(tierDraft.value).flatMap(v => Object.values(v)), ...Object.values(scalarDraft.value)]
  .some(value => String(value).trim() && !(Number(value) > 0 && Number(value) <= 1000)))

function previewPoints(value: string) {
  const n = Number(form.pointsPerUnit) * Number(value)
  if (!(n > 0))
    return 0
  return Math.abs(n - Math.round(n)) < 1e-6 ? Math.max(1, Math.round(n)) : Math.ceil(n)
}

const openingId = ref<number | null>(null)

async function openEdit(row: PriceRow) {
  if (!isSuperAdmin.value || openingId.value !== null)
    return
  openingId.value = row.id
  const raw = await adminModelPriceApi.getById(row.id).finally(() => {
    openingId.value = null
  })
  if (formOpen.value)
    return
  if (!isOk(raw) || raw.data?.id !== row.id) {
    notify(raw?.message || t('modelPrice.loadFail'), 'error')
    return
  }
  const item = toRow(raw.data, new Set(gatewayModels.value.map(model => model.model)))
  editing.value = item
  Object.assign(form, {
    model: item.model,
    type: item.type,
    label: item.label,
    unit: item.unit,
    pointsPerUnit: String(item.pointsPerUnit),
    freeEnabled: item.freeEnabled,
    dailyFreeQuota: item.dailyFreeQuota ? String(item.dailyFreeQuota) : '',
    autoPrice: item.autoPrice === true,
    autoParams: item.autoParams,
    memberPointsPerUnit: item.memberPointsPerUnit ? String(item.memberPointsPerUnit) : '',
    promoPointsPerUnit: item.promoPointsPerUnit ? String(item.promoPointsPerUnit) : '',
    promoLabel: item.promoLabel,
    durations: item.durations || '',
    resolutions: item.resolutions || '',
    frameMatch: item.frameMatch === 1,
    imageInput: item.imageInput || 'auto',
    abilities: splitAbilities(item.abilities),
    promoStartsAt: tsToLocalInput(item.promoStartsAt),
    promoEndsAt: tsToLocalInput(item.promoEndsAt),
  })
  Object.assign(errors, { model: '', pointsPerUnit: '', dailyFreeQuota: '', promoPointsPerUnit: '', promoEndsAt: '' })
  formOpen.value = true
}

watch(() => form.autoPrice, (auto) => {
  if (!formOpen.value)
    return
  if (!auto && form.unit === 'million_tokens') {
    const original = editing.value?.unit !== 'million_tokens' ? editing.value : null
    form.memberPointsPerUnit = original?.memberPointsPerUnit ? String(original.memberPointsPerUnit) : ''
    form.promoPointsPerUnit = original?.promoPointsPerUnit ? String(original.promoPointsPerUnit) : ''
    form.unit = original?.unit || 'call'
    form.pointsPerUnit = original ? String(original.pointsPerUnit) : ''
  }
  else if (auto && formGatewayModel.value?.unit === 'million_tokens') {
    applySuggest()
  }
  else if (auto && editing.value?.unit === 'million_tokens') {
    form.unit = 'million_tokens'
  }
}, { flush: 'sync' })

watch(() => form.unit, (unit) => {
  if (formOpen.value && unit === 'million_tokens') {
    form.autoPrice = true
    const original = editing.value?.unit === unit ? editing.value : null
    form.memberPointsPerUnit = original?.memberPointsPerUnit ? String(original.memberPointsPerUnit) : ''
    form.promoPointsPerUnit = original?.promoPointsPerUnit ? String(original.promoPointsPerUnit) : ''
    if (formGatewayModel.value?.unit === unit)
      form.pointsPerUnit = String(formGatewayModel.value.suggestPoints)
    else if (editing.value?.unit === unit)
      form.pointsPerUnit = String(editing.value.pointsPerUnit)
  }
}, { flush: 'sync' })

function freeUnit(type: string, model: string, abilities: string[], unit = 'call') {
  if (type === 'text')
    return 'calls'
  if (type !== 'audio' || /realtime/i.test(model))
    return ''
  return !transcriptionBlock(model, unit) && (abilities.includes('transcribe') || infersTranscription(model)) ? 'seconds' : 'characters'
}
const quotaUnit = computed(() => freeUnit(form.type, form.model, form.abilities, form.unit))
const quotaOn = computed(() => Boolean(quotaUnit.value && form.freeEnabled))

function toggleFree(enabled: boolean) {
  form.freeEnabled = enabled
  errors.dailyFreeQuota = ''
  if (enabled && !form.dailyFreeQuota)
    form.dailyFreeQuota = quotaUnit.value === 'calls' ? '30' : quotaUnit.value === 'characters' ? '200' : '60'
}

function validate() {
  errors.model = form.model.trim() ? '' : t('modelPrice.modelRequired')
  const p = Number(form.pointsPerUnit)
  errors.pointsPerUnit = String(form.pointsPerUnit ?? '').trim() && Number.isInteger(p) && p >= 0 ? '' : t('modelPrice.promoInvalid')
  const quota = Number(form.dailyFreeQuota)
  errors.dailyFreeQuota = quotaOn.value && (!Number.isInteger(quota) || quota < 1 || quota > 1_000_000_000) ? t('modelPrice.freeInvalid') : ''
  if (quotaOn.value && p === 0)
    errors.pointsPerUnit = t('modelPrice.freeNeedsPrice')
  // type=number 的输入框可能回传数字而不是字符串，统一转成字符串再判断
  const promoRaw = String(form.promoPointsPerUnit ?? '').trim()
  const promo = promoRaw === '' ? 0 : Number(promoRaw)
  errors.promoPointsPerUnit = Number.isInteger(promo) && promo >= 0 ? '' : t('modelPrice.promoInvalid')
  const starts = localInputToTs(form.promoStartsAt, editing.value?.promoStartsAt)
  const ends = localInputToTs(form.promoEndsAt, editing.value?.promoEndsAt)
  errors.promoEndsAt = starts > 0 && ends > 0 && ends <= starts ? t('modelPrice.promoRangeInvalid') : ''
  return !errors.model && !errors.pointsPerUnit && !errors.dailyFreeQuota && !errors.promoPointsPerUnit && !errors.promoEndsAt
}

async function submit() {
  if (!validate() || factorsInvalid.value)
    return
  saving.value = true
  try {
    const payload: ModelPricePayload = {
      model: form.model.trim(),
      type: form.type,
      label: form.label.trim(),
      ...(!editing.value || editing.value.unit !== form.unit ? { unit: form.unit } : {}),
      member_points_per_unit: Number(form.memberPointsPerUnit) || 0,
      promo_points_per_unit: Number(form.promoPointsPerUnit) || 0,
      promo_label: form.promoLabel.trim(),
      frame_match: form.frameMatch ? 1 : 0,
      image_input: form.imageInput === 'auto' ? '' : form.imageInput,
      promo_starts_at: localInputToTs(form.promoStartsAt, editing.value?.promoStartsAt),
      promo_ends_at: localInputToTs(form.promoEndsAt, editing.value?.promoEndsAt),
    }
    // 编辑期间网关可能已同步。只提交改过的参数，避免保存其他字段时回写旧值。
    const current = editing.value
    if (!current || quotaOn.value !== current.freeEnabled)
      payload.free_enabled = quotaOn.value
    if (quotaOn.value && (!current || Number(form.dailyFreeQuota) !== current.dailyFreeQuota))
      payload.daily_free_quota = Number(form.dailyFreeQuota)
    if (!current || form.autoParams !== current.autoParams)
      payload.auto_params = form.autoParams
    if (!current || form.durations.trim() !== current.durations)
      payload.durations = form.durations.trim()
    if (!current || form.resolutions.trim() !== current.resolutions)
      payload.resolutions = form.resolutions.trim()
    const abilities = form.abilities.filter(key => key !== 'transcribe' || (form.type === 'audio' && !transcribeBlock.value))
    if (!current || abilities.join(',') !== splitAbilities(current.abilities).join(','))
      payload.abilities = abilities.join(',')
    if (!current || current.unit !== form.unit || (!form.autoPrice && Number(form.pointsPerUnit) !== current.pointsPerUnit))
      payload.points_per_unit = Number(form.pointsPerUnit)
    if (!current || form.autoPrice !== (current.autoPrice === true) || payload.points_per_unit !== undefined)
      payload.auto_price = form.autoPrice
    if (factorPayload.value !== undefined)
      payload.price_factors = factorPayload.value
    const raw = editing.value
      ? await adminModelPriceApi.update(editing.value.id, payload)
      : await adminModelPriceApi.create({ ...payload, status: 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.saveFail'), 'error')
      return
    }
    notify(editing.value ? t('modelPrice.updated') : t('modelPrice.created'))
    formOpen.value = false
    if (!editing.value)
      markGatewayExisting([payload.model!], true)
    await fetchAll(`f-${Date.now()}`)
  }
  finally {
    saving.value = false
  }
}

/** 确认框里的模型名：有自定义展示名就带上，吃不准时退回模型标识 */
function confirmName(item: PriceRow | null) {
  if (!item)
    return ''
  const label = item.label.trim()
  return label && label !== item.model ? `${label}（${item.model}）` : item.model
}

function requestConfirm(item: PriceRow, action: 'status' | 'delete') {
  confirmItem.value = item
  confirmAction.value = action
  confirmOpen.value = true
}

async function previewAutoSync(mode: AutoSyncMode) {
  if (autoSyncBusy.value)
    return
  autoSyncMode.value = mode
  autoSyncBusy.value = true
  try {
    // 后端统计全部定价行，列表可能只加载了前几页。
    const raw = await (mode === 'params' ? adminModelPriceApi.autoParamsSummary() : adminModelPriceApi.autoPriceSummary()) as { success?: boolean, message?: string, data?: AutoSyncSummary }
    if (!isOk(raw) || !raw.data) {
      notify(raw?.message || t('common.opFail'), 'error')
      return
    }
    if (!raw.data.total) {
      notify(t(mode === 'params' ? 'modelPrice.autoParamsAllEnabled' : 'modelPrice.autoPriceAllEnabled'), 'info')
      return
    }
    autoSyncSummary.value = raw.data
    autoSyncOpen.value = true
  }
  catch {
    notify(t('common.opFail'), 'error')
  }
  finally {
    autoSyncBusy.value = false
  }
}

async function enableAllAutoSync() {
  if (autoSyncBusy.value || !autoSyncOpen.value)
    return
  autoSyncBusy.value = true
  const params = autoSyncMode.value === 'params'
  try {
    const raw = await (params ? adminModelPriceApi.enableAllAutoParams() : adminModelPriceApi.enableAllAutoPrices()) as { success?: boolean, message?: string, data?: { enabled: number } }
    if (!isOk(raw) || !raw.data) {
      notify(raw?.message || t('common.opFail'), 'error')
      return
    }
    autoSyncOpen.value = false
    notify(t(params ? 'modelPrice.autoParamsEnabled' : 'modelPrice.autoPriceEnabled', { count: raw.data.enabled }), 'success')
    await fetchAll(`auto-${autoSyncMode.value}-${Date.now()}`)
  }
  catch {
    notify(t('common.opFail'), 'error')
  }
  finally {
    autoSyncBusy.value = false
  }
}

function requestClearLabels() {
  confirmItem.value = null
  confirmAction.value = 'clearLabels'
  confirmOpen.value = true
}

const confirmTitle = computed(() => {
  if (confirmAction.value === 'clearLabels')
    return t('modelPrice.clearLabelsTitle')
  return confirmAction.value === 'delete'
    ? t('modelPrice.confirmDelete')
    : t('modelPrice.confirmStatus', { action: confirmItem.value?.status === 1 ? t('modelPrice.disable') : t('modelPrice.enable') })
})
const confirmTone = computed<'error' | 'warning' | 'success'>(() => {
  if (confirmAction.value === 'clearLabels' || confirmAction.value === 'delete')
    return 'error'
  return confirmItem.value?.status === 1 ? 'warning' : 'success'
})
const confirmText = computed(() =>
  confirmAction.value === 'clearLabels' ? t('modelPrice.clearLabels') : confirmAction.value === 'delete' ? t('common.delete') : t('common.confirm'),
)

async function confirm() {
  if (confirmAction.value !== 'clearLabels' && !confirmItem.value)
    return
  confirming.value = true
  try {
    if (confirmAction.value === 'clearLabels') {
      const raw = await adminModelPriceApi.clearLabels() as { success?: boolean, message?: string, data?: { cleared?: number } }
      if (!isOk(raw)) {
        notify(raw?.message ?? t('common.opFail'), 'error')
        return
      }
      const cleared = Number(raw?.data?.cleared) || 0
      notify(cleared > 0 ? t('modelPrice.clearLabelsOk', { n: cleared }) : t('modelPrice.clearLabelsNone'), cleared > 0 ? 'success' : 'info')
      confirmOpen.value = false
      await fetchAll(`l-${Date.now()}`)
      return
    }
    const item = confirmItem.value!
    const raw = confirmAction.value === 'delete'
      ? await adminModelPriceApi.remove(item.id)
      : await adminModelPriceApi.update(item.id, { status: item.status === 1 ? 2 : 1 })
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    notify(confirmAction.value === 'delete' ? t('modelPrice.deleted') : (item.status === 1 ? t('modelPrice.disabled') : t('modelPrice.enabled')))
    confirmOpen.value = false
    if (confirmAction.value === 'delete')
      markGatewayExisting([item.model], false)
    await fetchAll(`c-${Date.now()}`)
  }
  finally {
    confirming.value = false
  }
}

/** 一键补全：只处理 label 为空的模型，按模型标识生成 Qwen Image 2.0 Pro 这类可读名 */
async function autoFillLabels() {
  if (autoLabeling.value)
    return
  autoLabeling.value = true
  try {
    const raw = await adminModelPriceApi.autoLabels() as { success?: boolean, message?: string, data?: { filled?: number } }
    if (!isOk(raw)) {
      notify(raw?.message ?? t('common.opFail'), 'error')
      return
    }
    const filled = Number(raw?.data?.filled) || 0
    notify(filled > 0 ? t('modelPrice.autoLabelsOk', { n: filled }) : t('modelPrice.autoLabelsNone'), filled > 0 ? 'success' : 'info')
    if (filled > 0)
      await fetchAll(`a-${Date.now()}`)
  }
  finally {
    autoLabeling.value = false
  }
}

async function pullGateway(manual = false) {
  const result = await pullGatewayModels()
  if (!result)
    return
  if (!result.ok) {
    if (manual)
      notify(result.message || t('modelPrice.fetchFail'), 'error')
    return
  }
  const availableSet = new Set(gatewayModels.value.map(m => m.model))
  rows.value = rows.value.map(item => ({ ...item, available: availableSet.has(item.model) }))
  if (manual)
    notify(t('modelPrice.fetchOk', { count: result.count }))
}

async function confirmImport() {
  const items = selectedUnpriced.value
  if (!items.length) {
    notify(t('modelPrice.importNeedSelect'), 'error')
    return
  }
  // 重算要把已有模型一起发过去：只发未定价的，后端没有东西可覆盖，勾不勾都一样
  const result = await importGatewayModels([...items, ...repriceTargets.value], reprice.value)
  if (!result)
    return
  if (!result.ok) {
    notify(result.message || t('modelPrice.importFail'), 'error')
    return
  }
  notify(t('modelPrice.importOk', { created: result.created, updated: result.updated }))
  if (result.skippedModels.length)
    notify(t('modelPrice.importSkipped', { count: result.skippedModels.length, models: result.skippedModels.join('、') }), 'error')
  importOpen.value = false
  browseOpen.value = false
  await fetchAll(`i-${Date.now()}`)
}
</script>

<template>
  <div class="console-container">
    <Teleport to="body">
      <div id="model-price-dialog-root" class="relative z-[80]" />
    </Teleport>

    <ManagePageHeader :page-title="t('modelPrice.title')" :page-description="t('modelPrice.description')">
      <template v-if="isSuperAdmin" #actions>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          :loading="fetching"
          :disabled="fetching || importing"
          @click="pullGateway(true)"
        >
          {{ fetching ? t('modelPrice.fetching') : t('modelPrice.fetch') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          :disabled="!unpriced.length || fetching || importing"
          @click="openBrowse"
        >
          {{ t('modelPrice.importUnpriced') }}
        </UButton>
        <UButton
          type="button"
          variant="soft"
          icon="i-lucide-refresh-ccw"
          :loading="autoSyncBusy && !autoSyncOpen && autoSyncMode === 'price'"
          :disabled="autoSyncBusy || confirming || importing || syncingAll"
          @click="previewAutoSync('price')"
        >
          {{ t('modelPrice.enableAllAutoPrices') }}
        </UButton>
        <UButton
          type="button"
          variant="soft"
          icon="i-lucide-clock-arrow-up"
          :loading="autoSyncBusy && !autoSyncOpen && autoSyncMode === 'params'"
          :disabled="autoSyncBusy || confirming || importing || syncingAll || !!syncingId"
          :title="t('modelPrice.autoParamsHint')"
          @click="previewAutoSync('params')"
        >
          {{ t('modelPrice.enableAllAutoParams') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-lucide-timer"
          :loading="intervalBusy && !intervalOpen"
          @click="openIntervals"
        >
          {{ t('modelPrice.syncIntervals') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-lucide-sparkles"
          :loading="syncingAll"
          :disabled="syncingAll || fetching || importing"
          :title="t('modelPrice.syncGatewayHelp')"
          @click="syncGatewayAll"
        >
          {{ syncingAll ? t('modelPrice.syncing') : t('modelPrice.syncGatewayAll') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-lucide-wand-2"
          :loading="autoLabeling"
          :disabled="autoLabeling || confirming || fetching || importing"
          :title="t('modelPrice.autoLabelsHelp')"
          @click="autoFillLabels"
        >
          {{ autoLabeling ? t('modelPrice.autoLabeling') : t('modelPrice.autoLabels') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-lucide-eraser"
          :disabled="autoLabeling || confirming || fetching || importing"
          :title="t('modelPrice.clearLabelsHelp')"
          @click="requestClearLabels"
        >
          {{ t('modelPrice.clearLabels') }}
        </UButton>
        <UButton type="button" icon="i-lucide-plus" @click="openCreate()">{{ t('modelPrice.create') }}</UButton>
      </template>
    </ManagePageHeader>

    <div
      v-if="abilityBoard.length"
      class="mb-4 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60"
    >
      <p class="text-sm text-zinc-800 dark:text-zinc-100">{{ t('modelPrice.abilityBoardTitle') }}</p>
      <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{{ t('modelPrice.abilityBoardHint') }}</p>
      <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="item in abilityBoard"
          :key="item.action"
          class="rounded-md border px-3 py-2 text-xs"
          :class="item.available
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-100'
            : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100'"
        >
          <strong class="block text-sm">{{ t(`system.mediaAction.${item.action}`) }}</strong>
          <span v-if="item.available">{{ t('modelPrice.abilityReady', { models: (item.models ?? []).join('、') }) }}</span>
          <span v-else-if="item.gap === 'not_on_gateway'">{{ t('modelPrice.abilityNotOnGateway', { models: (item.priced_models ?? []).join('、') }) }}</span>
          <span v-else-if="item.gap === 'disabled'">{{ t('system.mediaGap.disabled') }}</span>
          <span v-else-if="item.gap === 'no_ffmpeg'">{{ t('system.mediaGap.no_ffmpeg') }}</span>
          <span v-else>{{ t('modelPrice.abilityMissing') }}</span>
        </li>
      </ul>
    </div>

    <div
      v-if="balance"
      class="mb-4 flex items-start gap-3 rounded-lg border px-4 py-3"
      :class="balance.low
        ? 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40'
        : 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60'"
    >
      <UIcon
        :name="balance.low ? 'i-lucide-triangle-alert' : 'i-lucide-wallet'"
        class="mt-0.5 size-4 shrink-0"
        :class="balance.low ? 'text-red-600 dark:text-red-400' : 'text-zinc-400 dark:text-zinc-500'"
      />
      <div class="min-w-0">
        <p class="text-sm" :class="balance.low ? 'font-medium text-red-950 dark:text-red-100' : 'text-zinc-700 dark:text-zinc-200'">
          <template v-if="balance.unlimited">{{ t('modelPrice.balanceUnlimited', { used: balanceUsedText }) }}</template>
          <template v-else>{{ balance.low ? t('modelPrice.balanceLow', { remain: balance.remain_usd.toFixed(2) }) : t('modelPrice.balanceTitle', { remain: balance.remain_usd.toFixed(2) }) }}</template>
        </p>
        <p class="mt-1 text-xs" :class="balance.low ? 'text-red-800/80 dark:text-red-200/70' : 'text-zinc-500 dark:text-zinc-400'">
          <template v-if="balance.unlimited">{{ t('modelPrice.balanceUnlimitedHint') }}</template>
          <template v-else>{{ t('modelPrice.balanceHint', { used: balanceUsedText, threshold: balance.threshold_usd }) }}</template>
        </p>
      </div>
    </div>

    <div
      v-if="isSuperAdmin && unpriced.length"
      class="mb-4 flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/60 dark:bg-amber-950/40 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="min-w-0">
        <p class="text-sm font-medium text-amber-950 dark:text-amber-100">
          {{ t('modelPrice.unpricedTitle', { count: unpriced.length }) }}
        </p>
        <p class="mt-1 text-xs text-amber-800/80 dark:text-amber-200/70">
          {{ t('modelPrice.unpricedHint') }}
        </p>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <UBadge v-for="item in unpricedStats" :key="item.value" color="warning" variant="subtle">
            {{ item.label }} {{ item.count }}
          </UBadge>
        </div>
      </div>
      <div class="flex shrink-0 flex-wrap gap-2">
        <UButton type="button" color="neutral" variant="outline" class="bg-white dark:bg-zinc-950" @click="openBrowse">
          {{ t('modelPrice.viewUnpriced') }}
        </UButton>
        <UButton v-if="isSuperAdmin" type="button" color="warning" :disabled="fetching || importing" @click="openBrowse">
          {{ t('modelPrice.importUnpriced') }}
        </UButton>
      </div>
    </div>

    <ManageFilterBar @search="search" @reset="reset">
        <ManageFilterField :label="t('modelPrice.filterKeyword')">
          <UInput icon="i-lucide-search" v-model="draft.keyword" :placeholder="t('modelPrice.filterKeywordPh')" class="w-full" @keyup.enter="search" />
        </ManageFilterField>
        <ManageFilterField :label="t('modelPrice.filterType')">
          <ManageSelect v-model="draft.type" :items="filterTypeItems" value-key="value" class="w-full" />
        </ManageFilterField>
        <ManageFilterField :label="t('modelPrice.filterStatus')">
          <ManageSelect v-model="draft.status" :items="statusItems" value-key="value" class="w-full" />
        </ManageFilterField>
    </ManageFilterBar>

    <div class="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div v-if="loading && !listReady" class="flex min-h-72 flex-col items-center justify-center gap-3 text-zinc-500">
        <UIcon name="i-lucide-loader-circle" class="size-8 animate-spin" />
        <span class="text-sm">{{ t('common.loading') }}</span>
      </div>
      <UEmpty v-else-if="filtered.length === 0" icon="i-lucide-coins" :title="t('modelPrice.empty')" :description="t('modelPrice.emptyDesc')" class="min-h-72" />
      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
          <thead class="bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
            <tr>
              <th class="min-w-0 w-full px-4 py-3 text-left">
                <button type="button" class="-mx-1 inline-flex w-full items-center gap-1 px-1 py-1 text-left" @click="toggleSort('model')">
                  {{ t('modelPrice.colModel') }}
                  <span class="inline-flex flex-col leading-none" aria-hidden="true">
                    <UIcon name="i-lucide-chevron-up" class="h-3.5 w-3.5 shrink-0" :class="caretClass('model', 'asc')" />
                    <UIcon name="i-lucide-chevron-down" class="-mt-1 h-3.5 w-3.5 shrink-0" :class="caretClass('model', 'desc')" />
                  </span>
                </button>
              </th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">
                <button type="button" class="-mx-1 inline-flex w-full items-center justify-center gap-1 px-1 py-1" @click="toggleSort('type')">
                  {{ t('modelPrice.colType') }}
                  <span class="inline-flex flex-col leading-none" aria-hidden="true">
                    <UIcon name="i-lucide-chevron-up" class="h-3.5 w-3.5 shrink-0" :class="caretClass('type', 'asc')" />
                    <UIcon name="i-lucide-chevron-down" class="-mt-1 h-3.5 w-3.5 shrink-0" :class="caretClass('type', 'desc')" />
                  </span>
                </button>
              </th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">
                <button type="button" class="-mx-1 inline-flex w-full items-center justify-center gap-1 px-1 py-1" @click="toggleSort('unit')">
                  {{ t('modelPrice.colUnit') }}
                  <span class="inline-flex flex-col leading-none" aria-hidden="true">
                    <UIcon name="i-lucide-chevron-up" class="h-3.5 w-3.5 shrink-0" :class="caretClass('unit', 'asc')" />
                    <UIcon name="i-lucide-chevron-down" class="-mt-1 h-3.5 w-3.5 shrink-0" :class="caretClass('unit', 'desc')" />
                  </span>
                </button>
              </th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">
                <button type="button" class="-mx-1 inline-flex w-full items-center justify-center gap-1 px-1 py-1" @click="toggleSort('points_per_unit')">
                  {{ t('modelPrice.colStd') }}
                  <span class="inline-flex flex-col leading-none" aria-hidden="true">
                    <UIcon name="i-lucide-chevron-up" class="h-3.5 w-3.5 shrink-0" :class="caretClass('points_per_unit', 'asc')" />
                    <UIcon name="i-lucide-chevron-down" class="-mt-1 h-3.5 w-3.5 shrink-0" :class="caretClass('points_per_unit', 'desc')" />
                  </span>
                </button>
              </th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">{{ t('modelPrice.colMember') }}</th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">{{ t('modelPrice.colPromo') }}</th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">
                <button type="button" class="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100" :title="t('modelPrice.healthToggle')" @click="healthDays = healthDays === 7 ? 30 : 7">
                  {{ t('modelPrice.colHealthDays', { days: healthDays }) }}
                  <UIcon name="i-lucide-repeat" class="size-3" />
                </button>
              </th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">{{ t('modelPrice.colGateway') }}</th>
              <th class="w-[1%] whitespace-nowrap px-3 py-3">{{ t('modelPrice.colStatus') }}</th>
              <th v-if="isSuperAdmin" class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-zinc-50 px-3 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
            <tr v-for="item in pageRows" :key="item.id" class="group hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
              <td class="w-full min-w-44 max-w-0 px-4 py-3">
                <div class="truncate font-mono text-sm" :title="item.model">{{ item.model }}</div>
                <div
                  v-if="item.label && item.label !== item.model"
                  class="mt-0.5 truncate text-xs text-zinc-400"
                  :title="item.label"
                >
                  {{ item.label }}
                </div>
              </td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3">{{ TYPE_LABEL[item.type] }}</td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3">{{ UNIT_LABEL[item.unit] }}</td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3 tabular-nums">
                <TokenRates v-if="item.unit === 'million_tokens'" :raw="item.tokenPricing" :cap="item.pointsPerUnit" />
                <template v-else>{{ item.pointsPerUnit }} {{ t('modelPrice.points') }}</template>
                <div v-if="item.freeEnabled" class="mt-1">
                  <UBadge color="success" variant="subtle" size="sm">
                    {{ t('modelPrice.freeBadge', { n: item.dailyFreeQuota, unit: t('modelPrice.' + freeUnit(item.type, item.model, splitAbilities(item.abilities), item.unit)) }) }}
                  </UBadge>
                </div>
                <div class="mt-0.5 text-xs" :class="item.autoPrice ? 'text-primary' : 'text-zinc-500'">
                  {{ item.autoPrice == null ? t('modelPrice.pricePending') : item.autoPrice ? t('modelPrice.priceAuto') : t('modelPrice.priceManual') }}
                </div>
              </td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3 tabular-nums"><span v-if="item.unit === 'million_tokens' && item.memberPointsPerUnit">{{ t('tokenBilling.cap', { n: item.memberPointsPerUnit }) }}</span><template v-else>{{ item.memberPointsPerUnit ? `${item.memberPointsPerUnit} ${t('modelPrice.points')}` : t('modelPrice.sameAsStd') }}</template></td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3 tabular-nums">
                <span v-if="promoState(item) === 'none'" class="text-zinc-400">—</span>
                <div v-else class="flex items-center gap-1.5">
                  <span v-if="item.unit === 'million_tokens'">{{ t('tokenBilling.cap', { n: item.promoPointsPerUnit }) }}</span>
                  <span v-else>{{ item.promoPointsPerUnit }} {{ t('modelPrice.points') }}</span>
                  <UBadge
                    :color="promoState(item) === 'active' ? 'error' : promoState(item) === 'scheduled' ? 'warning' : 'neutral'"
                    variant="subtle"
                    :title="item.promoEndsAt ? t('modelPrice.promoUntil', { time: formatUnix(item.promoEndsAt) }) : undefined"
                  >
                    {{ promoState(item) === 'active' ? (item.promoLabel || t('modelPrice.promoActive')) : promoState(item) === 'scheduled' ? t('modelPrice.promoScheduled') : t('modelPrice.promoEnded') }}
                  </UBadge>
                </div>
              </td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3 tabular-nums">
                <span v-if="!health[item.model]" class="text-zinc-400">—</span>
                <div v-else class="flex flex-col items-start gap-0.5">
                  <span>{{ t('modelPrice.healthRate', { rate: Math.round((100 - health[item.model]!.fail_rate) * 10) / 10, total: health[item.model]!.total }) }}</span>
                  <UBadge v-if="health[item.model]!.suggest_offline && item.status === 1" color="error" variant="solid" :title="healthTitle(health[item.model]!)">{{ t('modelPrice.healthOffline') }}</UBadge>
                  <UBadge v-else-if="health[item.model]!.warn" color="error" variant="subtle" :title="healthTitle(health[item.model]!)">{{ t('modelPrice.healthWarn') }}</UBadge>
                </div>
              </td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3">
                <UBadge v-if="!gatewayKnown" color="neutral" variant="subtle">—</UBadge>
                <UBadge v-else :color="item.available ? 'success' : 'neutral'" variant="subtle">
                  {{ item.available ? t('modelPrice.available') : t('modelPrice.unavailable') }}
                </UBadge>
                <div v-if="item.autoParams" class="mt-0.5 text-xs text-primary">{{ t('modelPrice.autoParams') }}</div>
              </td>
              <td class="w-[1%] whitespace-nowrap px-3 py-3">
                <UBadge :color="item.status === 1 ? 'success' : 'neutral'" variant="subtle">{{ item.status === 1 ? t('modelPrice.statusOn') : t('modelPrice.statusOff') }}</UBadge>
              </td>
              <td v-if="isSuperAdmin" class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-3 py-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                <div class="flex w-max flex-nowrap gap-1">
                  <UButton
                    type="button"
                    size="sm"
                    variant="soft"
                    :ui="rowActionUi"
                    :label="t('common.edit')"
                    :loading="openingId === item.id"
                    :aria-busy="openingId === item.id"
                    :disabled="openingId !== null"
                    @click="openEdit(item)"
                  />
                  <UButton
                    type="button"
                    size="sm"
                    variant="soft"
                    color="neutral"
                    :ui="rowActionUi"
                    :label="t('modelPrice.syncGateway')"
                    :loading="syncingId === item.id"
                    :aria-busy="syncingId === item.id"
                    :disabled="syncingId === item.id"
                    :title="t('modelPrice.syncGatewayHelp')"
                    @click="syncGatewayOne(item)"
                  />
                  <UButton type="button" size="sm" variant="soft" :color="item.status === 1 ? 'warning' : 'success'" @click="requestConfirm(item, 'status')">
                    {{ item.status === 1 ? t('modelPrice.disable') : t('modelPrice.enable') }}
                  </UButton>
                  <UButton type="button" size="sm" variant="soft" color="error" @click="requestConfirm(item, 'delete')">{{ t('common.delete') }}</UButton>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        </div>
        <ConsoleTablePagination v-model:page="page" v-model:page-size="pageSize" :total="total" />
      </template>
    </div>

    <UModal
      v-model:open="intervalOpen"
      portal="#model-price-dialog-root"
      :title="t('modelPrice.syncIntervals')"
      :dismissible="!intervalBusy"
      :close="!intervalBusy"
      :ui="{ overlay: 'z-[80]', content: 'z-[80] w-[min(96vw,30rem)]', footer: 'justify-end gap-2' }"
    >
      <template #body>
        <div v-if="intervalForm" class="space-y-4">
          <p class="text-sm text-muted">{{ t('modelPrice.intervalScope') }}</p>
          <UFormField :label="t('modelPrice.priceMinutes')" required>
            <UInput v-model.number="intervalForm.price_minutes" type="number" :min="1" :max="1440" :step="1" class="w-full" :disabled="intervalBusy" />
          </UFormField>
          <UFormField :label="t('modelPrice.paramsMinutes')" required>
            <UInput v-model.number="intervalForm.params_minutes" type="number" :min="1" :max="1440" :step="1" class="w-full" :disabled="intervalBusy" />
          </UFormField>
          <p class="text-sm" :class="intervalsValid ? 'text-muted' : 'text-error'">{{ t('modelPrice.intervalRange') }}</p>
        </div>
      </template>
      <template #footer>
        <UButton color="neutral" variant="outline" :disabled="intervalBusy" @click="intervalOpen = false">{{ t('common.cancel') }}</UButton>
        <UButton :loading="intervalBusy" :disabled="!intervalsValid" @click="saveIntervals">{{ t('common.save') }}</UButton>
      </template>
    </UModal>

    <ManageConfirmModal
      v-model:open="autoSyncOpen"
      :title="t(autoSyncMode === 'params' ? 'modelPrice.autoParamsConfirm' : 'modelPrice.autoPriceConfirm')"
      tone="warning"
      :confirm-text="t(autoSyncMode === 'params' ? 'modelPrice.enableAllAutoParams' : 'modelPrice.enableAllAutoPrices')"
      :loading="autoSyncBusy"
      @confirm="enableAllAutoSync"
    >
      <template v-if="autoSyncSummary && autoSyncMode === 'params'">
        <p>{{ t('modelPrice.autoParamsScope', { total: autoSyncSummary.total }) }}</p>
        <p>{{ t('modelPrice.autoParamsHint') }}</p>
      </template>
      <template v-else-if="autoSyncSummary">
        <p>{{ t('modelPrice.autoPriceScope', autoSyncSummary) }}</p>
        <p v-if="autoSyncSummary.free" class="font-medium text-amber-700 dark:text-amber-300">
          {{ t('modelPrice.autoPriceFreeWarn', { count: autoSyncSummary.free }) }}
        </p>
        <p>{{ t('modelPrice.autoPriceEffect') }}</p>
      </template>
    </ManageConfirmModal>

    <ManageConfirmModal
      v-model:open="confirmOpen"
      :title="confirmTitle"
      :tone="confirmTone"
      :confirm-text="confirmText"
      :cancel-text="t('common.cancel')"
      :loading-text="t('common.processing')"
      :loading="confirming"
      @confirm="confirm"
    >
      <template v-if="confirmAction === 'clearLabels'">
        <p>{{ t('modelPrice.clearLabelsBody') }}</p>
        <p>{{ t('modelPrice.clearLabelsWarn') }}</p>
      </template>
      <template v-else>
        <p>{{ t('modelPrice.confirmBody', { action: confirmAction === 'delete' ? t('common.delete') : (confirmItem?.status === 1 ? t('modelPrice.disable') : t('modelPrice.enable')), name: confirmName(confirmItem) }) }}</p>
        <p v-if="confirmAction === 'delete' || confirmItem?.status === 1">{{ t('modelPrice.confirmWarn') }}</p>
      </template>
    </ManageConfirmModal>

    <USlideover
      v-model:open="browseOpen"
      side="right"
      :title="t('modelPrice.browseTitle')"
      :description="t('modelPrice.unpricedTitle', { count: unpriced.length })"
      :dismissible="!formOpen && !importOpen"
      :ui="{ content: 'w-[min(100vw,56rem)] max-w-[min(100vw,56rem)] sm:max-w-[56rem]', body: 'flex min-h-0 flex-1 flex-col', footer: 'justify-end gap-2' }"
    >
      <template #body>
        <div class="flex min-h-0 flex-1 flex-col gap-3">
          <div class="grid shrink-0 gap-3 sm:grid-cols-[1fr_12rem]">
            <UInput
              v-model="browseKeyword"
              :placeholder="t('modelPrice.filterKeywordPh')"
              icon="i-lucide-search"
              class="w-full"
            />
            <ManageSelect v-model="browseType" :items="browseTypeItems" value-key="value" class="w-full" />
          </div>
          <div class="min-h-0 flex-1 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
            <div v-if="filteredUnpriced.length === 0" class="px-4 py-10 text-center text-sm text-zinc-500">
              {{ t('modelPrice.browseEmpty') }}
            </div>
            <div v-else class="h-full overflow-auto">
              <table class="w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                <thead class="sticky top-0 z-20 bg-zinc-50 text-left text-xs font-medium text-zinc-500 dark:bg-zinc-900">
                  <tr>
                    <th class="w-[1%] whitespace-nowrap px-3 py-2.5">
                      <UCheckbox
                        :model-value="allFilteredSelected"
                        :indeterminate="someFilteredSelected"
                        @update:model-value="(value: boolean | 'indeterminate') => toggleSelectAll(value === true)"
                      />
                    </th>
                    <th class="min-w-0 w-full px-3 py-2.5 text-left">{{ t('modelPrice.colModel') }}</th>
                    <th class="w-[1%] whitespace-nowrap px-3 py-2.5">{{ t('modelPrice.colType') }}</th>
                    <th class="w-[1%] whitespace-nowrap px-3 py-2.5" :title="t('modelPrice.costHint')">{{ t('modelPrice.colCost') }}</th>
                    <th class="w-[1%] whitespace-nowrap px-3 py-2.5">{{ t('modelPrice.suggestPoints') }}</th>
                    <th class="sticky right-0 z-30 w-[1%] whitespace-nowrap bg-zinc-50 px-3 py-2.5 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] dark:bg-zinc-900">{{ t('common.actions') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-zinc-200 dark:divide-zinc-800">
                  <tr
                    v-for="item in filteredUnpriced"
                    :key="item.model"
                    class="group cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                    @click="toggleSelect(item.model, !isSelected(item.model))"
                  >
                    <td class="w-[1%] whitespace-nowrap px-3 py-2.5" @click.stop>
                      <UCheckbox
                        :model-value="isSelected(item.model)"
                        @update:model-value="(value: boolean | 'indeterminate') => toggleSelect(item.model, value === true)"
                      />
                    </td>
                    <td class="max-w-0 w-full px-3 py-2.5">
                      <p class="truncate font-mono text-xs" :title="item.model">{{ item.model }}</p>
                      <p v-if="item.label && item.label !== item.model" class="mt-0.5 truncate text-xs text-zinc-400" :title="modelPickTip(item.label)">{{ item.label }}</p>
                    </td>
                    <td class="w-[1%] whitespace-nowrap px-3 py-2.5">{{ TYPE_LABEL[item.type] }}</td>
                    <td class="w-[1%] whitespace-nowrap px-3 py-2.5 tabular-nums" :title="item.estimate || undefined">{{ item.unit === 'million_tokens' ? UNIT_LABEL[item.unit] : fmtCost(item.priceYuan) }}</td>
                    <td class="w-[1%] whitespace-nowrap px-3 py-2.5 tabular-nums"><TokenRates v-if="item.tokenPricing" :raw="item.tokenPricing" :cap="item.suggestPoints" /><template v-else>{{ item.suggestPoints || '—' }}</template></td>
                    <td class="sticky right-0 z-10 w-[1%] whitespace-nowrap bg-white px-3 py-2.5 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.16)] group-hover:bg-zinc-50 dark:bg-zinc-950 dark:group-hover:bg-zinc-900/60">
                      <div class="flex w-max flex-nowrap gap-1">
                        <UButton type="button" size="sm" variant="soft" @click.stop="openCreate(item)">{{ t('modelPrice.priceOne') }}</UButton>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <p class="shrink-0 text-xs text-zinc-500">
            {{ t('common.totalItems', { total: filteredUnpriced.length }) }}
            <span v-if="selectedUnpriced.length" class="ml-2">{{ t('modelPrice.selectedCount', { count: selectedUnpriced.length }) }}</span>
          </p>
        </div>
      </template>
      <template #footer>
        <UButton type="button" color="neutral" variant="outline" @click="() => { browseOpen = false }">{{ t('common.cancel') }}</UButton>
        <UButton
          v-if="isSuperAdmin"
          type="button"
          :disabled="!selectedUnpriced.length || fetching || importing"
          @click="requestImport"
        >
          {{ t('modelPrice.importSelected') }}
        </UButton>
      </template>
    </USlideover>

    <UModal
      v-model:open="formOpen"
      portal="#model-price-dialog-root"
      :title="editing ? t('modelPrice.editTitle') : t('modelPrice.createTitle')"
      :ui="{ overlay: 'z-[80]', content: 'z-[80] w-[min(96vw,36rem)]', footer: 'justify-end gap-2' }"
    >
      <template #body>
        <div class="space-y-5">
          <UFormField :label="t('modelPrice.colModel')" required :error="errors.model || undefined" :help="t('modelPrice.modelHint')">
            <ManageSelect
              v-if="!editing && modelOptions.length"
              :model-value="form.model"
              :items="modelOptions"
              :title="modelPickTip(modelOptions.find(item => item.value === form.model)?.label)"
              value-key="value"
              :placeholder="t('modelPrice.modelPick')"
              :ui="modalSelectUi"
              class="mb-2 w-full"
              @update:model-value="onPickModel"
            >
              <template #item-label="{ item }">
                <UTooltip
                  :text="modelPickTip(item.label)"
                  :disabled="!modelPickTip(item.label)"
                  :delay-duration="200"
                  :content="{ side: 'top', sideOffset: 6 }"
                  :ui="{ content: 'z-[100]' }"
                  class="block w-full min-w-0"
                >
                  <span class="block truncate">{{ item.label }}</span>
                </UTooltip>
              </template>
            </ManageSelect>
            <UInput v-model="form.model" :disabled="!!editing" maxlength="100" placeholder="例如 kling-v1" class="w-full font-mono" />
          </UFormField>
          <UFormField :label="t('modelPrice.colLabel')">
            <UInput v-model="form.label" maxlength="100" :placeholder="t('modelPrice.labelPh')" class="w-full" />
          </UFormField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="t('modelPrice.colType')" required>
              <ManageSelect v-model="form.type" :items="typeItems" value-key="value" :ui="modalSelectUi" class="w-full" />
            </UFormField>
            <UFormField :label="t('modelPrice.colUnit')" required>
              <ManageSelect v-model="form.unit" :disabled="!!editing && form.autoPrice" :items="unitItems" value-key="value" :ui="modalSelectUi" class="w-full" />
            </UFormField>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="t(formGatewayModel?.unit === 'million_tokens' ? 'tokenBilling.limit' : 'modelPrice.suggestPoints')">
              <div class="flex gap-2">
                <UInput
                  :model-value="formSuggestPoints == null ? '' : String(formSuggestPoints)"
                  disabled
                  class="w-full tabular-nums"
                  :placeholder="t('modelPrice.suggestNone')"
                />
                <UButton
                  v-if="formSuggestPoints != null && !(editing && form.autoPrice)"
                  type="button"
                  color="neutral"
                  variant="outline"
                  class="shrink-0"
                  :disabled="saving"
                  @click="applySuggest"
                >
                  {{ t('modelPrice.applySuggest') }}
                </UButton>
              </div>
            </UFormField>
            <UFormField :label="form.unit === 'million_tokens' ? t('tokenBilling.limit') : t('modelPrice.stdPoints')" required :error="errors.pointsPerUnit || undefined">
              <UInput v-model="form.pointsPerUnit" :disabled="form.unit === 'million_tokens' || (!!editing && form.autoPrice)" type="number" min="0" step="1" class="w-full" />
            </UFormField>
          </div>
          <section v-if="quotaUnit" class="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <USwitch
              :model-value="form.freeEnabled"
              :label="t('modelPrice.freeEnabled')"
              :description="t('modelPrice.freeHelp')"
              @update:model-value="toggleFree"
            />
            <UFormField
              v-if="quotaOn"
              :label="t('modelPrice.freeQuota', { unit: t('modelPrice.' + quotaUnit) })"
              :error="errors.dailyFreeQuota || undefined"
              :help="t('modelPrice.freeReset')"
              required
            >
              <UInput v-model="form.dailyFreeQuota" class="w-full" type="number" min="1" max="1000000000" step="1" />
            </UFormField>
          </section>
          <USwitch
            v-model="form.autoPrice"
            :label="t('modelPrice.autoPrice')"
            :description="t('modelPrice.autoPriceHint')"
          />
          <USwitch
            v-model="form.autoParams"
            :label="t('modelPrice.autoParams')"
            :description="t('modelPrice.autoParamsHint')"
          />
          <UFormField :label="form.unit === 'million_tokens' ? t('tokenBilling.memberCap') : t('modelPrice.memberPoints')" :help="t('modelPrice.memberHint')">
            <UInput v-model="form.memberPointsPerUnit" type="number" min="0" step="1" class="w-full" />
          </UFormField>
          <TokenRates
            v-if="form.unit === 'million_tokens'"
            expanded
            :raw="(editing?.unit === 'million_tokens' && editing.model === form.model ? editing.tokenPricing : formGatewayModel?.tokenPricing)"
            :cap="Number(form.pointsPerUnit)"
            class="rounded-lg border border-default bg-elevated/40 p-4"
          />
          <div v-if="imageForm || videoForm || formGatewayModel?.warning || (formGatewayModel?.billingExpr && form.unit !== 'million_tokens')" class="rounded-lg border border-dashed border-zinc-200 p-4 dark:border-zinc-800">
            <p class="mb-1 text-sm font-medium text-zinc-900 dark:text-white">{{ t('modelPrice.factorsTitle') }}</p>
            <p class="mb-3 text-xs text-zinc-500">{{ t('modelPrice.factorsHint') }}</p>
            <div
              v-if="formGatewayModel?.warning"
              class="mb-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100"
            >
              <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-3.5 shrink-0" />
              <span>{{ formGatewayModel.warning }}</span>
            </div>
            <div class="space-y-3">
              <template v-for="group in tierGroups" :key="group.key">
                <div v-if="tierKeys(group).length && tierDraft[group.key]">
                  <p class="mb-2 text-xs font-medium">{{ t('modelPrice.' + group.title) }}</p>
                  <label v-for="key in tierKeys(group)" :key="key" class="mb-1 grid grid-cols-[1fr_2fr_1fr] items-center gap-2 text-xs tabular-nums">
                    <span>{{ key }}</span>
                    <UInput v-model="tierDraft[group.key]![key]" type="number" step="any" min="0" max="1000" placeholder="× 1" />
                    <span v-if="Number(tierDraft[group.key]?.[key]) > 0 && group.key !== 'video_input'" class="text-right">
                      {{ t('modelPrice.factorPreview', { n: previewPoints(tierDraft[group.key]![key]!) }) }}
                    </span>
                  </label>
                </div>
              </template>
              <label v-for="(title, key) in scalarFields" :key="key" class="flex items-center justify-between gap-2 text-xs">
                <span>{{ t('modelPrice.' + title) }}</span>
                <UInput v-model="scalarDraft[key]" type="number" step="any" min="0" max="1000" class="w-40" />
              </label>
              <p v-if="billsVideoSeconds" class="text-xs">{{ t('modelPrice.factorBillSecondsOn') }}</p>
              <p v-if="factorsInvalid" class="text-xs text-error">{{ t('modelPrice.factorInvalid') }}</p>
            </div>
            <details v-if="formGatewayModel?.billingExpr" class="mt-3">
              <summary class="cursor-pointer text-xs text-zinc-500">{{ t('modelPrice.billingExpr') }}</summary>
              <pre class="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-zinc-50 p-2 font-mono text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">{{ formGatewayModel.billingExpr }}</pre>
            </details>
          </div>
          <div class="rounded-lg border border-dashed border-zinc-200 p-4 dark:border-zinc-800">
            <p class="mb-3 text-sm font-medium text-zinc-900 dark:text-white">{{ t('modelPrice.promoTitle') }}</p>
            <p class="mb-4 text-xs text-zinc-500">{{ t(form.unit === 'million_tokens' ? 'tokenBilling.promoHint' : 'modelPrice.promoHint') }}</p>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField :label="form.unit === 'million_tokens' ? t('tokenBilling.promoCap') : t('modelPrice.promoPoints')" :error="errors.promoPointsPerUnit || undefined">
                <UInput v-model="form.promoPointsPerUnit" type="number" min="0" step="1" class="w-full" :placeholder="t('modelPrice.promoPointsPh')" />
              </UFormField>
              <UFormField :label="t('modelPrice.promoLabel')">
                <UInput v-model="form.promoLabel" maxlength="20" class="w-full" :placeholder="t('modelPrice.promoLabelPh')" />
              </UFormField>
              <UFormField :label="t('modelPrice.promoStartsAt')" :help="t('modelPrice.promoStartsHelp')">
                <UInput v-model="form.promoStartsAt" type="datetime-local" class="w-full" />
              </UFormField>
              <UFormField :label="t('modelPrice.promoEndsAt')" :help="t('modelPrice.promoEndsHelp')" :error="errors.promoEndsAt || undefined">
                <UInput v-model="form.promoEndsAt" type="datetime-local" class="w-full" />
              </UFormField>
              <UFormField v-if="form.type !== 'audio'" :label="t('modelPrice.durations')" :help="t('modelPrice.durationsHelp')">
                <UInput v-model="form.durations" class="w-full" placeholder="4,8,12" />
              </UFormField>
              <UFormField v-if="form.type !== 'audio'" :label="t('modelPrice.resolutions')" :help="t('modelPrice.resolutionsHelp')">
                <UInput v-model="form.resolutions" class="w-full" placeholder="512P,768P,1080P" />
              </UFormField>
              <UFormField v-if="form.type !== 'audio'" :label="t('modelPrice.frameMatch')" :help="t('modelPrice.frameMatchHelp')" class="sm:col-span-2">
                <USwitch v-model="form.frameMatch" :label="t('modelPrice.frameMatchOn')" />
              </UFormField>
              <UFormField v-if="form.type === 'image'" :label="t('modelPrice.imageInput')" :help="t('modelPrice.imageInputHelp')" class="sm:col-span-2">
                <ManageSelect v-model="form.imageInput" :items="imageInputItems" value-key="value" :ui="modalSelectUi" class="w-full" />
              </UFormField>
              <UFormField v-if="form.type === 'video' || form.type === 'audio' || form.type === 'image'" :label="t('modelPrice.abilities')" :help="abilityHelp" class="sm:col-span-2">
                <div class="flex flex-wrap gap-x-5 gap-y-2">
                  <UCheckbox
                    v-for="item in abilityItems"
                    :key="item.value"
                    :disabled="item.disabled"
                    :model-value="!item.disabled && form.abilities.includes(item.value)"
                    :label="item.label"
                    @update:model-value="toggleAbility(item.value, $event)"
                  />
                </div>
              </UFormField>
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <UButton type="button" color="neutral" variant="outline" :disabled="saving" @click="() => { formOpen = false }">{{ t('common.cancel') }}</UButton>
        <UButton type="button" :loading="saving" :disabled="saving" @click="submit">{{ saving ? t('common.saving') : t('common.save') }}</UButton>
      </template>
    </UModal>

    <UModal
      v-model:open="importOpen"
      portal="#model-price-dialog-root"
      :title="t('modelPrice.importTitle')"
      :ui="{ overlay: 'z-[80]', content: 'z-[80] w-[min(96vw,30rem)]', footer: 'justify-end gap-2' }"
    >
      <template #body>
        <p class="text-sm text-zinc-600 dark:text-zinc-300">
          {{ t('modelPrice.importBody', { count: selectedUnpriced.length }) }}
        </p>
        <UCheckbox
          v-model="reprice"
          class="mt-3"
          :label="t('modelPrice.importReprice')"
          :description="t('modelPrice.importRepriceHelp')"
        />
        <p v-if="reprice" class="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {{ repriceTargets.length ? t('modelPrice.importRepriceTargets', { count: repriceTargets.length, models: repriceTargetNames }) : t('modelPrice.importRepriceNone') }}
        </p>
      </template>
      <template #footer>
        <UButton type="button" color="neutral" variant="outline" :disabled="importing" @click="() => { importOpen = false }">{{ t('common.cancel') }}</UButton>
        <UButton type="button" :loading="importing" :disabled="importing || !selectedUnpriced.length" @click="confirmImport">
          {{ importing ? t('modelPrice.importing') : t('common.confirm') }}
        </UButton>
      </template>
    </UModal>
  </div>
</template>
