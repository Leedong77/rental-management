// 홈택스 "전자세금계산서 목록조회" 엑셀 → 발급 내역 목록
// 홈택스 엑셀은 위쪽에 조회조건 줄이 있고, 그 아래 제목 줄이 나온다.
// 공급자/공급받는자 칸에 "상호", "대표자명" 같은 같은 이름이 두 번 나오므로
// 사업자등록번호 칸의 위치를 기준으로 어느 쪽 칸인지 구분한다.
import XLSX from 'xlsx';
import { readWorkbook, clean, toNumber, toDate } from './bank.js';

const digits = (v) => String(v ?? '').replace(/\D/g, '');

export function parseHometaxFile(buffer) {
  const wb = readWorkbook(buffer);
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
    const result = parseRows(rows);
    if (result) return result;
  }
  throw new Error('홈택스 세금계산서 목록을 찾지 못했습니다. "작성일자", "승인번호", "공급받는자 등록번호" 열이 있는지 확인하세요.');
}

// 제목이 두 행이면 위쪽의 공급자/공급받는자 구분과 아래 열 이름을 합친다.
// 데이터 행을 제목으로 소비하지 않도록 날짜나 승인번호 값이 있는 행은 합치지 않는다.
function headerAt(rows, i) {
  const top = rows[i].map(clean);
  const lower = (rows[i + 1] || []).map(clean);
  const hasDate = (cells) => cells.some((c) => c.startsWith('작성일'));
  const hasApproval = (cells) => cells.some((c) => c.includes('승인번호'));
  if (!hasDate(top) && !hasApproval(top)) return null;
  const date = top.findIndex((c) => c.startsWith('작성일'));
  const approval = top.findIndex((c) => c.includes('승인번호'));
  const twoRows = lower.some((c) => /^(사업자)?등록번호$/.test(c) || /^(공급자|공급받는자).*등록번호/.test(c)
    || c === '승인번호' || c.startsWith('작성일'))
    && (!lower[date] || lower[date].startsWith('작성일'))
    && (!lower[approval] || lower[approval] === '승인번호');
  const h = twoRows ? top.map((c, j) => {
    const sub = lower[j];
    if (!sub || c === sub) return c;
    if (/^(공급자|공급받는자)(사업자)?$/.test(c) && /^(사업자)?등록번호$/.test(sub)) {
      return c + sub;
    }
    return c || sub;
  }) : top;
  if (!hasDate(h) || !hasApproval(h)) return null;
  return { h, start: i + (twoRows ? 2 : 1) };
}

function parseRows(rows) {
  let header;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    header = headerAt(rows, i);
    if (header) break;
  }
  if (!header) return null;
  const { h, start } = header;

  const find = (test, from = 0) => {
    for (let i = from; i < h.length; i++) if (test(h[i])) return i;
    return -1;
  };

  const col = {
    date: find((c) => c.startsWith('작성일')),
    approval: find((c) => c.includes('승인번호')),
    supplierNo: find((c) => c.includes('공급자') && !c.includes('받는') && c.includes('등록번호')),
    buyerNo: find((c) => c.includes('공급받는자') && c.includes('등록번호')),
    total: find((c) => c.startsWith('합계금액') || c === '합계'),
    supply: find((c) => c === '공급가액' || c.startsWith('공급가액')),
    vat: find((c) => c === '세액' || c.startsWith('세액')),
    kind: find((c) => c.includes('종류')),
    category: find((c) => c.includes('분류')),
    note: find((c) => c === '비고'),
  };
  // 공급받는자 사업자번호 칸 바로 뒤의 "상호"/"대표자명"이 공급받는자 것
  col.buyerName = col.buyerNo >= 0 ? find((c) => c.startsWith('상호'), col.buyerNo + 1) : -1;
  col.buyerCeo = col.buyerNo >= 0 ? find((c) => c.startsWith('대표자'), col.buyerNo + 1) : -1;
  col.buyerEmail = find((c) => c.includes('공급받는자') && c.includes('이메일'));
  if (col.buyerNo < 0) {
    // 매출 목록만 있는 간단한 양식: "등록번호"가 하나뿐이면 그게 공급받는자
    const numbers = h.filter((c) => c.includes('등록번호'));
    if (numbers.length !== 1 || !/^(사업자)?등록번호$/.test(numbers[0])) return null;
    col.buyerNo = h.indexOf(numbers[0]);
    col.buyerName = find((c) => c.startsWith('상호'));
  }
  if (col.approval < 0 || col.date < 0 || col.buyerNo < 0) return null;

  const out = [];
  for (const r of rows.slice(start)) {
    const approval_no = String(r[col.approval] ?? '').trim();
    const issue_date = toDate(r[col.date]);
    if (!approval_no || !issue_date) continue;
    const supply = toNumber(r[col.supply]);
    const vat = toNumber(r[col.vat]);
    out.push({
      approval_no,
      issue_date,
      supplier_biz_no: col.supplierNo >= 0 ? digits(r[col.supplierNo]) : '',
      buyer_biz_no: digits(r[col.buyerNo]),
      buyer_name: col.buyerName >= 0 ? String(r[col.buyerName] ?? '').trim() : '',
      buyer_ceo: col.buyerCeo >= 0 ? String(r[col.buyerCeo] ?? '').trim() : '',
      buyer_email: col.buyerEmail >= 0 ? String(r[col.buyerEmail] ?? '').trim() : '',
      supply,
      vat,
      total: col.total >= 0 ? toNumber(r[col.total]) : supply + vat,
      // "종류"(일반/수정)와 "분류"(세금계산서/수정세금계산서)를 합쳐서 수정 여부 판단에 씀
      kind: [col.kind, col.category].filter((i) => i >= 0).map((i) => String(r[i] ?? '').trim()).join(' '),
      note: col.note >= 0 ? String(r[col.note] ?? '').trim() : '',
    });
  }
  return out;
}
