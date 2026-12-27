import { expect, it } from 'vitest'
import { importCopy } from './importCopy'

it('keeps both languages populated and exposes the scientific meaning of blank results', () => {
  expect(Object.keys(importCopy.en).sort()).toEqual(Object.keys(importCopy.th).sort())
  expect(Object.values(importCopy.en).every(Boolean)).toBe(true)
  expect(Object.values(importCopy.th).every(Boolean)).toBe(true)
  expect(importCopy.en.updateHelp).toContain('<LOD')
  expect(importCopy.th.updateHelp).toContain('<LOD')
  expect(importCopy.en.createHelp).toBe('Include Sample ID, commodity and province. Region is optional: leave it blank and the province sets it, the same as the add-sample form. Province names can be Thai or English, and a filled region must be the one the province belongs to. The template has the sample details only. To include lab results, add one column for each toxin you tested, named with its code, such as AFB1. A blank cell in a toxin column is saved as <LOD, and a sample with toxin columns becomes Completed.')
  expect(importCopy.th.createHelp).toBe('ระบุรหัสตัวอย่าง ชนิดสินค้า และจังหวัด ไม่ต้องกรอกภูมิภาค หากเว้นว่างระบบจะใช้ภูมิภาคของจังหวัดเหมือนฟอร์มเพิ่มตัวอย่าง ชื่อจังหวัดใช้ภาษาไทยหรืออังกฤษก็ได้ หากกรอกภูมิภาค ต้องตรงกับจังหวัด แม่แบบมีเฉพาะรายละเอียดตัวอย่าง หากต้องการใส่ผลตรวจ ให้เพิ่มหนึ่งคอลัมน์ต่อสารพิษหนึ่งชนิดที่ตรวจ โดยตั้งชื่อคอลัมน์ด้วยรหัสของสาร เช่น AFB1 ช่องว่างในคอลัมน์สารพิษจะบันทึกเป็น <LOD และตัวอย่างที่มีคอลัมน์สารพิษจะมีสถานะเสร็จแล้ว')
  expect(importCopy.en.ignoredColumns).toBe('Columns with values that will not be imported')
  expect(importCopy.th.ignoredColumns).toBe('คอลัมน์ที่มีค่าไม่ถูกนำเข้า')
  expect(importCopy.en.ignoredColumnsHelp).toBe('If a toxin you tested is listed here, check how its column name is spelled and that it has only one column. A name like col_3 means that the third column has no name.')
  expect(importCopy.th.ignoredColumnsHelp).toBe('หากมีสารพิษที่ตรวจอยู่ในรายการนี้ ให้ตรวจตัวสะกดของชื่อคอลัมน์ และดูว่าสารนั้นมีเพียงคอลัมน์เดียว ชื่ออย่าง col_3 หมายถึงคอลัมน์ที่สามซึ่งไม่มีชื่อ')
  expect(importCopy.en.blankCells).toBe('I understand that blank toxin cells are saved as <LOD (not detected). The rows that passed have {count}.')
  expect(importCopy.th.blankCells).toBe('รับทราบว่าช่องสารพิษที่ว่างจะบันทึกเป็น <LOD (ตรวจไม่พบ) แถวที่ผ่านการตรวจมี {count} ช่อง')
  expect(importCopy.en.blankCellsNote).toBe('If a toxin was not tested, delete its column from the file and check the file again.')
  expect(importCopy.th.blankCellsNote).toBe('หากไม่ได้ตรวจสารใด ให้ลบคอลัมน์ของสารนั้นออกจากไฟล์ แล้วตรวจไฟล์อีกครั้ง')
})
