# 임대관리

개인용 임대관리 웹앱 (건물·호실, 임차인, 계약, 월별 수납, 퇴실, 서류).

## 실행 (실제 사용 – 집 컴퓨터)

`실행.bat` 더블클릭 → 브라우저에서 http://localhost:4000 이 열립니다.

또는 터미널에서:

```
npm install
npm start
```

## 개발 (코드 수정할 때)

```
npm run dev
```

http://localhost:5173 에서 열리고, 코드를 고치면 바로 반영됩니다.

## 데이터 위치와 백업

- 모든 데이터는 `data/` 폴더에 있습니다.
  - `data/rental.db` : 건물·임차인·계약·수납 등
  - `data/uploads/` : 업로드한 서류 파일
- `data/` 는 `.gitignore` 에 들어 있어서 **GitHub에 올라가지 않습니다** (개인정보 보호).
- 백업은 서버를 끈 상태에서 `data/` 폴더를 통째로 USB나 외장하드 등에 복사하세요.

## 학원 ↔ 집 작업 흐름

```
git pull      # 작업 시작 전
git add .
git commit -m "변경 내용"
git push      # 작업 끝난 후
```
