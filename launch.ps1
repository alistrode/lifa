$ErrorActionPreference = 'Stop'
$Product = 'lifa'
$BaseUrl = 'http://127.0.0.1:8790/'
$health = $null
try { $health = Invoke-RestMethod -Uri ($BaseUrl + 'api/health') -TimeoutSec 2 } catch { }
if ($health -and $health.product -eq $Product) {
  Start-Process -FilePath $BaseUrl
  return
}
& (Join-Path $PSScriptRoot 'src\run.cmd')
