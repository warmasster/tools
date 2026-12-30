package main

// WebRTC: el vídeo del móvil llega directo por UDP, como en una videollamada, sin
// pasar por el túnel de Cloudflare. El navegador del móvil comprime con su
// codificador por hardware y ajusta solo la tasa de bits a lo que da la red (con
// las cuentas que le devuelve el PC); los paquetes perdidos se vuelven a pedir.
//
// La negociación va por la conexión de siempre (WebSocket o HTTP), así que vale
// cualquier enlace. Si la conexión directa no sale (hay redes que no la dejan), el
// vídeo sigue por la conexión de siempre, también en H.264.
//
// Una vez hecha, vive por su cuenta: lleva un canal de datos por el que van los avisos,
// y si se cae la conexión de siempre el vídeo ni se entera.
//
// Todo el UDP entra por un solo puerto, el mismo número que el de la página: así el
// modo directo lo abre en el router con UPnP junto al TCP.

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pion/ice/v4"
	"github.com/pion/logging"
	"github.com/pion/rtcp"
	"github.com/pion/webrtc/v4"
)

// rtcTestLoss (TURBOCAM_RTCLOSS=1, solo para pruebas): de lo que llega por WebRTC se
// enseña un fotograma de cada tres, como si la red frenara el UDP.
var rtcTestLoss = os.Getenv("TURBOCAM_RTCLOSS") != ""

// stunServers: para que cada lado sepa su dirección pública (y abrir paso en el NAT).
var stunServers = []string{"stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"}

type rtcHub struct {
	api  *webrtc.API
	conn net.PacketConn
	mux  *ice.UniversalUDPMuxDefault
	port int
}

func newRTCHub(port int) (*rtcHub, error) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP(listenHost), Port: port})
	if err != nil {
		if conn, err = net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP(listenHost)}); err != nil {
			return nil, err
		}
	}
	conn.SetReadBuffer(1 << 20) // que un parón del PC no tire paquetes
	quiet := &logging.DefaultLoggerFactory{Writer: io.Discard, DefaultLogLevel: logging.LogLevelDisabled, ScopeLevels: map[string]logging.LogLevel{}}
	mux := ice.NewUniversalUDPMuxDefault(ice.UniversalUDPMuxParams{UDPConn: conn, Logger: quiet.NewLogger("ice")})

	m := &webrtc.MediaEngine{}
	fb := []webrtc.RTCPFeedback{{Type: "goog-remb"}, {Type: "ccm", Parameter: "fir"}, {Type: "nack"}, {Type: "nack", Parameter: "pli"}, {Type: "transport-cc"}}
	codec := func(mime, fmtp string, pt webrtc.PayloadType) error {
		if err := m.RegisterCodec(webrtc.RTPCodecParameters{RTPCodecCapability: webrtc.RTPCodecCapability{
			MimeType: mime, ClockRate: 90000, RTCPFeedback: fb, SDPFmtpLine: fmtp,
		}, PayloadType: pt}, webrtc.RTPCodecTypeVideo); err != nil {
			return err
		}
		return m.RegisterCodec(webrtc.RTPCodecParameters{RTPCodecCapability: webrtc.RTPCodecCapability{
			MimeType: webrtc.MimeTypeRTX, ClockRate: 90000, SDPFmtpLine: "apt=" + strconv.Itoa(int(pt)),
		}, PayloadType: pt + 1}, webrtc.RTPCodecTypeVideo)
	}
	// H.264 en los perfiles que suelen dar los móviles, y VP8 para los que no lo ofrecen.
	for i, pl := range []string{"42e01f", "42001f", "4d001f", "640c1f"} {
		if err := codec(webrtc.MimeTypeH264, "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id="+pl, webrtc.PayloadType(102+2*i)); err != nil {
			conn.Close()
			return nil, err
		}
	}
	// Si este PC no decodifica VP8, el móvil no lo ofrece (se lo dice la configuración).
	if err := codec(webrtc.MimeTypeVP8, "", 96); err != nil {
		conn.Close()
		return nil, err
	}
	ir, err := rtpInterceptors(m)
	if err != nil {
		conn.Close()
		return nil, err
	}
	se := webrtc.SettingEngine{LoggerFactory: quiet}
	se.SetICEUDPMux(mux)
	se.SetNetworkTypes([]webrtc.NetworkType{webrtc.NetworkTypeUDP4})
	if ip := net.ParseIP(listenHost); ip != nil && ip.IsLoopback() { // pruebas: sin salir de este PC
		se.SetIncludeLoopbackCandidate(true)
		se.SetICEMulticastDNSMode(ice.MulticastDNSModeDisabled)
	} else {
		se.SetICEMulticastDNSMode(ice.MulticastDNSModeQueryOnly) // el móvil esconde su IP local tras un nombre .local
	}
	se.SetICETimeouts(4*time.Second, 8*time.Second, time.Second)
	api := webrtc.NewAPI(webrtc.WithMediaEngine(m), webrtc.WithInterceptorRegistry(ir), webrtc.WithSettingEngine(se))
	return &rtcHub{api: api, conn: conn, mux: mux, port: conn.LocalAddr().(*net.UDPAddr).Port}, nil
}

