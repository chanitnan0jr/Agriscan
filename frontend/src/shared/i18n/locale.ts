import { createContext, useContext } from 'react'
import type { RequestFailure } from '../api/client'

export type Locale = 'en' | 'th'

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'th'
}

type LocaleContextValue = {
  readonly locale: Locale
  readonly setLocale: (next: Locale) => void
}

export const LocaleContext = createContext<LocaleContextValue | null>(null)

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext)
  if (!value) {
    throw new Error('useLocale must be used within LocaleProvider')
  }
  return value
}

const en = {
  university: 'Thammasat University',
  skip: 'Skip to content',
  language: 'Page language',
  mainNav: 'Main navigation',
  menu: 'Toggle menu',
  theme: 'Toggle color theme',
  signIn: 'Sign in',
  samples: 'Samples',
  dashboard: 'Dashboard', importData: 'Import', exportData: 'Export', surveillance: 'Surveillance',
  workspace: 'Workspace', laboratory: 'Laboratory', administrator: 'Administrator', researcher: 'Researcher', guest: 'Guest',
  headResearcher: 'Head researcher', researchAssistant: 'Research assistant', generalUser: 'General user',
  collapseSidebar: 'Collapse rail', expandSidebar: 'Expand rail', publicHome: 'Public Home',
  addSample: 'Add sample', editSample: 'Edit sample',
  dismiss: 'Dismiss', sessionExpired: 'Your session has expired. Sign in again to continue.', permissionDenied: 'You do not have permission to do this.',
  tooManyRequests: 'Too many requests. Wait a minute and try again.', requestFailed: 'Something went wrong. Try again.',
  account: 'Account', users: 'Users', administration: 'Administration',
  accountSignIn: 'Sign in to manage your account', forgotPassword: 'Forgot your password?',
  usersSignIn: 'Sign in to manage users', usersDenied: 'Only administrators can manage users.',
  activityLog: 'Activity log', guide: 'Guide', apiReference: 'API reference', auditSignIn: 'Sign in to view the activity log', auditDenied: 'Only administrators can view the activity log.',
  retry: 'Try again', requestId: 'Request ID',
  serverUnreachable: 'The server cannot be reached for the moment.',
  signInRequired: 'Sign in to view samples',
  accessDenied: 'You do not have permission to view samples.',
  exportDenied: 'You do not have permission to export samples.',
  importDenied: 'You do not have permission to import samples.',
  addSignIn: 'Sign in to add samples',
  addDenied: 'You do not have permission to add samples.',
  editSignIn: 'Sign in to edit samples',
  editDenied: 'You do not have permission to edit samples.',
  notFound: 'Page not found',
  pageError: 'This page could not be opened',
  pageRetry: 'Try again',
  loading: 'Loading…',
  home: 'Home',
  overview: 'Overview',
  news: 'News & resources',
  projects: 'Research projects',
  partners: 'Partners & networks',
  about: 'About Us',
  platform: 'Platform',
  research: 'Research',
  footerTagline: 'A research platform for safer food systems, stronger evidence, and earlier action.',
} as const

export type AppMessages = { readonly [K in keyof typeof en]: string }

