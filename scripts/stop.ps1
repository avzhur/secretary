$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$root = Split-Path -Parent $PSScriptRoot
$dataDir = if ($env:SECRETARY_DATA_DIR) { $env:SECRETARY_DATA_DIR } else { Join-Path $root 'data' }
$stateFile = Join-Path $dataDir 'server.port'
$entry = Join-Path $root 'dist-server\index.js'
# Relative form: the server may be started manually from the project root (node dist-server/index.js).
$relativeEntry = 'dist-server\index.js'

function ConvertTo-NormalizedPath([string]$Value) {
  if (-not $Value) { return '' }
  return $Value.Replace('/', '\')
}

$entryNormalized = ConvertTo-NormalizedPath $entry

# Our server is recognized by its command line: node + path to dist-server\index.js.
# The path may be absolute (start.ps1) or relative (manual start), so both forms are accepted.
function Test-OurCommandLine([string]$CommandLine) {
  if (-not $CommandLine) { return $false }
  $normalized = ConvertTo-NormalizedPath $CommandLine
  if ($normalized.IndexOf($entryNormalized, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
  return ($normalized.IndexOf($relativeEntry, [StringComparison]::OrdinalIgnoreCase) -ge 0)
}

function Get-OwnerPid([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($conn) { return [int]$conn.OwningProcess }
  return 0
}

# Returns the PID of our server on the port or 0: a foreign node process is never touched.
function Get-OurPid([int]$Port) {
  $procId = Get-OwnerPid $Port
  if ($procId -le 0) { return 0 }
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $procId" -ErrorAction SilentlyContinue
  if (-not $proc -or $proc.Name -ne 'node.exe') { return 0 }
  if (-not (Test-OurCommandLine $proc.CommandLine)) { return 0 }
  return $procId
}

function Stop-OurProcess([int]$ProcId, [string]$Where) {
  Stop-Process -Id $ProcId -Force -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 250
    if (-not (Get-Process -Id $ProcId -ErrorAction SilentlyContinue)) { break }
  }
  if (Get-Process -Id $ProcId -ErrorAction SilentlyContinue) {
    Write-Host "Не удалось остановить процесс $ProcId ($Where). Запустите PowerShell от имени администратора."
    return $false
  }
  Write-Host "Сервер остановлен ($Where, PID $ProcId)."
  return $true
}

$stopped = $false
$failed = $false
$foreign = $false
$ports = @()

if (Test-Path -LiteralPath $stateFile) {
  $saved = 0
  $raw = Get-Content -LiteralPath $stateFile -Raw -ErrorAction SilentlyContinue
  if ($raw -and [int]::TryParse($raw.Trim(), [ref]$saved) -and $saved -gt 0) { $ports += $saved }
}
$ports += 3000

foreach ($port in ($ports | Select-Object -Unique)) {
  $procId = Get-OurPid $port
  if ($procId -gt 0) {
    if (Stop-OurProcess $procId "порт $port") { $stopped = $true } else { $failed = $true }
  } elseif (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    $foreign = $true
  }
}

# Fallback: the port file is lost, but our server is listening on some other port.
if (-not $stopped -and -not $failed) {
  $candidates = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique |
    Where-Object { $_ -gt 0 })
  foreach ($procId in $candidates) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $procId" -ErrorAction SilentlyContinue
    if (-not $proc -or $proc.Name -ne 'node.exe') { continue }
    if (-not (Test-OurCommandLine $proc.CommandLine)) { continue }
    if (Stop-OurProcess ([int]$procId) 'найден по процессу') { $stopped = $true } else { $failed = $true }
  }
}

if ($stopped -and (Test-Path -LiteralPath $stateFile)) {
  Remove-Item -LiteralPath $stateFile -Force -ErrorAction SilentlyContinue
}

if ($failed) { exit 1 }

if (-not $stopped) {
  if ($foreign) {
    Write-Host 'Сервер «Секретарь» не запущен. Порт 3000 занят другим процессом — его не трогаю.'
  } else {
    Write-Host 'Сервер «Секретарь» не запущен.'
  }
}
exit 0
