import { appCopy, roleLabel, type Locale } from '../../shared/i18n/locale'
import { choiceCopy, foodCopy, processStateCopy, stateLabel, statusCopy } from '../../shared/i18n/sampleLabels'

type Text<K extends string> = Readonly<Record<K, string>>

/**
 * The button and field names, rules and limits the guide quotes. They belong to other features, so the app layer fills
 * this in from their own copy tables and constants: the guide cannot name a button differently from its page.
 */
export type GuideLabels = {
  readonly samples: Text<
    | 'importData' | 'export' | 'exportThisSample' | 'exportAll' | 'exportFiltered' | 'exportCsv' | 'exportXlsx'
    | 'allSamples' | 'statInQueue' | 'region' | 'province' | 'variety' | 'sampleType' | 'food' | 'recordedBy' | 'dateRange' | 'clear' | 'exportCurrentSort'
  >
  readonly form: Text<
    | 'addSample' | 'sampleId' | 'subType' | 'province' | 'region' | 'district' | 'collectionDate' | 'create' | 'edit' | 'saveChanges'
    | 'flag' | 'deleteSample' | 'deleteSelected' | 'reload' | 'toxinsHint' | 'toxinsHintEdit' | 'collectionDateHint' | 'sectionResults' | 'removeResult'
  >
  readonly imports: Text<
    | 'stepMode' | 'stepFile' | 'stepReview' | 'stepResult' | 'create' | 'update' | 'template' | 'prefilled' | 'prefilledFields' | 'prefilledDownload'
    | 'screening' | 'preview' | 'save' | 'duplicatePolicy' | 'skip' | 'overwrite' | 'overwriteHelp' | 'formats' | 'downloadReport' | 'mode'
    | 'ignoredColumns'
  >
  readonly process: Text<'approve' | 'timelineTitle' | 'performedBy'>
  readonly account: Text<'title' | 'saveName' | 'changePassword' | 'setPassword' | 'passwordRule' | 'forcedTitle' | 'profileNote' | 'signOut' | 'signOutEverywhere'>
  readonly users: Text<'title' | 'addUser' | 'create' | 'edit' | 'resetPassword' | 'status' | 'delete' | 'viewActivity'> & { readonly statusLabels: Text<'active' | 'inactive'> }
  readonly audit: Text<'title' | 'subtitle' | 'loadOlder' | 'showDetails'>
  readonly dashboard: Text<'smallGroupNote'>
  readonly maxImportMiB: number
}

/** Who a page is for: signed in, or any of these actions. Without it, everyone. */
export type GuideNeeds = 'signedIn' | readonly string[]

export type GuideBlock =
  | { readonly kind: 'p' | 'h' | 'note'; readonly text: string }
  | { readonly kind: 'steps' | 'list'; readonly items: readonly string[] }
  | { readonly kind: 'table'; readonly caption: string; readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: 'link'; readonly to: string; readonly label: string; readonly needs?: GuideNeeds }

type GuideSection = {
  readonly id: string
  readonly title: string
  /** Said at the top of the section when it is not for everyone. */
  readonly audience?: string
  readonly blocks: readonly GuideBlock[]
}

type Context = {
  readonly locale: Locale
  readonly t: GuideLabels
  /** Picks the English or the Thai wording. */
  readonly say: (en: string, th: string) => string
  /** A button or field name as the page shows it. */
  readonly q: (label: string) => string
  readonly lab: string
  readonly admin: string
}

const p = (text: string): GuideBlock => ({ kind: 'p', text })
const h = (text: string): GuideBlock => ({ kind: 'h', text })
const note = (text: string): GuideBlock => ({ kind: 'note', text })
const steps = (...items: string[]): GuideBlock => ({ kind: 'steps', items })
const list = (...items: string[]): GuideBlock => ({ kind: 'list', items })
const table = (caption: string, head: string[], rows: string[][]): GuideBlock => ({ kind: 'table', caption, head, rows })
const link = (to: string, label: string, needs?: GuideNeeds): GuideBlock => ({ kind: 'link', to, label, ...(needs ? { needs } : {}) })

const importActions = ['sample:import_create', 'sample:import_results'] as const

