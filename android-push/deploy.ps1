# Use this explicit config from the project root. The root wrangler.jsonc publishes the website.
[CmdletBinding(SupportsShouldProcess)]
param([switch]$Publish)
$ErrorActionPreference='Stop'
$config=(Resolve-Path (Join-Path $PSScriptRoot 'wrangler.toml')).Path
if((Get-Content $config -Raw) -match '(?m)^\s*(routes?|\[assets\])'){throw 'Unexpected website routes or assets'}
$wrangler=(Get-Command wrangler.cmd -ErrorAction Stop).Source
$arguments=@('deploy','--name','studygram-android-push','--config',$config)
& $wrangler @arguments --dry-run
if($LASTEXITCODE -ne 0){throw 'Sender validation failed'}
if($Publish -and $PSCmdlet.ShouldProcess('studygram-android-push','Deploy standalone notification sender')){
 & $wrangler @arguments
 if($LASTEXITCODE -ne 0){throw 'Sender deployment failed'}
}
