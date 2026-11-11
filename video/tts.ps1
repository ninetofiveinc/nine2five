# Speak the narration and measure it.
#
#   .\video\tts.ps1                 # the explainer cut
#   .\video\tts.ps1 -Variant fun    # the game-style cut
#
# Writes video/out/<variant>vo_NN.wav per line plus <variant>durations.json. The animation is built
# from those measured durations rather than from a guess, which is the only way the motion lands on
# the words without hand-nudging keyframes.
#
# Two engines, picked by what `voice` in the script names:
#
#   a Piper model  - video/.piper/piper/<voice>.onnx. A small neural TTS that runs entirely on this
#                    machine: no API key, no account, nothing leaves the room, and the same text
#                    gives the same wave every time. This is the one that sounds like a person.
#                    Set up by hand once; video/README.md has the two downloads.
#   a SAPI voice   - whatever Windows ships with. Always present, and audibly a 2005 speech engine.
#                    Used automatically when the Piper model is not installed, so a fresh clone can
#                    still render something rather than failing.
param([string]$Variant = '')

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'video/out'
New-Item -ItemType Directory -Force $out | Out-Null

$prefix = if ($Variant) { "$Variant-" } else { '' }
$script = Get-Content (Join-Path $root "video/${prefix}script.json") -Raw | ConvertFrom-Json

# The outro is spoken too, so it gets a slot at the end of the same list.
$says = @($script.lines | ForEach-Object { $_.say }) + @("$($script.outro.line)")

$piperExe = Join-Path $root 'video/.piper/piper/piper.exe'
$model = Join-Path $root "video/.piper/piper/$($script.voice).onnx"
$usePiper = (Test-Path $piperExe) -and (Test-Path $model)

if ($usePiper) {
  Write-Output "piper: $($script.voice)"
} else {
  $sapi = if ($script.fallbackVoice) { $script.fallbackVoice } else { $script.voice }
  if ($script.voice -like '*_*') {
    Write-Warning "Piper model '$($script.voice)' not found under video/.piper/piper - falling back to '$sapi', which will sound robotic. See video/README.md."
  }
  Add-Type -AssemblyName System.Speech
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $synth.SelectVoice($sapi)
  $synth.Rate = $script.rate
  Write-Output "sapi: $sapi"
}

$lengthScale = if ($script.lengthScale) { $script.lengthScale } else { 1.0 }
$durations = @()
for ($i = 0; $i -lt $says.Count; $i++) {
  $path = Join-Path $out ("{0}vo_{1:d2}.wav" -f $prefix, $i)

  if ($usePiper) {
    # Piper reads the line on stdin and writes the wave to -f. Run from its own folder: the build
    # loads espeak-ng's phoneme data by a path relative to the executable.
    #
    # ErrorActionPreference is dropped to Continue for the call. Piper writes its progress to
    # stderr, and Windows PowerShell 5.1 wraps every stderr line from a native executable in an
    # ErrorRecord - under 'Stop' that aborts the script on a run that actually succeeded. The exit
    # code is the only honest signal here, so that is what gets checked.
    Push-Location (Split-Path $piperExe -Parent)
    $ErrorActionPreference = 'Continue'
    try {
      $says[$i] | & $piperExe -m $model -f $path --length_scale $lengthScale 2>&1 | Out-Null
      $code = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = 'Stop'
      Pop-Location
    }
    if ($code -ne 0) { throw "piper failed on line $i (exit $code)" }
  } else {
    $synth.SetOutputToWaveFile($path)
    $synth.Speak($says[$i])
    $synth.SetOutputToNull()   # closes the file so ffprobe can read it
  }

  $seconds = [double](& ffprobe -v error -show_entries format=duration -of csv=p=0 $path)
  $durations += [pscustomobject]@{ file = (Split-Path $path -Leaf); seconds = [math]::Round($seconds, 3) }
  Write-Output ("{0,-16} {1,6:N2}s  {2}" -f (Split-Path $path -Leaf), $seconds, $says[$i].Substring(0, [Math]::Min(52, $says[$i].Length)))
}
if (-not $usePiper) { $synth.Dispose() }

$total = ($durations | Measure-Object -Property seconds -Sum).Sum
# WriteAllText with an explicit no-BOM encoding: Set-Content -Encoding utf8 on PowerShell 5.1 writes
# a byte order mark, and JSON.parse in node rejects it.
$json = $durations | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $out "${prefix}durations.json"), $json, (New-Object Text.UTF8Encoding $false))

Write-Output ''
Write-Output ("speech {0:N2}s across {1} lines" -f $total, $durations.Count)
Write-Output ("{0:N2}s left for the intro, the outro and the gaps" -f ($script.target - $total))
