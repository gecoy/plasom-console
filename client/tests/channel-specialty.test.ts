import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectSpecialtyOptions, resolveTicketChannel } from '../src/console/tabs/tabUtils.ts'

test('resolveTicketChannel: ใช้ค่าที่หน้าเว็บบันทึกก่อน แล้วดูช่องทางจาก Botnoi', () => {
  assert.equal(resolveTicketChannel({ _channel: 'Walk-in' }, 'facebook'), 'Walk-in')
  assert.equal(resolveTicketChannel({}, 'facebook'), 'Facebook')
  assert.equal(resolveTicketChannel(null, 'Messenger'), 'Facebook')
  assert.equal(resolveTicketChannel({}, 'line'), 'LINE OA')
  assert.equal(resolveTicketChannel(undefined, undefined), 'LINE OA')
  assert.equal(resolveTicketChannel({ _channel: '  ' }, null), 'LINE OA')
})

test('collectSpecialtyOptions: แยกความถนัดเป็นตัวเลือก ไม่ซ้ำ และตัดค่าว่าง', () => {
  assert.deepEqual(collectSpecialtyOptions(['ล้างแอร์, ซ่อมแอร์', 'ซ่อมแอร์', null, 'ช่างประจำร้าน', ' ']), ['ซ่อมแอร์', 'ล้างแอร์'])
})
