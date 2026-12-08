import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(__dirname, '..', 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'rental.db'));
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

// 오늘 날짜. 테스트할 때만 FAKE_TODAY=2026-11-26 처럼 바꿔서 돌린다
export const today = () => {
  if (process.env.FAKE_TODAY) return process.env.FAKE_TODAY;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
db.function('app_today', { deterministic: false }, () => today());

db.exec(`
CREATE TABLE IF NOT EXISTS buildings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  address TEXT,
  memo TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  floor TEXT,
  area TEXT,
  memo TEXT
);

CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  birth TEXT,
  emergency_contact TEXT,
  memo TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  deposit INTEGER DEFAULT 0,
  rent INTEGER DEFAULT 0,
  mgmt_fee INTEGER DEFAULT 0,
  pay_day INTEGER DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',  -- active | ended
  memo TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  month TEXT NOT NULL,           -- YYYY-MM
  amount_due INTEGER NOT NULL,
  amount_paid INTEGER DEFAULT 0,
  paid_date TEXT,
  memo TEXT,
  UNIQUE(contract_id, month)
);

CREATE TABLE IF NOT EXISTS moveouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL UNIQUE REFERENCES contracts(id) ON DELETE CASCADE,
  moveout_date TEXT NOT NULL,
  checklist TEXT DEFAULT '{}',   -- JSON
  deduction INTEGER DEFAULT 0,
  deduction_detail TEXT,
  refund_amount INTEGER DEFAULT 0,
  refunded_date TEXT,
  memo TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT,
  building_id INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  contract_id INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT,
  size INTEGER,
  uploaded_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS tax_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  month TEXT NOT NULL,             -- YYYY-MM (귀속 월)
  issue_date TEXT,                 -- 작성일자
  supply_amount INTEGER NOT NULL,  -- 공급가액
  vat_amount INTEGER NOT NULL,     -- 세액
  approval_no TEXT,                -- 홈택스 승인번호
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  memo TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(contract_id, month)
);

CREATE TABLE IF NOT EXISTS bank_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  description TEXT,
  balance INTEGER,
  bank TEXT,
  hash TEXT NOT NULL UNIQUE,       -- 중복 가져오기 방지
  contract_id INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
  month TEXT,
  imported_at TEXT DEFAULT (datetime('now','localtime'))
);
`);

// 홈택스 발급목록 엑셀 원본 (임차인과 연결되지 않은 것도 모두 보관)
db.exec(`
CREATE TABLE IF NOT EXISTS hometax_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  approval_no TEXT NOT NULL UNIQUE,
  issue_date TEXT NOT NULL,
  month TEXT NOT NULL,
  supplier_biz_no TEXT,
  buyer_biz_no TEXT,
  buyer_name TEXT,
  buyer_ceo TEXT,
  buyer_email TEXT,
  supply INTEGER,
  vat INTEGER,
  total INTEGER,
  kind TEXT,
  note TEXT,
  contract_id INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
  imported_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS hometax_records_month ON hometax_records(month);
`);

// 설정값
db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
export const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? null;
export const setSetting = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
// 장부를 쓰기 시작한 달: 이 달 이전의 미납·미발행은 할 일에 넣지 않는다 (지난 자료를 올려도 할 일이 넘치지 않게)
if (!getSetting('track_from')) setSetting('track_from', today().slice(0, 7));

// ---- 기존 DB에 새 컬럼 추가 (이미 있으면 건너뜀) ----
function addColumns(table, defs) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const [name, def] of Object.entries(defs)) {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  }
}

// 임차인 사업자 정보 (공급받는자)
addColumns('tenants', {
  tenant_type: "TEXT DEFAULT 'business'", // business | personal
  biz_name: 'TEXT',      // 상호
  biz_no: 'TEXT',        // 사업자등록번호
  ceo_name: 'TEXT',      // 대표자
  email: 'TEXT',         // 세금계산서 받을 이메일
  biz_address: 'TEXT',
  biz_type: 'TEXT',      // 업태
  biz_item: 'TEXT',      // 종목
});

// 건물별 공급자(임대인) 정보 + 입금 계좌
addColumns('buildings', {
  owner_biz_name: 'TEXT',
  owner_biz_no: 'TEXT',
  owner_ceo: 'TEXT',
  owner_address: 'TEXT',
  owner_biz_type: 'TEXT',
  owner_biz_item: 'TEXT',
  owner_email: 'TEXT',
  bank_name: 'TEXT',
  bank_account: 'TEXT',
});

addColumns('contracts', {
  vat_included: 'INTEGER DEFAULT 1', // 월세에 부가세 포함 여부
  tax_invoice: 'INTEGER DEFAULT 1',  // 세금계산서 발행 대상 여부
  payer_name: 'TEXT',                // 통장에 찍히는 입금자명
  renewed_from: 'INTEGER',           // 연장으로 만든 계약이면, 이어받은 이전 계약의 id
});
// 이 컬럼이 생기기 전에 연장한 계약 채우기: 같은 호실·같은 임차인이고 이전 계약 종료일 다음 날 시작한 계약
db.exec(`UPDATE contracts SET renewed_from = (
    SELECT p.id FROM contracts p
    WHERE p.unit_id = contracts.unit_id AND p.tenant_id = contracts.tenant_id AND p.id <> contracts.id
      AND date(p.end_date, '+1 day') = contracts.start_date LIMIT 1)
  WHERE renewed_from IS NULL`);
