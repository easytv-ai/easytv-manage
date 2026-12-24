import test from 'node:test'
import assert from 'node:assert/strict'
import { flush, mount } from './admin-view.mjs'

test('作者上下架保留原精选，默认只看在架作品，加入候选按 ID 区分同名作品', async (t) => {
  const work = { id: 27, title: '雨后的风景', status: 1, featured: 1, sort_order: 11 }
  const other = { ...work, id: 29, featured: 0 }
  const ui = await mount(t, 'pages/showcase/index', ({ path, data }) => {
    const items = path === '/admin/work'
      ? [work, other].filter(w => w.featured === data.featured && (!data.status || w.status === Number(data.status)))
      : []
    return { success: true, data: { items, total: items.length } }
  })
  assert.ok(ui.text().includes('#27'))
  work.status = 2
  await ui.state.fetchList()
  assert.equal(ui.state.total, 0)
  ui.state.draft.status = '2'
  ui.state.search()
  await flush()
  assert.ok(ui.text().includes('#27'))
  assert.ok(ui.button('common.putOn'))
  ui.state.reset()
  await flush()
  assert.equal(ui.state.total, 0)
  work.status = 1
  await ui.state.fetchList()
  assert.deepEqual(ui.state.rows.map(w => [w.id, w.sortOrder]), [[27, 11]])
  assert.ok(ui.button('common.takeDown'))
  await ui.state.loadPick()
  assert.deepEqual(ui.state.pickRows.map(w => w.id), [29])
  assert.deepEqual(ui.writes(), [])
  await ui.state.pick(ui.state.pickRows[0])
  assert.deepEqual(ui.writes(), [{ method: 'put', path: '/admin/work/29', data: { featured: 1 } }])
})
