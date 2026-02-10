@echo off
echo.
echo   FFmpeg.wasm Test
echo   ================
echo.

if not exist node_modules (
  echo   Instalando dependencias...
  echo.
  call npm install
  echo.
)

if not exist public mkdir public
echo   Copiando archivos FFmpeg core (ESM)...
if not exist public mkdir public
copy /Y node_modules\@ffmpeg\core\dist\esm\ffmpeg-core.js public\ >nul
copy /Y node_modules\@ffmpeg\core\dist\esm\ffmpeg-core.wasm public\ >nul
echo   OK

echo   Iniciando servidor Vite...
echo.
call npm run dev
pause
