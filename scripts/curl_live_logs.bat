@echo off
setlocal ENABLEDELAYEDEXPANSION


set "API_BASE=%~1"
if "%API_BASE%"=="" set "API_BASE=http://localhost:3000"

set "WAIT_TIME=%~2"
if "%WAIT_TIME%"=="" set "WAIT_TIME=3"

set "MAX_LOG=%~3"
if "%MAX_LOG%"=="" set "MAX_LOG=50"

set "L_LOGID=-1"

echo.
echo Live polling from %API_BASE% (wait_time=%WAIT_TIME%, max_log=%MAX_LOG%)
echo Press Ctrl+C to stop.
echo.

:loop
  REM Call your API (which proxies to SDK ControllerList.srf)
  curl -s "%API_BASE%/asmanager/monitor/live-logs?wait_time=%WAIT_TIME%^&max_log=%MAX_LOG%^&l_logid=%L_LOGID%" > "%TEMP%\__lpr_live.json"

  REM Pretty print key fields and compute next cursor using PowerShell
  for /f "usebackq delims=" %%A in (`powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$j = Get-Content $env:TEMP\__lpr_live.json -Raw | ConvertFrom-Json; " ^
    "if($j.lpr_log -and $j.lpr_log.Count -gt 0){" ^
    "  $max = -1; " ^
    "  foreach($r in $j.lpr_log){" ^
    "    $id = [int]$r.log_id; if($id -gt $max){ $max = $id };" ^
    "    '{0} | plate={1} | lane={2} | cam={3} | msg={4}' -f $r.log_time, $r.log_plateno_recog, $r.log_lane, $r.log_lpr_id, $r.log_msg" ^
    "  }; " ^
    "  '::NEXT_ID::{0}' -f $max " ^
    "} else { '::NO_DATA::' }"`) do (
      set "LINE=%%A"
      echo !LINE!
      echo !LINE! | findstr /B /C:"::NEXT_ID::" >nul
      if not errorlevel 1 (
        for /f "tokens=3 delims=:" %%N in ("!LINE!") do set "L_LOGID=%%N"
      )
  )

  ping -n 1 127.0.0.1 >nul
goto :loop

endlocal

