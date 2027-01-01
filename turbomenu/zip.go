package main

// Comprimir en ZIP (para carpetas y archivos que no se pueden reducir por dentro).

import (
	"archive/zip"
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/klauspost/compress/flate"
)

// Lo que ya viene comprimido se guarda tal cual: recomprimirlo solo gasta tiempo.
var storedExt = map[string]bool{
	"zip": true, "rar": true, "7z": true, "gz": true, "xz": true, "bz2": true, "zst": true,
	"jpg": true, "jpeg": true, "png": true, "gif": true, "webp": true, "heic": true, "avif": true,
	"mp4": true, "mkv": true, "mov": true, "webm": true, "avi": true, "m4v": true,
	"mp3": true, "m4a": true, "aac": true, "ogg": true, "opus": true, "flac": true,
	"docx": true, "xlsx": true, "pptx": true, "odt": true, "pdf": true, "jar": true, "apk": true, "iso": true,
}

func zipName(files []FileInfo) string {
	if len(files) == 1 {
		n := files[0].Name
		if !files[0].IsDir {
			n = strings.TrimSuffix(n, filepath.Ext(n))
		}
		return n + ".zip"
	}
	if d := filepath.Base(files[0].Dir); d != "" && !strings.HasSuffix(d, `\`) {
		return d + ".zip"
	}
	return "Archivos.zip"
}

type zipEntryIn struct {
	path, name string
	size       int64
	mod        time.Time
	dir        bool
}

// listZip es todo lo que iría dentro del ZIP de la selección, lo que pesa y lo que no se
// puede leer.
func listZip(files []FileInfo) (list []zipEntryIn, total int64, skipped []string, err error) {
	uniq := uniqueNames() // dos «nota.txt» de carpetas distintas: el segundo es «nota (2).txt»
	for _, f := range files {
		if !f.IsDir {
			st, err := os.Stat(f.Path)
			if err != nil {
				skipped = append(skipped, f.Name)
				continue
			}
			list = append(list, zipEntryIn{path: f.Path, name: uniq(f.Name), size: st.Size(), mod: st.ModTime()})
			total += st.Size()
			continue
		}
		root, from := uniq(filepath.Base(f.Path)), f.Path
		if st, err := os.Lstat(from); err == nil && !st.IsDir() { // un acceso directo de Windows a otra carpeta
			from += `\` // con la barra, Windows va a la de verdad
		}
		filepath.WalkDir(from, func(p string, d fs.DirEntry, err error) error {
			rel, _ := filepath.Rel(from, p)
			no := func() error {
				skipped = append(skipped, filepath.Join(filepath.Base(f.Path), rel))
				return nil
			}
			if err != nil {
				return no()
			}
			name := filepath.ToSlash(filepath.Join(root, rel))
			info, e := d.Info()
			if e == nil && !d.IsDir() && !d.Type().IsRegular() {
				// Un enlace: va lo que hay detrás. Si es a otra carpeta o ya no lleva a nada, se
				// dice que falta.
				if info, e = os.Stat(p); e == nil && !info.Mode().IsRegular() {
					return no()
				}
			}
			if e != nil {
				return no()
			}
			if d.IsDir() {
				list = append(list, zipEntryIn{name: name + "/", dir: true, mod: info.ModTime()})
				return nil
			}
			list = append(list, zipEntryIn{path: p, name: name, size: info.Size(), mod: info.ModTime()})
			total += info.Size()
			return nil
		})
	}
	if len(list) == 0 {
		if len(skipped) > 0 {
			return nil, 0, nil, errors.New("No se ha podido leer nada: puede que lo esté usando otro programa")
		}
		return nil, 0, nil, errors.New("No hay nada que comprimir")
	}
	return list, total, skipped, nil
}

// makeZip comprime la selección. Lo que no se puede leer (en uso, sin permiso) no se mete y
// se devuelve en skipped: antes entraba vacío y sin avisar, y quien borraba luego la carpeta
// lo perdía.
func makeZip(ctx context.Context, files []FileInfo, pr progressFn) (string, int64, []string, error) {
	list, total, skipped, err := listZip(files)
	if err != nil {
		return "", 0, nil, err
	}
	out := uniquePath(files[0].Dir, zipName(files))
	out, total, more, err := saveZip(ctx, out, list, total, pr)
	if err != nil {
		return "", 0, nil, err
	}
	return out, total, append(skipped, more...), nil
}

// zipMethod: lo que ya viene comprimido se guarda tal cual.
func zipMethod(name string) uint16 {
	if storedExt[lowerExt(name)] {
		return zip.Store
	}
	return zip.Deflate
}

func fastDeflate(w io.Writer) (io.WriteCloser, error) { return flate.NewWriter(w, 5) }

// saveZip escribe esa lista en out (o al lado, si mientras tanto alguien ha puesto otro con ese
// nombre). Devuelve dónde ha quedado, lo que ha metido y lo que no ha podido leer.
func saveZip(ctx context.Context, out string, list []zipEntryIn, total int64, pr progressFn) (_ string, _ int64, skipped []string, err error) {
	fh, err := os.CreateTemp(filepath.Dir(out), filepath.Base(out)+".*.part")
	if err != nil {
		return "", 0, nil, errors.New("No se puede escribir en esa carpeta")
	}
	part := fh.Name()
	zw := zip.NewWriter(fh)
	// El compresor de klauspost es varias veces más rápido que el estándar.
	zw.RegisterCompressor(zip.Deflate, fastDeflate)
	var done int64
	start := time.Now()
	last := time.Time{}
	buf := make([]byte, 1<<20)
	fail := func(e error) (string, int64, []string, error) {
		zw.Close()
		fh.Close()
		os.Remove(part)
		return "", 0, nil, e
	}
	stored := 0
	for _, e := range list {
		if ctx.Err() != nil {
			return fail(ctx.Err())
		}
		h := &zip.FileHeader{Name: e.name, Modified: e.mod}
		if e.dir {
			if _, err := zw.CreateHeader(h); err != nil {
				return fail(err)
			}
			continue
		}
		h.Method = zipMethod(e.name)
		// Primero se abre: si está en uso o sin permiso, ni siquiera sale dentro del ZIP.
		src, err := os.Open(e.path)
		if err != nil {
			skipped = append(skipped, filepath.FromSlash(e.name))
			total -= e.size
			continue
		}
		w, err := zw.CreateHeader(h)
		if err != nil {
			src.Close()
			return fail(err)
		}
		for {
			n, rerr := src.Read(buf)
			if n > 0 {
				if _, werr := w.Write(buf[:n]); werr != nil {
					src.Close()
					return fail(errors.New("No se pudo escribir el ZIP (¿disco lleno?)"))
				}
				done += int64(n)
				if time.Since(last) > 150*time.Millisecond {
					last = time.Now()
					frac := float64(done) / float64(max(total, 1))
					eta := -1.0
					if frac > 0.03 {
						el := time.Since(start).Seconds()
						eta = el/frac - el
					}
					pr(frac, 0, eta, "Comprimiendo")
				}
			}
			if rerr == io.EOF {
				break
			}
			if rerr != nil { // a medias no vale: el ZIP llevaría un archivo cortado
				src.Close()
				return fail(errors.New("No se ha podido leer entero «" + filepath.Base(e.path) + "». Cierra el programa que lo esté usando y vuelve a probar."))
			}
			if ctx.Err() != nil {
				src.Close()
				return fail(ctx.Err())
			}
		}
		src.Close()
		stored++
	}
	if stored == 0 && len(skipped) > 0 {
		return fail(errors.New("No se ha podido leer ningún archivo: puede que los esté usando otro programa"))
	}
	if err := zw.Close(); err != nil {
		return fail(errors.New("No se pudo escribir el ZIP (¿disco lleno?)"))
	}
	if err := fh.Close(); err != nil {
		os.Remove(part)
		return "", 0, nil, errors.New("No se pudo escribir el ZIP (¿disco lleno?)")
	}
	if out, err = coloca(part, out); err != nil {
		os.Remove(part)
		return "", 0, nil, errors.New("No se ha podido guardar el ZIP: " + seguido(porQueNo(err)) + ".")
	}
	return out, total, skipped, nil
}
