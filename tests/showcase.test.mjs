import test from 'node:test'
import assert from 'node:assert/strict'
import { flush, mount } from './admin-view.mjs'

test('自动候选可停推和恢复，不改变发布状态，人工精选独立操作', async (t) => {
  const work = { id: 7, title: '云', status: 1, featured: 0, recommend_blocked: false }
  const ui = await mount(t, 'pages/showcase/index', ({ path, data }) => {
    if (path === '/admin/work/7')
      Object.assign(work, data)
    const items = path === '/admin/work' && data.featured === work.featured && Number(work.recommend_blocked) === data.recommend_blocked
      ? [{ ...work, recommendation: { score: 41.2, impressions: 20, new: true, blocked: work.recommend_blocked } }]
      : []
    return { success: true, data: { items, total: items.length } }
  })
  ui.state.switchMode('auto')
  await flush()
  assert.ok(ui.text().includes('41.20'))
  assert.ok(ui.button('showcase.stop'))
  await ui.state.changeRecommendation(ui.state.rows[0], 'stop')
  ui.state.switchMode('blocked')
  await flush()
  assert.ok(ui.button('showcase.resume'))
  await ui.state.changeRecommendation(ui.state.rows[0], 'resume')
  ui.state.switchMode('auto')
  await flush()
  await ui.state.changeRecommendation(ui.state.rows[0], 'promote')
  assert.deepEqual(ui.writes().map(r => r.data), [{ recommend_blocked: true }, { recommend_blocked: false }, { featured: 1 }])
  assert.equal(work.status, 1)
})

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
  assert.ok(ui.button('communityAudit.submitReview'))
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
