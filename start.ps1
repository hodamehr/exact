$nodeDir = Join-Path $PSScriptRoot ".tools\node-v26.15.1-win-x64"
if (Test-Path (Join-Path $nodeDir "node.exe")) {
  $env:PATH = "$nodeDir;$env:PATH"
}
Set-Location $PSScriptRoot
if (-not (Test-Path ".\node_modules")) {
  npm install
}
npm run dev