func (h *rtcHub) Close() {
	h.mux.Close()
	h.conn.Close()
}

// rtcPeer es la conexión WebRTC de un móvil.
type rtcPeer struct {
	pc     *webrtc.PeerConnection
	dc     atomic.Pointer[webrtc.DataChannel] // avisos (abierto)
	ssrc   atomic.Uint32
	lastRx atomic.Int64 // último paquete de vídeo (UnixNano)
	stats  atomic.Pointer[rtpStats]
	once   sync.Once
}

func (r *rtcPeer) close() { r.once.Do(func() { r.pc.Close() }) }

// dcTransport manda los avisos por el canal de datos de WebRTC.
type dcTransport struct{ peer *rtcPeer }

func (t dcTransport) send(msg any) error {
	b, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	dc := t.peer.dc.Load()
	if dc == nil {
		return errNoLink
	}
	return dc.SendText(string(b))
}

func (t dcTransport) close() { t.peer.close() }

// quiet dice cuánto hace que no llega vídeo.
func (r *rtcPeer) quiet() time.Duration { return time.Since(time.Unix(0, r.lastRx.Load())) }

// pli pide un fotograma clave al codificador del móvil.
func (r *rtcPeer) pli() {
	if s := r.ssrc.Load(); s != 0 {
		r.pc.WriteRTCP([]rtcp.Packet{&rtcp.PictureLossIndication{MediaSSRC: s}})
	}
}

// rtcSignal: mensajes de negociación del móvil ({t:"rtc", sdp} y {t:"ice", c}).
type rtcSignal struct {
	T   string                   `json:"t"`
	SDP string                   `json:"sdp"`
	C   *webrtc.ICECandidateInit `json:"c"`
}

func (e *Engine) onRTCSignal(p *phone, data []byte) {
	var m rtcSignal
	if json.Unmarshal(data, &m) != nil {
		return
	}
	switch m.T {
	case "rtc":
		e.rtcOffer(p, m.SDP)
	case "ice":
		p.mu.Lock()
		peer := p.rtc
		p.mu.Unlock()
		if peer != nil && m.C != nil && m.C.Candidate != "" {
			err := peer.pc.AddICECandidate(*m.C)
			dumpLog(p.id, fmt.Sprintf("rtc: candidato del móvil %s (err=%v)", m.C.Candidate, err))
		}
	case "rtcstop":
		e.rtcDrop(p, nil, false)
	}
}

