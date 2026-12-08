// 은행 거래내역 엑셀(.xls/.xlsx/.csv) → 입금 거래 목록
// 은행마다 양식이 달라서, 칸 제목(거래일시/입금액/잔액 등)을 찾아 자동으로 인식한다.
import XLSX from 'xlsx';
import * as cptable from 'xlsx/dist/cpexcel.full.mjs';
import crypto from 'node:crypto';

// 구형 .xls(EUC-KR, 코드페이지 949)의 한글을 읽으려면 코드페이지 표를 직접 넣어 줘야 한다
XLSX.set_cptable(cptable);

const DATE_H = /(거래일시|거래일자|거래일|일자|일시|날짜)/;
const DEPOSIT_H = /(입금액|입금금액|맡기신금액|입금\(원\)|^입금$|받은금액)/;
const WITHDRAW_H = /(출금|찾으신|지급)/;
const BALANCE_H = /잔액/;
const SKIP_H = /(거래점|취급점|처리점|시간|구분|번호|no\.?$|순번|메모$|^$)/i;
const AMOUNT_H = /^(거래금액|금액|거래액)(\(원\))?$/;
const TYPE_H = /^(구분|입출금구분|입출구분|거래구분)$/;

export const clean = (v) => String(v ?? '').replace(/\s+/g, '');

export function toNumber(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[,원\s]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

export function toDate(v) {
  if (v instanceof Date && !isNaN(v)) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'number' && v > 30000 && v < 80000) {
    const d = XLSX.SSF.parse_date_code(v);
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = String(v ?? '').trim();
  let m = s.match(/(\d{4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

export function readWorkbook(buffer) {
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b; // .xlsx
  const isOle = buffer[0] === 0xd0 && buffer[1] === 0xcf; // 구형 .xls
  if (isZip || isOle) return XLSX.read(buffer, { type: 'buffer', cellDates: true, codepage: 949 });
  // CSV 이거나, 은행이 주는 "HTML로 된 .xls" → 글자 인코딩(UTF-8 / EUC-KR)을 맞춰서 읽기
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder('euc-kr').decode(buffer);
  }
  return XLSX.read(text.replace(/^﻿/, ''), { type: 'string', cellDates: true });
}

export function parseBankFile(buffer) {
  const wb = readWorkbook(buffer);
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
    const result = parseRows(rows);
    if (result) return result;
  }
  throw new Error('입금내역 표를 찾지 못했습니다. "거래일시"와 "입금액" 칸이 있는 엑셀인지 확인하세요.');
}

function parseRows(rows) {
  // 1) 제목 줄 찾기
  //   보통: 입금액 칸이 따로 있음
  //   일부 은행: "구분(입금/출금)" + "거래금액" 한 칸
  let hi = -1;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cells = rows[i].map(clean);
    if (!cells.some((c) => DATE_H.test(c))) continue;
    if (cells.some((c) => DEPOSIT_H.test(c)) || cells.some((c) => AMOUNT_H.test(c))) { hi = i; break; }
  }
  if (hi < 0) return null;
  const head = rows[hi].map(clean);
  const dateCol = head.findIndex((c) => DATE_H.test(c));
  const timeCol = head.findIndex((c, i) => i !== dateCol && /시간/.test(c));
  const depCol = head.findIndex((c) => DEPOSIT_H.test(c));
  const amtCol = depCol < 0 ? head.findIndex((c) => AMOUNT_H.test(c)) : -1;
  const typeCol = depCol < 0 ? head.findIndex((c) => TYPE_H.test(c)) : -1;
  const balCol = head.findIndex((c) => BALANCE_H.test(c));
  // 적요·내용·입금자 등 나머지 글자 칸은 모두 합쳐서 "내용"으로 사용
  const textCols = head
    .map((c, i) => i)
    .filter((i) => ![dateCol, timeCol, depCol, amtCol, typeCol, balCol].includes(i) && !WITHDRAW_H.test(head[i]) && !SKIP_H.test(head[i]));

  const out = [];
  const sameRows = new Map(); // 내용이 완전히 같은 줄이 이 파일에서 몇 번째인지
  for (const r of rows.slice(hi + 1)) {
    let amount;
    if (depCol >= 0) {
      amount = toNumber(r[depCol]);
    } else {
      const v = toNumber(r[amtCol]);
      if (typeCol >= 0) {
        const type = String(r[typeCol] ?? '');
        amount = /입금|입|받/.test(type) && !/출금|지급/.test(type) ? Math.abs(v) : 0;
      } else {
        amount = v; // 구분 칸이 없으면 + 는 입금, - 는 출금
      }
    }
    const date = toDate(r[dateCol]);
    if (!date || amount <= 0) continue;
    const description = textCols.map((i) => String(r[i] ?? '').trim()).filter(Boolean).join(' / ');
    const balance = balCol >= 0 ? toNumber(r[balCol]) : null;
    const rawDate = String(r[dateCol] instanceof Date ? r[dateCol].toISOString() : r[dateCol]);
    const time = timeCol >= 0 ? String(r[timeCol] ?? '') : '';
    // 잔액·시간 칸이 없는 양식에서는 같은 날 같은 금액을 두 번 입금하면 두 줄이 완전히 같다.
    // 그대로 해시하면 하나로 합쳐지므로, 같은 줄의 두 번째부터는 순번을 붙여 서로 다른 입금으로 본다.
    // (첫 번째 줄의 해시는 전과 같아서, 이미 가져온 기록과의 중복 확인은 그대로 동작한다)
    const base = crypto.createHash('sha1').update([rawDate, time, amount, description, balance].join('|')).digest('hex');
    const nth = (sameRows.get(base) || 0) + 1;
    sameRows.set(base, nth);
    const hash = nth === 1 ? base : `${base}-${nth}`;
    out.push({ tx_date: date, amount, description, balance, hash });
  }
  return out;
}
