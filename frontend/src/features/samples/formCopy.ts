import type { Locale } from '../../shared/i18n/locale'

const en = {
  addTitle: 'Add sample', addSubtitle: 'Register one sample and, if you have them, its laboratory results.',
  editTitle: 'Edit sample', editSubtitle: 'Change the details or results. Only what you change is saved.',
  addSample: 'Add sample', edit: 'Edit', cancel: 'Cancel', required: 'required', optional: 'optional',
  create: 'Create sample', saveChanges: 'Save changes', saving: 'Saving…', nothingChanged: 'Nothing has changed yet.',
  sectionDetails: 'Sample details', sectionLocation: 'Location', sectionCollection: 'Collection', sectionResults: 'Mycotoxin results',
  sampleId: 'Sample ID', sampleIdHint: 'Leave blank to generate one automatically. IDs cannot start with TEST-.',
  sampleIdLocked: 'The sample ID cannot be changed.',
  subType: 'Commodity / sub-type', region: 'Region', province: 'Province', district: 'District',
  collectionDate: 'Collection date', collectionDateHint: 'Leave empty if unknown. It is never filled in automatically.',
  foodFeed: 'Food or feed', purpose: 'Purpose', sampleType: 'Sample type', processingType: 'Processing type',
  collectedBy: 'Collected by', notes: 'Notes', screening: 'Screening result', notSpecified: 'Not specified',
  chooseProvince: 'Choose a province', regionHint: 'Set automatically from the province.', notInList: 'not in the list',
  provinceNotInListHint: 'The saved province is not in the official list. It stays as it is unless you pick another one.',
  toxinsHint: 'Enter a number, <LOD or ND. Leave blank to skip a toxin. Decimals are saved exactly as typed.',
  toxinsHintEdit: 'Enter a number, <LOD or ND. Blank keeps the saved value. Decimals are saved exactly as typed.',
  toxinClearedHint: "Saved results can't be removed here. Enter <LOD or ND if not detected.",
  toxinsLoading: 'Loading the toxin list…', toxinsFailed: 'Could not load the toxin list, so results cannot be entered yet.', toxinsRetry: 'Try again',
  toxinsStoredNote: 'Saved with this sample but not editable here:',
  toxinPlaceholder: 'e.g. 0.00001 or <LOD', toxinUnit: 'µg/kg',
  summaryTitle: 'Check these fields before saving', generalTitle: 'The sample could not be saved',
  errMissing: 'This field is required.', errReserved: 'Sample IDs cannot start with TEST-.', errDuplicate: 'This sample ID already exists.',
  errEnum: 'Choose one of the listed values.', errDate: 'Enter a valid date.', errToxin: 'Enter a number, <LOD, or ND.',
  errRegionMismatch: 'The region does not match this province. Choose the province again.',
  errTooLong: 'This value is too long.', errText: 'This value contains characters that cannot be saved.',
  errToxinCode: 'This toxin is not recognised.', errToxinDuplicate: 'This toxin was entered twice.', errNoChanges: 'There are no changes to save.',
  conflictTitle: 'Someone else saved this sample first',
  conflictBody: 'Your input is still shown below. Reload the latest version to keep editing; reloading replaces your unsaved changes.',
  reload: 'Reload latest',
  expired: 'Your session has expired. Sign in again to continue.', signIn: 'Sign in',
  denied: 'You do not have permission to save this sample.', missing: 'This sample no longer exists.',
  failed: 'Could not save the sample. Try again.', requestId: 'Request ID',
  created: 'Sample {id} was created.', saved: 'Sample {id} was saved.', deleted: 'Sample {id} was deleted.',
  deleteSample: 'Delete', deleteTitle: 'Delete this sample?',
  deleteBody: 'Sample {id} and all of its mycotoxin results will be permanently deleted. This cannot be undone.',
  confirmDelete: 'Delete sample', deleting: 'Deleting…', deleteFailed: 'Could not delete the sample. Try again.',
  deleteDenied: 'Only administrators can delete samples.', deleteMissing: 'This sample was already deleted.',
  deleteExpired: 'Your session has expired. Sign in again to delete.',
  editNotAllowed: 'You can only edit samples that you recorded.',
  loadingForm: 'Loading sample…',
  flag: 'Flag for review', flagHint: 'A flagged sample keeps the Flagged status while its process steps advance. Clear the box to restore the status of its latest step.',
}

type FormCopy = { [Key in keyof typeof en]: string }

