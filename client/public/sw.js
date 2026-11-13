// 임대장부 서비스워커
// 데이터는 항상 서버에서 새로 읽는다(캐시하지 않음).
// 서버가 꺼져 있을 때만 안내 화면을 보여준다.
const OFFLINE_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>임대장부</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fff;color:#181816;
    font-family:'Pretendard',-apple-system,'Malgun Gothic',sans-serif;letter-spacing:-.01em}
  .box{max-width:360px;padding:24px;text-align:center}
  img{width:56px;height:56px;margin-bottom:20px}
  h1{font-size:20px;margin:0 0 8px;letter-spacing:-.03em}
  p{color:#8c8c85;font-size:14px;line-height:1.6;margin:0 0 22px}
  button{height:36px;padding:0 16px;border-radius:6px;border:none;background:#181816;color:#fff;font:inherit;font-weight:600;cursor:pointer}
</style></head><body><div class="box">
<img src="/logo.svg" alt=""><h1>서버가 꺼져 있어요</h1>
<p>임대장부 폴더의 <b>실행.bat</b>을 켠 뒤<br>다시 시도해 주세요.</p>
<button onclick="location.reload()">다시 시도</button></div></body></html>`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open('shell-v1').then((c) => c.addAll(['/logo.svg'])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
  } else if (new URL(req.url).pathname === '/logo.svg') {
    e.respondWith(fetch(req).catch(() => caches.match('/logo.svg')));
  }
});
