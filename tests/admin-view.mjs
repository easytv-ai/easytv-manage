import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'
import * as Vue from 'vue'
import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc'

// 用当前安装的 Vue 和 TypeScript 直接加载 SFC，无需生成 .nuxt 或读取环境配置。
function loadView(name, user, http, route) {
  const imports = {
    computed: Vue.computed, watch: Vue.watch, reactive: Vue.reactive, ref: Vue.ref, shallowRef: Vue.shallowRef,
    onMounted: Vue.onMounted, onBeforeUnmount: Vue.onBeforeUnmount,
    useAuth: () => ({ user }),
    useRoute: () => route,
    useRouter: () => ({ replace: ({ query }) => { route.query = query } }),
    useLocalePath: () => path => path,
    useRuntimeConfig: () => ({ public: { apiBaseUrl: 'https://api.example.test', studioUrl: 'https://studio.example.test' } }),
    useI18n: () => ({ t: key => key, te: () => true }),
    useNotifyToast: () => ({ notify() {} }),
    useHead() {}, definePageMeta() {}, useClientListFetch: fn => fn,
  }
  const modules = { vue: Vue, '~/api/http': http, '~/utils/auth-user': {} }
  function load(id) {
    if (modules[id]) return modules[id]
    assert.match(id, /^~\/[\w/-]+(\.vue)?$/)
    const sfc = id.endsWith('.vue')
    const filename = id.slice(2) + (sfc ? '' : '.ts')
    let source = readFileSync(new URL('../app/' + filename, import.meta.url), 'utf8')
    if (sfc) {
      const { descriptor, errors } = parse(source, { filename })
      assert.deepEqual(errors, [])
      const script = compileScript(descriptor, { id })
      const template = compileTemplate({
        id, filename, source: descriptor.template.content,
        compilerOptions: { bindingMetadata: script.bindings, isTS: true, expressionPlugins: ['typescript'] },
      })
      assert.deepEqual(template.errors, [])
      source = script.content + '\n' + template.code
    }
    const { outputText } = ts.transpileModule(source.replaceAll('import.meta.client', 'false'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    })
    const exports = {}
    new Function('require', 'exports', ...Object.keys(imports), outputText)(load, exports, ...Object.values(imports))
    if (sfc) exports.default.render = exports.render
    return modules[id] = exports
  }
  Object.assign(imports, load('~/composables/useAdminAccess'), load('~/composables/useListReadyState'), load('~/composables/useRowSelection'))
  if (name === 'pages/model-price/index')
    Object.assign(imports, load('~/composables/useGatewayModels'))
  const view = load('~/' + name + '.vue').default
  if (name === 'pages/model-price/index')
    view.components = { ...view.components, TokenRates: load('~/components/TokenRates.vue').default }
  return { view, modal: load('~/components/ManageConfirmModal.vue').default }
}

// 内存节点仅实现这些页面需要的操作。
function node(tag, text = '') {
  return { tag, text, props: {}, children: [] }
}

function remove(child) {
  if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
  child.parent = null
}

const renderer = Vue.createRenderer({
  querySelector: () => node('teleport'),
  createElement: tag => node(tag), createText: text => node('#text', text), createComment: () => node('#comment'),
  parentNode: child => child.parent, nextSibling: child => child.parent.children[child.parent.children.indexOf(child) + 1],
  patchProp(el, key, _prev, value) {
    el.props[key] = value
  },
  setText(el, text) { el.text = text },
  setElementText(el, text) { el.text = text; el.children = [] },
  remove,
  insert(child, parent, anchor) {
    remove(child)
    child.parent = parent
    parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, child)
  },
})

const tree = el => [el, ...el.children.flatMap(tree)]
const content = el => tree(el).map(n => n.text).join('').trim()
export const flush = () => setImmediate()

export async function mount(t, name, respond, role = 10, props = {}, query = {}) {
  const requests = []
  const user = Vue.ref({ role })
  const http = Object.fromEntries(['get', 'put', 'post'].map(method => [method, async (path, data) => {
    const req = JSON.parse(JSON.stringify({ method, path, data }))
    requests.push(req)
    return respond(req)
  }]))
  const route = Vue.reactive({ query })
  const { view, modal } = loadView(name, user, http, route)
  const root = node('root')
  let state
  const app = renderer.createApp({
    ...view,
    setup(props, ctx) {
      const bindings = view.setup(props, ctx)
      state = Vue.proxyRefs(bindings)
      return bindings
    },
  }, props)
  app.component('ManageConfirmModal', modal)
  for (const tag of ['ManagePageHeader', 'ManageFilterBar', 'ManageFilterField', 'ManageSelect', 'ConsoleTablePagination',
    'ManageEditorModal', 'ManageMediaField', 'ManageSelectionBar', 'USkeleton', 'UInputNumber', 'USelectMenu', 'SettingsSectionCard',
    'UCard', 'UTooltip', 'UTextarea', 'UFileUpload', 'UButton', 'UTabs', 'UModal', 'USlideover', 'UIcon', 'UInput', 'USwitch', 'UFormField', 'UCheckbox', 'UAlert', 'UBadge', 'UEmpty']) {
    app.component(tag, {
      inheritAttrs: false,
      setup: (_, { attrs, slots }) => () => Vue.h(tag, { ...attrs },
        tag === 'UModal' && !attrs.open ? [] : Object.values(slots).flatMap(fn => fn())),
    })
  }
  app.mount(root)
  t.after(() => app.unmount())
  await flush()
  const nodes = tag => tree(root).filter(el => el.tag === tag)
  const button = key => nodes('UButton').findLast(el => content(el) === key)
  async function click(key) {
    const target = button(key)
    assert.ok(target && !target.props.disabled && !target.props.loading, '不可点击 ' + key)
    target.props.onClick()
    await flush()
  }
  return {
    user, route, nodes, button, click, requests, writes: () => requests.filter(r => r.method !== 'get'),
    text: () => content(root), state,
  }
}
