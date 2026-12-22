<script setup lang="ts">
import type { AdminAssetItem } from '~/types/easytv-admin'
import { adminAssetApi, formatUnix, parsePaged } from '~/api/creative'

type Binding = { owner_type: string, owner_id: number, file_id: number, requires_asset: boolean, updated_at: number }

const props = defineProps<{ asset: AdminAssetItem }>()
const open = defineModel<boolean>('open')
const { t, te } = useI18n()
const label = (key: string) => te('asset.retention.' + key) ? t('asset.retention.' + key) : key
const page = ref(1)
const pageSize = ref(10)
const data = ref<{ total: number, items: Binding[] } | null>(null)
const loading = ref(false)
let sequence = 0
async function load() {
  const request = ++sequence
  loading.value = true
  const raw = await adminAssetApi.references(props.asset.id, { page: page.value, page_size: pageSize.value })
  if (request !== sequence) return
  data.value = parsePaged<Binding>(raw)
  loading.value = false
}

onMounted(load)
watch([page, pageSize], ([, size], [, previous]) => {
  if (size !== previous && page.value !== 1) {
    page.value = 1
    return
  }
  void load()
})
</script>

<template>
  <UModal v-model:open="open" :title="label('refs') + ' · #' + asset.id" :description="asset.title" :ui="{ content: 'w-[min(96vw,52rem)] max-w-none' }">
    <template #body>
      <p class="mb-3 text-sm text-muted">{{ label('refsHint') }}</p>
      <div v-if="loading" class="py-6 text-sm text-muted">{{ t('common.loading') }}</div>
      <UEmpty v-else-if="!data" icon="i-lucide-alert-circle" :title="t('asset.audit.error')">
        <UButton variant="soft" @click="load">{{ t('common.refresh') }}</UButton>
      </UEmpty>
      <UEmpty v-else-if="!data.total" icon="i-lucide-link" :title="label('noRefs')" />
      <div v-else class="overflow-x-auto">
        <table class="w-full divide-y divide-default text-left text-sm">
          <thead class="text-muted">
            <tr>
              <th class="py-2">{{ t('asset.audit.owner') }}</th>
              <th>{{ t('asset.audit.file') }}</th>
              <th>{{ label('kind') }}</th>
              <th>{{ t('asset.activity.time') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="(row, i) in data.items" :key="i" class="whitespace-nowrap">
              <td class="py-3 pr-4">{{ label(row.owner_type) }} #{{ row.owner_id }}</td>
              <td class="pr-4">{{ row.file_id ? '#' + row.file_id : t('asset.activity.unverified') }}</td>
              <td class="pr-4">{{ row.requires_asset ? label('dependent') : label('binding') }}</td>
              <td>{{ formatUnix(row.updated_at) }}</td>
            </tr>
          </tbody>
        </table>
        <ConsoleTablePagination v-model:page="page" v-model:page-size="pageSize" :total="data.total" />
      </div>
    </template>
  </UModal>
</template>
