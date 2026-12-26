param([string]$Target, [switch]$Yes, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$Source = Split-Path -Parent $PSScriptRoot
if (!$Target) {
  # The desktop shortcut made by the installer knows where the program is.
  $Link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'TradingManager.lnk'
  if (Test-Path $Link) { $Target = (New-Object -ComObject WScript.Shell).CreateShortcut($Link).WorkingDirectory }
}
if (!$Target) { $Target = (Read-Host '기존 TradingManager 설치 폴더의 경로를 붙여 넣고 Enter를 누르세요').Trim('"', ' ') }
$Target = $Target.TrimEnd('\')
if (!$Target -or !(Test-Path -LiteralPath (Join-Path $Target 'data\windows-install.json'))) {
  Write-Host "TradingManager가 설치된 폴더가 아닙니다: $Target"
  exit 1
}
Write-Host "이 폴더의 TradingManager를 새 버전으로 바꿉니다: $Target"
Write-Host '매매 기록과 API 키는 그대로 둡니다. 실패하면 이전 버전으로 되돌립니다. 몇 분 걸립니다.'
if (!$Yes -and (Read-Host '계속하려면 Y를 입력하세요') -notmatch '^[Yy]') { exit 1 }
$Updater = Join-Path $PSScriptRoot 'updater.py'
$Options = @($Updater, 'adopt', '--root', $Target, '--source', $Source)
if ($NoBrowser) { $Options += '--no-browser' }
if (Get-Command py -ErrorAction SilentlyContinue) { & py -3 @Options } else { & python @Options }
if ($LASTEXITCODE -eq 0) { Write-Host '업데이트를 마쳤습니다. 다음부터는 프로그램 안에서 업데이트할 수 있습니다.' }
exit $LASTEXITCODE
