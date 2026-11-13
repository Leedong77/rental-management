// 대한민국 공휴일
// - 양력 고정 공휴일과 대체공휴일은 규칙으로 계산
// - 설날·추석·부처님오신날(음력)과 선거일·임시공휴일은 연도별 표에 적어둔다
//   (새 해가 오면 LUNAR / EXTRA 표에 한 줄씩 추가하면 된다)

const SOLAR = [
  ['01-01', '신정'],
  ['03-01', '삼일절'],
  ['05-05', '어린이날'],
  ['06-06', '현충일'],
  ['08-15', '광복절'],
  ['10-03', '개천절'],
  ['10-09', '한글날'],
  ['12-25', '성탄절'],
];

// [설날 당일, 부처님오신날, 추석 당일]  (설·추석은 앞뒤 하루씩 연휴)
const LUNAR = {
  2020: ['01-25', '04-30', '10-01'],
  2021: ['02-12', '05-19', '09-21'],
  2022: ['02-01', '05-08', '09-10'],
  2023: ['01-22', '05-27', '09-29'],
  2024: ['02-10', '05-15', '09-17'],
  2025: ['01-29', '05-05', '10-06'],
  2026: ['02-17', '05-24', '09-25'],
  2027: ['02-07', '05-13', '09-15'],
  2028: ['01-27', '05-02', '10-03'],
  2029: ['02-13', '05-20', '09-22'],
  2030: ['02-03', '05-09', '09-12'],
};

// 선거일·임시공휴일
const EXTRA = {
  '2020-04-15': '국회의원선거',
  '2020-08-17': '임시공휴일',
  '2022-03-09': '대통령선거',
  '2022-06-01': '지방선거',
  '2023-10-02': '임시공휴일',
  '2024-04-10': '국회의원선거',
  '2024-10-01': '국군의날',
  '2025-01-27': '임시공휴일',
  '2025-06-03': '대통령선거',
  '2026-06-03': '지방선거',
  '2028-04-12': '국회의원선거',
};

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (y, md) => new Date(y, Number(md.slice(0, 2)) - 1, Number(md.slice(3)));
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const cache = {};
/** { 'YYYY-MM-DD': '이름' } */
export function holidaysOf(year) {
  if (cache[year]) return cache[year];
  const h = {};
  const set = (d, name) => (h[key(d)] = h[key(d)] ? `${h[key(d)]} · ${name}` : name);

  for (const [md, name] of SOLAR) set(at(year, md), name);
  const lunar = LUNAR[year];
  const seollal = lunar ? [-1, 0, 1].map((i) => plus(at(year, lunar[0]), i)) : [];
  const chuseok = lunar ? [-1, 0, 1].map((i) => plus(at(year, lunar[2]), i)) : [];
  seollal.forEach((d) => set(d, '설날'));
  chuseok.forEach((d) => set(d, '추석'));
  if (lunar) set(at(year, lunar[1]), '부처님오신날');
  for (const [k, name] of Object.entries(EXTRA)) if (k.startsWith(String(year))) h[k] = h[k] ? `${h[k]} · ${name}` : name;

  // ---- 대체공휴일 ----
  const base = { ...h };
  const isOff = (d) => d.getDay() === 0 || d.getDay() === 6 || base[key(d)] || h[key(d)];
  const nextWorkday = (d) => {
    let x = plus(d, 1);
    while (isOff(x)) x = plus(x, 1);
    return x;
  };
  const overlaps = (d, own) => {
    const names = (base[key(d)] || '').split(' · ');
    return names.filter((n) => n !== own).length > 0;
  };
  // 같은 날 두 공휴일이 겹쳐도 대체공휴일은 하루만 생긴다
  const done = new Set();
  const subFor = (src, d) => {
    if (done.has(key(src))) return;
    done.add(key(src));
    set(d, '대체공휴일');
  };
  const sub = (d) => set(d, '대체공휴일');

  // 설날·추석: 연휴 중 일요일이 있거나 다른 공휴일과 겹치면 연휴 다음 첫 평일
  for (const [days, own] of [[seollal, '설날'], [chuseok, '추석']]) {
    if (!days.length) continue;
    if (days.some((d) => d.getDay() === 0 || overlaps(d, own))) sub(nextWorkday(days[2]));
  }
  // 어린이날: 토·일 또는 다른 공휴일과 겹치면
  const children = at(year, '05-05');
  if ([0, 6].includes(children.getDay()) || overlaps(children, '어린이날')) subFor(children, nextWorkday(children));
  // 국경일(2021.7~), 부처님오신날·성탄절(2023.5~): 토·일이면
  const weekendRule = [
    ['03-01', 2022], ['08-15', 2021], ['10-03', 2021], ['10-09', 2021], ['12-25', 2023],
  ];
  for (const [md, from] of weekendRule) {
    const d = at(year, md);
    if (year >= from && [0, 6].includes(d.getDay())) sub(nextWorkday(d));
  }
  if (lunar && year >= 2023) {
    const b = at(year, lunar[1]);
    if ([0, 6].includes(b.getDay()) || overlaps(b, '부처님오신날')) subFor(b, nextWorkday(b));
  }

  cache[year] = h;
  return h;
}

export const holidayName = (ymd) => holidaysOf(Number(ymd.slice(0, 4)))[ymd] || null;
