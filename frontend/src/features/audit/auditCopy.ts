import type { Locale } from '../../shared/i18n/locale'

const en = {
  title: 'Activity log', subtitle: 'Who signed in, and who changed, imported or exported what. Times are Thailand time.',
  filtersHeading: 'Filters', groupsLegend: 'Type of activity', dateFrom: 'From date', dateTo: 'To date', openCalendar: 'Open calendar',
  sampleId: 'Sample ID', sampleIdHint: 'Press Enter to show one sample', person: 'Person', item: 'Item', unknownPerson: 'Unknown person', remove: 'Remove filter',
  clear: 'Clear filters', invalidFilters: 'These filters are not valid. Clear them to see the log.',
  loading: 'Loading activity…', empty: 'No activity has been recorded yet.', noMatches: 'No activity matches these filters.',
  listLabel: 'Activity entries', time: 'Time', what: 'What happened', details: 'Details', showDetails: 'Show details', hideDetails: 'Hide details',
  loadOlder: 'Load older', loadingOlder: 'Loading older entries…', added: '{count} older entries added.', end: 'There is nothing older.',
  notSignedIn: 'Not signed in', commandLine: 'Command line', system: 'System', failed: 'Failed', userNumber: 'Account #{id}', none: '—',
  field: 'Field', oldValue: 'Old value', newValue: 'New value', value: 'Value', yes: 'Yes', no: 'No',
  active: 'Active', inactive: 'Inactive', deletedResult: 'Deleted',
}

const groups = {
  en: { sign_in: 'Sign-in', account: 'Own account', user: 'User management', sample: 'Samples', import: 'Import', export: 'Export' },
  th: { sign_in: 'การเข้าสู่ระบบ', account: 'บัญชีของตนเอง', user: 'การจัดการผู้ใช้', sample: 'ตัวอย่าง', import: 'การนำเข้า', export: 'การส่งออก' },
}

/** `{…}` is filled from the entry's metadata. */
const actions = {
  en: {
    'auth.sign_in': 'Signed in with {method}', 'auth.sign_in_failed': 'Sign-in with {method}: {reason}', 'auth.sign_out': 'Signed out',
    'account.google_linked': 'Linked a Google account', 'account.update': 'Edited their own account', 'account.password_change': 'Changed their password',
    'account.password_reset_request': 'Asked for a link to set a new password', 'account.password_reset': 'Set a new password with an emailed link',
    'account.temporary_password_cleared': 'Temporary password removed after Google sign-in',
    'user.create': 'Created an account', 'user.update': 'Changed an account', 'user.reset_password': 'Reset a password', 'user.delete': 'Deleted an account',
    'sample.create': 'Added a sample', 'sample.update': 'Edited a sample', 'sample.delete': 'Deleted a sample', 'sample.process_step': 'Moved a sample to "{step}"',
    'sample.process_step_back': 'Took a sample back from "{step}"',
    'sample.import_create': 'Added a sample by import', 'sample.import_overwrite': 'Replaced a sample by import',
    'sample.import_results': 'Imported results for a sample', 'sample.export_records': 'Exported records as {format} ({rows} rows)',
  },
  th: {
    'auth.sign_in': 'เข้าสู่ระบบด้วย{method}', 'auth.sign_in_failed': 'เข้าสู่ระบบด้วย{method}: {reason}', 'auth.sign_out': 'ออกจากระบบ',
    'account.google_linked': 'เชื่อมบัญชี Google', 'account.update': 'แก้ไขบัญชีของตนเอง', 'account.password_change': 'เปลี่ยนรหัสผ่านของตนเอง',
    'account.password_reset_request': 'ขอลิงก์ตั้งรหัสผ่านใหม่', 'account.password_reset': 'ตั้งรหัสผ่านใหม่ด้วยลิงก์จากอีเมล',
    'account.temporary_password_cleared': 'ยกเลิกรหัสผ่านชั่วคราวหลังเข้าสู่ระบบด้วย Google',
    'user.create': 'สร้างบัญชี', 'user.update': 'แก้ไขบัญชี', 'user.reset_password': 'รีเซ็ตรหัสผ่าน', 'user.delete': 'ลบบัญชี',
    'sample.create': 'เพิ่มตัวอย่าง', 'sample.update': 'แก้ไขตัวอย่าง', 'sample.delete': 'ลบตัวอย่าง', 'sample.process_step': 'เลื่อนตัวอย่างไปขั้น "{step}"',
    'sample.process_step_back': 'ถอยตัวอย่างจากขั้น "{step}"',
    'sample.import_create': 'เพิ่มตัวอย่างจากการนำเข้า', 'sample.import_overwrite': 'เขียนทับตัวอย่างจากการนำเข้า',
    'sample.import_results': 'นำเข้าผลตรวจของตัวอย่าง', 'sample.export_records': 'ส่งออกข้อมูลเป็น {format} ({rows} แถว)',
  },
}

