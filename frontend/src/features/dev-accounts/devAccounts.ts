export const DEV_PASSWORD = 'AgriScan-dev-only-2026!'

const labSamples = { en: 'Lab samples', th: 'ตัวอย่างทั้งห้องปฏิบัติการ' }

export const devAccounts = [
  {
    id: 'admin',
    email: 'dev-admin@agriscan.invalid',
    role: 'administrator',
    note: labSamples,
  },
  {
    id: 'head-researcher',
    email: 'dev-head-researcher@agriscan.invalid',
    role: 'head_researcher',
    note: labSamples,
  },
  {
    id: 'researcher-a',
    email: 'dev-researcher-a@agriscan.invalid',
    role: 'researcher',
    variant: 'A',
    note: labSamples,
  },
  {
    id: 'researcher-b',
    email: 'dev-researcher-b@agriscan.invalid',
    role: 'researcher',
    variant: 'B',
    note: labSamples,
  },
  {
    id: 'research-assistant',
    email: 'dev-research-assistant@agriscan.invalid',
    role: 'research_assistant',
    note: { en: 'Edit own samples', th: 'แก้ไขตัวอย่างของตน' },
  },
  {
    id: 'user',
    email: 'dev-user@agriscan.invalid',
    role: 'user',
    note: { en: 'Public dashboard', th: 'แดชบอร์ดสาธารณะ' },
  },
] as const
