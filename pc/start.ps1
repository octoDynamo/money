# Starts the Flouss Advisor hidden at logon (see pc/README.md). Output goes to pc/advisor.log.
Set-Location (Join-Path $PSScriptRoot '..')
# cmd's >> writes plain UTF-8 (PowerShell 5's *>> would write UTF-16).
cmd /c "node pc\advisor.mjs >> pc\advisor.log 2>&1"
