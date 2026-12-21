$ErrorActionPreference='Stop'
$voice=Split-Path $PSScriptRoot
$out=Join-Path $voice 'artifacts'
New-Item -ItemType Directory -Force $out|Out-Null
Add-Type -AssemblyName System.Speech
$fmt=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
foreach($pair in @(@('open-markets.wav','Open markets.'),@('guntur.wav','Show latest prices in Guntur.'))){
  $s=New-Object System.Speech.Synthesis.SpeechSynthesizer
  try{$s.SetOutputToWaveFile((Join-Path $out $pair[0]),$fmt);$s.Speak($pair[1])}finally{$s.Dispose()}
}
