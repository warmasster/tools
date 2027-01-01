package main

// Restaurar una copia: ponerla en lugar de la bóveda, o elegir qué se trae de ella. Antes
// de nada se dice qué hay en cada sitio.

import (
	"errors"

	"turbovault/internal/vault"
	"turbovault/internal/winsec"
)

// RestorePlan es lo que trae una copia. Compared: la bóveda estaba abierta y se han podido
// comparar.
type RestorePlan struct {
	vault.FileInfo
	Compared bool `json:"compared"`
	vault.MergePlan
}

func copyPath(p string) (string, error) {
	if p == "auto" {
		p = rescuePath()
	}
	if !vault.LooksLikeVault(p) {
		return "", errCode("invalid", "Ese archivo no es una copia de TurboVAULT.")
	}
	if winsec.SamePath(p, vaultPath()) {
		return "", errCode("invalid", "Esa es la bóveda que ya estás usando.")
	}
	return p, nil
}

// withCopy abre una copia con su contraseña maestra, solo para mirarla.
func (a *Agent) withCopy(path, master string, fn func(*vault.Vault) error) error {
	path, err := copyPath(path)
	if err != nil {
		return err
	}
	var o *vault.Vault
	err = a.masterTry(func() error {
		var e error
		o, e = vault.OpenCopy(path, master)
		return e
	})
	if errors.Is(err, vault.ErrWrong) {
		return errCode("wrong", "La contraseña maestra de esa copia no es esa.")
	}
	if err != nil {
		return err
	}
	defer o.Lock()
	return fn(o)
}

func (a *Agent) checkBackup(path, master string) (any, error) {
	if master == "" {
		_, err := copyPath(path)
		return nil, err
	}
	out := RestorePlan{MergePlan: vault.MergePlan{Rows: []vault.MergeRow{}, Missing: []vault.Item{}}}
	err := a.withCopy(path, master, func(o *vault.Vault) error {
		out.FileInfo = o.Info()
		if a.expired() || !a.v.Unlocked() {
			return nil // cerrada: solo se puede decir qué hay en la copia
		}
		p, err := a.v.PlanMerge(o)
		out.Compared, out.MergePlan = err == nil, p
		return err
	})
	return out, err
}

// MergeDone es el resultado de juntar, y dónde ha quedado la bóveda de antes.
type MergeDone struct {
	vault.MergeResult
	Saved string `json:"saved"`
}

func (a *Agent) mergeCopy(path, master string, keys []string) (any, error) {
	var out MergeDone
	err := a.withCopy(path, master, func(o *vault.Vault) error {
		if len(keys) == 0 {
			return errCode("invalid", "No has elegido ninguna entrada.")
		}
		saved, err := a.v.Snapshot("antes-de-juntar")
		if err != nil {
			return errCode("error", "No se ha podido guardar antes una copia de tu bóveda, así que no se ha traído nada. ¿Está lleno el disco?")
		}
		out.Saved = saved
		out.MergeResult, err = a.v.ApplyMerge(o, keys)
		return err
	})
	if err != nil {
		return nil, err
	}
	a.event(vault.Event{Kind: "merge", Title: mergeTitle(out.MergeResult), Src: "app"})
	a.broadcast()
	a.requestBackup()
	return out, nil
}
