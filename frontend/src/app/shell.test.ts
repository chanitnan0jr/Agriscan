import { describe, expect, it } from 'vitest'
import { appCopy } from '../shared/i18n/locale'
import { activeNavItem, navItems, SHELL_VARIANT, visibleNavItems } from './shell'

describe('shell catalog', () => {
  it('defaults the whole app to the workspace shell', () => {
    expect(SHELL_VARIANT).toBe('workspace')
  })

  it('keeps ids and paths unique and every label/section translated', () => {
    expect(new Set(navItems.map(({ id }) => id)).size).toBe(navItems.length)
    expect(new Set(navItems.map(({ path }) => path)).size).toBe(navItems.length)
    for (const { label, section } of navItems) {
      expect(appCopy.en[label]).not.toBe('')
      expect(appCopy.th[label]).not.toBe(appCopy.en[label])
      if (section) expect(appCopy.th[section]).not.toBe(appCopy.en[section])
    }
  })

  it('shows public items to Guest and gates the rest by any granted action', () => {
    expect(visibleNavItems(() => false).map(({ id }) => id)).toEqual(['home', 'dashboard', 'guide'])
    expect(visibleNavItems((action) => action === 'sample:import_results').map(({ id }) => id)).toEqual(['home', 'dashboard', 'import', 'guide'])
    expect(visibleNavItems((action) => action === 'sample:import_create').map(({ id }) => id)).toEqual(['home', 'dashboard', 'import', 'guide'])
    expect(visibleNavItems(() => true).map(({ id }) => id)).toEqual(['home', 'dashboard', 'samples', 'import', 'export', 'users', 'audit', 'guide'])
  })

  it('keeps the account page out of the menu but in the breadcrumb, and lists users for user:manage only', () => {
    expect(visibleNavItems((action) => action === 'user:manage').map(({ id }) => id)).toEqual(['home', 'dashboard', 'users', 'guide'])
    expect(activeNavItem('/account')).toMatchObject({ id: 'account', label: 'account', section: null })
    expect(activeNavItem('/users')).toMatchObject({ id: 'users', section: 'administration' })
    expect(visibleNavItems((action) => action === 'audit:view').map(({ id }) => id)).toEqual(['home', 'dashboard', 'audit', 'guide'])
    expect(activeNavItem('/audit')).toMatchObject({ id: 'audit', section: 'administration', label: 'activityLog' })
  })

  it.each([
    ['/', 'home'],
    ['/dashboard', 'dashboard'],
    ['/dashboard/regional', 'dashboard'],
    ['/samples', 'samples'],
    ['/samples/detail', 'samples'],
    ['/samples/import', 'import'],
    ['/samples/export', 'export'],
    ['/samples/exported', 'samples'],
    ['/samplesx', null],
    ['/guide', 'guide'],
    ['/guide/api', 'guide'],
    ['/missing', null],
  ])('resolves %s to the longest matching item', (pathname, id) => {
    expect(activeNavItem(pathname)?.id ?? null).toBe(id)
  })
})
