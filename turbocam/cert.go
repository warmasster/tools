package main

// Certificado propio para el HTTPS de la conexión directa y por wifi. El navegador
// del móvil solo deja usar la cámara en páginas seguras; por Cloudflare el
// certificado es de verdad, pero directo no hay forma de tener uno sin dominio, así
// que la primera vez el móvil avisa y hay que aceptar. Se guarda y se reutiliza
// para que ese aviso salga lo menos posible.

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"io/fs"
	"math/big"
	"net"
	"path/filepath"
	"time"
)

func loadOrCreateCert() (tls.Certificate, error) {
	certPath := filepath.Join(dataDir(), "cert.pem")
	keyPath := filepath.Join(dataDir(), "key.pem")
	c, lerr := tls.LoadX509KeyPair(certPath, keyPath)
	if lerr == nil {
		if leaf, err := x509.ParseCertificate(c.Certificate[0]); err == nil && time.Until(leaf.NotAfter) > 30*24*time.Hour {
			return c, nil
		}
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return tls.Certificate{}, err
	}
	serial, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	tpl := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: "TurboCAM", Organization: []string{"TurboCAM"}},
		NotBefore:             time.Now().Add(-24 * time.Hour),
		NotAfter:              time.Now().AddDate(5, 0, 0),
		KeyUsage:              x509.KeyUsageDigitalSignature,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		DNSNames:              []string{"turbocam.local", "localhost"},
		IPAddresses:           []net.IP{net.IPv4(127, 0, 0, 1)},
	}
	for _, ip := range privateIPv4s() {
		tpl.IPAddresses = append(tpl.IPAddresses, ip)
	}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if err != nil {
		return tls.Certificate{}, err
	}
	kb, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return tls.Certificate{}, err
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kb})
	// Si están pero ahora no se pueden leer, no se pisan: los móviles ya se fían de ese
	// certificado y habría que volver a aceptarlo en todos.
	var pe *fs.PathError
	if lerr == nil || !errors.As(lerr, &pe) || errors.Is(lerr, fs.ErrNotExist) {
		if escribeSeguro(certPath, certPEM) == nil {
			escribeSeguro(keyPath, keyPEM)
		}
	}
	return tls.X509KeyPair(certPEM, keyPEM)
}
