@echo off
rem ntt-notify for Windows: runs ntt-notify.js next to this file. Never fails, never blocks.
set "BAKED="
set "N=%NTT_NODE%"
if "%N%"=="" set "N=%BAKED%"
if "%N%"=="" set "N=node"
set ELECTRON_RUN_AS_NODE=1
"%N%" "%~dp0ntt-notify.js" %* 2>nul
exit /b 0
