import type { Locale } from '../../shared/i18n/locale'

const en = {
  title: 'My account', subtitle: 'Your profile, password and display preferences.',
  loading: 'Loading your account…', loadFailed: 'Could not load your account.', retry: 'Try again',
  signIn: 'Sign in',
  profile: 'Profile', name: 'Name', email: 'Email address', role: 'Role', saveName: 'Save name', saving: 'Saving…',
  profileNote: 'Only an administrator can change your email address or role.',
  nameSaved: 'Your name was saved.',
  passwordTitle: 'Change password', setPasswordTitle: 'Set a password',
  passwordIntro: 'Choose a new password. Other devices where you are signed in will be signed out.',
  setPasswordIntro: 'This account signs in with Google and has no password yet. Set one if you also want to sign in with your email address.',
  currentPassword: 'Current password', newPassword: 'New password', repeatPassword: 'Repeat new password',
  passwordRule: 'At least 12 characters, up to 128. Do not use your name or the first part of your email address.',
  showPasswords: 'Show passwords', required: 'required',
  changePassword: 'Change password', setPassword: 'Set password', savingPassword: 'Saving…',
  passwordChanged: 'Your password was changed. You stay signed in here; every other device was signed out.',
  passwordSet: 'Your password was set. You stay signed in here; every other device was signed out.',
  google: 'Google sign-in', googleConnected: 'Connected as {email}.', googleNotConnected: 'Not connected.',
  googleNote: 'If this is a Gmail address or belongs to an organization that uses Google Workspace, your Google account links itself the first time you sign in with Google using it. An administrator can unlink it by changing your email address.',
  devices: 'Signed-in devices',
  devicesNote: 'Signing out ends only the device you do it on. If you lost a device or used a shared computer, sign out of all devices. You will be signed out here too.',
  signOutEverywhere: 'Sign out of all devices', signingOut: 'Signing out…',
  preferences: 'Preferences', language: 'Language', theme: 'Dark theme', themeOn: 'On', themeOff: 'Off',
  forcedTitle: 'Set your own password', forcedIntro: 'You signed in with a temporary password. Choose your own password to continue. Other pages stay locked until you do, and other devices are signed out.',
  temporaryHint: 'The temporary password an administrator gave you.',
  signOut: 'Sign out', forcedSetup: 'Display and sign-out',
  errMissing: 'This field is required.', errIncorrect: 'This is not your current password.',
  errShort: 'Use at least 12 characters.', errLong: 'Use at most 128 characters.',
  errSimilar: 'Too similar to your name, your email address or your current password.',
  errMismatch: 'The two passwords do not match.', errInvalid: 'This value cannot be saved.',
}

type AccountCopy = Readonly<Record<keyof typeof en, string>>

