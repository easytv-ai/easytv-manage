// 运行 node --test tests/asset-admin.test.mjs。只使用内存数据，保留实际模板、弹窗和 API 参数构造。
import test from 'node:test'
import assert from 'node:assert/strict'
import { flush, mount } from './admin-view.mjs'

const ok = data => ({ success: true, data })
const project = 'pages/project/index'
const activity = 'components/AssetStorageActivity'
const policy = 'components/AssetRetentionPolicy'
const retry = 'asset.activity.retry.'
const settings = '/admin/asset/retention-policy'
const disabled = { revision: 5, enabled: false, generated_days: 30, upload_days: 90, compose_days: 90,
  project_days: 30, media_days: 7, grace_days: 30, notice_days: 7, scan_minutes: 60 }

for (const status of [1, 2]) {
  test('后台项目' + (status === 1 ? '移入回收站' : '普通恢复') + '可取消，确认只发送状态', async (t) => {
    const ui = await mount(t, project, req => req.method === 'get'
      ? ok({ items: [{ id: 42, name: '演示', status }], total: 1 }) : ok(null))
    const action = status === 1 ? 'common.moveToTrash' : 'common.restore'
    await ui.click(action)
    await ui.click('common.cancel')
    assert.deepEqual(ui.writes(), [])
    await ui.click(action)
    await ui.click('common.confirm')
    assert.deepEqual(ui.writes(), [{ method: 'put', path: '/admin/project/42/status', data: { status: 3 - status } }])
    assert.equal(ui.state.confirmOpen, false)
  })
}

test('旧项目恢复拦截空选和取消勾选，候选更新后移除无效 ID，允许重新选择', async (t) => {
  const choices = [11, 12].map(id => ({ id, name: '画布 ' + id, deleted_at: '2026-01-01T00:00:00Z' }))
  const ui = await mount(t, project, ({ method, data }) => {
    if (method === 'get') return ok({ items: [{ id: 42, name: '旧项目', status: 2 }], total: 1 })
    if (data.canvas_ids?.[0] === 12) return ok({ restored: 1 })
    return { success: false, data: { reason: 'choose_canvases', canvases: data.canvas_ids ? choices.slice(1) : choices } }
  })
  async function select(id, checked) {
    const box = ui.nodes('input').find(el => el.props.value === id)
    box.checked = checked
    box.events.change({ target: box })
    await flush()
  }
  await ui.click('common.restore')
  await ui.click('common.confirm')
  assert.equal(ui.button('common.confirm').props.disabled, true)
  await select(11, true)
  await select(11, false)
  assert.equal(ui.button('common.confirm').props.disabled, true)
  await ui.state.confirm()
  assert.equal(ui.writes().length, 1)
  await select(11, true)
  await ui.click('common.confirm')
  assert.equal(ui.button('common.confirm').props.disabled, true)
  await select(12, true)
  await ui.click('common.confirm')
  assert.deepEqual(ui.writes().map(req => req.data), [{ status: 1 }, { status: 1, canvas_ids: [11] }, { status: 1, canvas_ids: [12] }])
  assert.equal(ui.state.confirmOpen, false)
})

const states = ['purged', 'unverified', 'protected', 'waiting', 'purge_pending', 'purge_hold', 'registered']
function report(enabled = true) {
  const items = states.map((status, i) => ({
    status, asset_id: 100 + i, file_id: 200 + i, size: 512, occurred_at: 1000 + i,
    retryable: ['unverified', 'purge_hold'].includes(status),
    reason: status === 'unverified' ? 'read_failed' : 'delete_failed',
  }))
  return ok({ retry_enabled: enabled, counts: Object.fromEntries(states.map(s => [s, 1])), released_bytes: 512, items, total: items.length })
}

test('已暂停重试时隐藏选择，直接调用也不发送任务', async (t) => {
  const ui = await mount(t, activity, () => report(false))
  assert.equal(ui.nodes('UCheckbox').length, 0)
  assert.ok(ui.text().includes(retry + 'paused'))
  ui.state.confirmRetry(ui.state.eligible)
  await ui.state.submitRetry()
  assert.deepEqual(ui.writes(), [])
})

