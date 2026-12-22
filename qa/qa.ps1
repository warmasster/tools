# Pasa el QA entero sin tocar la pantalla, el ratón, el teclado ni el sonido.
#   .\qa\qa.ps1                      todo
#   .\qa\qa.ps1 turbocut turbosend   solo esas herramientas
#   .\qa\qa.ps1 -Rapido              sin las variantes (textos largos, sin datos, todo falla)
#   .\qa\qa.ps1 -SinGo               solo ventanas, extensiones y páginas
#   .\qa\qa.ps1 -Abrir               al acabar abre el informe
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Herramientas, [switch]$Rapido, [switch]$SinGo, [switch]$Abrir)
# Como mucho la mitad del procesador, y de los núcleos grandes (Windows los numera primero):
# lo que no tiene ventana lo manda a los pequeños y, si están ocupados, Go tarda minutos en
# compilar. Lo heredan los programas que se lanzan desde aquí; al acabar se deja como estaba.
$yo = Get-Process -Id $PID; $antes = $yo.ProcessorAffinity; $hilos = [Environment]::ProcessorCount
if ($hilos -ge 8 -and $hilos -lt 63) { try { $yo.ProcessorAffinity = [IntPtr](([long][math]::Pow(2, [math]::Floor($hilos / 2)) - 1) * 4) } catch { } }
$a = @("$PSScriptRoot\qa.mjs") + @($Herramientas | Where-Object { $_ })
if ($Rapido) { $a += '--rapido' }
if ($SinGo) { $a += '--sin-go' }
& node @a
$c = $LASTEXITCODE
try { $yo.ProcessorAffinity = $antes } catch { }
if ($Abrir) { Start-Process "$PSScriptRoot\informe\index.html" }
exit $c
