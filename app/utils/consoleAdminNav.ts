export interface ConsoleNavLink {
  to: string
  labelKey: string
  superAdminOnly?: boolean
  disabled?: boolean
}

export interface ConsoleNavGroup {
  titleKey: string
  icon: string
  direct?: boolean
  links: ConsoleNavLink[]
}

/** 管理后台侧栏分组导航，后续新页面按分类追加 links 即可 */
export const CONSOLE_ADMIN_NAV_GROUPS: ConsoleNavGroup[] = [
  {
    titleKey: 'console.nav.groupOverview',
    icon: 'i-lucide-layout-dashboard',
    direct: true,
    links: [
      { to: '/dashboard', labelKey: 'console.nav.dashboard' },
    ],
  },
  {
    titleKey: 'console.nav.groupUser',
    icon: 'i-lucide-users',
    links: [
      { to: '/user', labelKey: 'console.nav.userList' },
      { to: '/team', labelKey: 'console.nav.team' },
      { to: '/partner', labelKey: 'console.nav.partner' },
    ],
  },
  {
    titleKey: 'console.nav.groupContent',
    icon: 'i-lucide-shield-check',
    links: [
      { to: '/community-audit', labelKey: 'console.nav.communityAudit' },
      { to: '/ugc', labelKey: 'console.nav.ugc' },
      { to: '/work', labelKey: 'console.nav.work' },
      { to: '/showcase', labelKey: 'console.nav.showcase' },
      { to: '/category', labelKey: 'console.nav.category' },
    ],
  },
  {
    titleKey: 'console.nav.groupStudio',
    icon: 'i-lucide-clapperboard',
    links: [
      { to: '/creation-metrics', labelKey: 'console.nav.creationMetrics' },
      { to: '/project', labelKey: 'console.nav.project' },
      { to: '/canvas', labelKey: 'console.nav.canvas' },
      { to: '/asset', labelKey: 'console.nav.asset' },
      { to: '/task', labelKey: 'console.nav.task' },
      { to: '/subject', labelKey: 'console.nav.subject' },
    ],
  },
  {
    titleKey: 'console.nav.groupLibrary',
    icon: 'i-lucide-library',
    links: [
      { to: '/skill', labelKey: 'console.nav.skill' },
      { to: '/prompt', labelKey: 'console.nav.prompt' },
      { to: '/style', labelKey: 'console.nav.style' },
      { to: '/model-price', labelKey: 'console.nav.modelPrice' },
    ],
  },
  {
    titleKey: 'console.nav.groupOps',
    icon: 'i-lucide-megaphone',
    links: [
      { to: '/banner', labelKey: 'console.nav.banner' },
      { to: '/login-showcase', labelKey: 'console.nav.loginShowcase' },
      { to: '/notice', labelKey: 'console.nav.notice' },
      { to: '/notification', labelKey: 'console.nav.notification' },
      { to: '/campaign', labelKey: 'console.nav.campaign', superAdminOnly: true },
      { to: '/bonus-code', labelKey: 'console.nav.bonusCode', superAdminOnly: true },
    ],
  },
  {
    titleKey: 'console.nav.groupBilling',
    icon: 'i-lucide-wallet',
    links: [
      { to: '/order', labelKey: 'console.nav.order' },
      { to: '/recharge', labelKey: 'console.nav.recharge' },
      { to: '/withdraw', labelKey: 'console.nav.withdraw' },
      { to: '/bill', labelKey: 'console.nav.bill' },
      { to: '/wallet', labelKey: 'console.nav.wallet' },
      { to: '/plan', labelKey: 'console.nav.plan' },
    ],
  },
  {
    titleKey: 'console.nav.groupSystem',
    icon: 'i-lucide-settings',
    links: [
      { to: '/audit', labelKey: 'console.nav.audit' },
      { to: '/system', labelKey: 'console.nav.system', superAdminOnly: true },
    ],
  },
]

export function filterConsoleNavGroups(
  groups: ConsoleNavGroup[],
  isSuperAdmin: boolean,
): ConsoleNavGroup[] {
  return groups
    .map(group => ({
      ...group,
      links: group.links.filter(link => !link.superAdminOnly || isSuperAdmin),
    }))
    .filter(group => group.links.length > 0)
}