export const formCopy = {
  en,
  th: {
    addTitle: 'เพิ่มตัวอย่าง', addSubtitle: 'ลงทะเบียนตัวอย่างหนึ่งรายการ พร้อมผลตรวจในห้องปฏิบัติการ (ถ้ามี)',
    editTitle: 'แก้ไขตัวอย่าง', editSubtitle: 'แก้ไขรายละเอียดหรือผลตรวจ ระบบจะบันทึกเฉพาะสิ่งที่คุณเปลี่ยน',
    addSample: 'เพิ่มตัวอย่าง', edit: 'แก้ไข', cancel: 'ยกเลิก', required: 'จำเป็น', optional: 'ไม่บังคับ',
    create: 'สร้างตัวอย่าง', saveChanges: 'บันทึกการเปลี่ยนแปลง', saving: 'กำลังบันทึก…', nothingChanged: 'ยังไม่มีการเปลี่ยนแปลง',
    sectionDetails: 'รายละเอียดตัวอย่าง', sectionLocation: 'สถานที่', sectionCollection: 'การเก็บตัวอย่าง', sectionResults: 'ผลตรวจสารพิษจากเชื้อรา',
    sampleId: 'รหัสตัวอย่าง', sampleIdHint: 'เว้นว่างเพื่อให้ระบบสร้างให้อัตโนมัติ รหัสต้องไม่ขึ้นต้นด้วย TEST-',
    sampleIdLocked: 'ไม่สามารถเปลี่ยนรหัสตัวอย่างได้',
    subType: 'ชนิดสินค้า / ชนิดย่อย', region: 'ภูมิภาค', province: 'จังหวัด', district: 'อำเภอหรือเขต',
    collectionDate: 'วันที่เก็บตัวอย่าง', collectionDateHint: 'เว้นว่างได้หากไม่ทราบ ระบบจะไม่เติมให้อัตโนมัติ',
    foodFeed: 'อาหารหรืออาหารสัตว์', purpose: 'วัตถุประสงค์', sampleType: 'ประเภทตัวอย่าง', processingType: 'ประเภทการแปรรูป',
    collectedBy: 'ผู้เก็บตัวอย่าง', notes: 'หมายเหตุ', screening: 'ผลคัดกรอง', notSpecified: 'ไม่ระบุ',
    chooseProvince: 'เลือกจังหวัด', regionHint: 'ระบบกำหนดให้ตามจังหวัดที่เลือก', notInList: 'ไม่อยู่ในรายการ',
    provinceNotInListHint: 'จังหวัดที่บันทึกไว้ไม่อยู่ในรายการมาตรฐาน จะคงไว้ตามเดิมจนกว่าคุณจะเลือกจังหวัดอื่น',
    toxinsHint: 'กรอกตัวเลข <LOD หรือ ND เว้นว่างเพื่อข้ามสารพิษนั้น ทศนิยมจะถูกบันทึกตามที่พิมพ์ทุกตัวอักษร',
    toxinsHintEdit: 'กรอกตัวเลข <LOD หรือ ND เว้นว่างเพื่อคงค่าที่บันทึกไว้ ทศนิยมจะถูกบันทึกตามที่พิมพ์ทุกตัวอักษร',
    toxinClearedHint: 'ลบผลที่บันทึกไว้จากที่นี่ไม่ได้ หากตรวจแล้วไม่พบให้กรอก <LOD หรือ ND',
    toxinsLoading: 'กำลังโหลดรายชื่อสารพิษ…', toxinsFailed: 'โหลดรายชื่อสารพิษไม่สำเร็จ จึงยังกรอกผลตรวจไม่ได้', toxinsRetry: 'ลองอีกครั้ง',
    toxinsStoredNote: 'บันทึกไว้กับตัวอย่างนี้แต่แก้ไขจากที่นี่ไม่ได้:',
    toxinPlaceholder: 'เช่น 0.00001 หรือ <LOD', toxinUnit: 'µg/kg',
    summaryTitle: 'ตรวจสอบช่องเหล่านี้ก่อนบันทึก', generalTitle: 'บันทึกตัวอย่างไม่สำเร็จ',
    errMissing: 'จำเป็นต้องกรอกช่องนี้', errReserved: 'รหัสตัวอย่างต้องไม่ขึ้นต้นด้วย TEST-', errDuplicate: 'รหัสตัวอย่างนี้มีอยู่แล้ว',
    errEnum: 'เลือกค่าจากรายการ', errDate: 'กรอกวันที่ให้ถูกต้อง', errToxin: 'กรอกตัวเลข <LOD หรือ ND',
    errRegionMismatch: 'ภูมิภาคไม่ตรงกับจังหวัดนี้ เลือกจังหวัดอีกครั้ง',
    errTooLong: 'ค่านี้ยาวเกินไป', errText: 'ค่านี้มีอักขระที่ไม่สามารถบันทึกได้',
    errToxinCode: 'ไม่รู้จักสารพิษนี้', errToxinDuplicate: 'กรอกสารพิษนี้ซ้ำสองครั้ง', errNoChanges: 'ไม่มีการเปลี่ยนแปลงที่จะบันทึก',
    conflictTitle: 'มีผู้อื่นบันทึกตัวอย่างนี้ก่อนคุณ',
    conflictBody: 'ข้อมูลที่คุณกรอกยังแสดงอยู่ด้านล่าง โหลดเวอร์ชันล่าสุดเพื่อแก้ไขต่อ การโหลดใหม่จะแทนที่การเปลี่ยนแปลงที่ยังไม่บันทึก',
    reload: 'โหลดเวอร์ชันล่าสุด',
    expired: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง', signIn: 'เข้าสู่ระบบ',
    denied: 'คุณไม่มีสิทธิ์บันทึกตัวอย่างนี้', missing: 'ไม่พบตัวอย่างนี้แล้ว',
    failed: 'บันทึกตัวอย่างไม่สำเร็จ ลองอีกครั้ง', requestId: 'รหัสคำขอ',
    created: 'สร้างตัวอย่าง {id} แล้ว', saved: 'บันทึกตัวอย่าง {id} แล้ว', deleted: 'ลบตัวอย่าง {id} แล้ว',
    deleteSample: 'ลบ', deleteTitle: 'ลบตัวอย่างนี้หรือไม่',
    deleteBody: 'ตัวอย่าง {id} และผลตรวจสารพิษทั้งหมดจะถูกลบถาวร ไม่สามารถย้อนกลับได้',
    confirmDelete: 'ลบตัวอย่าง', deleting: 'กำลังลบ…', deleteFailed: 'ลบตัวอย่างไม่สำเร็จ ลองอีกครั้ง',
    deleteDenied: 'เฉพาะผู้ดูแลระบบเท่านั้นที่ลบตัวอย่างได้', deleteMissing: 'ตัวอย่างนี้ถูกลบไปแล้ว',
    deleteExpired: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้งเพื่อลบ',
    editNotAllowed: 'คุณแก้ไขได้เฉพาะตัวอย่างที่คุณบันทึกเอง',
    loadingForm: 'กำลังโหลดตัวอย่าง…',
    flag: 'ติดธงให้ตรวจสอบ', flagHint: 'ตัวอย่างที่ติดธงจะคงสถานะ "ต้องตรวจสอบ" แม้ขั้นตอนจะเดินหน้าต่อ เอาเครื่องหมายออกเพื่อคืนสถานะตามขั้นตอนล่าสุด',
  },
} satisfies Record<Locale, FormCopy>

