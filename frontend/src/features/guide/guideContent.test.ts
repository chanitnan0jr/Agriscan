import { describe, expect, it } from 'vitest'
import { labels } from './__fixtures__/labels'
import { guideSections, type GuideBlock } from './guideContent'

const text = (blocks: readonly GuideBlock[]) => JSON.stringify(blocks)

describe('guideSections', () => {
  const en = guideSections('en', labels)
  const th = guideSections('th', labels)

  it('has the same sections, block kinds and links in both languages', () => {
    const ids = ['roles', 'dashboard', 'sample-ids', 'workflow', 'samples', 'import', 'lod', 'export', 'account', 'admin']
    expect(en.map(({ id }) => id)).toEqual(ids)
    expect(th.map(({ id }) => id)).toEqual(ids)
    const shape = (sections: typeof en) => sections.map(({ blocks }) => blocks.map((block) => (block.kind === 'link' ? `link ${block.to} ${String(block.needs)}` : block.kind)))
    expect(shape(th)).toEqual(shape(en))
    for (const [index, section] of th.entries()) expect(section.title).not.toBe(en[index]?.title)
  })

  it('says who a section is for only when it is not everyone', () => {
    expect(en.filter(({ audience }) => audience === undefined).map(({ id }) => id)).toEqual(['roles', 'dashboard'])
    expect(en.find(({ id }) => id === 'import')?.audience).toBe('For laboratory accounts.')
    expect(th.find(({ id }) => id === 'admin')?.audience).toBe('สำหรับผู้ดูแลระบบเท่านั้น')
    expect(en.find(({ id }) => id === 'account')?.audience).toBe('For anyone with an account.')
  })

  it('quotes the labels and limits it is given', () => {
    const of = (id: string) => text(en.find((section) => section.id === id)?.blocks ?? [])
    expect(of('import')).toContain('press “imports.preview”')
    expect(of('import')).toContain('The largest file is 7 MiB.')
    expect(of('samples')).toContain('press “form.addSample”')
    expect(of('export')).toContain('“samples.exportCsv”')
    expect(of('admin')).toContain('“users.addUser”')
    expect(of('account')).toContain('account.passwordRule')
    expect(of('dashboard')).toContain('Laboratory accounts see figures for the whole laboratory. dashboard.smallGroupNote')
  })

  const english = (id: string) => text(en.find((section) => section.id === id)?.blocks ?? [])

  it('lists every process step with its shared name and description', () => {
    const tables = en.find(({ id }) => id === 'workflow')?.blocks.filter((block) => block.kind === 'table') ?? []
    const rows = tables[1]?.kind === 'table' ? tables[1].rows : []
    expect(rows).toHaveLength(6)
    expect(rows[0]).toEqual(['Registered', 'Raw sample received'])
    expect(rows[5]?.[0]).toBe('Completed')
  })

  it('says an administrator can take back the latest approved step', () => {
    expect(english('workflow')).toContain('take back the latest step')
    expect(english('workflow')).not.toContain('cannot be undone')
    expect(text(th.find(({ id }) => id === 'workflow')?.blocks ?? [])).toContain('ถอยขั้นล่าสุด')
  })

  it('warns in the import steps about blank toxin cells and confirming their count', () => {
    const stepsOf = (sections: typeof en) => {
      const importSteps = sections.find(({ id }) => id === 'import')?.blocks.find((block) => block.kind === 'steps')
      return importSteps?.kind === 'steps' ? importSteps.items : []
    }
    const enSteps = stepsOf(en)
    const thSteps = stepsOf(th)
    expect(enSteps[1]).toBe('The “imports.create” template has the sample details only. To include lab results, add one column for each toxin you tested, named with its code, such as AFB1. The “imports.update” template has a column for every toxin: delete the ones you did not test. A blank cell in a toxin column is saved as <LOD ("not detected"), and a new sample with toxin columns becomes Completed.')
    expect(thSteps[1]).toBe('แม่แบบ “imports.create” มีเฉพาะรายละเอียดตัวอย่าง หากต้องการใส่ผลตรวจ ให้เพิ่มหนึ่งคอลัมน์ต่อสารพิษหนึ่งชนิดที่ตรวจ โดยตั้งชื่อคอลัมน์ด้วยรหัสของสาร เช่น AFB1 ส่วนแม่แบบ “imports.update” มีคอลัมน์ของสารพิษทุกชนิด ให้ลบคอลัมน์ของสารที่ไม่ได้ตรวจ ช่องว่างในคอลัมน์สารพิษจะบันทึกเป็น <LOD (ตรวจไม่พบ) และตัวอย่างใหม่ที่มีคอลัมน์สารพิษจะมีสถานะเสร็จแล้ว')
    expect(enSteps[3]).toContain('then press “imports.save”. If the file has blank toxin cells, you confirm their number first. With “imports.create”')
    expect(thSteps[3]).toContain('แล้วกด “imports.save” หากไฟล์มีช่องสารพิษที่ว่าง ต้องยืนยันจำนวนก่อน หากเลือก “imports.create”')
    expect(english('import')).toContain('sample_id, sub_type, province')
    expect(english('import')).toContain('region (leave blank to use the province)')
    expect(text(th.find(({ id }) => id === 'import')?.blocks ?? [])).toContain('sample_id, sub_type, province')
    expect(text(th.find(({ id }) => id === 'import')?.blocks ?? [])).toContain('region (เว้นว่างได้ ระบบใช้ภูมิภาคของจังหวัด)')
    expect(english('import')).toContain('A column whose name is misspelled or unknown is not imported, nor is a second column for the same detail or toxin, nor a column without a name (col_3 is the third column). “imports.stepReview” lists such columns under “imports.ignoredColumns”. Check that no toxin you tested is among them.')
    expect(text(th.flatMap(({ blocks }) => blocks))).toContain('คอลัมน์ที่สะกดชื่อผิดหรือระบบไม่รู้จัก คอลัมน์ที่สองของรายละเอียดหรือสารพิษเดียวกัน และคอลัมน์ที่ไม่มีชื่อ (col_3 คือคอลัมน์ที่สาม) จะไม่ถูกนำเข้า ขั้น “imports.stepReview” แสดงคอลัมน์เหล่านี้ที่ “imports.ignoredColumns” ให้ดูว่าไม่มีสารพิษที่ตรวจอยู่ในนั้น')
  })

  it('says who sees which dashboard and how to read the rates of the public one', () => {
    const table = en[0]?.blocks.find((block) => block.kind === 'table')
    const rows = table?.kind === 'table' ? table.rows : []
    const thaiTable = th[0]?.blocks.find((block) => block.kind === 'table')
    expect(table?.head).toEqual(['Task', 'Administrator', 'Head researcher', 'Researcher', 'Research assistant', 'General user', 'Guest'])
    expect(thaiTable?.head).toEqual(['งาน', 'ผู้ดูแลระบบ', 'หัวหน้านักวิจัย', 'นักวิจัย', 'ผู้ช่วยวิจัย', 'ผู้ใช้ทั่วไป', 'ผู้เยี่ยมชม'])
    const lab = 'All lab samples'
    const create = 'In your own name'
    expect(rows).toEqual([
      ['Home page', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes'],
      ['Public dashboard (shown for guests and general users)', '—', '—', '—', '—', 'Yes', 'Yes'],
      ['Dashboard of laboratory data', lab, lab, lab, lab, '—', '—'],
      ['View samples', lab, lab, lab, lab, '—', '—'],
      ['samples.export', lab, lab, lab, lab, '—', '—'],
      ['Add one sample, or import new samples', create, create, create, create, '—', '—'],
      ['Edit samples or import results', lab, lab, lab, 'Your own samples', '—', '—'],
      ['Delete a sample, approve a process step', lab, '—', '—', '—', '—', '—'],
      ['Users / Activity log', 'Yes', '—', '—', '—', '—', '—'],
    ])
    const thai: Record<string, string> = { Yes: 'ได้', '—': '—', [lab]: 'ตัวอย่างทั้งห้องปฏิบัติการ', [create]: 'ในชื่อของตน', 'Your own samples': 'เฉพาะตัวอย่างของตน' }
    expect(thaiTable?.rows.map((row) => row.slice(1))).toEqual(rows.map((row) => row.slice(1).map((cell) => thai[cell])))
    expect(thaiTable?.rows.map(([task]) => task)).toEqual([
      'หน้าแรก', 'แดชบอร์ดสาธารณะ (แสดงสำหรับผู้เยี่ยมชมและผู้ใช้ทั่วไป)', 'แดชบอร์ดข้อมูลห้องปฏิบัติการ', 'ดูตัวอย่าง', 'samples.export',
      'เพิ่มตัวอย่างทีละรายการ หรือนำเข้าตัวอย่างใหม่', 'แก้ไขตัวอย่างหรือนำเข้าผลตรวจ', 'ลบตัวอย่าง อนุมัติขั้นตอน', 'ผู้ใช้ / ประวัติการใช้งาน',
    ])
    for (const part of ['Every group is shown, whatever its size. A rate from only a few samples says little: check the number of samples.', 'Laboratory accounts see figures for the whole laboratory']) {
      expect(english('dashboard')).toContain(part)
    }
    const thaiDashboard = text(th.find(({ id }) => id === 'dashboard')?.blocks ?? [])
    expect(thaiDashboard).toContain('แสดงทุกกลุ่มไม่ว่ามีกี่ตัวอย่าง สัดส่วนจากตัวอย่างเพียงไม่กี่รายการบอกอะไรได้น้อย ควรดูจำนวนตัวอย่างประกอบ')
  })

  it('tells a new researcher what a file and the list will and will not do', () => {
    for (const part of ['can replace a saved toxin result, but cannot remove one', 'misspelled or unknown is not imported', 'ภาคอีสาน', 'feed (อาหารสัตว์)', 'imports.prefilledDownload', 'up to 100']) {
      expect(english('import')).toContain(part)
    }
    expect(english('samples')).toContain('press “form.removeResult” next to it, then “form.saveChanges”')
    expect(english('workflow')).toContain('enter that name under “process.performedBy”')
    expect(english('samples')).toContain('sample ID, commodity and province')
    expect(english('samples')).toContain('Filter by “samples.region”, “samples.province”, “samples.variety”, “samples.sampleType”, “samples.food”, “samples.recordedBy”, “samples.dateRange”.')
    expect(english('export')).toContain('only when a filter is set on the list')
    expect(english('workflow')).toContain('whoever can edit the sample ticks “form.flag”')
  })

  it('writes its own sentences instead of in-app messages, and one Thai term for each thing', () => {
    const thai = text(th.flatMap(({ blocks }) => blocks))
    expect(thai).not.toContain('รหัสชั่วคราว')
    expect(thai).not.toContain('ซ่อน')
    expect(english('admin')).toContain('On your own account you can change only the name.')
  })

  it('explains deleting one sample or several chosen in the list, in English and Thai', () => {
    expect(english('samples')).toContain('“form.deleteSample”')
    expect(english('samples')).toContain('“form.deleteSelected”')
    expect(english('samples')).toContain('checkboxes')
    expect(english('samples')).toContain('history of steps')
    expect(english('samples')).toContain('cannot be undone')
    const thai = text(th.find(({ id }) => id === 'samples')?.blocks ?? [])
    expect(thai).toContain('“form.deleteSelected”')
    expect(thai).toContain('ช่องทำเครื่องหมาย')
  })

  it('describes results templates from the list page in both languages', () => {
    const thai = text(th.find(({ id }) => id === 'import')?.blocks ?? [])
    expect(english('import')).toContain('The file holds the sample IDs you can update on that one list page (up to 100).')
    expect(english('import')).not.toContain('selected rows')
    expect(thai).toContain('ไฟล์มีเฉพาะรหัสตัวอย่างที่คุณอัปเดตได้ในรายการหน้านั้น (ไม่เกิน 100 รหัส)')
    expect(thai).not.toContain('แถวที่เลือก')
  })

  it('does not promise more than the pages do', () => {
    expect(english('workflow')).toContain('changes the status to “Completed” by itself, unless it is “Flagged”')
    expect(english('samples')).toContain('“samples.clear” removes them all')
    expect(english('import')).toContain('With “imports.create”, do this within 15 minutes of checking, and if some IDs already exist')
    expect(english('import')).toContain('and “imports.screening” if there is one')
    expect(english('export')).toContain('With only a sort order set it is called “samples.exportCurrentSort”')
    expect(english('account')).toContain('Press “account.signOut” there, or “account.title” to open a page')
    expect(english('account')).toContain('a Gmail address or belongs to an organization that uses Google Workspace')
  })

  it('states the rules that are easy to get wrong', () => {
    const all = text(en.flatMap(({ blocks }) => blocks))
    for (const rule of ['TEST-', 'Up to 64 characters', 'MAI-2026-001', '72 hours', '10,000 samples', '15 minutes', 'saves nothing for that toxin']) {
      expect(all).toContain(rule)
    }
  })
})
