@echo off
chcp 65001 >nul
echo Запуск локального веб-сервера для 3D Воксельной Ёлки (MediaPipe + Three.js)...
echo Откройте в браузере: http://localhost:8426
start "" "http://localhost:8426"
python -m http.server 8426
pause
