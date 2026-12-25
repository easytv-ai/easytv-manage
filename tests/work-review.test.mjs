import test from 'node:test'
import assert from 'node:assert/strict'
import { mount } from './admin-view.mjs'

for (const [label, result] of [['common.pass', 1], ['common.reject', 2]]) {
  test('后台审核可预览未发布成片并提交对应版本 ' + label, async (t) => {
    const work = { id: 42, title: '云', video_url: '/upload/p.mp4', status: 3, review_status: 0, review_token: 'current' }
    const ui = await mount(t, 'pages/community-audit/index', ({ method, data }) => {
      if (method === 'put') {
        work.review_status = data.status
        return { success: true }
      }
      const items = work.review_status === data.review_status ? [work] : []
      return { success: true, data: { items, total: items.length } }
    })
    assert.equal(ui.requests[0].path, '/admin/work')
    assert.equal(ui.requests[0].data.review_status, 0)
    assert.equal(ui.nodes('a').length, 0)
    await ui.click(label)
    assert.equal(ui.nodes('video')[0].props.src, 'https://api.example.test/upload/p.mp4')
    assert.equal(ui.writes().length, 0)
    ui.state.confirmRemark = 'note'
    await ui.click('common.confirm')
    assert.deepEqual(ui.writes(), [{ method: 'put', path: '/admin/work/42/review', data: { status: result, review_token: 'current', remark: 'note' } }])
    assert.equal(ui.state.total, 0)
  })
}

test('待审作品不提供直接上架入口', async (t) => {
  const ui = await mount(t, 'pages/work/index', ({ path }) => {
    const items = path === '/admin/work' ? [{ id: 41, title: '雨', status: 3 }] : []
    return { success: true, data: { items, total: items.length } }
  })
  assert.ok(ui.text().includes('common.pendingReview'))
  assert.equal(ui.button('common.putOn'), undefined)
  assert.equal(ui.button('communityAudit.submitReview'), undefined)
})
