#Requires -Version 5.1
# Starts the game server and a free Cloudflare quick tunnel, then prints a
# public https://....trycloudflare.com URL you can share with friends.
#
# Usage:  powershell -ExecutionPolicy Bypass -File .\share.ps1
# Stop everything with Ctrl+C.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

if ($env:PORT) { $port = [int]$env:PORT } else { $port = 3000 }
$env:PORT = "$port"
if (-not $env:ZB_DB) { $env:ZB_DB = Join-Path $root 'data\zetamac.db' }

function Info($message) { Write-Host "[share] $message" -ForegroundColor Cyan }
function Fail($message) { Write-Host "[share] $message" -ForegroundColor Red; exit 1 }

function Test-PortInUse($p) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $client.Connect('127.0.0.1', $p)
    $client.Close()
    return $true
  } catch {
    return $false
  }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Fail 'Node.js is required. Install it from https://nodejs.org and try again.'
}

if (Test-PortInUse $port) {
  Fail "Port $port is already in use. Close the other app or run: `$env:PORT=3001; .\share.ps1"
}

if (-not (Test-Path (Join-Path $root 'node_modules'))) {
  Info 'Installing dependencies (first run only)...'
  npm install --no-audit --no-fund
}

$cloudflared = Join-Path $root 'cloudflared.exe'
if (-not (Test-Path $cloudflared)) {
  Info 'Downloading cloudflared (first run only)...'
  $url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
  try {
    Invoke-WebRequest -Uri $url -OutFile $cloudflared -UseBasicParsing
  } catch {
    Fail "Could not download cloudflared. Download it manually from $url and save it next to this script as cloudflared.exe."
  }
}

$serverLog = Join-Path $root 'share-server.log'
$serverErr = Join-Path $root 'share-server.err.log'
Info "Starting server on port $port..."
$server = Start-Process -FilePath 'node' -ArgumentList 'server/index.js' -WorkingDirectory $root -PassThru -WindowStyle Hidden -RedirectStandardOutput $serverLog -RedirectStandardError $serverErr

$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/health" -UseBasicParsing -TimeoutSec 2
    if ($response.StatusCode -eq 200) {
      $ready = $true
      break
    }
  } catch { }
}

if (-not $ready) {
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
  Fail "The server did not start. See $serverErr for details."
}

Info "Server is up: http://localhost:$port"
Info 'Starting Cloudflare tunnel. Look below for the https://....trycloudflare.com link.'
Info 'Share that link with friends. Keep this window open. Press Ctrl+C to stop.'

try {
  & $cloudflared tunnel --url "http://localhost:$port"
}
finally {
  Info 'Stopping server...'
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
}
