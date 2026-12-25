import assert from 'node:assert/strict'
import test from 'node:test'
import { flush, mount } from './admin-view.mjs'

const list = (...items) => ({ success: true, data: { items, total: items.length } })
async function select(ui, value) {
  const tabs = ui.nodes('UTabs')[0].props
  assert.ok(tabs.items.some(item => item.value === value))
  tabs['onUpdate:modelValue'](value)
  await flush()
  assert.equal(ui.nodes('UTabs')[0].props['model-value'], value)
}

test('社区审核切换时隔离请求、翻页和筛选，重置不离开当前标签', async (t) => {
  let finish
  const ui = await mount(t, 'pages/community-audit/index', ({ path }) => {
    if (path === '/admin/work')
      return new Promise(resolve => { finish = resolve })
    if (path === '/admin/comment')
      return list({ id: 12, content: '评论内容', status: 1, work_id: 3 })
    return list({ id: 20, target_type: 'comment', status: 0, work_id: 3 })
  })
  await select(ui, 'comment')
  assert.equal(ui.route.query.type, 'comment')
  assert.equal(ui.requests.at(-1).path, '/admin/comment')
  assert.equal(ui.requests.at(-1).data.status, undefined)
  finish(list({ id: 2, title: '迟到的作品', status: 3 }))
  await flush()
  assert.equal(ui.state.rows[0].type, 'comment')
  assert.ok(ui.button('common.hide'))
  assert.equal(ui.button('common.pass'), undefined)
  ui.state.draft.keyword = 'abc'
  ui.state.page = 2
  await flush()
  const count = ui.requests.length
  await select(ui, 'report')
  assert.equal(ui.requests.length, count + 1)
  assert.deepEqual(ui.requests.at(-1), { method: 'get', path: '/admin/work-report', data: { page: 1, page_size: 10, status: 0 } })
  ui.state.draft.target = 'comment'
  ui.state.search()
  await flush()
  assert.equal(ui.requests.at(-1).data.target_type, 'comment')
  ui.state.reset()
  await flush()
  assert.equal(ui.requests.at(-1).path, '/admin/work-report')
  assert.equal(ui.requests.at(-1).data.target_type, undefined)
  assert.deepEqual(ui.writes(), [])
})

test('仪表盘链接直接定位待处理举报', async (t) => {
  const ui = await mount(t, 'pages/community-audit/index', () => list(), 10, {}, { type: 'report', status: '0' })
  assert.equal(ui.requests[0].path, '/admin/work-report')
  assert.equal(ui.requests[0].data.status, 0)
  await select(ui, 'work')
  assert.equal(ui.requests.at(-1).data.review_status, 0)
})

test('分类切换后新建表单使用当前范围', async (t) => {
  const ui = await mount(t, 'pages/category/index', () => list())
  await select(ui, 'skill')
  assert.equal(ui.requests.at(-1).data.scope, 'skill')
  ui.state.openCreate()
  assert.equal(ui.state.form.scope, 'skill')
  assert.deepEqual(ui.writes(), [])
})

test('风格待审只显示用户投稿，切换回官方清除审核条件', async (t) => {
  const ui = await mount(t, 'pages/style/index', () => list())
  await select(ui, 'pending')
  assert.equal(ui.requests.at(-1).data.status, 3)
  assert.equal(ui.requests.at(-1).data.source, 'user')
  assert.equal(ui.button('style.create'), undefined)
  await select(ui, 'official')
  assert.equal(ui.requests.at(-1).data.source, 'official')
  assert.equal(ui.requests.at(-1).data.status, undefined)
  assert.ok(ui.button('style.create'))
})

test('费用对账保留用户及类型条件，不带任务状态', async (t) => {
  const ui = await mount(t, 'pages/task/index', () => list(), 10, {}, { status: 'failed', userId: '42', type: 'video' })
  await select(ui, 'review')
  assert.deepEqual(ui.requests.at(-1).data, { page: 1, page_size: 10, delivery_review: 1, user_id: 42, type: 'video' })
  await select(ui, 'all')
  assert.equal(ui.requests.at(-1).data.status, 'failed')
  assert.equal(ui.requests.at(-1).data.delivery_review, undefined)
})

test('通知记录和类型设置分开，切换不保存或发送通知', async (t) => {
  const ui = await mount(t, 'pages/notification/index', ({ path }) => path.endsWith('/types') ? { success: true, data: { types: [] } } : list())
  assert.ok(ui.button('notification.send'))
  await select(ui, 'settings')
  assert.equal(ui.button('notification.send'), undefined)
  assert.equal(ui.nodes('ManageFilterBar').length, 0)
  assert.equal(ui.nodes('USwitch').length, 5)
  assert.ok(ui.nodes('USwitch').every(node => node.props.disabled))
  await select(ui, 'history')
  assert.equal(ui.nodes('USwitch').length, 0)
  assert.deepEqual(ui.writes(), [])
})
