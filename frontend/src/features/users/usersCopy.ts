import { roleLabel, type Locale } from '../../shared/i18n/locale'
import type { userRoles } from './usersApi'

type RoleHelp = Record<(typeof userRoles)[number], string>
const labRoleHelp = 'Can add samples and edit, import results for, and view all lab samples.'
const labRoleHelpTh = 'เพิ่มตัวอย่าง และดู แก้ไข หรือนำเข้าผลตรวจของตัวอย่างทั้งห้องปฏิบัติการได้'

const en = {
  title: 'User Management', subtitle: 'Create and manage user accounts, roles, and access to the system.',
  addUser: 'Add user', search: 'Search', searchPlaceholder: 'Search by name or email...', role: 'Role', allRoles: 'All roles',
  status: 'Status', allStatuses: 'All statuses', clear: 'Clear filters', filtersHeading: 'Filters',
  statusLabels: { active: 'Active', inactive: 'Inactive' },
  roleHelp: {
    administrator: 'Can manage accounts, view activity and perform all sample actions.',
    head_researcher: labRoleHelp,
    researcher: labRoleHelp,
    research_assistant: 'Can add samples, view all lab samples, and edit or import results for their own samples.',
    user: 'Can view the home page, guide and public dashboard.',
  } satisfies RoleHelp,
  name: 'Name', email: 'Email address', user: 'User', signInState: 'Sign-in method', samples: 'Samples', memberSince: 'Member since', actions: 'Actions',
  statusGroup: 'Account status of {name}',
  kpiSummary: 'Account summary',
  kpis: {
    total: 'Total User',
    active: 'Active User',
    inactive: 'Inactive User',
    researchers: roleLabel('researcher', 'en'),
  },
  signInPending: 'Temporary password', signInPassword: 'Password', signInGoogle: 'Google', signInNone: 'No sign-in method', signInNoneHint: 'Reset the password so they can sign in.',
  edit: 'Edit', resetPassword: 'Reset password', delete: 'Delete',
  myAccount: 'My account', viewActivity: 'View activity', yourAccount: 'You',
  loading: 'Loading users…', empty: 'There are no users yet.', noMatches: 'No users match these filters.', emptyHint: 'Add the first account to get started.', noMatchesHint: 'Try another search, role or status.', resetFilters: 'Reset filters',
  invalidFilters: 'These filters are not valid. Clear them to see the list.',

  signIn: 'Sign in', missing: 'This user no longer exists. The list has been refreshed.',

  showingRange: 'Showing {start}–{end} of {total} users', page: 'Page', previous: 'Previous', next: 'Next', rowsPerPage: 'Rows per page', updating: 'Updating…',
  listLabel: 'Users list',
  createTitle: 'Add user', editTitle: 'Edit user', required: 'required', create: 'Create user', saveChanges: 'Save changes', saving: 'Saving…',
  cancel: 'Cancel', nothingChanged: 'Nothing has changed yet.', summaryTitle: 'Check these fields before saving',
  selfHint: 'This is your own account. You can change your name here. Another administrator has to change your email address or role.',
  sessionNote: 'Changing the email address or the role signs this person out on every device.',
  emailNote: 'Changing the email address also unlinks their Google account. Someone who only signs in with Google will need a password reset afterwards.',
  errMissing: 'This field is required.', errEmail: 'Enter a valid email address.', errDuplicate: 'An account with this email address already exists.',
  errEnum: 'Choose one of the listed values.', errInvalid: 'This value cannot be saved.', errNoChanges: 'There are no changes to save.',
  conflictTitle: 'Someone else changed this user first',
  conflictBody: 'Your input is still in the form. Reload the latest version to keep editing; reloading replaces your unsaved changes.',
  reload: 'Reload latest',
  ruleHasActivity: 'This account has samples or history, so it cannot be deleted. Deactivate it instead.',
  ruleSelf: 'You cannot do this to your own account.',
  confirmCancel: 'Cancel', working: 'Working…',
  resetTitle: 'Reset password for {name}?',
  resetBody: '{name} is signed out on every device. A new temporary password is shown once for you to hand over; it replaces the current password. Their samples do not change.',
  resetConfirm: 'Reset password',
  deactivateTitle: 'Deactivate {name}?',
  deactivateBody: '{name} is signed out on every device and cannot sign in. Their samples and history stay as they are. You can reactivate the account later.',
  deactivateConfirm: 'Deactivate',
  reactivateTitle: 'Reactivate {name}?', reactivateBody: '{name} can sign in again with Google or their password. If that password was temporary and has expired, reset it. Nothing else changes.',
  reactivateConfirm: 'Reactivate',
  deleteTitle: 'Delete {name}?',
  deleteBody: 'The account {email} is removed for good. Only an account that was never used can be deleted, so no samples or history are affected. This cannot be undone.',
  deleteConfirm: 'Delete user',
  noticeSaved: '{name} was saved.', noticeDeactivated: '{name} was deactivated.', noticeReactivated: '{name} was reactivated.', noticeDeleted: '{name} was deleted.',
  noticeCreated: '{name} was created.', noticeReset: 'The password of {name} was reset.',
  tempCreatedTitle: 'User created', tempResetTitle: 'Password reset',
  tempIntro: 'Give this temporary password to {name} through a safe channel. It works until {expires} and must be replaced at the first sign-in.',
  tempOnce: 'This is the only time it is shown. It cannot be shown again; reset the password if it gets lost.',
  tempLabel: 'Temporary password', copy: 'Copy password', copied: 'Copied to the clipboard.', copyFailed: 'Could not copy. Select the password and copy it yourself.',
  close: 'Close', keepOpen: 'Copy the password first, or press Close.',
}

