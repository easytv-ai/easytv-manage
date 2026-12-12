import http from '~/api/http'

/**
 * 后台运营素材上传：POST /admin/upload。
 * 只存文件、不建资产行——不进管理员的个人资产库，也不占他的存储额度。
 * 后端按当前存储落盘（本地 ./upload、阿里云 OSS，或已启用的七牛）。
 */
export async function uploadAssetFile(file: File): Promise<string> {
  const form = new FormData()
  form.append('file', file, file.name)
  const raw = await http.post('/admin/upload', form) as { success?: boolean, message?: string, data?: { url?: string } }
  const url = String(raw?.data?.url ?? '').trim()
  if (raw?.success === false || !url)
    throw new Error(String(raw?.message || '上传失败'))
  return url
}
