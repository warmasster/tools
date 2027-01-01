package vault

import (
	"slices"
	"strings"
)

// RecoveryCode es uno de los códigos de recuperación que da una web al activar el 2FA:
// cada uno sirve una sola vez, para entrar sin el móvil.
type RecoveryCode struct {
	Code string `json:"code"`
	Used bool   `json:"used,omitempty"`
}

// En el archivo no van en un dato propio sino como un campo extra oculto con este nombre
// («código, (usado) código…»). Así un TurboVAULT anterior, que no sabe lo que son, los
// enseña como un campo más y no los pierde al guardar.
const (
	recoveryField = "Códigos de recuperación"
	recoverySep   = ", "
	recoveryUsed  = "(usado) "
)

// MaxRecovery es cuántos códigos se guardan como mucho en una entrada.
const MaxRecovery = 100

func joinRecovery(l []RecoveryCode) string {
	out := make([]string, 0, len(l))
	for _, c := range l {
		if c.Used {
			out = append(out, recoveryUsed+c.Code)
		} else {
			out = append(out, c.Code)
		}
	}
	return strings.Join(out, recoverySep)
}

func splitRecovery(s string) []RecoveryCode {
	var out []RecoveryCode
	for _, p := range strings.Split(s, recoverySep) {
		code, used := strings.CutPrefix(p, recoveryUsed)
		if code != "" {
			out = append(out, RecoveryCode{Code: code, Used: used})
		}
	}
	return out
}

// CleanRecovery quita los vacíos, los repetidos y lo que no cabría en el campo.
func CleanRecovery(l []RecoveryCode) []RecoveryCode {
	var out []RecoveryCode
	seen := map[string]int{}
	for _, c := range l {
		code := strings.Join(strings.Fields(strings.NewReplacer(",", " ", ";", " ").Replace(c.Code)), " ")
		code = strings.TrimSpace(strings.TrimPrefix(code, strings.TrimSpace(recoveryUsed)))
		if code == "" || len(code) > 128 {
			continue
		}
		if i, ok := seen[code]; ok {
			out[i].Used = out[i].Used || c.Used
			continue
		}
		if len(out) == MaxRecovery {
			break
		}
		seen[code] = len(out)
		out = append(out, RecoveryCode{Code: code, Used: c.Used})
	}
	return out
}

// packed deja el secreto como va en el archivo.
func (s *Secret) packed() Secret {
	p := *s
	if len(p.Recovery) > 0 {
		p.Fields = append(append([]Field(nil), p.Fields...), Field{Name: recoveryField, Value: joinRecovery(p.Recovery), Hidden: true})
		p.Recovery = nil
	}
	return p
}

// unpack saca los códigos de su campo. Si el campo no está escrito tal como lo deja
// packed (lo ha hecho alguien a mano), se queda como un campo normal.
func (s *Secret) unpack() {
	for i, f := range s.Fields {
		if f.Name != recoveryField || !f.Hidden || len(s.Recovery) > 0 {
			continue
		}
		l := splitRecovery(f.Value)
		if len(l) == 0 || joinRecovery(l) != f.Value || !slices.Equal(CleanRecovery(l), l) {
			continue
		}
		s.Recovery = l
		s.Fields = append(append([]Field(nil), s.Fields[:i]...), s.Fields[i+1:]...)
		return
	}
}
