$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path $PSScriptRoot)
$dir=Join-Path $root 'voice\artifacts'
if(!(Test-Path (Join-Path $dir 'open-markets.wav')) -or !(Test-Path (Join-Path $dir 'guntur.wav'))){ & (Join-Path $PSScriptRoot 'synthetic-fixtures.ps1') }
Push-Location (Join-Path $root 'frontend')
try{
  $runs=@()
  foreach($case in @('open-markets','guntur')){
    $env:KAIROS_DISTRICT_CASE=if($case -eq 'guntur'){'1'}else{'0'}
    $env:KAIROS_TEST_WAV="../voice/artifacts/$case.wav"
    foreach($i in 1..3){
      $out=node tests/voice-smoke.mjs
      if($LASTEXITCODE -ne 0){throw "Browser smoke failed: $case, repeat $i"}
      $runs+=($out|ConvertFrom-Json)
    }
  }
  $runs|ConvertTo-Json -Depth 6|Set-Content (Join-Path $dir 'browser-metrics.json') -Encoding UTF8
  $runs|Format-Table command,corrected,stopToEditableTranscriptMs,approvalToRouteMs
}finally{Pop-Location}
