@echo off
setlocal
cd /d "%~dp0.."
if errorlevel 1 exit /b %ERRORLEVEL%
node cli.mjs verify %*
exit /b %ERRORLEVEL%