func (e *Engine) rtcOffer(p *phone, sdp string) {
	if e.rtc == nil || len(sdp) > 64<<10 {
		p.t.send(map[string]any{"t": "rtcoff"})
		return
	}
	e.rtcDrop(p, nil, false)
	var ice []webrtc.ICEServer
	for _, u := range stunServers {
		ice = append(ice, webrtc.ICEServer{URLs: []string{u}})
	}
	pc, err := e.rtc.api.NewPeerConnection(webrtc.Configuration{ICEServers: ice, BundlePolicy: webrtc.BundlePolicyMaxBundle})
	if err != nil {
		p.t.send(map[string]any{"t": "rtcoff"})
		return
	}
	peer := &rtcPeer{pc: pc}
	p.mu.Lock()
	prev := p.rtc
	p.rtc = peer
	p.mu.Unlock()
	if prev != nil { // otra oferta a la vez, por otra conexión
		prev.close()
	}
	pc.OnICECandidate(func(c *webrtc.ICECandidate) {
		if c != nil {
			init := c.ToJSON()
			dumpLog(p.id, "rtc: candidato del PC "+init.Candidate)
			p.t.send(map[string]any{"t": "ice", "c": init})
		}
	})
	pc.OnICEConnectionStateChange(func(s webrtc.ICEConnectionState) {
		msg := "rtc: ICE " + s.String()
		if s == webrtc.ICEConnectionStateConnected {
			for _, tr := range pc.GetTransceivers() {
				if r := tr.Receiver(); r != nil && r.Transport() != nil {
					if pair, err := r.Transport().ICETransport().GetSelectedCandidatePair(); err == nil && pair != nil {
						msg += " por " + pair.String()
					}
					break
				}
			}
		}
		dumpLog(p.id, msg)
	})
	pc.OnTrack(func(tr *webrtc.TrackRemote, _ *webrtc.RTPReceiver) {
		if tr.Kind() != webrtc.RTPCodecTypeVideo {
			return
		}
		peer.ssrc.Store(uint32(tr.SSRC()))
		go e.readRTC(p, peer, tr)
	})
	pc.OnConnectionStateChange(func(s webrtc.PeerConnectionState) {
		if s == webrtc.PeerConnectionStateFailed || s == webrtc.PeerConnectionStateClosed {
			e.rtcDrop(p, peer, true)
		}
	})
	pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		dc.OnOpen(func() {
			peer.dc.Store(dc)
			p.mu.Lock()
			if p.rtc == peer {
				p.t.setDC(dcTransport{peer})
			}
			p.mu.Unlock()
		})
		dc.OnMessage(func(m webrtc.DataChannelMessage) {
			if m.IsString && len(m.Data) < 64<<10 && e.onText != nil {
				e.onText(p, dcTransport{peer}, m.Data)
			}
		})
	})
	fail := func() {
		e.rtcDrop(p, peer, true)
	}
	if _, err := pc.AddTransceiverFromKind(webrtc.RTPCodecTypeVideo, webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionRecvonly}); err != nil {
		fail()
		return
	}
	for _, l := range strings.Split(sdp, "\n") {
		if strings.HasPrefix(l, "a=candidate:") {
			dumpLog(p.id, "rtc: candidato del móvil (oferta) "+strings.TrimSpace(l))
		}
	}
	if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: sdp}); err != nil {
		dumpLog(p.id, fmt.Sprintf("rtc: oferta no válida: %v", err))
		fail()
		return
	}
	ans, err := pc.CreateAnswer(nil)
	if err != nil {
		fail()
		return
	}
	if err := pc.SetLocalDescription(ans); err != nil {
		fail()
		return
	}
	p.mu.Lock()
	start, near := p.bitrate, p.via != "internet" && p.via != "direct"
	p.mu.Unlock()
	if start == 0 { // aún no se ha medido nada
		if start = 1500; near {
			start = 3000
		}
	}
	p.t.send(map[string]any{"t": "rtc", "sdp": withStartBitrate(ans.SDP, start)})
	// La IP pública con el puerto que el router tiene abierto por UPnP. pion solo
	// anuncia la que le da STUN, que sale por otro puerto (al azar) que el router no
	// reenvía: desde los datos del móvil no se llegaría.
	if e.rtcPublic != nil {
		if ip, port := e.rtcPublic(); ip != "" {
			c := publicCandidate(ip, port, e.rtc.port)
			mid := sdpMid(ans.SDP)
			idx := uint16(0)
			dumpLog(p.id, "rtc: candidato del PC (UPnP) "+c)
			p.t.send(map[string]any{"t": "ice", "c": webrtc.ICECandidateInit{Candidate: c, SDPMid: &mid, SDPMLineIndex: &idx}})
		}
	}
}