export const appCopy = {
  en,
  th: {
    university: 'มหาวิทยาลัยธรรมศาสตร์',
    skip: 'ข้ามไปยังเนื้อหา',
    language: 'ภาษาของหน้าเว็บ',
    mainNav: 'เมนูหลัก',
    menu: 'เปิดหรือปิดเมนู',
    theme: 'สลับธีมสี',
    signIn: 'เข้าสู่ระบบ',
    samples: 'ตัวอย่าง',
    dashboard: 'แดชบอร์ด', importData: 'นำเข้าข้อมูล', exportData: 'ส่งออกข้อมูล', surveillance: 'การเฝ้าระวัง',
    workspace: 'พื้นที่ทำงาน', laboratory: 'ห้องปฏิบัติการ', administrator: 'ผู้ดูแลระบบ', researcher: 'นักวิจัย', guest: 'ผู้เยี่ยมชม',
    headResearcher: 'หัวหน้านักวิจัย', researchAssistant: 'ผู้ช่วยวิจัย', generalUser: 'ผู้ใช้ทั่วไป',
    collapseSidebar: 'ย่อแถบเมนู', expandSidebar: 'ขยายแถบเมนู', publicHome: 'หน้าแรกสาธารณะ',
    addSample: 'เพิ่มตัวอย่าง', editSample: 'แก้ไขตัวอย่าง',
    dismiss: 'ปิดข้อความ', sessionExpired: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้งเพื่อดำเนินการต่อ', permissionDenied: 'คุณไม่มีสิทธิ์ดำเนินการนี้',
    tooManyRequests: 'ส่งคำขอมากเกินไป กรุณารอสักครู่แล้วลองใหม่', requestFailed: 'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง',
    account: 'บัญชี', users: 'ผู้ใช้', administration: 'การดูแลระบบ',
    accountSignIn: 'เข้าสู่ระบบเพื่อจัดการบัญชีของคุณ', forgotPassword: 'ลืมรหัสผ่าน?',
    usersSignIn: 'เข้าสู่ระบบเพื่อจัดการผู้ใช้', usersDenied: 'เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการผู้ใช้ได้',
    activityLog: 'ประวัติการใช้งาน', guide: 'คู่มือ', apiReference: 'เอกสาร API', auditSignIn: 'เข้าสู่ระบบเพื่อดูประวัติการใช้งาน', auditDenied: 'เฉพาะผู้ดูแลระบบเท่านั้นที่ดูประวัติการใช้งานได้',
    retry: 'ลองอีกครั้ง', requestId: 'รหัสคำขอ',
    serverUnreachable: 'ขณะนี้ยังเชื่อมต่อเซิร์ฟเวอร์ไม่ได้',
    signInRequired: 'เข้าสู่ระบบเพื่อดูตัวอย่าง',
    accessDenied: 'คุณไม่มีสิทธิ์ดูตัวอย่าง',
    exportDenied: 'คุณไม่มีสิทธิ์ส่งออกตัวอย่าง',
    importDenied: 'คุณไม่มีสิทธิ์นำเข้าตัวอย่าง',
    addSignIn: 'เข้าสู่ระบบเพื่อเพิ่มตัวอย่าง',
    addDenied: 'คุณไม่มีสิทธิ์เพิ่มตัวอย่าง',
    editSignIn: 'เข้าสู่ระบบเพื่อแก้ไขตัวอย่าง',
    editDenied: 'คุณไม่มีสิทธิ์แก้ไขตัวอย่าง',
    notFound: 'ไม่พบหน้า',
    pageError: 'ไม่สามารถเปิดหน้านี้ได้',
    pageRetry: 'ลองใหม่',
    loading: 'กำลังโหลด…',
    home: 'หน้าแรก',
    overview: 'ภาพรวม',
    news: 'ข่าวสารและบทความ',
    projects: 'โครงการวิจัย',
    partners: 'พันธมิตรและเครือข่าย',
    about: 'เกี่ยวกับเรา',
    platform: 'แพลตฟอร์ม',
    research: 'งานวิจัย',
    footerTagline: 'แพลตฟอร์มวิจัยเพื่อระบบอาหารที่ปลอดภัยและยั่งยืน',
  },
} as const satisfies Record<Locale, AppMessages>

const roleKeys = new Map<string, keyof AppMessages>([
  ['administrator', 'administrator'], ['head_researcher', 'headResearcher'], ['researcher', 'researcher'],
  ['research_assistant', 'researchAssistant'], ['user', 'generalUser'], ['guest', 'guest'],
])

/** The role in the reader's language; a role this build does not know is shown as sent. */
export function roleLabel(role: string, locale: Locale): string {
  const key = roleKeys.get(role)
  return key ? appCopy[locale][key] : role
}

const failureKeys = {
  invalid: 'requestFailed', expired: 'sessionExpired', denied: 'permissionDenied', missing: 'requestFailed', rate: 'tooManyRequests', failed: 'requestFailed',
} as const satisfies Record<RequestFailure['kind'], keyof AppMessages>

/** The general message for a failed request, for pages with nothing more specific to say. */
export function failureText(kind: RequestFailure['kind'], locale: Locale): string {
  return appCopy[locale][failureKeys[kind]]
}

/** Replaces `{key}` placeholders with values, leaving unknown placeholders intact. */
export function fillTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match)
}
