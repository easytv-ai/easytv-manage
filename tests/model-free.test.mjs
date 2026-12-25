import assert from 'node:assert/strict'
import test from 'node:test'
import { mount } from './admin-view.mjs'

test('模型免费额度独立于自动跟价，关掉后保留额度', async (t) => {
  const row = { id: 3, model: 'chat', type: 'text', unit: 'call', points_per_unit: 5, auto_price: true, status: 1 }
  const page = await mount(t, 'pages/model-price/index', req => ({
    success: true, data: req.path === '/admin/model-price/3' ? row : [],
  }), 100)
  const s = page.state
  await s.openEdit(row)
  s.toggleFree(true)
  assert.equal(s.form.dailyFreeQuota, '30')
  s.form.dailyFreeQuota = '0'
  assert.equal(s.validate(), false)
  s.form.dailyFreeQuota = '15'
  await s.submit()
  const first = page.writes()[0].data
  assert.equal(first.free_enabled, true)
  assert.equal(first.daily_free_quota, 15)
  assert.equal(first.auto_price, undefined)
  assert.equal(first.points_per_unit, undefined)
  Object.assign(row, { free_enabled: true, daily_free_quota: 15 })
  await s.openEdit(row)
  assert.equal(s.form.dailyFreeQuota, '15')
  s.toggleFree(false)
  await s.submit()
  const second = page.writes()[1].data
  assert.equal(second.free_enabled, false)
  assert.equal(second.daily_free_quota, undefined)
  assert.equal(s.freeUnit('audio', 'qwen-tts', []), 'characters')
  assert.equal(s.freeUnit('audio', 'whisper-1', []), 'seconds')
  assert.equal(s.freeUnit('image', 'picture', []), '')
})
