package main

// VP8: la reserva para los móviles cuyo Chrome no ofrece H.264 por WebRTC (todos los
// navegadores están obligados a tener uno de los dos). Windows lo decodifica con la
// extensión «VP9 Video Extensions» de la Store, que viene ya puesta en Windows 10 y 11.
// No tiene un CLSID fijo como el de H.264: hay que preguntar a Media Foundation quién
// sabe VP8. El MSVP9DEC.dll de System32 no vale sin ella: solo la llama.

import (
	"errors"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	procMFTEnumEx = mfplat.NewProc("MFTEnumEx")

	mftCategoryVideoDecoder = windows.GUID{Data1: 0xd6c02d4b, Data2: 0x6833, Data3: 0x45b4, Data4: [8]byte{0x97, 0x1a, 0x05, 0xa4, 0xb0, 0x4b, 0xab, 0x91}}
	mfVideoFormatVP80       = windows.GUID{Data1: 0x30385056, Data2: 0x0000, Data3: 0x0010, Data4: [8]byte{0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}}
)

const (
	mftEnumSync          = 0x01 // solo los de siempre: los de la gráfica van de otra manera
	mftEnumSortAndFilter = 0x40
	vtblActivateObject   = 33
)

func newVP8Decoder() (*mfDecoder, error) {
	if err := mfStart(); err != nil {
		return nil, err
	}
	in := struct{ major, sub windows.GUID }{mfMediaTypeVideo, mfVideoFormatVP80}
	var list **comObj
	var n uint32
	r, _, _ := procMFTEnumEx.Call(uintptr(unsafe.Pointer(&mftCategoryVideoDecoder)), mftEnumSync|mftEnumSortAndFilter,
		uintptr(unsafe.Pointer(&in)), 0, uintptr(unsafe.Pointer(&list)), uintptr(unsafe.Pointer(&n)))
	if err := hrErr("decodificadores de VP8", uint32(r)); err != nil {
		return nil, err
	}
	var tr *comObj
	if list != nil {
		for _, a := range unsafe.Slice(list, n) {
			if tr == nil && a.call(vtblActivateObject, uintptr(unsafe.Pointer(&iidIMFTransform)), uintptr(unsafe.Pointer(&tr))) != 0 {
				tr = nil
			}
			a.release()
		}
		windows.CoTaskMemFree(unsafe.Pointer(list))
	}
	if tr == nil {
		return nil, errors.New("este Windows no decodifica VP8 (falta la extensión de vídeo VP9 de la Store)")
	}
	// Sin un tamaño de entrada no lo acepta; con el primer clave se corrige solo.
	return startDecoder(tr, &mfVideoFormatVP80, 640<<32|360)
}

var vp8Probe decoderProbe

// vp8OK dice si este PC puede decodificar VP8 (se mira una vez).
func vp8OK() bool { return vp8Probe.check(newVP8Decoder) }

// vp8IsKey dice si un fotograma VP8 es clave (se puede empezar a decodificar por él).
func vp8IsKey(b []byte) bool {
	return len(b) >= 10 && b[0]&1 == 0 && b[3] == 0x9d && b[4] == 0x01 && b[5] == 0x2a
}