const fields = {
  en: {
    food_feed_type: 'Food or feed', sub_type: 'Commodity / sub-type', region: 'Region', province: 'Province', district: 'District',
    collection_date: 'Collection date', purpose: 'Purpose', sample_type: 'Sample type', processing_type: 'Processing type', status: 'Status',
    screening_result: 'Screening result', collected_by: 'Collected by', additional_info: 'Notes', name: 'Name', email: 'Email address', role: 'Role',
    is_active: 'Account status', google_unlinked: 'Google link removed', process: 'Process step', test_id: 'Test ID', notes: 'Step notes', performed_by: 'Performed by',
    method: 'Sign-in method', reason: 'Reason', by: 'Through', was_temporary: 'Replaced a temporary password', expires_at: 'Temporary password expires',
    source: 'Made from', format: 'File format', data_scope: 'Data scope', row_count: 'Rows', toxin_columns: 'Toxin columns', aborted: 'Stopped early', everywhere: 'All devices',
    toxins_count: 'Toxin results', import_id: 'Import number', row_number: 'Row in the file', search: 'Search text', sort: 'Sort order', sample_ids_count: 'Selected samples',
    from: 'Start date', to: 'End date',
    recorded_by: 'Recorded by', recorded_by_id: 'Registered by', received_at: 'Received', created_at: 'Created', result_units: 'Result units', result_notes: 'Result notes',
  },
  th: {
    food_feed_type: 'อาหารหรืออาหารสัตว์', sub_type: 'ชนิดสินค้า / ชนิดย่อย', region: 'ภูมิภาค', province: 'จังหวัด', district: 'อำเภอหรือเขต',
    collection_date: 'วันที่เก็บตัวอย่าง', purpose: 'วัตถุประสงค์', sample_type: 'ประเภทตัวอย่าง', processing_type: 'ประเภทการแปรรูป', status: 'สถานะ',
    screening_result: 'ผลคัดกรอง', collected_by: 'ผู้เก็บตัวอย่าง', additional_info: 'หมายเหตุ', name: 'ชื่อ', email: 'อีเมล', role: 'บทบาท',
    is_active: 'สถานะบัญชี', google_unlinked: 'ยกเลิกการเชื่อม Google', process: 'ขั้นตอน', test_id: 'รหัสการทดสอบ', notes: 'หมายเหตุของขั้นตอน', performed_by: 'ผู้ดำเนินการ',
    method: 'วิธีเข้าสู่ระบบ', reason: 'สาเหตุ', by: 'ผ่าน', was_temporary: 'แทนที่รหัสผ่านชั่วคราว', expires_at: 'รหัสผ่านชั่วคราวหมดอายุ',
    source: 'ดำเนินการจาก', format: 'รูปแบบไฟล์', data_scope: 'ขอบเขตข้อมูล', row_count: 'จำนวนแถว', toxin_columns: 'จำนวนคอลัมน์สารพิษ', aborted: 'หยุดก่อนเสร็จ', everywhere: 'ทุกอุปกรณ์',
    toxins_count: 'จำนวนผลสารพิษ', import_id: 'เลขที่การนำเข้า', row_number: 'แถวในไฟล์', search: 'คำค้นหา', sort: 'การเรียงลำดับ', sample_ids_count: 'จำนวนตัวอย่างที่เลือก',
    from: 'วันที่เริ่ม', to: 'วันที่สิ้นสุด',
    recorded_by: 'ผู้บันทึก', recorded_by_id: 'ผู้ลงทะเบียน', received_at: 'วันที่รับตัวอย่าง', created_at: 'วันที่สร้างรายการ', result_units: 'หน่วยของผล', result_notes: 'หมายเหตุของผล',
  },
}