type UsersCopy = { [Key in keyof typeof en]: (typeof en)[Key] extends string ? string : (typeof en)[Key] }

export const usersCopy = {
  en,
  th: {
    title: 'จัดการผู้ใช้', subtitle: 'สร้างและจัดการบัญชีผู้ใช้ บทบาท และสิทธิ์การเข้าถึงระบบ',
    addUser: 'เพิ่มผู้ใช้', search: 'ค้นหา', searchPlaceholder: 'ค้นหาด้วยชื่อหรืออีเมล...', role: 'บทบาท', allRoles: 'ทุกบทบาท',
    status: 'สถานะ', allStatuses: 'ทุกสถานะ', clear: 'ล้างตัวกรอง', filtersHeading: 'ตัวกรอง',
    statusLabels: { active: 'ใช้งานอยู่', inactive: 'ปิดการใช้งาน' },
    roleHelp: {
      administrator: 'จัดการบัญชี ดูประวัติการใช้งาน และดำเนินการกับตัวอย่างได้ทุกอย่าง',
      head_researcher: labRoleHelpTh,
      researcher: labRoleHelpTh,
      research_assistant: 'เพิ่มตัวอย่าง ดูตัวอย่างทั้งห้องปฏิบัติการ และแก้ไขหรือนำเข้าผลตรวจของตัวอย่างที่ตนบันทึกได้',
      user: 'ดูหน้าแรก คู่มือ และแดชบอร์ดสาธารณะได้',
    },
    name: 'ชื่อ', email: 'อีเมล', user: 'ผู้ใช้', signInState: 'วิธีเข้าสู่ระบบ', samples: 'ตัวอย่าง', memberSince: 'เป็นสมาชิกตั้งแต่', actions: 'การดำเนินการ',
    statusGroup: 'สถานะบัญชีของ {name}',
    kpiSummary: 'สรุปบัญชีผู้ใช้',
    kpis: {
      total: 'ผู้ใช้ทั้งหมด',
      active: 'ผู้ใช้ที่ใช้งานอยู่',
      inactive: 'ผู้ใช้ที่ปิดการใช้งาน',
      researchers: roleLabel('researcher', 'th'),
    },
    signInPending: 'รอตั้งรหัสผ่านใหม่', signInPassword: 'รหัสผ่าน', signInGoogle: 'Google', signInNone: 'ไม่มีวิธีเข้าสู่ระบบ', signInNoneHint: 'รีเซ็ตรหัสผ่านเพื่อให้ผู้ใช้เข้าสู่ระบบได้',
    edit: 'แก้ไข', resetPassword: 'รีเซ็ตรหัสผ่าน', delete: 'ลบ',
    myAccount: 'บัญชีของฉัน', viewActivity: 'ดูประวัติการใช้งาน', yourAccount: 'คุณ',
    loading: 'กำลังโหลดผู้ใช้…', empty: 'ยังไม่มีผู้ใช้', noMatches: 'ไม่พบผู้ใช้ที่ตรงกับตัวกรอง', emptyHint: 'เพิ่มบัญชีแรกเพื่อเริ่มใช้งาน', noMatchesHint: 'ลองเปลี่ยนคำค้นหา บทบาท หรือสถานะ', resetFilters: 'ล้างตัวกรอง',
    invalidFilters: 'ตัวกรองไม่ถูกต้อง ล้างตัวกรองเพื่อดูรายการ',

    signIn: 'เข้าสู่ระบบ', missing: 'ไม่มีผู้ใช้นี้แล้ว รีเฟรชรายการให้แล้ว',

    showingRange: 'แสดง {start}–{end} จาก {total} ผู้ใช้', page: 'หน้า', previous: 'ก่อนหน้า', next: 'ถัดไป', rowsPerPage: 'แถวต่อหน้า', updating: 'กำลังอัปเดต…',
    listLabel: 'รายการผู้ใช้',
    createTitle: 'เพิ่มผู้ใช้', editTitle: 'แก้ไขผู้ใช้', required: 'จำเป็น', create: 'สร้างผู้ใช้', saveChanges: 'บันทึกการเปลี่ยนแปลง', saving: 'กำลังบันทึก…',
    cancel: 'ยกเลิก', nothingChanged: 'ยังไม่มีการเปลี่ยนแปลง', summaryTitle: 'ตรวจสอบช่องเหล่านี้ก่อนบันทึก',
    selfHint: 'นี่คือบัญชีของคุณเอง แก้ชื่อได้ที่นี่ ส่วนอีเมลและบทบาทต้องให้ผู้ดูแลระบบคนอื่นเป็นผู้เปลี่ยน',
    sessionNote: 'การเปลี่ยนอีเมลหรือบทบาทจะทำให้บุคคลนี้ถูกออกจากระบบทุกอุปกรณ์',
    emailNote: 'การเปลี่ยนอีเมลจะยกเลิกการเชื่อมบัญชี Google ของผู้ใช้ด้วย ผู้ที่เข้าสู่ระบบด้วย Google เพียงอย่างเดียวจะต้องได้รับการรีเซ็ตรหัสผ่านหลังจากนั้น',
    errMissing: 'จำเป็นต้องกรอกช่องนี้', errEmail: 'กรอกอีเมลให้ถูกต้อง', errDuplicate: 'มีบัญชีที่ใช้อีเมลนี้อยู่แล้ว',
    errEnum: 'เลือกจากค่าที่มีให้', errInvalid: 'ไม่สามารถบันทึกค่านี้ได้', errNoChanges: 'ไม่มีการเปลี่ยนแปลงที่ต้องบันทึก',
    conflictTitle: 'มีคนอื่นแก้ไขผู้ใช้นี้ไปก่อนแล้ว',
    conflictBody: 'ข้อมูลที่คุณกรอกยังอยู่ในฟอร์ม โหลดเวอร์ชันล่าสุดเพื่อแก้ไขต่อ การโหลดจะแทนที่สิ่งที่ยังไม่ได้บันทึก',
    reload: 'โหลดเวอร์ชันล่าสุด',
    ruleHasActivity: 'บัญชีนี้มีตัวอย่างหรือประวัติการใช้งาน จึงลบไม่ได้ ให้ปิดการใช้งานแทน',
    ruleSelf: 'คุณทำสิ่งนี้กับบัญชีของตัวเองไม่ได้',
    confirmCancel: 'ยกเลิก', working: 'กำลังดำเนินการ…',
    resetTitle: 'รีเซ็ตรหัสผ่านของ {name}?',
    resetBody: '{name} จะถูกออกจากระบบทุกอุปกรณ์ ระบบจะแสดงรหัสผ่านชั่วคราวใหม่ให้คุณเพียงครั้งเดียวเพื่อส่งมอบ และรหัสผ่านนี้จะแทนที่รหัสผ่านเดิม ตัวอย่างของผู้ใช้ไม่เปลี่ยนแปลง',
    resetConfirm: 'รีเซ็ตรหัสผ่าน',
    deactivateTitle: 'ปิดการใช้งาน {name}?',
    deactivateBody: '{name} จะถูกออกจากระบบทุกอุปกรณ์และเข้าสู่ระบบไม่ได้ ตัวอย่างและประวัติของผู้ใช้ยังอยู่เหมือนเดิม เปิดใช้งานบัญชีอีกครั้งได้ภายหลัง',
    deactivateConfirm: 'ปิดการใช้งาน',
    reactivateTitle: 'เปิดใช้งาน {name} อีกครั้ง?', reactivateBody: '{name} จะเข้าสู่ระบบได้อีกครั้งด้วย Google หรือรหัสผ่านของผู้ใช้ หากเป็นรหัสผ่านชั่วคราวที่หมดอายุแล้วให้รีเซ็ตใหม่ ไม่มีอย่างอื่นเปลี่ยนแปลง',
    reactivateConfirm: 'เปิดใช้งาน',
    deleteTitle: 'ลบ {name}?',
    deleteBody: 'บัญชี {email} จะถูกลบถาวร ลบได้เฉพาะบัญชีที่ไม่เคยถูกใช้งาน จึงไม่กระทบตัวอย่างหรือประวัติใด ๆ และย้อนกลับไม่ได้',
    deleteConfirm: 'ลบผู้ใช้',
    noticeSaved: 'บันทึก {name} แล้ว', noticeDeactivated: 'ปิดการใช้งาน {name} แล้ว', noticeReactivated: 'เปิดใช้งาน {name} อีกครั้งแล้ว', noticeDeleted: 'ลบ {name} แล้ว',
    noticeCreated: 'สร้าง {name} แล้ว', noticeReset: 'รีเซ็ตรหัสผ่านของ {name} แล้ว',
    tempCreatedTitle: 'สร้างผู้ใช้แล้ว', tempResetTitle: 'รีเซ็ตรหัสผ่านแล้ว',
    tempIntro: 'ส่งรหัสผ่านชั่วคราวนี้ให้ {name} ผ่านช่องทางที่ปลอดภัย ใช้ได้จนถึง {expires} และต้องเปลี่ยนเมื่อเข้าสู่ระบบครั้งแรก',
    tempOnce: 'ระบบแสดงรหัสผ่านนี้เพียงครั้งเดียว และแสดงซ้ำไม่ได้ หากทำหายให้รีเซ็ตรหัสผ่านใหม่',
    tempLabel: 'รหัสผ่านชั่วคราว', copy: 'คัดลอกรหัสผ่าน', copied: 'คัดลอกไปยังคลิปบอร์ดแล้ว', copyFailed: 'คัดลอกไม่สำเร็จ เลือกรหัสผ่านแล้วคัดลอกด้วยตนเอง',
    close: 'ปิด', keepOpen: 'คัดลอกรหัสผ่านก่อน หรือกดปุ่มปิด',
  },
} as const satisfies Record<Locale, UsersCopy>

export type UsersText = (typeof usersCopy)[Locale]

/** Field error codes of USER_INVALID (and the client's own checks) → message key. Unknown codes show the server's message. */
export const userErrorKeys = {
  MISSING_REQUIRED_FIELD: 'errMissing',
  INVALID_EMAIL: 'errEmail',
  DUPLICATE_EMAIL: 'errDuplicate',
  INVALID_ENUM: 'errEnum',
  VALIDATION_ERROR: 'errInvalid',
  NO_UPDATABLE_FIELDS: 'errNoChanges',
} as const satisfies Record<string, keyof typeof en>

/** 409 problem codes that explain a refused action. */
export const userRuleKeys = {
  USER_HAS_ACTIVITY: 'ruleHasActivity',
  SELF_CHANGE_FORBIDDEN: 'ruleSelf',
} as const satisfies Record<string, keyof typeof en>