export const choiceCopy = {
  en: {
    purpose: { research: 'Research', customer: 'Customer' },
    sample_type: { field: 'Field', market: 'Market', storage: 'Storage', export: 'Export' },
    processing_type: { raw: 'Raw', dried: 'Dried', milled: 'Milled', processed: 'Processed', fermented: 'Fermented' },
    screening_result: { positive: 'Positive', negative: 'Negative' },
  },
  th: {
    purpose: { research: 'งานวิจัย', customer: 'ลูกค้า' },
    sample_type: { field: 'แปลงเพาะปลูก', market: 'ตลาด', storage: 'คลังเก็บ', export: 'ส่งออก' },
    processing_type: { raw: 'ดิบ', dried: 'ตากแห้ง', milled: 'สี/บด', processed: 'แปรรูป', fermented: 'หมัก' },
    screening_result: { positive: 'ผลบวก', negative: 'ผลลบ' },
  },
} as const satisfies Record<Locale, Record<'purpose' | 'sample_type' | 'processing_type' | 'screening_result', Record<string, string>>>

/** Region names as the catalog spells them; unknown regions are shown as stored. Thai first, English in brackets. */
export const regionNames = {
  en: { Northern: 'Northern', Northeastern: 'Northeastern', Central: 'Central', Eastern: 'Eastern', Western: 'Western', Southern: 'Southern' },
  th: {
    Northern: 'ภาคเหนือ (Northern)', Northeastern: 'ภาคตะวันออกเฉียงเหนือ (Northeastern)', Central: 'ภาคกลาง (Central)',
    Eastern: 'ภาคตะวันออก (Eastern)', Western: 'ภาคตะวันตก (Western)', Southern: 'ภาคใต้ (Southern)',
  },
} as const satisfies Record<Locale, Readonly<Record<string, string>>>

/** Localized text for the server's field-level error codes; unknown codes fall back to the server message. */
export const errorCodeKeys = {
  MISSING_REQUIRED_FIELD: 'errMissing', RESERVED_SAMPLE_ID: 'errReserved', DUPLICATE_SAMPLE_ID: 'errDuplicate',
  INVALID_ENUM: 'errEnum', INVALID_DATE: 'errDate', INVALID_TOXIN_VALUE: 'errToxin', VALIDATION_ERROR: 'errTooLong',
  REGION_MISMATCH: 'errRegionMismatch', INVALID_TEXT: 'errText', INVALID_TOXIN_CODE: 'errToxinCode', DUPLICATE_TOXIN: 'errToxinDuplicate', NO_UPDATABLE_FIELDS: 'errNoChanges',
} as const satisfies Record<string, keyof FormCopy>

export function fillId(template: string, id: string): string {
  return template.replace('{id}', id)
}