/** Codes stored as values: sign-in method and reason, where an action came from, export scope. */
const codes = {
  en: {
    password: 'password', google: 'Google', google_sign_in: 'Google sign-in', cli: 'Command line', api: 'Users page',
    wrong_password: 'wrong password', inactive: 'account is deactivated', temporary_password_expired: 'temporary password expired', no_password: 'account has no password',
    in_analysis: 'In analysis', own_samples: 'Own samples', me: 'The account that exported', lab_all_samples: 'All laboratory samples',
  },
  th: {
    password: 'รหัสผ่าน', google: ' Google', google_sign_in: 'การเข้าสู่ระบบด้วย Google', cli: 'บรรทัดคำสั่ง', api: 'หน้าผู้ใช้',
    wrong_password: 'รหัสผ่านไม่ถูกต้อง', inactive: 'บัญชีถูกปิดการใช้งาน', temporary_password_expired: 'รหัสผ่านชั่วคราวหมดอายุ', no_password: 'บัญชีไม่มีรหัสผ่าน',
    in_analysis: 'กำลังดำเนินการ', own_samples: 'ตัวอย่างของตนเอง', me: 'บัญชีที่ส่งออก', lab_all_samples: 'ตัวอย่างทั้งหมดของห้องปฏิบัติการ',
  },
}

type AuditText = Readonly<Record<keyof typeof en, string>>

export const auditCopy = {
  en,
  th: {
    title: 'ประวัติการใช้งาน', subtitle: 'ใครเข้าสู่ระบบ และใครแก้ไข นำเข้า หรือส่งออกอะไร เวลาเป็นเวลาประเทศไทย',
    filtersHeading: 'ตัวกรอง', groupsLegend: 'ประเภทกิจกรรม', dateFrom: 'ตั้งแต่วันที่', dateTo: 'ถึงวันที่', openCalendar: 'เปิดปฏิทิน',
    sampleId: 'รหัสตัวอย่าง', sampleIdHint: 'กด Enter เพื่อดูตัวอย่างเดียว', person: 'บุคคล', item: 'รายการ', unknownPerson: 'ไม่ทราบชื่อ', remove: 'เอาตัวกรองออก',
    clear: 'ล้างตัวกรอง', invalidFilters: 'ตัวกรองไม่ถูกต้อง ล้างตัวกรองเพื่อดูประวัติ',
    loading: 'กำลังโหลดประวัติ…', empty: 'ยังไม่มีการบันทึกกิจกรรม', noMatches: 'ไม่พบกิจกรรมที่ตรงกับตัวกรอง',
    listLabel: 'รายการกิจกรรม', time: 'เวลา', what: 'สิ่งที่เกิดขึ้น', details: 'รายละเอียด', showDetails: 'แสดงรายละเอียด', hideDetails: 'ซ่อนรายละเอียด',
    loadOlder: 'โหลดรายการเก่ากว่า', loadingOlder: 'กำลังโหลดรายการเก่ากว่า…', added: 'เพิ่มรายการเก่ากว่า {count} รายการแล้ว', end: 'ไม่มีรายการที่เก่ากว่านี้',
    notSignedIn: 'ยังไม่ได้เข้าสู่ระบบ', commandLine: 'บรรทัดคำสั่ง', system: 'ระบบ', failed: 'ไม่สำเร็จ', userNumber: 'บัญชี #{id}', none: '—',
    field: 'ช่อง', oldValue: 'ค่าเดิม', newValue: 'ค่าใหม่', value: 'ค่า', yes: 'ใช่', no: 'ไม่',
    active: 'ใช้งานอยู่', inactive: 'ปิดการใช้งาน', deletedResult: 'ถูกลบ',
  },
} as const satisfies Record<Locale, AuditText>

export const auditGroupCopy = groups satisfies Record<Locale, Record<string, string>>
export const auditActionCopy = actions satisfies Record<Locale, Record<string, string>>
export const auditFieldCopy = fields satisfies Record<Locale, Record<string, string>>
export const auditCodeCopy = codes satisfies Record<Locale, Record<string, string>>

/** A code from the server in the reader's language; one this build does not know is shown as sent. */
export function translate(table: Readonly<Record<string, string>>, code: string): string {
  return table[code] ?? code
}
