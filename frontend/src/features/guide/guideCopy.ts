import type { Locale } from '../../shared/i18n/locale'

const en = {
  title: 'Guide', subtitle: 'How to use AgriScan Pro, step by step.',
  contents: 'On this page', apiReference: 'API reference',
}

export const guideCopy = {
  en,
  th: { title: 'คู่มือ', subtitle: 'วิธีใช้งาน AgriScan Pro ทีละขั้น', contents: 'หัวข้อในหน้านี้', apiReference: 'เอกสาร API' },
} satisfies Record<Locale, Record<keyof typeof en, string>>
