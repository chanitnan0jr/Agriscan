import type { AppMessages } from '../shared/i18n/locale'

/**
 * Both shells stay supported. Flip this one constant (or pass `variant` to AppLayout) to switch the whole app:
 * - `workspace`: flat header with breadcrumb + left icon rail + workspace palette (`.ws-shell`)
 * - `editorial`: rounded marketing header with top-level links, no rail, original brand palette
 */
export type ShellVariant = 'workspace' | 'editorial'
export const SHELL_VARIANT: ShellVariant = 'workspace'

type MessageKey = keyof AppMessages

export type NavItem = {
  readonly id: 'home' | 'dashboard' | 'samples' | 'import' | 'export' | 'users' | 'audit' | 'guide' | 'account'
  readonly path: string
  readonly label: MessageKey
  /** Breadcrumb group shown between "Workspace" and the page; null for top-level pages. */
  readonly section: MessageKey | null
  /** Visible when the session has any of these actions; empty = everyone (Guest included). */
  readonly actions: readonly string[]
  /** SVG path data for the 24×24 rail icon. */
  readonly icon: string
  /** Reachable and shown in the breadcrumb, but not listed in the header menu or rail (the account page opens from the avatar). */
  readonly unlisted?: true
}

/** Single source of truth for navigation: header links, mobile menu, rail and breadcrumb all read this. */
export const navItems: readonly NavItem[] = [
  { id: 'home', path: '/', label: 'home', section: null, actions: [], icon: 'm3 10 9-7 9 7v10H3zM9 20v-7h6v7' },
  { id: 'dashboard', path: '/dashboard', label: 'dashboard', section: 'surveillance', actions: [], icon: 'M4 20V10m6 10V4m6 16v-7m4 7H2' },
  { id: 'samples', path: '/samples', label: 'samples', section: 'laboratory', actions: ['sample:view_list_detail'], icon: 'M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8' },
  { id: 'import', path: '/samples/import', label: 'importData', section: 'laboratory', actions: ['sample:import_create', 'sample:import_results'], icon: 'M12 15V3m-4 4 4-4 4 4M5 14v6h14v-6' },
  { id: 'export', path: '/samples/export', label: 'exportData', section: 'laboratory', actions: ['sample:export_records'], icon: 'M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4' },
  { id: 'users', path: '/users', label: 'users', section: 'administration', actions: ['user:manage'], icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' },
  { id: 'audit', path: '/audit', label: 'activityLog', section: 'administration', actions: ['audit:view'], icon: 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l4 2' },
  { id: 'guide', path: '/guide', label: 'guide', section: null, actions: [], icon: 'M12 7v14m0-14C10 5 7 4 3 4v14c4 0 7 1 9 3 2-2 5-3 9-3V4c-4 0-7 1-9 3' },
  { id: 'account', path: '/account', label: 'account', section: null, actions: [], icon: 'M20 21a8 8 0 0 0-16 0M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', unlisted: true },
]

export function visibleNavItems(can: (action: string) => boolean): NavItem[] {
  return navItems.filter(({ actions, unlisted }) => !unlisted && (actions.length === 0 || actions.some(can)))
}

/** Longest path prefix wins, so /samples/import is "import" and /samples/detail is "samples". */
export function activeNavItem(pathname: string): NavItem | null {
  let best: NavItem | null = null
  for (const item of navItems) {
    const matches = item.path === '/' ? pathname === '/' : pathname === item.path || pathname.startsWith(`${item.path}/`)
    if (matches && (!best || item.path.length > best.path.length)) best = item
  }
  return best
}
