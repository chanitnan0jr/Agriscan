export const DEV_PASSWORD = 'AgriScan-dev-only-2026!'

export const devAccounts = [
  {
    id: 'admin',
    email: 'dev-admin@agriscan.invalid',
    label: { en: 'Administrator', th: 'ผู้ดูแลระบบ' },
    note: { en: 'Sees all 30 samples', th: 'เห็นตัวอย่างทั้งหมด 30 รายการ' },
  },
  {
    id: 'researcher-a',
    email: 'dev-researcher-a@agriscan.invalid',
    label: { en: 'Researcher A', th: 'นักวิจัย A' },
    note: { en: 'Sees 26 samples', th: 'เห็น 26 ตัวอย่าง' },
  },
  {
    id: 'researcher-b',
    email: 'dev-researcher-b@agriscan.invalid',
    label: { en: 'Researcher B', th: 'นักวิจัย B' },
    note: { en: 'Sees 4 samples', th: 'เห็น 4 ตัวอย่าง' },
  },
] as const
