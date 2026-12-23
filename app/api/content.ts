import http from '~/api/http'

/** 内容运营：Banner / 公告，路径与后端管理接口一致 */

export type BannerPayload = {
  locale?: string
  title?: string
  subtitle?: string
  tag?: string
  cover_url?: string
  video_url?: string
  link_url?: string
  cta?: string
  sort_order?: number
  status?: 1 | 2
  starts_at?: number
  ends_at?: number
}

export type NoticePayload = {
  title?: string
  content?: string
  type?: 'system' | 'activity'
  pinned?: boolean
  status?: 1 | 2
}

export function adminDisplayApi(placement: 'home' | 'login') {
  const path = placement === 'login' ? '/admin/login-showcase' : '/admin/banner'
  return {
    list(query: Record<string, unknown>) {
      return http.get(path, query)
    },
    create(data: BannerPayload) {
      return http.post(path, data)
    },
    update(id: number, data: BannerPayload) {
      return http.put(`${path}/${id}`, data)
    },
    remove(id: number) {
      return http.delete(`${path}/${id}`)
    },
  }
}

export const adminNoticeApi = {
  list(query: Record<string, unknown>) {
    return http.get('/admin/notice', query)
  },
  create(data: NoticePayload) {
    return http.post('/admin/notice', data)
  },
  update(id: number, data: NoticePayload) {
    return http.put(`/admin/notice/${id}`, data)
  },
  remove(id: number) {
    return http.delete(`/admin/notice/${id}`)
  },
}
