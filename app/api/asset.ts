import http from '~/api/http'

/**
 * 与创作台同一条上传：POST /user/asset/upload。
 * 后端按当前存储落盘（本地 ./upload、阿里云 OSS，或已启用的七牛），不走七牛直传凭证。
 */
export async function uploadAssetFile(file: File): Promise<string> {
  const form = new FormData()
  form.append('file', file, file.name)
  const raw = await http.post('/user/asset/upload', form) as { success?: boolean, message?: string, data?: { url?: string } }
  const url = String(raw?.data?.url ?? '').trim()
  if (raw?.success === false || !url)
    throw new Error(String(raw?.message || '上传失败'))
  return url
}
