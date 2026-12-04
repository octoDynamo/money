# Starts the Flouss worker hidden at logon (see pc/README.md). Output goes to pc/worker.log.
Set-Location (Join-Path $PSScriptRoot '..')
# cmd's >> writes plain UTF-8 (PowerShell 5's *>> would write UTF-16).
cmd /c "node pc\worker.mjs >> pc\worker.log 2>&1"
