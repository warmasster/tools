package main

import (
	"context"
	"crypto/x509"
	"errors"
	"net"
	"os"
	"strings"
	"syscall"
)

// falloClaro es un error contado para quien usa el programa. Por dentro sigue siendo el
// de siempre (errors.Is y errors.As lo encuentran).
type falloClaro struct {
	texto string
	err   error
}

func (f falloClaro) Error() string { return f.texto }
func (f falloClaro) Unwrap() error { return f.err }

func claro(err error, texto string) error { return falloClaro{texto, err} }

var (
	errSinRed     = errors.New("No hay conexión a internet.")
	errPideEntrar = errors.New("No hay conexión: esta red pide entrar antes (pasa en hoteles, bares y trenes). Abre el navegador, entra y vuelve a intentarlo.")
)

const (
	winSinSitio    = syscall.Errno(112) // ERROR_DISK_FULL
	winSinSitio2   = syscall.Errno(39)  // ERROR_HANDLE_DISK_FULL
	winEnUso       = syscall.Errno(32)  // ERROR_SHARING_VIOLATION
	winSoloLectura = syscall.Errno(19)  // ERROR_WRITE_PROTECT
	winVirus       = syscall.Errno(225) // ERROR_VIRUS_INFECTED
)

// explica cuenta en llano por qué ha fallado algo de la red o del disco. Lo que ya viene
// contado, o no se conoce, se queda igual.
func explica(err error) error {
	var ya falloClaro
	var red net.Error
	var dns *net.DNSError
	var op *net.OpError
	var tope x509.UnknownAuthorityError
	var nombre x509.HostnameError
	var fecha x509.CertificateInvalidError
	switch {
	case err == nil, errors.As(err, &ya), errors.Is(err, context.Canceled):
		return err
	case errors.Is(err, winSinSitio), errors.Is(err, winSinSitio2):
		return claro(err, "No queda sitio en el disco. Haz un poco de hueco y vuelve a intentarlo.")
	case errors.Is(err, winVirus):
		return claro(err, "El antivirus no ha dejado guardar el archivo. Mira sus avisos y vuelve a intentarlo.")
	case errors.Is(err, os.ErrPermission), errors.Is(err, winSoloLectura):
		return claro(err, "Windows no deja escribir en esa carpeta. Puede ser el antivirus o que el disco esté protegido.")
	case errors.Is(err, winEnUso):
		return claro(err, "Otro programa tiene ese archivo abierto. Ciérralo y vuelve a intentarlo.")
	case errors.As(err, &tope), errors.As(err, &nombre), errors.As(err, &fecha):
		return claro(err, "No hay conexión segura con GitHub. Mira que la fecha y la hora del PC estén bien, o prueba con otra red.")
	case errors.As(err, &dns):
		return claro(err, errSinRed.Error())
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &red) && red.Timeout():
		return claro(err, "La conexión va muy lenta: GitHub no ha contestado a tiempo. Vuelve a intentarlo.")
	case errors.As(err, &op):
		return claro(err, "No hay conexión con GitHub. Mira que haya internet y vuelve a intentarlo.")
	}
	return err
}

// mayuscula: la primera letra en grande, para lo que escriben los instaladores.
func mayuscula(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > 0 {
		r[0] = []rune(strings.ToUpper(string(r[0])))[0]
	}
	return string(r)
}

// conPunto acaba la frase con un punto, y solo uno.
func conPunto(s string) string {
	s = strings.TrimSpace(s)
	for strings.HasSuffix(s, "..") {
		s = strings.TrimSuffix(s, ".")
	}
	if s == "" || strings.ContainsAny(s[len(s)-1:], ".!?") || strings.HasSuffix(s, "…") {
		return s
	}
	return s + "."
}
