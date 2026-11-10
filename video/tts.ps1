# Speak the narration and measure it.
#
#   .\video\tts.ps1
#
# Writes video/out/vo_NN.wav per line plus video/out/durations.json. The animation is built from
# those measured durations rather than from a guess, which is the only way the motion lands on the
# words without hand-nudging keyframes.
#
# Windows SAPI, so no API key and nothing leaves the machine. Microsoft Zira Desktop is the en-US
# female voice; the machine also has David (male) if the read ever wants changing.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'video/out'
New-Item -ItemType Directory -Force $out | Out-Null

$script = Get-Content (Join-Path $root 'video/script.json') -Raw | ConvertFrom-Json

Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SelectVoice($script.voice)
$voice.Rate = $script.rate

# The outro is spoken too, so it gets a slot at the end of the same list.
$says = @($script.lines | ForEach-Object { $_.say }) + @("$($script.outro.line)")

$durations = @()
for ($i = 0; $i -lt $says.Count; $i++) {
  $path = Join-Path $out ("vo_{0:d2}.wav" -f $i)
  $voice.SetOutputToWaveFile($path)
  $voice.Speak($says[$i])
  $voice.SetOutputToNull()   # closes the file so ffprobe can read it

  $seconds = [double](& ffprobe -v error -show_entries format=duration -of csv=p=0 $path)
  $durations += [pscustomobject]@{ file = (Split-Path $path -Leaf); seconds = [math]::Round($seconds, 3) }
  Write-Output ("{0,-12} {1,6:N2}s  {2}" -f (Split-Path $path -Leaf), $seconds, $says[$i].Substring(0, [Math]::Min(52, $says[$i].Length)))
}
$voice.Dispose()

$total = ($durations | Measure-Object -Property seconds -Sum).Sum
# WriteAllText with an explicit no-BOM encoding: Set-Content -Encoding utf8 on PowerShell 5.1 writes
# a byte order mark, and JSON.parse in node rejects it.
$json = $durations | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $out 'durations.json'), $json, (New-Object Text.UTF8Encoding $false))

Write-Output ''
Write-Output ("speech {0:N2}s across {1} lines" -f $total, $durations.Count)
Write-Output ("{0:N2}s left for the intro, the outro and the gaps" -f ($script.target - $total))