const guideRoles = ['administrator', 'head_researcher', 'researcher', 'research_assistant', 'user', 'guest'] as const
function roles({ locale, t, say }: Context): GuideSection {
  const no = '—'
  const yes = say('Yes', 'ได้')
  const own = say('Your own samples', 'เฉพาะตัวอย่างของตน')
  const all = say('All lab samples', 'ตัวอย่างทั้งห้องปฏิบัติการ')
  const create = say('In your own name', 'ในชื่อของตน')
  return {
    id: 'roles',
    title: say('Roles', 'บทบาทผู้ใช้'),
    blocks: [
      p(say(
        'Without signing in you can read the home page, this guide and the public dashboard. Everything else needs an account. An administrator creates accounts; you cannot register yourself.',
        'เมื่อไม่ได้เข้าสู่ระบบ เปิดได้เฉพาะหน้าแรก คู่มือนี้ และแดชบอร์ดสาธารณะ ส่วนอื่นต้องมีบัญชี ผู้ดูแลระบบเป็นผู้สร้างบัญชีให้ สมัครเองไม่ได้',
      )),
      table(say('What each role can do', 'สิ่งที่แต่ละบทบาททำได้'), [say('Task', 'งาน'), ...guideRoles.map((role) => roleLabel(role, locale))], [
        [say('Home page', 'หน้าแรก'), yes, yes, yes, yes, yes, yes],
        [say('Public dashboard (shown for guests and general users)', 'แดชบอร์ดสาธารณะ (แสดงสำหรับผู้เยี่ยมชมและผู้ใช้ทั่วไป)'), no, no, no, no, yes, yes],
        [say('Dashboard of laboratory data', 'แดชบอร์ดข้อมูลห้องปฏิบัติการ'), all, all, all, all, no, no],
        [say('View samples', 'ดูตัวอย่าง'), all, all, all, all, no, no],
        [t.samples.export, all, all, all, all, no, no],
        [say('Add one sample, or import new samples', 'เพิ่มตัวอย่างทีละรายการ หรือนำเข้าตัวอย่างใหม่'), create, create, create, create, no, no],
        [say('Edit samples or import results', 'แก้ไขตัวอย่างหรือนำเข้าผลตรวจ'), all, all, all, own, no, no],
        [say('Delete a sample, approve a process step', 'ลบตัวอย่าง อนุมัติขั้นตอน'), all, no, no, no, no, no],
        [`${appCopy[locale].users} / ${appCopy[locale].activityLog}`, yes, no, no, no, no, no],
      ]),
    ],
  }
}

function publicDashboard({ locale, t, say }: Context): GuideSection {
  return {
    id: 'dashboard',
    title: say('Reading the dashboard', 'การอ่านแดชบอร์ด'),
    blocks: [
      p(say(
        'Visitors and signed-in general users see the public dashboard, a published summary of laboratory data. It never shows single samples.',
        'ผู้เยี่ยมชมและผู้ใช้ทั่วไปที่เข้าสู่ระบบจะเห็นแดชบอร์ดสาธารณะ ซึ่งเป็นข้อมูลสรุปของห้องปฏิบัติการที่เผยแพร่แล้ว ไม่แสดงตัวอย่างรายตัว',
      )),
      p(say('A sample counts as positive when at least one toxin was measured above zero.', 'นับว่าตัวอย่างพบสารพิษเมื่อมีสารอย่างน้อยหนึ่งชนิดวัดได้มากกว่าศูนย์')),
      h(say('How to read the public rates', 'การอ่านสัดส่วนบนแดชบอร์ดสาธารณะ')),
      p(say(
        'Every group is shown, whatever its size. A rate from only a few samples says little: check the number of samples.',
        'แสดงทุกกลุ่มไม่ว่ามีกี่ตัวอย่าง สัดส่วนจากตัวอย่างเพียงไม่กี่รายการบอกอะไรได้น้อย ควรดูจำนวนตัวอย่างประกอบ',
      )),
      h(say('After signing in', 'เมื่อเข้าสู่ระบบแล้ว')),
      note(`${say(
        'Laboratory accounts see figures for the whole laboratory.',
        'บัญชีห้องปฏิบัติการเห็นตัวเลขจากตัวอย่างทั้งห้องปฏิบัติการ',
      )} ${t.dashboard.smallGroupNote}`),
      link('/dashboard', appCopy[locale].dashboard),
    ],
  }
}

/** Rules: backend samples/mutation.go (checks and generated IDs) and ingestion/parser.go (import). */
function sampleIds({ t, say, q, lab }: Context): GuideSection {
  return {
    id: 'sample-ids',
    title: say('Sample ID rules', 'กติการหัสตัวอย่าง'),
    audience: lab,
    blocks: [
      list(
        say('Up to 64 characters.', 'ยาวไม่เกิน 64 ตัวอักษร'),
        say('It must not start with TEST-, in capital or small letters.', 'ห้ามขึ้นต้นด้วย TEST- ไม่ว่าตัวพิมพ์ใหญ่หรือเล็ก'),
        say('Each ID is used once. It cannot be changed after the sample is saved.', 'รหัสหนึ่งใช้ได้ครั้งเดียว และเปลี่ยนไม่ได้หลังบันทึกแล้ว'),
        say('In an import file every row needs an ID, and an ID may appear only once in the file.', 'ในไฟล์นำเข้า ทุกแถวต้องมีรหัส และรหัสเดียวกันมีได้แถวเดียว'),
      ),
      h(say('Let the system make the ID', 'ให้ระบบออกรหัสให้')),
      p(say(
        `When you add a sample, leave ${q(t.form.sampleId)} empty. The ID is made from the first three English letters of the ${q(t.form.subType)} (SAM if there are fewer than two), the year of the collection date (this year if there is none) and a running number, for example MAI-2026-001.`,
        `ตอนเพิ่มตัวอย่าง เว้นช่อง ${q(t.form.sampleId)} ว่างไว้ รหัสสร้างจากอักษรภาษาอังกฤษสามตัวแรกของ ${q(t.form.subType)} (ใช้ SAM หากมีไม่ถึงสองตัว) ปีของวันที่เก็บตัวอย่าง (ปีปัจจุบันหากไม่ได้ระบุ) และเลขลำดับ เช่น MAI-2026-001`,
      )),
    ],
  }
}

