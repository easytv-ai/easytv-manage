import type { Ref } from 'vue'

/** 使用当前页面的查询参数，刷新和从仪表盘进入时都能定位到同一个标签。 */
export function useConsoleTabs<const T extends string>(values: readonly T[], key = 'tab') {
  const route = useRoute()
  const router = useRouter()
  const tab = computed(() => values.find(value => value === route.query[key]) ?? values[0]!)

  function selectTab(value: string | number) {
    if (value === tab.value || !values.some(item => item === value))
      return
    void router.replace({ query: { ...route.query, [key]: value } })
  }

  return { tab, selectTab }
}

/** 标签切换时先收起旧表，慢请求不能把旧标签的行或操作带回当前列表。 */
export function useTabListFetch(tab: Ref<string>, load: (current: () => boolean) => Promise<void>) {
  const { loading, listReady, beginListLoad, markListReady } = useListReadyState()
  let request = 0
  watch(tab, () => {
    request++
    listReady.value = false
    loading.value = true
  }, { flush: 'sync' })

  const run = useClientListFetch(async () => {
    const id = ++request
    beginListLoad()
    try {
      await load(() => id === request)
    }
    finally {
      if (id === request)
        loading.value = false
    }
  })
  // 每次显式刷新使用独立的请求标识，快速切回同一标签也要加载新数据。
  function fetchList() {
    return run(String(request + 1))
  }
  return { loading, listReady, markListReady, fetchList }
}
