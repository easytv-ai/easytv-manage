import assert from 'node:assert/strict'
import test from 'node:test'
import { nextTick } from 'vue'
import { mount } from './admin-view.mjs'

const cases = [
  ['qwen-audio-3.0-tts-plus', 'million_chars', 'transcribeTts'],
  ['qwen-audio-3.0-tts-plus', 'call', 'transcribeTts'],
  ['qwen-audio-3.0-realtime-plus', 'million_tokens', 'transcribeRealtime'],
  ['custom', 'million_chars', 'transcribeUnit'],
  ['custom', 'image', 'transcribeUnit'],
  ['whisper-1', 'second', ''],
  ['vendor/asr-file', 'million_seconds', ''],
  ['custom', 'million_tokens', ''],
  ['custom', 'call', ''],
]

test('语音模型始终显示转字幕，禁用时提示原因，不能通过旧标签误开', async (t) => {
  const row = { id: 4, type: 'audio', status: 1, auto_price: false, points_per_unit: 3, abilities: 'vocal_separation,transcribe' }
  const ui = await mount(t, 'pages/model-price/index', ({ path }) => ({
    success: true, data: path === '/admin/model-price/4' ? row : [],
  }), 100)
  for (const [model, unit, block] of cases) {
    Object.assign(row, {
      model, unit,
      auto_price: unit === 'million_tokens',
      token_pricing: unit === 'million_tokens' ? JSON.stringify({ tiers: [{ rates: { ai: 1000, ao: 3750 } }] }) : '',
    })
    await ui.state.openEdit(row)
    await nextTick()
    if (unit === 'million_tokens')
      assert.match(ui.text(), /tokenBilling.ai 1000/)
    const boxes = ui.nodes('UCheckbox')
    const box = boxes.find(el => el.props.label === 'modelPrice.ability.transcribe')
    assert.ok(box, model)
    assert.equal(box.props.disabled, Boolean(block), model)
    assert.equal(box.props['model-value'] ?? box.props.modelValue, !block, model)
    assert.equal(ui.state.abilityHelp, 'modelPrice.' + (block || 'transcribeHelp'))
    assert.equal(boxes.some(el => el.props.label === 'modelPrice.ability.motion_capture'), false)
    assert.equal(boxes.some(el => el.props.label === 'modelPrice.ability.vocal_separation'), true)
    await ui.state.submit()
    const data = ui.writes().at(-1).data
    assert.equal(data.abilities, block ? 'vocal_separation' : undefined)
    assert.equal(data.points_per_unit, undefined)
    assert.equal(data.unit, undefined)
    assert.equal(data.auto_price, undefined)
  }
})

test('切换计价单位时保留手动勾选，按当前单位校验转写和免费额度', async (t) => {
  const ui = await mount(t, 'pages/model-price/index', () => ({ success: true, data: [] }), 100)
  const s = ui.state
  s.openCreate()
  Object.assign(s.form, { model: 'custom', type: 'audio', unit: 'million_chars' })
  s.toggleAbility('transcribe', true)
  assert.equal(s.form.abilities.includes('transcribe'), false)
  s.form.unit = 'call'
  s.toggleAbility('transcribe', true)
  assert.equal(s.quotaUnit, 'seconds')
  s.form.unit = 'million_chars'
  assert.equal(s.quotaUnit, 'characters')
  s.form.unit = 'million_seconds'
  assert.equal(s.quotaUnit, 'seconds')
  s.form.type = 'video'
  assert.ok(s.abilityItems.some(item => item.value === 'motion_capture'))
  assert.ok(!s.abilityItems.some(item => item.value === 'transcribe'))
})

test('默认转写模型与能力标签使用同一套单位限制，支持带厂商前缀的 ASR', async (t) => {
  const ui = await mount(t, 'components/system/SystemGrowthPanel', () => ({ success: true, data: { items: [], total: 0 } }), 100)
  for (const [model, unit, block] of cases) {
    const row = { model, unit, type: 'audio', abilities: 'transcribe' }
    assert.equal(ui.state.hasAbility(row, 'transcribe'), !block, model)
    assert.equal(ui.state.hasAbility({ ...row, type: 'text' }, 'transcribe'), false)
  }
  assert.equal(ui.state.hasAbility({ type: 'audio', model: 'vendor/asr-file', unit: 'million_seconds', abilities: '' }, 'transcribe'), true)
})