/** Order: backend samples/process.go. Status: DeriveStatus in samples/mutation.go. */
function workflow({ locale, t, say, q, lab }: Context): GuideSection {
  const status = statusCopy[locale]
  return {
    id: 'workflow',
    title: say('Statuses and process steps', 'สถานะและขั้นตอนของตัวอย่าง'),
    audience: lab,
    blocks: [
      table(say('Sample status', 'สถานะตัวอย่าง'), [say('Status', 'สถานะ'), say('Meaning', 'ความหมาย')], [
        [status.pending, say('Registered, with no results yet.', 'ลงทะเบียนแล้ว ยังไม่มีผล')],
        [status.in_progress, say('Preparation or analysis has started.', 'เริ่มเตรียมหรือวิเคราะห์แล้ว')],
        [status.completed, say('Results or a screening result are recorded, or the last step is approved.', 'บันทึกผลตรวจหรือผลคัดกรองแล้ว หรืออนุมัติขั้นสุดท้ายแล้ว')],
        [status.flagged, say(
          `Marked by hand for review: whoever can edit the sample ticks ${q(t.form.flag)} on the edit form. It stays flagged when process steps advance or results are saved; clearing the box gives back the status of the latest step.`,
          `ทำเครื่องหมายเองเพื่อให้ตรวจสอบ: ผู้ที่แก้ไขตัวอย่างได้เลือก ${q(t.form.flag)} ในฟอร์มแก้ไข สถานะนี้คงอยู่แม้ขั้นตอนจะเดินหน้าต่อหรือบันทึกผลแล้ว เมื่อเอาเครื่องหมายออกจะกลับเป็นสถานะตามขั้นตอนล่าสุด`,
        )],
      ]),
      table(t.process.timelineTitle, [say('Step', 'ขั้นตอน'), say('Meaning', 'ความหมาย')],
        Object.entries(processStateCopy[locale]).map(([state, { description }]) => [stateLabel(locale, state), description])),
      p(say(
        `Each step is approved by an administrator, one at a time and in order: open the sample and press ${q(t.process.approve)}. The system records who approved it; if someone else did the work, enter that name under ${q(t.process.performedBy)}. An administrator can take back the latest step. Saving a result changes the status to ${q(status.completed)} by itself, unless it is ${q(status.flagged)}.`,
        `ผู้ดูแลระบบอนุมัติทีละขั้นตามลำดับ โดยเปิดตัวอย่างแล้วกด ${q(t.process.approve)} ระบบบันทึกว่าใครเป็นผู้อนุมัติ หากผู้อื่นเป็นคนลงมือทำ ให้กรอกชื่อที่ช่อง ${q(t.process.performedBy)} ผู้ดูแลระบบถอยขั้นล่าสุดได้ และเมื่อบันทึกผลตรวจ ระบบจะเปลี่ยนสถานะเป็น ${q(status.completed)} เอง ยกเว้นตัวอย่างที่มีสถานะ ${q(status.flagged)}`,
      )),
      link('/samples', appCopy[locale].samples, ['sample:view_list_detail']),
    ],
  }
}

/** Search, filter and sort: backend samples/query.go. */
function findingSamples({ locale, t, say, q }: Context): GuideBlock[] {
  const s = t.samples
  const status = statusCopy[locale]
  const tabs = [s.allSamples, status.completed, s.statInQueue, status.flagged].map(q).join(', ')
  const filters = [s.region, s.province, s.variety, s.sampleType, s.food, s.recordedBy, s.dateRange].map(q).join(', ')
  return [
    h(say('Find samples in the list', 'ค้นหาตัวอย่างในรายการ')),
    list(
      say(`The tabs ${tabs} narrow the list by status.`, `แท็บ ${tabs} กรองรายการตามสถานะ`),
      say('The search box looks in the sample ID, commodity and province.', 'ช่องค้นหาค้นจากรหัสตัวอย่าง ชนิดสินค้า และจังหวัด'),
      say(`Filter by ${filters}. The date range is the collection date, so samples without one drop out. ${q(s.clear)} removes them all.`, `กรองได้ตาม ${filters} ช่วงวันที่หมายถึงวันที่เก็บตัวอย่าง ตัวอย่างที่ไม่มีวันที่จึงไม่แสดง กด ${q(s.clear)} เพื่อเอาออกทั้งหมด`),
      say(`In ${q(s.region)}, ${q(s.province)}, ${q(s.variety)} and ${q(s.sampleType)} you can tick more than one choice, up to 20 each.`, `ช่อง ${q(s.region)} ${q(s.province)} ${q(s.variety)} และ ${q(s.sampleType)} ติ๊กเลือกได้หลายรายการ ช่องละไม่เกิน 20 รายการ`),
      say('Press a column heading that has an arrow to sort by it.', 'กดหัวคอลัมน์ที่มีลูกศรเพื่อเรียงลำดับตามคอลัมน์นั้น'),
    ),
  ]
}

