# Builds the page and puts it on the server. Visitors never see a half-copied page: the files it needs come first, then
# index.html. Older files stay for 30 days, for people who still have the old page open.
$ErrorActionPreference = 'Stop'
$server = 'ubuntu@comaristan.com'
$folder = '/var/www/medicbot-gui'

function Invoke-Step([scriptblock]$step) {
    & $step
    if ($LASTEXITCODE -ne 0) { throw "Stopped: '$step' failed. The page on the server still works." }
}

Set-Location $PSScriptRoot
# Not "npm ci": that deletes the packages first, and fails while a dev page is open.
Invoke-Step { npm install --no-audit --no-fund }
Invoke-Step { npm test }
Invoke-Step { npm run build }
$first = Get-ChildItem dist | Where-Object Name -ne 'index.html' | ForEach-Object { "dist/$($_.Name)" }
Invoke-Step { scp -rq $first "${server}:$folder/" }
Invoke-Step { scp -q dist/index.html "${server}:$folder/" }
Invoke-Step { ssh $server "find $folder/assets -type f -mtime +30 -delete" }
Write-Host 'Done: https://medicbot.comaristan.com'
