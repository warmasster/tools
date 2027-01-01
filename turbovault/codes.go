package main

// Códigos de un solo uso: los de 2FA (cambian cada 30 segundos) y los de recuperación (los
// que da la web por si se pierde el móvil).

import (
	"fmt"
	"strings"
	"time"

	"turbovault/internal/totp"
	"turbovault/internal/vault"
)

// CodeRow es el código de ahora y el siguiente de una entrada.
type CodeRow struct {
	ID     string `json:"id"`
	Code   string `json:"code"`
	Next   string `json:"next"`
	Left   int    `json:"left"`
	Period int    `json:"period"`
}

func nextCode(k *totp.Key, now time.Time) string {
	return k.CodeAt(now.Add(time.Duration(k.Period) * time.Second))
}

func (a *Agent) codes(now time.Time) ([]CodeRow, error) {
	out := []CodeRow{}
	err := a.v.Each(func(it vault.Item, s vault.Secret) {
		if s.TOTP == "" {
			return
		}
		k, err := totp.Parse(s.TOTP)
		if err != nil {
			return
		}
		code, left := k.Code(now)
		out = append(out, CodeRow{ID: it.ID, Code: code, Next: nextCode(k, now), Left: left, Period: k.Period})
	})
	return out, err
}

// TOTPTest es lo que dice una clave recién puesta, para comprobarla antes de guardar.
type TOTPTest struct {
	TOTPInfo
	Issuer  string `json:"issuer,omitempty"`
	Account string `json:"account,omitempty"`
}

func testTOTP(secret string) (any, error) {
	k, err := totp.Parse(secret)
	if err != nil {
		return nil, errCode("invalid", err.Error())
	}
	code, left := k.Code(time.Now())
	return TOTPTest{TOTPInfo{Code: code, Left: left, Period: k.Period}, k.Issuer, k.Account}, nil
}

// useRecovery copia un código de recuperación y lo da por gastado (o lo desmarca).
func (a *Agent) useRecovery(id, code string, used bool) (any, error) {
	left, found, was := 0, false, false
	it, _, err := a.v.Get(id)
	if err != nil {
		return nil, err
	}
	if it, err = a.v.Edit(id, func(_ *vault.Item, s *vault.Secret) error {
		for i := range s.Recovery {
			if s.Recovery[i].Code == code {
				found, was = true, s.Recovery[i].Used
				s.Recovery[i].Used = used
			}
			if !s.Recovery[i].Used {
				left++
			}
		}
		if !found {
			return errCode("notfound", "Ese código ya no está en la entrada.")
		}
		return nil
	}); err != nil {
		return nil, err
	}
	out := map[string]int{"left": left, "clearIn": 0}
	if used {
		secs, err := a.copySecret(code)
		if err != nil {
			if !was { // no se ha copiado: no está gastado
				a.useRecovery(id, code, false)
			}
			return nil, err
		}
		out["clearIn"] = secs
		a.event(vault.Event{Kind: "recovery", Item: id, Title: it.Title, Src: "app"})
	}
	a.broadcast()
	a.requestBackup()
	return out, nil
}

// pendingField guarda, mientras se arregla una entrada, la contraseña nueva que se ha
// copiado para ponerla en la web. Si la sesión se acaba a medias, no se pierde.
const pendingField = "Contraseña nueva (sin confirmar)"

func pendingOf(s *vault.Secret) string {
	for _, f := range s.Fields {
		if f.Name == pendingField {
			return f.Value
		}
	}
	return ""
}

func dropPending(fields []vault.Field) []vault.Field {
	var out []vault.Field
	for _, f := range fields {
		if f.Name != pendingField {
			out = append(out, f)
		}
	}
	return out
}

// setPending apunta la contraseña nueva sin tocar la de ahora; vacía, la olvida.
func (a *Agent) setPending(id, password string) (vault.Item, error) {
	it, err := a.v.Edit(id, func(_ *vault.Item, s *vault.Secret) error {
		s.Fields = dropPending(s.Fields)
		if password != "" {
			s.Fields = append(s.Fields, vault.Field{Name: pendingField, Value: password, Hidden: true})
		}
		return nil
	})
	if err == nil {
		a.broadcast()
		a.requestBackup()
	}
	return it, err
}

func mergeTitle(r vault.MergeResult) string {
	var l []string
	for _, x := range []struct {
		n         int
		one, many string
	}{{r.Added, "nueva", "nuevas"}, {r.Updated, "cambiada", "cambiadas"}, {r.Trashed, "a la papelera", "a la papelera"}} {
		if x.n == 1 {
			l = append(l, "1 "+x.one)
		} else if x.n > 1 {
			l = append(l, fmt.Sprintf("%d %s", x.n, x.many))
		}
	}
	return strings.Join(l, ", ")
}