test('批量重试只选可重试项，按资产或文件 ID 提交快照，确认中不重复提交', async (t) => {
  const pending = Promise.withResolvers()
  const ui = await mount(t, activity, req => req.method === 'get' ? report() : pending.promise)
  assert.equal(ui.nodes('UCheckbox').length, 3)
  ui.nodes('UCheckbox')[0].props['onUpdate:modelValue'](true)
  await flush()
  await ui.click(retry + 'batch')
  await ui.click('common.cancel')
  assert.deepEqual(ui.writes(), [])
  await ui.click(retry + 'batch')
  await ui.click(retry + 'submit')
  assert.equal(ui.button('common.processing').props.disabled, true)
  await ui.state.submitRetry()
  pending.resolve(ok({ queued: 1, skipped: 1 }))
  await flush()
  assert.deepEqual(ui.writes(), [{ method: 'post', path: '/admin/asset/storage-activity/retry', data: { items: [
    { status: 'unverified', id: 101, reason: 'read_failed', occurred_at: 1001 },
    { status: 'purge_hold', id: 205, reason: 'delete_failed', occurred_at: 1005 },
  ] } }])
  assert.ok(ui.text().includes(retry + 'result'))
  assert.equal(ui.state.selected.length, 0)
  assert.equal(ui.requests.at(-1).method, 'get')
})

for (const [feedback, response] of [['paused', ok({ paused: true, queued: 0, skipped: 1 })], ['error', ok({ queued: 1 })]]) {
  test('单条清理重试遇到' + (feedback === 'paused' ? '中途暂停' : '异常返回') + '不显示成功', async (t) => {
    const ui = await mount(t, activity, req => req.method === 'get' ? report() : response)
    await ui.click(retry + 'cleanup')
    await ui.click(retry + 'submit')
    assert.equal(ui.state.feedback, retry + feedback)
    assert.equal(ui.requests.at(-1).method, 'get')
  })
}

function policyReply({ path, method, data }) {
  if (path === settings) return ok({ policy: method === 'put' ? data : disabled, automatic_available: true, queue_consumer_available: true })
  if (path.endsWith('/legacy-migration')) return ok({ enabled: false, pending_assets: 0, pending_projects: 0 })
  if (path.endsWith('/cleanup-preview')) return ok({ scanned: 0, eligible: 0, protected: 0, unresolved: 0, bytes: 0, expiring: 0 })
  throw Error(path)
}

test('普通管理员可试算，无法保存开关或确认历史登记', async (t) => {
  const ui = await mount(t, policy, policyReply, 10)
  assert.equal(ui.nodes('USwitch')[0].props.disabled, true)
  assert.equal(ui.button('common.save'), undefined)
  assert.ok(ui.text().includes('asset.migration.readOnly'))
  await ui.click('asset.retention.start')
  ui.state.draft.enabled = true
  ui.state.confirming = true
  await ui.state.save()
  assert.deepEqual(ui.writes(), [{ method: 'post', path: '/admin/asset/cleanup-preview', data: {} }])
})

test('超级管理员保存规则需二次确认，确认前降权无法提交，恢复权限后携带版本保存', async (t) => {
  const ui = await mount(t, policy, policyReply, 100)
  ui.nodes('USwitch')[0].props['onUpdate:modelValue'](true)
  await flush()
  ui.nodes('form')[0].props.onSubmit({ preventDefault() {} })
  await flush()
  assert.equal(ui.state.confirming, true)
  ui.user.value.role = 10
  await flush()
  assert.equal(ui.button('common.save').props.disabled, true)
  await ui.state.save()
  assert.deepEqual(ui.writes(), [])
  ui.user.value.role = 100
  await flush()
  assert.equal(ui.button('common.save').props.disabled, false)
  await ui.click('common.save')
  assert.deepEqual(ui.writes(), [{ method: 'put', path: settings, data: { ...disabled, enabled: true } }])
})

test('历史登记确认前降权会禁用确认，恢复权限后只提交已试算的批次', async (t) => {
  const prefix = '/admin/asset/legacy-migration'
  const trial = {
    after_asset: 0, after_project: 0, next_asset: -1, next_project: -1, has_more: false,
    revision: 'b'.repeat(64), scanned: 1, protected: 0, unresolved: 0,
    eligible_generated: 1, eligible_upload: 0, eligible_compose: 0,
    projects_scanned: 0, projects_protected: 0, projects_unresolved: 0, eligible_projects: 0,
  }
  const ui = await mount(t, 'components/AssetLegacyMigration',
    req => req.method === 'get' ? policyReply(req) : ok(trial),
    100, { policy: disabled, dirty: false, disabled: false })
  await ui.click('asset.migration.preview')
  await ui.click('asset.migration.register')
  ui.user.value.role = 10
  await flush()
  assert.equal(ui.button('asset.migration.confirm').props.disabled, true)
  await ui.state.register()
  assert.equal(ui.writes().length, 1)
  ui.user.value.role = 100
  await flush()
  await ui.click('asset.migration.confirm')
  assert.deepEqual(ui.writes(), [
    { method: 'post', path: prefix + '/preview', data: { after_asset: 0, after_project: 0 } },
    { method: 'post', path: prefix + '/confirm', data: { after_asset: 0, after_project: 0, revision: trial.revision, confirm: true } },
  ])
})
