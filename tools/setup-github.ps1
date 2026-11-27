# Put this repo on GitHub and give the drops workflow its secrets.
#
#   .\tools\setup-github.ps1           # create the repo, push, set the secrets it can
#   .\tools\setup-github.ps1 -Secrets  # only re-set the secrets, after a deploy
#
# .github/workflows/drops.yml is the thing that actually pays the floor: once a day it draws the
# epoch, signs one publish() and commits the cumulative ledger back. It can only run on GitHub, so
# until this has been done the reward pool does not exist no matter what is deployed on chain.
#
# PUBLISHER_KEY is piped from secrets/publisher.json straight into gh. It is never printed, never
# passed as an argument, and never reaches the shell history.
param([switch]$Secrets)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw @'
GitHub CLI is not installed. Either:

  winget install --id GitHub.cli --source winget
  gh auth login

or do it by hand - see the "By hand" section in LAUNCH.md.
'@
}

gh auth status | Out-Null   # throws if not logged in

# --- the repo ----------------------------------------------------------------------------------
if (-not $Secrets) {
  $remote = git remote get-url origin 2>$null
  if ($remote) {
    Write-Output "origin already set: $remote"
  } else {
    # Private: the publisher key lives in Actions secrets, and a public repo invites anyone to read
    # the ledger history and open issues about the economy before launch.
    gh repo create nine2five --private --source . --remote origin
    Write-Output 'created private repo nine2five and set origin'
  }

  if (-not (git log --oneline -1 2>$null)) { throw 'Nothing committed yet - commit before pushing.' }
  git push -u origin HEAD
}

# --- the secrets -------------------------------------------------------------------------------
$keyFile = Join-Path $root 'secrets/publisher.json'
if (Test-Path $keyFile) {
  # -b- reads the value from stdin, so the key is never an argument.
  (Get-Content $keyFile -Raw | ConvertFrom-Json).privateKey | gh secret set PUBLISHER_KEY -b-
  Write-Output 'set PUBLISHER_KEY  (from secrets/publisher.json, not printed)'
} else {
  Write-Warning 'secrets/publisher.json is missing - run: node tools/new-publisher.mjs'
}

# The deployed addresses, read from the file record-deploy.mjs writes rather than retyped.
$chain = Get-Content (Join-Path $root 'src/chain.js') -Raw
foreach ($pair in @(@('office', 'OFFICE'), @('drops', 'DROPS'))) {
  $address = [regex]::Match($chain, "$($pair[0]):\s*'(0x[0-9a-fA-F]{40})'").Groups[1].Value
  if ($address) {
    $address | gh secret set $pair[1] -b-
    Write-Output "set $($pair[1])  $address"
  } else {
    Write-Warning "$($pair[1]) not set - src/chain.js has no $($pair[0]) address yet. Deploy, run node tools/record-deploy.mjs, then: .\tools\setup-github.ps1 -Secrets"
  }
}

# Optional, but pinned rather than left to the default so the runner and this machine are provably
# talking to the same chain. Swap it for a paid endpoint when the public one starts rate-limiting:
# this is the only place the publisher's RPC is set.
'https://rpc.elysium.kinetiq.xyz' | gh secret set ELYSIUM_RPC -b-
Write-Output 'set ELYSIUM_RPC'

Write-Output ''
Write-Output 'Then run the first epoch by hand before trusting the schedule:'
Write-Output '  gh workflow run "Stock drops"'
Write-Output '  gh run watch'