// publicCandidate escribe un candidato ICE «srflx» para la IP pública y el puerto
// externo que el router reenvía al puerto local de WebRTC.
func publicCandidate(ip string, ext, local int) string {
	return fmt.Sprintf("candidate:4207563210 1 udp 1694498815 %s %d typ srflx raddr 0.0.0.0 rport %d", ip, ext, local)
}

// sdpMid: el identificador de la primera pista (a=mid:) de una descripción SDP.
func sdpMid(sdp string) string {
	for _, l := range strings.Split(sdp, "\n") {
		if v, ok := strings.CutPrefix(strings.TrimSpace(l), "a=mid:"); ok {
			return v
		}
	}
	return "0"
}

// withStartBitrate le dice a Chrome a qué tasa empezar (en kb/s): la que ya se había
// medido por la conexión de siempre o una razonable. Si no, empieza muy abajo (300 kb/s,
// 320x180) y tarda unos segundos en subir. Si es mucho, lo nota enseguida y baja.
func withStartBitrate(sdp string, kbps int) string {
	kbps = min(max(kbps, 600), 6000)
	start := "x-google-start-bitrate=" + strconv.Itoa(kbps)
	video, done := map[string]string{}, map[string]bool{}
	lines := strings.Split(sdp, "\r\n")
	for _, l := range lines {
		// a=rtpmap:102 H264/90000
		if rest, ok := strings.CutPrefix(l, "a=rtpmap:"); ok {
			if pt, codec, ok := strings.Cut(rest, " "); ok {
				if c := strings.ToUpper(codec); strings.HasPrefix(c, "H264/") || strings.HasPrefix(c, "VP8/") {
					video[pt] = l
				}
			}
		}
	}
	for i, l := range lines {
		if rest, ok := strings.CutPrefix(l, "a=fmtp:"); ok {
			if pt, _, ok := strings.Cut(rest, " "); ok && video[pt] != "" && !strings.Contains(l, "x-google-start-bitrate") {
				lines[i], done[pt] = l+";"+start, true
			}
		}
	}
	// El VP8 no lleva parámetros: se le pone la línea.
	for i, l := range lines {
		for pt, m := range video {
			if l == m && !done[pt] {
				lines[i] = l + "\r\na=fmtp:" + pt + " " + start
			}
		}
	}
	return strings.Join(lines, "\r\n")
}

// rtcDrop cierra la conexión WebRTC de un móvil (solo si sigue siendo peer, o la que
// haya con peer nil). tell: avisar al móvil para que vuelva a la conexión de siempre.
func (e *Engine) rtcDrop(p *phone, peer *rtcPeer, tell bool) {
	p.mu.Lock()
	cur := p.rtc
	if cur == nil || (peer != nil && cur != peer) {
		p.mu.Unlock()
		return
	}
	p.rtc = nil
	p.rtcLive.Store(false)
	p.t.setDC(nil)
	p.mu.Unlock()
	cur.close()
	if !p.t.hasBase() {
		go e.removeGone(p) // tampoco está la de siempre: se ha ido
		return
	}
	if tell {
		p.t.send(map[string]any{"t": "rtcoff"})
	}
	e.changed()
}

