import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import './db.js';
import { router as properties } from './routes/properties.js';
import { router as contracts } from './routes/contracts.js';
import { router as payments } from './routes/payments.js';
import { router as moveouts } from './routes/moveouts.js';
import { router as documents } from './routes/documents.js';
import { router as taxInvoices } from './routes/taxInvoices.js';
import { router as dashboard } from './routes/dashboard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;
const app = express();

// ---------- 내 컴퓨터에서 연 화면만 허용 ----------
// 다른 웹사이트가 내 브라우저를 통해 몰래 장부를 읽거나 바꾸지 못하게 막는다
// (Host 검사: DNS 리바인딩 차단 / Origin 검사: 다른 사이트에서 보낸 요청 차단)
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const hostOf = (h) => String(h || '').toLowerCase().replace(/:\d+$/, '');
app.use((req, res, next) => {
  if (!LOCAL_HOSTS.has(hostOf(req.headers.host))) return res.status(403).send('Forbidden');
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    let ok = false;
    try { ok = LOCAL_HOSTS.has(new URL(origin).hostname.toLowerCase().replace(/^\[?(::1)\]?$/, '[::1]')); } catch {}
    if (!ok) return res.status(403).json({ error: '허용되지 않은 요청입니다' });
  } else if (origin === 'null' && req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(403).json({ error: '허용되지 않은 요청입니다' });
  }
  next();
});

// 브라우저가 파일 내용을 보고 종류를 추측해 실행하지 못하게 한다 (올린 파일을 스크립트로 해석하는 것 방지)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.use(express.json());

// ---------- API ----------
for (const router of [properties, contracts, payments, moveouts, documents, taxInvoices, dashboard]) app.use(router);

// ---------- error / static ----------
app.use('/api', (err, req, res, next) => {
  const msg = String(err.message || err);
  // 제약 조건에 걸린 것은 입력 문제라 400으로 답하고 오류로 기록하지 않는다
  if (msg.includes('FOREIGN KEY')) {
    // 삭제가 막힌 경우와, 없는 대상을 가리킨 경우를 구분해서 안내한다
    return res.status(400).json({
      error: req.method === 'DELETE'
        ? '연결된 계약이 있어 삭제할 수 없습니다. 먼저 계약을 정리하세요.'
        : '연결할 대상을 찾을 수 없습니다. 화면을 새로 고친 뒤 다시 시도하세요.',
    });
  }
  if (/constraint failed/i.test(msg)) return res.status(400).json({ error: '입력값을 확인하세요.' });
  // 그 밖의 오류는 내용을 서버 로그에만 남기고, 응답에는 싣지 않는다
  console.error(err);
  res.status(500).json({ error: '서버 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.' });
});

const DIST = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`임대장부 서버 실행 중: http://localhost:${PORT}`);
});
