$api = "http://localhost:3000"
$l = -1
while ($true) {
$url = "$api/asmanager/monitor/live-logs?wait_time=10&max_log=50&l_logid=$l"
try {
$r = Invoke-RestMethod -Uri $url -TimeoutSec 40
if ($r.lpr_log -and $r.lpr_log.Count -gt 0) {
$max = -1
foreach ($row in $r.lpr_log) {
if ([int]$row.log_id -gt $max) { $max = [int]$row.log_id }
"{0} | plate={1} | lane={2} | camera Id={3} | msg={4}" -f $row.log_time, $row.log_plateno_recog, $row.log_lane, $row.log_lpr_id, $row.log_msg
}
if ($max -ge 0) { $l = $max }
} else {
Write-Host "." -NoNewline
}
} catch {
Write-Host ""
Write-Host ("ERR: {0}" -f ($.Exception.Message)) -ForegroundColor Red
Start-Sleep -Seconds 2
}
}