// readRTC junta los paquetes RTP en fotogramas y se los da al decodificador, cada uno con
// la hora a la que hay que enseñarlo. Lo que falta se vuelve a pedir (ver rtpin.go).
func (e *Engine) readRTC(p *phone, peer *rtcPeer, tr *webrtc.TrackRemote) {
	t := newRTPTrack(peer.pc, tr)
	defer t.close()
	rx := newRTPReceiver()
	var play playout
	var frz freezeMeter
	var n uint32
	logAt := time.Now()
	for {
		pkt, ok, err := t.read(rx.wait(time.Now()))
		if err != nil {
			return
		}
		now := time.Now()
		if ok {
			peer.lastRx.Store(now.UnixNano())
			rx.netRTT = time.Duration(t.rtt.Load())
			rx.push(now, pkt)
		}
		for _, f := range rx.frames(now) {
			n++
			at := play.show(now, f.ts)
			if ms := frz.frame(at); ms > 0 {
				rx.stats.Freezes++
				rx.stats.FreezeMs += uint64(ms)
			}
			e.queueFrame(p, videoChunk{kind: frameKindH264, seq: n, key: f.key, gap: f.gap, rtc: true, data: f.data,
				vp8: f.vp8, at: at, rot: f.rot, mirror: f.mirror})
		}
		if q := rx.asks(now); len(q) > 0 {
			peer.nack(rx.ssrc, q)
		}
		if rx.wantKey(now) {
			peer.pli()
		}
		if now.Sub(logAt) >= time.Second {
			logAt = now
			st := rx.stats
			st.RTT, st.Jitter, st.Delay = float64(rx.rtt().Microseconds())/1000, play.jitter(), play.delay()
			peer.stats.Store(&st)
			dumpLog(p.id, "rtc: "+st.String())
		}
	}
}

// rtcUp: el PC ya enseña lo que llega por WebRTC. El móvil deja de mandar por la
// conexión de siempre, y los avisos van por el canal directo.
func (e *Engine) rtcUp(p *phone) {
	if p.rtcLive.Load() {
		return
	}
	// Con el candado, para no cruzarse con rtcDrop: si se acaba de cerrar y esto es lo
	// último que quedaba por decodificar, no hay que tocar nada.
	p.mu.Lock()
	peer := p.rtc
	if peer == nil || !p.rtcLive.CompareAndSwap(false, true) {
		p.mu.Unlock()
		return
	}
	p.rtcN++
	p.rtcSecs, p.rtcAvg, p.rtcLow = 0, 0, 0
	if peer.dc.Load() != nil {
		p.t.setDC(dcTransport{peer})
	}
	p.mu.Unlock()
	if m := p.rtcNews(); m != nil {
		p.t.sendBoth(m)
	}
	e.changed()
}

// rtcNews es el aviso de cómo va WebRTC ahora. Va numerado: sale por dos caminos y uno
// viejo puede llegar el último.
func (p *phone) rtcNews() map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.rtc == nil || p.rtcN == 0 {
		return nil
	}
	t := "rtcshaky"
	if p.rtcLive.Load() {
		t = "rtcok"
	}
	return map[string]any{"t": t, "k": p.rtcN}
}