function sampleForm(context: Context): GuideSection {
  const { t, say, q, lab } = context
  return {
    id: 'samples',
    title: say('Finding, adding and editing samples', 'การค้นหา เพิ่ม และแก้ไขตัวอย่าง'),
    audience: lab,
    blocks: [
      ...findingSamples(context),
      h(say('Add one sample', 'เพิ่มหนึ่งตัวอย่าง')),
      steps(
        say(`Open ${q(appCopy.en.samples)} and press ${q(t.form.addSample)}.`, `เปิดหน้า ${q(appCopy.th.samples)} แล้วกด ${q(t.form.addSample)}`),
        say(`Fill in ${q(t.form.subType)}, ${q(t.form.province)} and ${q(t.form.district)}. ${q(t.form.region)} is set from the province.`, `กรอก ${q(t.form.subType)} ${q(t.form.province)} และ ${q(t.form.district)} ส่วน ${q(t.form.region)} กำหนดตามจังหวัด`),
        `${q(t.form.collectionDate)}: ${t.form.collectionDateHint}`,
        `${q(t.form.sectionResults)}: ${t.form.toxinsHint}`,
        say(`Press ${q(t.form.create)}.`, `กด ${q(t.form.create)}`),
      ),
      h(say('Edit a sample', 'แก้ไขตัวอย่าง')),
      steps(
        say(`Open the sample and press ${q(t.form.edit)}. Research assistants can edit only the samples they recorded.`, `เปิดตัวอย่างแล้วกด ${q(t.form.edit)} ผู้ช่วยวิจัยแก้ไขได้เฉพาะตัวอย่างที่ตนบันทึก`),
        `${q(t.form.sectionResults)}: ${t.form.toxinsHintEdit}`,
        say(`Press ${q(t.form.saveChanges)}. If someone else saved first, press ${q(t.form.reload)} and enter your change again.`, `กด ${q(t.form.saveChanges)} หากมีผู้อื่นบันทึกก่อน ให้กด ${q(t.form.reload)} แล้วกรอกการแก้ไขอีกครั้ง`),
      ),
      note(say(
        `To take back a toxin result saved by mistake, press ${q(t.form.removeResult)} next to it, then ${q(t.form.saveChanges)}. The toxin then counts as not tested. The status of the sample does not change.`,
        `หากบันทึกผลสารพิษผิด ให้กด ${q(t.form.removeResult)} ข้างผลนั้น แล้วกด ${q(t.form.saveChanges)} สารนั้นจะกลับเป็นไม่ได้ตรวจ โดยสถานะของตัวอย่างไม่เปลี่ยน`,
      )),
      note(say(
        `Only an administrator can delete samples: one on its page (${q(t.form.deleteSample)}), or several chosen with the checkboxes in the list and confirmed with ${q(t.form.deleteSelected)}. Mycotoxin results and the history of steps are deleted too, and this cannot be undone.`,
        `เฉพาะผู้ดูแลระบบที่ลบตัวอย่างได้ จะลบทีละรายการในหน้าตัวอย่าง (${q(t.form.deleteSample)}) หรือเลือกหลายรายการด้วยช่องทำเครื่องหมายในรายการแล้วยืนยันด้วย ${q(t.form.deleteSelected)} ผลตรวจสารพิษและประวัติขั้นตอนถูกลบไปด้วย และไม่สามารถย้อนกลับได้`,
      )),
      link('/samples/new', t.form.addSample, ['sample:create']),
    ],
  }
}

/** Region spellings: backend locations/locations.go. Food or feed: only the two English words. */
function importValues({ say }: Context): GuideBlock {
  const food = Object.entries(foodCopy.th).map(([code, label]) => `${code} (${label})`)
  return table(say('Values the file accepts', 'ค่าที่ไฟล์รับได้'), [say('Column', 'คอลัมน์'), say('Write', 'กรอกเป็น')], [
    ['food_feed_type', say(
      `${food.join(', ')}. Write the English word; the Thai word is refused.`,
      `${food.join(', ')} ต้องกรอกเป็นคำภาษาอังกฤษ คำภาษาไทยจะไม่ถูกรับ`,
    )],
    ...Object.entries(choiceCopy.en).map(([column, values]) => [column, Object.keys(values).join(', ')]),
    ['collection_date', 'YYYY-MM-DD'],
    ['province', say('Thai or English name', 'ชื่อภาษาไทยหรืออังกฤษ')],
    ['region', say(
      'Optional. Leave blank to use the region of the province. If you fill it, it must be the region the province belongs to: Northern, Northeastern, Central, Eastern, Western, Southern. Also North, Northeast, Isan, East, West, South, or the Thai name (ภาคเหนือ, ภาคตะวันออกเฉียงเหนือ, ภาคอีสาน, ภาคกลาง, ภาคตะวันออก, ภาคตะวันตก, ภาคใต้).',
      'ไม่บังคับ เว้นว่างได้ ระบบใช้ภูมิภาคของจังหวัด หากกรอก ต้องเป็นภูมิภาคของจังหวัดนั้น: ภาคเหนือ, ภาคตะวันออกเฉียงเหนือ, ภาคอีสาน, ภาคกลาง, ภาคตะวันออก, ภาคตะวันตก, ภาคใต้ หรือภาษาอังกฤษ Northern, Northeastern, Central, Eastern, Western, Southern (ใช้ North, Northeast, Isan, East, West, South ได้ด้วย)',
    )],
  ])
}

