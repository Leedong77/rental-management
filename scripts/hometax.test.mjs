import { test } from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { parseHometaxFile } from '../server/hometax.js';

function parse(rows, merges = []) {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!merges'] = merges.map((range) => XLSX.utils.decode_range(range));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '매출');
  return parseHometaxFile(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
}
const data = ['2026-01-01', 'TEST-001', '123-45-00000', '가상건물', '999-99-00000', '가상임차인', 10000, 1000];
test('두 줄 병합 제목에서 공급자와 공급받는자를 구분한다', () => {
  const [row] = parse([
    ['작성일자', '승인번호', '공급자', '', '공급받는자', '', '공급가액', '세액'],
    ['', '', '사업자등록번호', '상호', '사업자등록번호', '상호'], data,
  ], ['A1:A2', 'B1:B2', 'C1:D1', 'E1:F1']);
  assert.equal(row.buyer_biz_no, '9999900000');
  assert.equal(row.supplier_biz_no, '1234500000');
  assert.equal(row.buyer_name, '가상임차인');
  assert.equal(row.total, 11000);
});
test('공급자 번호를 임차인 번호로 대체하지 않는다', () => {
  assert.throws(() => parse([['작성일자','승인번호','공급자사업자등록번호'], data.slice(0, 3)]), /등록번호/);
});
test('간편 매출 목록의 단일 등록번호를 유지한다', () => {
  const [row] = parse([['작성일자','승인번호','등록번호','상호'], data.slice(0,4)]);
  assert.equal(row.buyer_biz_no, '1234500000');
});
test('작성일과 승인번호가 다른 행에 있는 제목도 읽는다', () => {
  const [row] = parse([['작성일자','','공급받는자'],['','승인번호','등록번호'],data.slice(0,3)]);
  assert.equal(row.approval_no, 'TEST-001');
  assert.equal(row.buyer_biz_no, '1234500000');
});
test('두 등록번호의 주체가 불분명하면 첫 칸으로 추측하지 않는다', () => {
  assert.throws(() => parse([['작성일자','승인번호','등록번호','상호','등록번호'],data]), /등록번호/);
});

