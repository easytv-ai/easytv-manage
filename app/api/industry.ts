import http from '~/api/http'

export interface Industry {
  id: number
  name: string
  title: string
  icon: string
  background: string
  input_kind: string
  placeholder: string
  text_model: string
  ratio: string
  guide: string
  skill_category: string
  skill_ids: number[]
  skill_names?: Record<number, string>
  work_category: string
  tools: string[]
  sort_order: number
  status: number
}

export const adminIndustryApi = {
  list: () => http.get('/admin/industry'),
  save({ id, skill_names: _names, ...payload }: Industry) {
    return id ? http.put(`/admin/industry/${id}`, payload) : http.post('/admin/industry', payload)
  },
}