function importSteps({ t, say, q }: Context): GuideBlock {
  const i = t.imports
  return steps(
    say(`${q(i.stepMode)}: choose ${q(i.create)} or ${q(i.update)}, then under ${q(i.template)} download CSV or Excel.`, `${q(i.stepMode)}: เลือก ${q(i.create)} หรือ ${q(i.update)} แล้วที่ ${q(i.template)} ดาวน์โหลด CSV หรือ Excel`),
    say(
      `The ${q(i.create)} template has the sample details only. To include lab results, add one column for each toxin you tested, named with its code, such as AFB1. The ${q(i.update)} template has a column for every toxin: delete the ones you did not test. A blank cell in a toxin column is saved as <LOD ("not detected"), and a new sample with toxin columns becomes Completed.`,
      `แม่แบบ ${q(i.create)} มีเฉพาะรายละเอียดตัวอย่าง หากต้องการใส่ผลตรวจ ให้เพิ่มหนึ่งคอลัมน์ต่อสารพิษหนึ่งชนิดที่ตรวจ โดยตั้งชื่อคอลัมน์ด้วยรหัสของสาร เช่น AFB1 ส่วนแม่แบบ ${q(i.update)} มีคอลัมน์ของสารพิษทุกชนิด ให้ลบคอลัมน์ของสารที่ไม่ได้ตรวจ ช่องว่างในคอลัมน์สารพิษจะบันทึกเป็น <LOD (ตรวจไม่พบ) และตัวอย่างใหม่ที่มีคอลัมน์สารพิษจะมีสถานะเสร็จแล้ว`,
    ),
    say(`${q(i.stepFile)}: choose the file and press ${q(i.preview)}. Nothing is saved yet.`, `${q(i.stepFile)}: เลือกไฟล์แล้วกด ${q(i.preview)} ขั้นนี้ยังไม่บันทึก`),
    say(`${q(i.stepReview)}: read the counts and the rows with errors, then press ${q(i.save)}. If the file has blank toxin cells, you confirm their number first. With ${q(i.create)}, do this within 15 minutes of checking, and if some IDs already exist, first answer ${q(i.duplicatePolicy)} with ${q(i.skip)} or ${q(i.overwrite)}.`, `${q(i.stepReview)}: ดูยอดและแถวที่ผิด แล้วกด ${q(i.save)} หากไฟล์มีช่องสารพิษที่ว่าง ต้องยืนยันจำนวนก่อน หากเลือก ${q(i.create)} ต้องกดภายใน 15 นาทีหลังตรวจไฟล์ และถ้ามีรหัสที่มีอยู่แล้ว ให้ตอบ ${q(i.duplicatePolicy)} ก่อน โดยเลือก ${q(i.skip)} หรือ ${q(i.overwrite)}`),
    say(`${q(i.stepResult)}: rows are saved in batches, and a row that fails does not stop the others. ${q(i.downloadReport)} lists the failed rows. Import only those again after fixing them.`, `${q(i.stepResult)}: ระบบบันทึกเป็นชุด แถวที่ไม่สำเร็จไม่ทำให้แถวอื่นเสียไปด้วย ${q(i.downloadReport)} จะได้รายการแถวที่ผิด แก้แล้วนำเข้าเฉพาะแถวเหล่านั้น`),
  )
}

/** The template that already holds the sample IDs of the list page the import window was opened from. */
function prefilledSteps({ locale, t, say, q }: Context): GuideBlock[] {
  const i = t.imports
  return [
    h(say('The safest way to add results', 'วิธีเพิ่มผลตรวจที่ปลอดภัยที่สุด')),
    steps(
      say(`Open ${q(appCopy[locale].samples)}, filter to the samples you tested, then press ${q(t.samples.importData)}.`, `เปิดหน้า ${q(appCopy[locale].samples)} กรองให้เหลือตัวอย่างที่ตรวจ แล้วกด ${q(t.samples.importData)}`),
      say(`Choose ${q(i.update)} and press ${q(i.prefilled)}.`, `เลือก ${q(i.update)} แล้วกด ${q(i.prefilled)}`),
      say(`Under ${q(i.prefilledFields)}, tick only the results you have (the toxins you tested, and ${q(i.screening)} if there is one), then press ${q(i.prefilledDownload)}.`, `ที่ ${q(i.prefilledFields)} เลือกเฉพาะผลที่มี (สารพิษที่ตรวจ และ ${q(i.screening)} หากมี) แล้วกด ${q(i.prefilledDownload)}`),
      say('The file holds the sample IDs you can update on that one list page (up to 100). Fill in every result cell, delete the rows you did not test, then import it.', 'ไฟล์มีเฉพาะรหัสตัวอย่างที่คุณอัปเดตได้ในรายการหน้านั้น (ไม่เกิน 100 รหัส) กรอกช่องผลให้ครบ ลบแถวที่ไม่ได้ตรวจ แล้วนำเข้า'),
    ),
  ]
}

