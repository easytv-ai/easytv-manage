import http from '~/api/http'

export interface VideoConfig {
  multipart_enabled: boolean
  ims_enabled: boolean
  ims_region: string
  has_keys: boolean
  stored_keys: boolean
  can_store_keys: boolean
  oss_ready: boolean
  ffmpeg: boolean
  ffprobe: boolean
  worker_enabled: boolean
  isolated: boolean
}

export interface VideoConfigPatch {
  multipart_enabled?: boolean
  ims_enabled?: boolean
  ims_region?: string
  access_key_id?: string
  access_key_secret?: string
  use_env_keys?: boolean
}

export type AdminMediaAction = {
  action: string
  label?: string
  engine?: string
  ability?: string
  available?: boolean
  reason?: string
  models?: string[]
  priced_models?: string[]
  gap?: string
  free?: boolean
}

export const media = {
  videoConfig() {
    return http.get('/admin/media/video-config')
  },

  updateVideoConfig(patch: VideoConfigPatch) {
    return http.put('/admin/media/video-config', patch)
  },

  /** GET /admin/media/actions：画布工具盘点（API.md 23.2） */
  actions() {
    return http.get('/admin/media/actions')
  },
}

export default media
