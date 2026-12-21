$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$dataDir = if ($env:SECRETARY_DATA_DIR) { $env:SECRETARY_DATA_DIR } else { Join-Path $root 'data' }
if (-not (Test-Path -LiteralPath $dataDir)) { New-Item -ItemType Directory -Force -Path $dataDir | Out-Null }
$stateFile = Join-Path $dataDir 'server.port'
$entry = Join-Path $root 'dist-server\index.js'
# Relative form: the server may be started manually from the project root (node dist-server/index.js).
$relativeEntry = 'dist-server\index.js'

function ConvertTo-NormalizedPath([string]$Value) {
  if (-not $Value) { return '' }
  return $Value.Replace('/', '\')
}

$entryNormalized = ConvertTo-NormalizedPath $entry

function Test-Listening([int]$Port) {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Get-OwnerPid([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($conn) { return [int]$conn.OwningProcess }
  return 0
}

# Наш сервер узнаём по командной строке процесса: node с путём к dist-server\index.js.
# Путь бывает абсолютным (этот скрипт) и относительным (ручной запуск), поэтому сверяем оба варианта.
function Test-OurServer([int]$Port) {
  $procId = Get-OwnerPid $Port
  if ($procId -le 0) { return $false }
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $procId" -ErrorAction SilentlyContinue
  if (-not $proc -or $proc.Name -ne 'node.exe' -or -not $proc.CommandLine) { return $false }
  $normalized = ConvertTo-NormalizedPath $proc.CommandLine
  if ($normalized.IndexOf($entryNormalized, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
  return ($normalized.IndexOf($relativeEntry, [StringComparison]::OrdinalIgnoreCase) -ge 0)
}

function Test-PortFree([int]$Port) {
  if (Test-Listening $Port) { return $false }
  $listener = $null
  try {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
    $listener.Start()
    return $true
  } catch {
    return $false
  } finally {
    if ($listener) { $listener.Stop() }
  }
}

if (-not (Test-Path -LiteralPath $entry) -or -not (Test-Path -LiteralPath (Join-Path $root 'dist\index.html'))) {
  Write-Host 'Сборка не найдена. Сначала выполните: npm install и npm run build'
  exit 1
}

$port = 0
if (Test-Path -LiteralPath $stateFile) {
  $saved = 0
  $raw = Get-Content -LiteralPath $stateFile -Raw -ErrorAction SilentlyContinue
  if ($raw -and [int]::TryParse($raw.Trim(), [ref]$saved) -and $saved -gt 0 -and (Test-OurServer $saved)) {
    $port = $saved
    Write-Host "Сервер уже запущен: http://127.0.0.1:$port/"
  } else {
    Remove-Item -LiteralPath $stateFile -Force -ErrorAction SilentlyContinue
  }
}

if ($port -eq 0) {
  $candidates = @()
  if ($env:PORT) {
    $preferred = 0
    if ([int]::TryParse($env:PORT, [ref]$preferred) -and $preferred -gt 0) { $candidates += $preferred }
  }
  $candidates += 3000..3099
  foreach ($candidate in ($candidates | Select-Object -Unique)) {
    if (Test-PortFree $candidate) { $port = $candidate; break }
  }
  if ($port -eq 0) {
    Write-Host 'Не удалось найти свободный порт в диапазоне 3000–3099.'
    exit 1
  }

  Write-Host "Запускаем сервер на http://127.0.0.1:$port ..."
  $env:PORT = "$port"
  $proc = Start-Process -FilePath 'node' -ArgumentList "`"$entry`"" -WorkingDirectory $root -WindowStyle Hidden -PassThru

  $ready = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 500
    if ($proc.HasExited) { break }
    if (Test-OurServer $port) { $ready = $true; break }
  }
  if (-not $ready) {
    Write-Host "Сервер не начал отвечать на порту $port. Смотрите логи в $dataDir\logs."
    exit 1
  }
  Set-Content -LiteralPath $stateFile -Value "$port" -Encoding ASCII
  Write-Host "Сервер запущен. Данные: $dataDir"
}

if (-not $env:SECRETARY_NO_BROWSER) {
  Start-Process "http://127.0.0.1:$port/"
  Write-Host "Открываем в браузере: http://127.0.0.1:$port/"
} else {
  Write-Host "Адрес: http://127.0.0.1:$port/"
}
exit 0
