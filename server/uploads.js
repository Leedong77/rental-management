// 파일 업로드 설정
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { UPLOAD_DIR } from './db.js';

// 은행·홈택스 엑셀: 디스크에 남기지 않고 메모리에서 바로 읽는다
export const bankUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// 계약서·사진·서류: data/uploads 에 무작위 이름으로 저장한다
export const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname)),
  }),
  limits: { fileSize: 100 * 1024 * 1024 },
});
export const fixName = (n) => Buffer.from(n, 'latin1').toString('utf8'); // 한글 파일명 깨짐 방지
