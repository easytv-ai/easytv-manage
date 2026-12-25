import test from 'node:test'
import assert from 'node:assert/strict'
import { mount } from './admin-view.mjs'

const page = 'components/system/SystemVideoConfig'
const path = '/admin/media/video-config'
const save = 'system.videoConfig.save'
const configuredPh = 'system.videoConfig.configuredPh'
const defaults = {
  multipart_enabled: false, ims_enabled: false, ims_region: 'cn-hangzhou',
  has_keys: true, stored_keys: false, can_store_keys: true, worker_enabled: false,
  isolated: true, ffmpeg: true, ffprobe: true, oss_ready: true,
}

test('切换断点续传只提交变更项，不覆盖环境凭据', async (t) => {
  const ui = await mount(t, page, req => ({ success: true, data: { ...defaults, ...req.data } }), 100)
  assert.deepEqual(ui.requests, [{ method: 'get', path }])
  assert.ok(ui.text().includes('system.videoConfig.isolated'))
  assert.ok(ui.text().includes('system.videoConfig.envKeys'))
  assert.deepEqual(ui.nodes('UInput').slice(1).map(input => input.props.placeholder), [configuredPh, configuredPh])
  const [upload] = ui.nodes('USwitch')
  upload.props['onUpdate:modelValue'](true)
  await ui.click(save)
  assert.deepEqual(ui.writes(), [{ method: 'put', path, data: { multipart_enabled: true } }])
  await ui.click(save)
  assert.equal(ui.writes().length, 1)
})

test('未配置或无法读取 IMS 凭据时不显示已配置提示', async (t) => {
  for (const stored_keys of [false, true]) {
    const ui = await mount(t, page, () => ({ success: true, data: { ...defaults, has_keys: false, stored_keys } }), 100)
    assert.ok(ui.text().includes(stored_keys ? 'system.videoConfig.unreadableKeys' : 'system.videoConfig.noKeys'))
    for (const input of ui.nodes('UInput').slice(1))
      assert.ok(!input.props.placeholder)
  }
})

test('成对更换 IMS 凭据，失败保留编辑，成功清空输入并支持恢复环境凭据', async (t) => {
  let fail = true
  const ui = await mount(t, page, ({ method, data }) => {
    if (method === 'get') return { success: true, data: defaults }
    if (fail) return { success: false }
    return { success: true, data: { ...defaults, ims_enabled: true, stored_keys: !data.use_env_keys } }
  }, 100)
  const [, id, secret] = ui.nodes('UInput')
  assert.equal(secret.props.type, 'password')
  ui.nodes('USwitch')[1].props['onUpdate:modelValue'](true)
  id.props['onUpdate:modelValue']('test-id')
  await ui.click(save)
  assert.deepEqual(ui.writes(), [])
  secret.props['onUpdate:modelValue']('test-key')
  await ui.click(save)
  assert.equal(ui.state.form.secret, 'test-key')
  fail = false
  await ui.click(save)
  assert.deepEqual(ui.writes()[1], { method: 'put', path, data: { ims_enabled: true, access_key_id: 'test-id', access_key_secret: 'test-key' } })
  assert.equal(ui.state.form.keyId, '')
  assert.equal(ui.state.form.secret, '')
  assert.deepEqual(ui.nodes('UInput').slice(1).map(input => input.props.placeholder), [configuredPh, configuredPh])
  assert.ok(ui.text().includes('system.videoConfig.workerOff'))
  ui.nodes('UCheckbox')[0].props['onUpdate:modelValue'](true)
  await ui.click(save)
  assert.deepEqual(ui.writes()[2].data, { use_env_keys: true })
})
