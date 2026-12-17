@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 exit /b %ERRORLEVEL%
set "WORKER=%~1"
if "%WORKER%"=="" set "WORKER=python"
if /I not "%WORKER%"=="python" if /I not "%WORKER%"=="java" (
  echo Usage: run.bat [python^|java]
  exit /b 2
)
where node >nul 2>nul || (echo Node.js is required.& exit /b 1)
where npm >nul 2>nul || (echo npm is required to install the TypeScript compiler.& exit /b 1)
npm install --no-audit --no-fund
if errorlevel 1 goto failed
if /I "%WORKER%"=="java" (
  where javac >nul 2>nul || (echo A JDK with javac is required for the Java worker.& exit /b 1)
  if not exist build mkdir build
  javac -d build java\src\Main.java
  if errorlevel 1 goto failed
) else (
  where python >nul 2>nul || (echo Python 3 is required for the Python worker.& exit /b 1)
)
npm run build
if errorlevel 1 goto failed
set "POLYGLOT_WORKER=%WORKER%"
npm start
exit /b %ERRORLEVEL%

:failed
exit /b %ERRORLEVEL%
