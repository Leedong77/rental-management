@echo off
chcp 65001 > nul
title 임대장부 서버
cd /d "%~dp0"

where node > nul 2> nul
if errorlevel 1 (
  echo.
  echo  [안내] Node.js 가 설치되어 있지 않습니다.
  echo         https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행하세요.
  echo.
  pause
  exit /b
)

if not exist node_modules (
  echo  처음 실행: 필요한 프로그램을 설치합니다. 1~2분 걸려요...
  call npm install
)

echo.
echo  임대장부를 켜는 중입니다. 이 창을 닫으면 임대장부도 꺼집니다.
echo.
rem 서버가 뜰 시간을 조금 준 뒤 브라우저를 연다
start "" cmd /c "timeout /t 5 /nobreak > nul & start http://localhost:4000"
call npm start
pause