/** Columns and behaviour: backend ingestion/parser.go and ingestion/service.go. */
function importing(context: Context): GuideSection {
  const { locale, t, say, q, lab } = context
  const i = t.imports
  return {
    id: 'import',
    title: say('Importing a file', 'การนำเข้าไฟล์'),
    audience: lab,
    blocks: [
      table(i.mode, [i.mode, say('Required columns', 'คอลัมน์ที่ต้องมี'), say('Other columns', 'คอลัมน์อื่น')], [
        [i.create, 'sample_id, sub_type, province', say('region (leave blank to use the province), food_feed_type, district, collection_date, purpose, sample_type, processing_type, collected_by, additional_info, screening_result, one column per toxin', 'region (เว้นว่างได้ ระบบใช้ภูมิภาคของจังหวัด), food_feed_type, district, collection_date, purpose, sample_type, processing_type, collected_by, additional_info, screening_result และหนึ่งคอลัมน์ต่อสารพิษหนึ่งชนิด')],
        [i.update, say('sample_id, and screening_result or at least one toxin column', 'sample_id และ screening_result หรือคอลัมน์สารพิษอย่างน้อยหนึ่งคอลัมน์'), '—'],
      ]),
      p(say(
        `Importing opens in a window over the ${q(appCopy.en.samples)} page: press ${q(t.samples.importData)} there. You can close it while the rows are being saved; a line above the list shows how far it is.`,
        `การนำเข้าเปิดเป็นหน้าต่างทับหน้า ${q(appCopy.th.samples)} โดยกด ${q(t.samples.importData)} ในหน้านั้น ปิดหน้าต่างระหว่างที่ระบบกำลังบันทึกได้ บรรทัดเหนือรายการจะบอกความคืบหน้า`,
      )),
      p(i.formats),
      importValues(context),
      h(say('Step by step', 'ทีละขั้น')),
      importSteps(context),
      note(say(
        `A column whose name is misspelled or unknown is not imported, nor is a second column for the same detail or toxin, nor a column without a name (col_3 is the third column). ${q(i.stepReview)} lists such columns under ${q(i.ignoredColumns)}. Check that no toxin you tested is among them.`,
        `คอลัมน์ที่สะกดชื่อผิดหรือระบบไม่รู้จัก คอลัมน์ที่สองของรายละเอียดหรือสารพิษเดียวกัน และคอลัมน์ที่ไม่มีชื่อ (col_3 คือคอลัมน์ที่สาม) จะไม่ถูกนำเข้า ขั้น ${q(i.stepReview)} แสดงคอลัมน์เหล่านี้ที่ ${q(i.ignoredColumns)} ให้ดูว่าไม่มีสารพิษที่ตรวจอยู่ในนั้น`,
      )),
      note(say(
        'An import can replace a saved toxin result, but cannot remove one. Remove it on the edit form.',
        'การนำเข้าเปลี่ยนผลตรวจสารพิษที่บันทึกแล้วได้ แต่ลบออกไม่ได้ ให้ลบในฟอร์มแก้ไข',
      )),
      p(i.overwriteHelp),
      ...prefilledSteps(context),
      p(say(`The largest file is ${t.maxImportMiB} MiB. Split a bigger file.`, `ไฟล์ใหญ่ได้ไม่เกิน ${t.maxImportMiB} MiB หากใหญ่กว่าให้แบ่งไฟล์`)),
      link('/samples/import', appCopy[locale].importData, importActions),
    ],
  }
}

/** Cell rules: backend samples/decimal.go. */
function lod({ say, lab }: Context): GuideSection {
  const below = say('Below the limit of detection', 'ต่ำกว่าขีดจำกัดการตรวจวัด')
  return {
    id: 'lod',
    title: say('<LOD and zero', '<LOD กับเลขศูนย์'),
    audience: lab,
    blocks: [
      p(say('LOD is the limit of detection: the smallest amount the instrument can see. Concentrations are in µg/kg.', 'LOD คือขีดจำกัดการตรวจวัด หรือปริมาณน้อยที่สุดที่เครื่องตรวจพบได้ หน่วยความเข้มข้นคือ µg/kg')),
      table(say('How a result is saved', 'ระบบบันทึกผลอย่างไร'), [say('You enter', 'สิ่งที่กรอก'), say('Saved as', 'บันทึกเป็น'), say('Exported as', 'ส่งออกเป็น')], [
        ['LOD, <LOD, ND, BDL, <0.5', below, '<LOD'],
        [say('An empty cell in an imported toxin column', 'ช่องว่างในคอลัมน์สารพิษของไฟล์นำเข้า'), below, '<LOD'],
        ['0, 0.0', say('A measured zero', 'ศูนย์ที่วัดได้'), '0'],
        ['0.00001', say('The same value, not rounded', 'ค่าเดิม ไม่ปัดเศษ'), '0.00001'],
      ]),
      note(say(
        'On the add and edit form an empty toxin field is different: it saves nothing for that toxin. Negative numbers and other text are refused.',
        'ในฟอร์มเพิ่มและแก้ไข ช่องสารพิษที่เว้นว่างต่างออกไป คือไม่บันทึกผลของสารนั้น ค่าติดลบและข้อความอื่นจะไม่ถูกรับ',
      )),
      p(say('Neither <LOD nor 0 counts as a positive result.', 'ทั้ง <LOD และ 0 ไม่นับว่าพบสารพิษ')),
    ],
  }
}