export const accountCopy = {
  en,
  th: {
    title: 'บัญชีของฉัน', subtitle: 'โปรไฟล์ รหัสผ่าน และการตั้งค่าการแสดงผลของคุณ',
    loading: 'กำลังโหลดบัญชี…', loadFailed: 'โหลดข้อมูลบัญชีไม่สำเร็จ', retry: 'ลองอีกครั้ง',
    signIn: 'เข้าสู่ระบบ',
    profile: 'โปรไฟล์', name: 'ชื่อ', email: 'อีเมล', role: 'บทบาท', saveName: 'บันทึกชื่อ', saving: 'กำลังบันทึก…',
    profileNote: 'เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยนอีเมลหรือบทบาทของคุณได้',
    nameSaved: 'บันทึกชื่อของคุณแล้ว',
    passwordTitle: 'เปลี่ยนรหัสผ่าน', setPasswordTitle: 'ตั้งรหัสผ่าน',
    passwordIntro: 'ตั้งรหัสผ่านใหม่ อุปกรณ์อื่นที่คุณเข้าสู่ระบบอยู่จะถูกออกจากระบบ',
    setPasswordIntro: 'บัญชีนี้เข้าสู่ระบบด้วย Google และยังไม่มีรหัสผ่าน ตั้งรหัสผ่านไว้หากต้องการเข้าสู่ระบบด้วยอีเมลด้วย',
    currentPassword: 'รหัสผ่านปัจจุบัน', newPassword: 'รหัสผ่านใหม่', repeatPassword: 'พิมพ์รหัสผ่านใหม่อีกครั้ง',
    passwordRule: 'อย่างน้อย 12 ตัวอักษร และไม่เกิน 128 ตัวอักษร ห้ามใช้ชื่อของคุณหรือส่วนหน้าของอีเมล',
    showPasswords: 'แสดงรหัสผ่าน', required: 'จำเป็น',
    changePassword: 'เปลี่ยนรหัสผ่าน', setPassword: 'ตั้งรหัสผ่าน', savingPassword: 'กำลังบันทึก…',
    passwordChanged: 'เปลี่ยนรหัสผ่านแล้ว คุณยังอยู่ในระบบบนอุปกรณ์นี้ ส่วนอุปกรณ์อื่นถูกออกจากระบบทั้งหมด',
    passwordSet: 'ตั้งรหัสผ่านแล้ว คุณยังอยู่ในระบบบนอุปกรณ์นี้ ส่วนอุปกรณ์อื่นถูกออกจากระบบทั้งหมด',
    google: 'การเข้าสู่ระบบด้วย Google', googleConnected: 'เชื่อมต่อกับ {email}', googleNotConnected: 'ยังไม่ได้เชื่อมต่อ',
    googleNote: 'หากอีเมลนี้เป็น Gmail หรืออยู่ในองค์กรที่ใช้ Google Workspace บัญชี Google จะเชื่อมกับบัญชีนี้เองเมื่อคุณเข้าสู่ระบบด้วย Google ด้วยอีเมลนี้เป็นครั้งแรก ผู้ดูแลระบบยกเลิกการเชื่อมได้โดยเปลี่ยนอีเมลของคุณ',
    devices: 'อุปกรณ์ที่เข้าสู่ระบบ',
    devicesNote: 'การออกจากระบบมีผลเฉพาะอุปกรณ์ที่กดเท่านั้น หากทำอุปกรณ์หายหรือเคยใช้เครื่องสาธารณะ ให้ออกจากระบบทุกอุปกรณ์ อุปกรณ์นี้จะออกจากระบบด้วย',
    signOutEverywhere: 'ออกจากระบบทุกอุปกรณ์', signingOut: 'กำลังออกจากระบบ…',
    preferences: 'การตั้งค่า', language: 'ภาษา', theme: 'ธีมมืด', themeOn: 'เปิด', themeOff: 'ปิด',
    forcedTitle: 'ตั้งรหัสผ่านของคุณเอง', forcedIntro: 'คุณเข้าสู่ระบบด้วยรหัสผ่านชั่วคราว กรุณาตั้งรหัสผ่านของคุณเองเพื่อดำเนินการต่อ หน้าอื่นจะใช้งานไม่ได้จนกว่าจะตั้งเสร็จ และอุปกรณ์อื่นจะถูกออกจากระบบ',
    temporaryHint: 'รหัสผ่านชั่วคราวที่ผู้ดูแลระบบให้คุณ',
    signOut: 'ออกจากระบบ', forcedSetup: 'การแสดงผลและออกจากระบบ',
    errMissing: 'จำเป็นต้องกรอกช่องนี้', errIncorrect: 'รหัสผ่านปัจจุบันไม่ถูกต้อง',
    errShort: 'ใช้อย่างน้อย 12 ตัวอักษร', errLong: 'ใช้ไม่เกิน 128 ตัวอักษร',
    errSimilar: 'คล้ายกับชื่อ อีเมล หรือรหัสผ่านปัจจุบันของคุณมากเกินไป',
    errMismatch: 'รหัสผ่านทั้งสองช่องไม่ตรงกัน', errInvalid: 'ไม่สามารถบันทึกค่านี้ได้',
  },
} as const satisfies Record<Locale, AccountCopy>

/** Server and client field error codes → message key. Unknown codes fall back to the server's own message. */
export const accountErrorKeys = {
  MISSING_REQUIRED_FIELD: 'errMissing',
  INCORRECT_PASSWORD: 'errIncorrect',
  PASSWORD_TOO_SHORT: 'errShort',
  PASSWORD_TOO_LONG: 'errLong',
  PASSWORD_TOO_SIMILAR: 'errSimilar',
  PASSWORD_MISMATCH: 'errMismatch',
  VALIDATION_ERROR: 'errInvalid',
} as const satisfies Record<string, keyof typeof en>

export function fillEmail(template: string, email: string): string {
  return template.replace('{email}', email)
}
