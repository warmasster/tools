package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// «Guardar lista…»: nombre, carpeta, tamaño y fecha en un archivo que abre Excel (y LibreOffice,
// y Google). Un .xlsx es un zip con unos pocos XML dentro: se escribe a mano.

type listRow struct {
	name, dir string
	folder    bool
	size      int64
	mtime     uint32
}

// askSave pregunta dónde guardarla (las pruebas contestan solas).
var askSave = func(ctx context.Context, name string) (string, error) {
	return runtime.SaveFileDialog(ctx, runtime.SaveDialogOptions{Title: "Guardar la lista", DefaultFilename: name,
		Filters: []runtime.FileFilter{{DisplayName: "Hoja de cálculo (*.xlsx)", Pattern: "*.xlsx"}}})
}

// SaveList guarda una lista: los elementos de ids, o todo lo de la carpeta dir si no se da
// ninguno. Contesta dónde se ha guardado («» si se dijo que no).
func (a *App) SaveList(ids []int32, dir int32, name string) (string, error) {
	a.mu.RLock()
	t, err := a.treeFor(dir)
	if err != nil {
		a.mu.RUnlock()
		return "", err
	}
	m, showHidden := a.measureFn(), a.getSettings().ShowHidden
	if len(ids) == 0 {
		t.children(dir, func(c int32) {
			if showHidden || t.Nodes[c].Flags&(fHidden|fSystem) == 0 {
				ids = append(ids, c)
			}
		})
		sort.SliceStable(ids, func(i, j int) bool { return m(&t.Nodes[ids[i]]) > m(&t.Nodes[ids[j]]) })
	}
	rows := make([]listRow, 0, len(ids))
	parents := map[int32]string{}
	for _, id := range ids {
		if !t.alive(id) {
			continue
		}
		n := &t.Nodes[id]
		in, ok := parents[n.Parent]
		if !ok && n.Parent != none {
			in = t.pathOf(n.Parent)
			parents[n.Parent] = in
		}
		rows = append(rows, listRow{name: t.name(id), dir: in, folder: n.dir(), size: m(n), mtime: n.MTime})
	}
	a.mu.RUnlock()
	if len(rows) == 0 {
		return "", errors.New("La lista está vacía: no hay nada que guardar")
	}
	path, err := askSave(a.ctx, fileName(name)+".xlsx")
	if err != nil || path == "" {
		return "", err
	}
	if !strings.EqualFold(filepath.Ext(path), ".xlsx") {
		if path += ".xlsx"; exists(path) { // Windows solo ha preguntado por el nombre que se escribió
			path = freeName(path, "")
		}
	}
	var b bytes.Buffer
	if err := writeXLSX(&b, rows); err != nil {
		return "", err
	}
	if err := escribeSeguro(path, b.Bytes()); err != nil {
		return "", errors.New("No se ha podido guardar ahí. Si tienes ese archivo abierto en Excel, ciérralo y vuelve a intentarlo")
	}
	return path, nil
}

// fileName quita lo que Windows no deja poner en un nombre.
func fileName(s string) string {
	s = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`<>:"/\|?*`, r) {
			return ' '
		}
		return r
	}, s)
	s = strings.TrimRight(strings.Join(strings.Fields(s), " "), ".")
	if s == "" {
		return "Lista de TurboCUT"
	}
	return s
}

func writeXLSX(w io.Writer, rows []listRow) error {
	const head = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n"
	const main = `xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`
	const rels = `xmlns="http://schemas.openxmlformats.org/package/2006/relationships"`
	const office = `http://schemas.openxmlformats.org/officeDocument/2006/relationships`
	const sheetType = `application/vnd.openxmlformats-officedocument.spreadsheetml.`
	z := zip.NewWriter(w)
	put := func(name, body string) error {
		f, err := z.Create(name)
		if err == nil {
			_, err = io.WriteString(f, head+body)
		}
		return err
	}
	var s strings.Builder
	fmt.Fprintf(&s, `<worksheet %s><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`, main)
	s.WriteString(`<cols><col min="1" max="1" width="48" customWidth="1"/><col min="2" max="2" width="70" customWidth="1"/><col min="3" max="3" width="10" customWidth="1"/><col min="4" max="4" width="15" customWidth="1"/><col min="5" max="5" width="18" customWidth="1"/></cols><sheetData>`)
	text := func(v string, style int) {
		fmt.Fprintf(&s, `<c t="inlineStr" s="%d"><is><t xml:space="preserve">`, style)
		if r := []rune(v); len(r) > 32000 { // en una celda de Excel no cabe más
			v = string(r[:32000])
		}
		_ = xml.EscapeText(&s, []byte(v)) // lo que no vale en un XML lo cambia por «�»
		s.WriteString(`</t></is></c>`)
	}
	s.WriteString(`<row>`)
	for _, h := range []string{"Nombre", "Carpeta", "Tipo", "Tamaño (MB)", "Modificado"} {
		text(h, 1)
	}
	s.WriteString(`</row>`)
	for _, r := range rows {
		s.WriteString(`<row>`)
		text(r.name, 0)
		text(r.dir, 0)
		if r.folder {
			text("Carpeta", 0)
		} else {
			text("Archivo", 0)
		}
		fmt.Fprintf(&s, `<c s="2"><v>%.6f</v></c>`, float64(r.size)/(1<<20))
		if r.mtime > 0 {
			d := time.Unix(int64(r.mtime), 0)
			_, off := d.Zone()
			fmt.Fprintf(&s, `<c s="3"><v>%.6f</v></c>`, float64(d.Unix()+int64(off))/86400+25569) // los días desde 1900 que cuenta Excel
		}
		s.WriteString(`</row>`)
	}
	fmt.Fprintf(&s, `</sheetData><autoFilter ref="A1:E%d"/></worksheet>`, len(rows)+1)
	for _, f := range [][2]string{
		{"[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="` + sheetType + `sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="` + sheetType + `worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="` + sheetType + `styles+xml"/></Types>`},
		{"_rels/.rels", `<Relationships ` + rels + `><Relationship Id="rId1" Type="` + office + `/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
		{"xl/workbook.xml", `<workbook ` + main + ` xmlns:r="` + office + `"><sheets><sheet name="TurboCUT" sheetId="1" r:id="rId1"/></sheets></workbook>`},
		{"xl/_rels/workbook.xml.rels", `<Relationships ` + rels + `><Relationship Id="rId1" Type="` + office + `/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="` + office + `/styles" Target="styles.xml"/></Relationships>`},
		{"xl/styles.xml", `<styleSheet ` + main + `><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`},
		{"xl/worksheets/sheet1.xml", s.String()},
	} {
		if err := put(f[0], f[1]); err != nil {
			return err
		}
	}
	return z.Close()
}