/** Limit: MaxXLSXRows in backend export/service.go. */
function exporting({ locale, t, say, q, lab }: Context): GuideSection {
  const s = t.samples
  return {
    id: 'export',
    title: say('Exporting data', 'การส่งออกข้อมูล'),
    audience: lab,
    blocks: [
      steps(
        say(`Set filters on ${q(appCopy.en.samples)} if you want only part of the data.`, `หากต้องการข้อมูลบางส่วน ให้ตั้งตัวกรองในหน้า ${q(appCopy.th.samples)}`),
        say(`Press ${q(s.export)}. A window opens over the list.`, `กด ${q(s.export)} จะมีหน้าต่างเปิดทับรายการ`),
        say(
          `Choose ${q(s.exportAll)} or ${q(s.exportFiltered)} and the file format, then press ${q(s.exportCsv)} or ${q(s.exportXlsx)}. The window names the file it saved.`,
          `เลือก ${q(s.exportAll)} หรือ ${q(s.exportFiltered)} และรูปแบบไฟล์ แล้วกด ${q(s.exportCsv)} หรือ ${q(s.exportXlsx)} หน้าต่างจะบอกชื่อไฟล์ที่ดาวน์โหลด`,
        ),
      ),
      p(say(
        `${q(s.exportFiltered)} can be chosen only when a filter is set on the list, and it is then already chosen. With only a sort order set it is called ${q(s.exportCurrentSort)}.`,
        `เลือก ${q(s.exportFiltered)} ได้เฉพาะเมื่อตั้งตัวกรองในรายการไว้ และจะถูกเลือกให้ก่อน หากตั้งไว้เฉพาะการเรียงลำดับ ตัวเลือกนี้จะชื่อ ${q(s.exportCurrentSort)}`,
      )),
      p(say(`To export one sample, open it and press ${q(s.exportThisSample)}.`, `หากส่งออกตัวอย่างเดียว เปิดตัวอย่างนั้นแล้วกด ${q(s.exportThisSample)}`)),
      list(
        say('You get only the samples you are allowed to see.', 'ได้เฉพาะตัวอย่างที่คุณมีสิทธิ์ดู'),
        say('An Excel file holds at most 10,000 samples. Use CSV for more.', 'ไฟล์ Excel บรรจุได้ไม่เกิน 10,000 ตัวอย่าง หากมากกว่านั้นใช้ CSV'),
        say('Values below the limit of detection are written as "<LOD".', 'ค่าที่ต่ำกว่าขีดจำกัดการตรวจวัดเขียนเป็น "<LOD"'),
      ),
      link('/samples/export', appCopy[locale].exportData, ['sample:export_records']),
    ],
  }
}

/** Lifetime of a temporary password: DefaultTemporaryPasswordTTL in backend users/service.go. */
function account({ t, say, q }: Context): GuideSection {
  const a = t.account
  return {
    id: 'account',
    title: say('Your account and temporary passwords', 'บัญชีและรหัสผ่านชั่วคราว'),
    audience: say('For anyone with an account.', 'สำหรับผู้ที่มีบัญชี'),
    blocks: [
      h(say('First sign-in', 'เข้าสู่ระบบครั้งแรก')),
      steps(
        say('An administrator gives you a temporary password. It works for 72 hours.', 'ผู้ดูแลระบบจะให้รหัสผ่านชั่วคราว ใช้ได้ 72 ชั่วโมง'),
        say(`Sign in with your email address and that password. The page ${q(a.forcedTitle)} opens.`, `เข้าสู่ระบบด้วยอีเมลและรหัสผ่านนั้น จะเข้าสู่หน้า ${q(a.forcedTitle)}`),
        say('Choose your own password. Other pages stay locked until you do.', 'ตั้งรหัสผ่านของคุณเอง หน้าอื่นจะใช้ไม่ได้จนกว่าจะตั้งเสร็จ'),
      ),
      p(a.passwordRule),
      p(say(
        `Forgot your password, or the temporary one ran out? Press ${q(appCopy.en.forgotPassword)} in the sign-in window and enter your email address. The link in the email works once, for 30 minutes. No email? Ask an administrator to reset your password.`,
        `ลืมรหัสผ่าน หรือรหัสผ่านชั่วคราวหมดอายุ? กด ${q(appCopy.th.forgotPassword)} ในหน้าต่างเข้าสู่ระบบแล้วกรอกอีเมลของคุณ ลิงก์ในอีเมลใช้ได้ครั้งเดียวภายใน 30 นาที ถ้าไม่ได้รับอีเมล ให้ผู้ดูแลระบบรีเซ็ตรหัสผ่านให้`,
      )),
      h(say('Later changes', 'การเปลี่ยนภายหลัง')),
      p(say(
        `Press your initial at the top right. Press ${q(a.signOut)} there, or ${q(a.title)} to open a page where you can change your name (${q(a.saveName)}) and your password (${q(a.changePassword)} or ${q(a.setPassword)}).`,
        `กดอักษรย่อของคุณที่มุมขวาบน แล้วกด ${q(a.signOut)} หรือกด ${q(a.title)} เพื่อเปิดหน้าที่เปลี่ยนชื่อ (${q(a.saveName)}) และรหัสผ่าน (${q(a.changePassword)} หรือ ${q(a.setPassword)}) ได้`,
      )),
      p(a.profileNote),
      p(say(
        `Signing out ends only the device you do it on. If you lost a device or used a shared computer, press ${q(a.signOutEverywhere)} on that page.`,
        `การออกจากระบบมีผลเฉพาะอุปกรณ์ที่กด หากทำอุปกรณ์หายหรือเคยใช้เครื่องสาธารณะ ให้กด ${q(a.signOutEverywhere)} ในหน้านั้น`,
      )),
      p(say(
        'You can also sign in with Google if your account email address is a Gmail address or belongs to an organization that uses Google Workspace. The Google account with that address is linked the first time. An administrator unlinks it by changing your email address.',
        'เข้าสู่ระบบด้วย Google ได้ด้วย หากอีเมลของบัญชีเป็น Gmail หรืออยู่ในองค์กรที่ใช้ Google Workspace ระบบจะเชื่อมบัญชี Google ที่ใช้อีเมลนั้นให้ในครั้งแรก ผู้ดูแลระบบยกเลิกการเชื่อมได้โดยเปลี่ยนอีเมลของคุณ',
      )),
      link('/account', a.title, 'signedIn'),
    ],
  }
}

