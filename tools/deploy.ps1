# Deploy Nine2Five and StockDrop to Elysium (chain 99901).
#
#   .\tools\deploy.ps1            # simulate only, broadcasts nothing
#   .\tools\deploy.ps1 -Broadcast # for real
#
# Windows PowerShell 5.1 - there is no pwsh on this machine. If the execution policy blocks it:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\deploy.ps1
#
# Reads .env.deploy (gitignored). Simulating first is not politeness: Nine2Five has no owner, no
# admin key and no upgrade path, so every constant it is given is given once.
param([switch]$Broadcast)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$envFile = Join-Path $root '.env.deploy'

if (-not (Test-Path $envFile)) {
  throw "No .env.deploy - copy .env.deploy.example to .env.deploy and fill it in."
}

# KEY=value, ignoring blanks and comments. Values are not quoted in this file, so no unquoting.
Get-Content $envFile | ForEach-Object {
  if ($_ -match '^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$') {
    Set-Item -Path "env:$($Matches[1])" -Value $Matches[2]
  }
}

$required = 'ELYSIUM_RPC', 'TOKEN_925', 'DEPLOYER_KEY', 'OWNER_ADDRESS', 'PUBLISHER_ADDRESS', 'GUARDIAN_ADDRESS'
$missing = $required | Where-Object { -not (Get-Item "env:$_" -ErrorAction SilentlyContinue).Value }
if ($missing) { throw "Not set in .env.deploy: $($missing -join ', ')" }

# A publisher that is also the guardian cannot be vetoed by anyone, which is the entire point of
# having a guardian. Caught here rather than discovered the first time a bad root goes out.
if ($env:PUBLISHER_ADDRESS -eq $env:GUARDIAN_ADDRESS) {
  throw "PUBLISHER_ADDRESS and GUARDIAN_ADDRESS are the same - a publisher cannot veto itself."
}

Write-Output "token     $env:TOKEN_925"
Write-Output "owner     $env:OWNER_ADDRESS"
Write-Output "publisher $env:PUBLISHER_ADDRESS"
Write-Output "guardian  $env:GUARDIAN_ADDRESS"
Write-Output ''

# The token has to exist, or the office is deployed pointing at nothing and cannot be repointed.
# Run from the project root, where viem resolves; cast would be the obvious tool but cast.exe is
# blocked by Application Control on this machine.
node (Join-Path $root 'tools/token-has-code.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Token check failed - nothing was signed.' }

$env:PATH = "$env:USERPROFILE\.foundry\bin;$env:PATH"
Push-Location (Join-Path $root 'contracts')
try {

  # Not $args: that is an automatic variable, and overwriting it to splat into a native command is a
  # footgun that bites differently across PowerShell versions.
  $forgeArgs = @('script', 'script/Deploy.s.sol', '--rpc-url', $env:ELYSIUM_RPC, '--private-key', $env:DEPLOYER_KEY)
  if ($Broadcast) { $forgeArgs += '--broadcast' } else { Write-Output "`nSIMULATION - pass -Broadcast to send it`n" }
  forge @forgeArgs
} finally {
  Pop-Location
}
