package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// guionRelease saca del guion que publica solo las funciones del catálogo y las usa con un
// historial inventado. No compila, no mira git y no llama a GitHub.
const guionRelease = `
$ErrorActionPreference = "Stop"
$ast = [Management.Automation.Language.Parser]::ParseFile($env:GUION, [ref]$null, [ref]$null)
$ast.FindAll({ $args[0] -is [Management.Automation.Language.FunctionDefinitionAst] }, $false) |
    Where-Object { $_.Name -in "Version-News", "Previous-Asset" } | ForEach-Object { Invoke-Expression $_.Extent.Text }
function Version-Runs($f) { foreach ($v in "1.2.0", "1.1.0", "1.0.0") { [pscustomobject]@{ version = $v; first = $v } } }
function Published-At($id, $r) { $r.first }
function Version-Range($f, $v, $id) { [pscustomobject]@{ start = "1.2.0"; end = "HEAD" } }
function Release-Items($n, $d, $r) { "Abre C:\Turbo y <esto> ($($r.start)-$($r.end))." }
$e = [pscustomobject]@{ id = "turbocut"; name = "TurboCUT"; dir = "turbocut"; version = "x" }
$fila = '{"version":"1.2.0","asset":"TurboCUT.exe","size":7,"sha256":"HUELLA","release":"turbocut-v1.2.0","anterior":{"version":"1.1.0","asset":"TurboCUT.exe","size":5,"sha256":"HUELLA","release":"turbocut-v1.1.0"}}'.Replace("HUELLA", "a" * 64) | ConvertFrom-Json
$sinRelease = '{"version":"1.2.0","asset":"TurboCUT.exe","size":7,"sha256":"a"}' | ConvertFrom-Json
function Fila($id, $v, $p, $nueva) {
    $t = [ordered]@{ id = $id; version = $v; asset = "TurboCUT.exe"; novedades = Version-News $e $v $nueva }
    $a = Previous-Asset $p $v
    if ($a) { $t.anterior = $a }
    $t
}
$m = [ordered]@{ setup = [ordered]@{ version = "1.0.0"; asset = "TurboSETUP.exe" }; tools = @((Fila "sube" "1.3.0" $fila $true), (Fila "igual" "1.2.0" $fila $false), (Fila "vieja" "1.3.0" $sinRelease $true), (Fila "primera" "1.3.0" $null $true)) }
[IO.File]::WriteAllText($env:SALIDA, ($m | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding $false))
`

// El catálogo que escribe release.ps1 lleva las novedades y la versión de antes, y aquí se
// entiende.
func TestCatalogoDeRelease(t *testing.T) {
	guion, _ := filepath.Abs(filepath.Join("..", ".github", "scripts", "release.ps1"))
	ps, err := exec.LookPath("powershell")
	if _, e := os.Stat(guion); err != nil || e != nil {
		t.Skip("sin PowerShell o sin el guion")
	}
	sal := filepath.Join(t.TempDir(), "manifest.json")
	c := exec.Command(ps, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-")
	c.Stdin = strings.NewReader("& {" + guionRelease + "}\n\n")
	c.Env = append(os.Environ(), "GUION="+guion, "SALIDA="+sal)
	if out, err := c.CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	b, err := os.ReadFile(sal)
	if err != nil {
		t.Fatal(err)
	}
	var m Manifest
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("no se entiende: %v\n%s", err, b)
	}
	quiero := map[string]struct {
		anterior string
		n        int
	}{"sube": {"1.2.0", 4}, "igual": {"1.1.0", 3}, "vieja": {"", 4}, "primera": {"", 4}}
	for _, x := range m.Tools {
		q, a := quiero[x.ID], ""
		if x.Anterior != nil {
			a = x.Anterior.Version
			if x.Anterior.Release != "turbocut-v"+a || len(x.Anterior.SHA256) != 64 || x.Anterior.Size == 0 {
				t.Errorf("%s: la anterior no está entera: %+v", x.ID, *x.Anterior)
			}
		}
		if a != q.anterior || len(x.Novedades) != q.n || x.Novedades[0].Version != x.Version {
			t.Errorf("%s: anterior %q, novedades %+v", x.ID, a, x.Novedades)
		}
		if len(x.Novedades[0].Cambios) != 1 || !strings.HasPrefix(x.Novedades[0].Cambios[0], `Abre C:\Turbo y <esto>`) {
			t.Errorf("%s: el texto llega cambiado: %q", x.ID, x.Novedades[0].Cambios)
		}
	}
	if len(m.Tools) != 4 {
		t.Errorf("salen %d", len(m.Tools))
	}
}