function administration({ locale, t, say, q, admin }: Context): GuideSection {
  const u = t.users
  return {
    id: 'admin',
    title: say('Administration', 'การดูแลระบบ'),
    audience: admin,
    blocks: [
      h(u.title),
      steps(
        say(`Press ${q(u.addUser)}, fill in the name, email address and role, then press ${q(u.create)}.`, `กด ${q(u.addUser)} กรอกชื่อ อีเมล และบทบาท แล้วกด ${q(u.create)}`),
        say('Copy the temporary password and give it to the person through a safe channel.', 'คัดลอกรหัสผ่านชั่วคราวแล้วส่งให้เจ้าของบัญชีผ่านช่องทางที่ปลอดภัย'),
      ),
      p(say(
        'A temporary password is shown only once. If it gets lost, reset the password.',
        'รหัสผ่านชั่วคราวแสดงเพียงครั้งเดียว หากทำหายให้รีเซ็ตรหัสผ่าน',
      )),
      list(
        say(`${q(u.resetPassword)} gives a new temporary password and signs the person out everywhere.`, `${q(u.resetPassword)} ออกรหัสผ่านชั่วคราวใหม่ และให้ออกจากระบบทุกอุปกรณ์`),
        say(
          `In the ${q(u.status)} column, press ${q(u.statusLabels.inactive)} to deactivate a user: sign-in stops, samples and history stay. Press ${q(u.statusLabels.active)} to undo it. Both ask you to confirm.`,
          `ในคอลัมน์ ${q(u.status)} กด ${q(u.statusLabels.inactive)} เพื่อปิดการใช้งาน ผู้ใช้จะเข้าสู่ระบบไม่ได้ แต่ตัวอย่างและประวัติยังอยู่ กด ${q(u.statusLabels.active)} เพื่อเปิดกลับ ทั้งสองอย่างจะให้ยืนยันก่อน`,
        ),
        say(`${q(u.delete)} works only for a user with no samples or history. Otherwise deactivate the user.`, `${q(u.delete)} ใช้ได้เฉพาะผู้ใช้ที่ไม่มีตัวอย่างและไม่มีประวัติการใช้งาน มิฉะนั้นให้ปิดการใช้งานแทน`),
        say(`${q(u.edit)}: changing a user’s email address or role signs that user out on every device.`, `${q(u.edit)}: การเปลี่ยนอีเมลหรือบทบาทจะทำให้ผู้ใช้คนนั้นออกจากระบบทุกอุปกรณ์`),
        say('Changing an email address also unlinks the Google account. A user who only signs in with Google then needs a password reset.', 'การเปลี่ยนอีเมลจะยกเลิกการเชื่อมบัญชี Google ด้วย ผู้ใช้ที่เข้าสู่ระบบด้วย Google อย่างเดียวต้องได้รับการรีเซ็ตรหัสผ่าน'),
        say('On your own account you can change only the name. Another administrator has to change your email address or role.', 'บัญชีของตนเองแก้ได้เฉพาะชื่อ อีเมลและบทบาทต้องให้ผู้ดูแลระบบคนอื่นเปลี่ยน'),
      ),
      h(t.audit.title),
      p(t.audit.subtitle),
      p(say(
        `Filter by type, date, person or sample ID. Press ${q(t.audit.showDetails)} to see old and new values, ${q(t.audit.loadOlder)} for older entries, and ${q(u.viewActivity)} on a user to see only that person.`,
        `กรองตามประเภท วันที่ บุคคล หรือรหัสตัวอย่าง กด ${q(t.audit.showDetails)} เพื่อดูค่าเดิมและค่าใหม่ ${q(t.audit.loadOlder)} เพื่อดูรายการที่เก่ากว่า และ ${q(u.viewActivity)} ที่ผู้ใช้เพื่อดูเฉพาะบุคคลนั้น`,
      )),
      link('/users', appCopy[locale].users, ['user:manage']),
      link('/audit', appCopy[locale].activityLog, ['audit:view']),
    ],
  }
}

const builders = [roles, publicDashboard, sampleIds, workflow, sampleForm, importing, lod, exporting, account, administration] as const

/** The user guide in one language, as data for GuideBlocks. */
export function guideSections(locale: Locale, labels: GuideLabels): GuideSection[] {
  const context: Context = {
    locale,
    t: labels,
    say: (en, th) => (locale === 'th' ? th : en),
    q: (label) => `“${label}”`,
    lab: locale === 'th' ? 'สำหรับบัญชีห้องปฏิบัติการ' : 'For laboratory accounts.',
    admin: locale === 'th' ? 'สำหรับผู้ดูแลระบบเท่านั้น' : 'For administrators only.',
  }
  return builders.map((build) => build(context))
}