// rtcPulse mira cuatro veces por segundo si por WebRTC ha dejado de llegar vídeo (el
// móvil ha cambiado de red, por ejemplo). No se tira la conexión: se le dice al móvil que
// mande por la de siempre mientras vuelve o se rehace.
func (e *Engine) rtcPulse() {
	e.mu.Lock()
	phones := e.phoneList()
	e.mu.Unlock()
	for _, p := range phones {
		p.mu.Lock()
		peer := p.rtc
		if peer == nil || !p.rtcLive.Load() || !p.visible || !p.live || p.askFPS < 10 {
			p.mu.Unlock()
			continue
		}
		// Al volver de segundo plano o del reposo, lo primero tarda un poco en llegar.
		q := min(peer.quiet(), time.Since(p.onAt), time.Since(p.askedAt))
		old := p.session == "" // página de una versión anterior: no entiende «rtcshaky»
		if q <= time.Second || old && q <= 3*time.Second {
			p.mu.Unlock()
			continue
		}
		if old {
			p.mu.Unlock()
			e.rtcDrop(p, peer, true)
			continue
		}
		base, dc := p.t.get() // el aviso sale también por el directo: puede no haber otro
		p.rtcLive.Store(false)
		p.rtcN++
		p.t.setDC(nil)
		p.mu.Unlock()
		dumpLog(p.id, "rtc: no llega nada")
		if m := p.rtcNews(); m != nil {
			(&link{base: base, dc: dc}).sendBoth(m)
		}
		e.changed()
	}
}

// rtcWatch mira cada segundo si por WebRTC va lo bastante bien. Hay redes que frenan el
// UDP: si durante un rato llegan menos de la mitad de los fotogramas que da la cámara, se
// prueba por la conexión de siempre, y se queda la que mejor vaya.
func (e *Engine) rtcWatch() {
	e.mu.Lock()
	phones := e.phoneList()
	e.mu.Unlock()
	for _, p := range phones {
		p.mu.Lock()
		peer, want := p.rtc, min(float64(p.askFPS), 30)
		if p.camFPS > 0 {
			want = min(want, p.camFPS)
		}
		fps := p.fps
		if time.Since(p.frameAt) > 2*time.Second {
			fps = 0
		}
		steady := p.visible && p.live && p.askFPS >= 15 && time.Since(p.askedAt) > 4*time.Second && want >= 8
		if !steady {
			p.rtcLow = 0
			p.mu.Unlock()
			continue
		}
		p.rtcSecs++
		msg := ""
		if p.rtcLive.Load() {
			p.rtcAvg = p.rtcAvg*0.8 + fps*0.2
			if fps < want*0.5 {
				p.rtcLow++
			} else {
				p.rtcLow = 0
			}
			if p.rtcLow >= 10 && p.rtcSecs > 15 && !p.rtcKeep && p.t.hasBase() {
				msg = "rtcworse"
				p.wsAvg, p.rtcSecs, p.rtcLow = 0, 0, 0
			}
		} else if p.rtcTried {
			p.wsAvg = p.wsAvg*0.8 + fps*0.2
			if p.rtcSecs >= 15 {
				p.rtcTried = false
				if p.wsAvg < p.rtcAvg*1.15 { // tampoco: se vuelve, y ya no se compara más
					p.rtcKeep = true
					msg = "rtcretry"
				}
			}
		}
		ws, rtc := p.wsAvg, p.rtcAvg
		if msg == "rtcworse" {
			p.rtcTried = true
		}
		p.mu.Unlock()
		switch msg {
		case "rtcworse":
			dumpLog(p.id, fmt.Sprintf("rtc: llegan %.0f fps de %.0f: se prueba la conexión de siempre", rtc, want))
			p.t.sendSafe(map[string]any{"t": msg})
			e.rtcDrop(p, peer, false)
		case "rtcretry":
			dumpLog(p.id, fmt.Sprintf("rtc: por la conexión de siempre va igual o peor (%.0f fps, %.0f por WebRTC): se vuelve", ws, rtc))
			p.t.send(map[string]any{"t": msg})
		}
	}
}

// h264IsKey dice si un fotograma (Annex B) lleva un IDR, desde el que se puede
// empezar a decodificar.
func h264IsKey(b []byte) bool {
	for i := 0; i+3 < len(b); i++ {
		if b[i] == 0 && b[i+1] == 0 && b[i+2] == 1 {
			if b[i+3]&0x1f == 5 {
				return true
			}
			i += 2
		}
	}
	return false
}
