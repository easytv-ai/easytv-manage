import assert from 'node:assert/strict'
import test from 'node:test'
import { mount } from './admin-view.mjs'

test('单个和批量建码每次读取最新首充默认值，编辑保留原值', async (t) => {
  let defaults = { bonus_valid_days: 16, first_recharge_rate: 0.37, first_recharge_cap_points: 321, reward_valid_days: 9 }
  const ui = await mount(t, 'pages/bonus-code/index', ({ path }) => {
    if (path === '/admin/bonus-code/defaults')
      return { success: true, data: defaults }
    return { success: true, data: { items: [], total: 0 } }
  }, 100)
  const view = ui.state
  await view.openNew('create')
  assert.equal(view.form.bonusValidDays, '16')
  assert.equal(view.buildPayload().first_recharge_rate, 0)
  view.form.kind = 1
  assert.equal(view.form.firstRechargeRate, '0.37')
  assert.equal(view.form.firstRechargeCapPoints, '321')
  assert.equal(view.form.rewardValidDays, '9')
  view.form.firstRechargeRate = '0'
  assert.equal(view.buildPayload().first_recharge_rate, 0)
  view.formOpen = false
  defaults = { bonus_valid_days: 16, first_recharge_rate: 0, first_recharge_cap_points: 0, reward_valid_days: 0 }
  await view.openNew('batch')
  view.form.kind = 1
  assert.equal(view.form.firstRechargeRate, '0')
  assert.equal(view.form.firstRechargeCapPoints, '0')
  assert.equal(view.form.rewardValidDays, '0')
  view.openEdit({ ...view.buildPayload(), code: 'OLD', reward_valid_days: 5, first_recharge_rate: 0.11 })
  assert.equal(view.form.rewardValidDays, '5')
  assert.equal(view.form.firstRechargeRate, '0.11')
  assert.equal(ui.requests.filter(r => r.path.endsWith('/defaults')).length, 2)
})

test('增长面板使用服务端默认值、不再提交绑定微信', async (t) => {
  const ui = await mount(t, 'components/system/SystemGrowthPanel', ({ path }) => {
    if (path === '/admin/setting')
      return { success: true, data: { settings: { GrowthTaskFirstCanvas: '0', GrowthTaskBindWeChat: '9' }, growth_defaults: { GrowthTaskFirstVideo: '67', ComposeWatermarkEnabled: 'true' } } }
    return { success: true, data: { items: [], total: 0 } }
  }, 100)
  assert.equal(ui.state.defaults.GrowthTaskFirstVideo, '67')
  assert.equal(ui.state.form.GrowthTaskFirstCanvas, '0')
  assert.equal(ui.state.form.ComposeWatermarkEnabled, true)
  assert.equal('GrowthTaskBindWeChat' in ui.state.form, false)
  assert.equal(ui.state.validateSection(ui.state.SECTIONS[0]), true)
  ui.state.form.GrowthTaskValidDays = '0'
  assert.equal(ui.state.validateSection(ui.state.SECTIONS[0]), false)
  assert.equal(ui.state.requiresPositiveValue('GrowthBonusDefaultValidDays'), false)
  assert.equal(ui.state.requiresPositiveValue('GrowthBonusPointsValidDays'), true)
  assert.ok(!ui.state.sectionEntries(ui.state.SECTIONS[0]).some(row => row.key === 'GrowthTaskBindWeChat'))
})
