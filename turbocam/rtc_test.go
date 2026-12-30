package main

import (
	"encoding/json"
	"io"
	"net"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/pion/ice/v4"
	"github.com/pion/logging"
	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media"
)

// rtcPhone hace de móvil: entra por el WebSocket y manda el vídeo por WebRTC.
type rtcPhone struct {
	t     *testing.T
	r     *testRig
	id    string
	ws    *websocket.Conn
	pc    *webrtc.PeerConnection
	dc    *webrtc.DataChannel
	track *webrtc.TrackLocalStaticSample
	aus   [][]byte
	ok    atomic.Bool  // el PC ha dicho «rtcok»
	dcCfg atomic.Int64 // configuraciones llegadas por el canal directo
	stop  chan struct{}
}

func (m *rtcPhone) hello(session string) map[string]any {
	m.ws = dialWS(m.t, m.r, "wss")
	m.ws.WriteJSON(map[string]string{"t": "hello", "id": m.id, "name": "Prueba", "model": "Pixel", "session": session})
	hi := readMsg(m.t, m.ws, "hi")
	readMsg(m.t, m.ws, "config")
	m.ws.WriteJSON(map[string]any{"t": "state", "visible": true, "live": true, "cam": 30})
	return hi
}

func newRTCPhone(t *testing.T, r *testRig, id string) *rtcPhone {
	t.Helper()
	if !h264OK() {
		t.Skip("sin decodificador H.264 en este Windows")
	}
	data, err := os.ReadFile("testdata/360p.h264")
	if err != nil {
		t.Fatal(err)
	}
	m := &rtcPhone{t: t, r: r, id: id, aus: splitAnnexB(data), stop: make(chan struct{})}
	if hi := m.hello("sesion0001"); hi["resumed"] != false {
		t.Fatalf("la primera vez no se reanuda nada: %v", hi)
	}
	udp, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	quiet := &logging.DefaultLoggerFactory{Writer: io.Discard}
	se := webrtc.SettingEngine{LoggerFactory: quiet}
	se.SetICEUDPMux(ice.NewUDPMuxDefault(ice.UDPMuxParams{UDPConn: udp, Logger: quiet.NewLogger("ice")}))
	se.SetIncludeLoopbackCandidate(true)
	se.SetICEMulticastDNSMode(ice.MulticastDNSModeDisabled)
	se.SetNetworkTypes([]webrtc.NetworkType{webrtc.NetworkTypeUDP4})
	me := &webrtc.MediaEngine{}
	me.RegisterDefaultCodecs()
	pc, err := webrtc.NewAPI(webrtc.WithMediaEngine(me), webrtc.WithSettingEngine(se)).NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	m.pc = pc
	t.Cleanup(func() { close(m.stop); pc.Close(); udp.Close() })
	m.track, _ = webrtc.NewTrackLocalStaticSample(webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeH264, ClockRate: 90000,
		SDPFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f"}, "v", "camara")
	if _, err := pc.AddTransceiverFromTrack(m.track, webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionSendonly}); err != nil {
		t.Fatal(err)
	}
	m.dc, _ = pc.CreateDataChannel("avisos", nil)
	m.dc.OnMessage(func(msg webrtc.DataChannelMessage) {
		var x struct{ T string }
		json.Unmarshal(msg.Data, &x)
		switch x.T {
		case "config":
			m.dcCfg.Add(1)
		case "rtcok":
			m.ok.Store(true)
		}
	})
	offer, err := pc.CreateOffer(nil)
	if err != nil {
		t.Fatal(err)
	}
	done := webrtc.GatheringCompletePromise(pc)
	pc.SetLocalDescription(offer)
	<-done
	m.ws.WriteJSON(map[string]string{"t": "rtc", "sdp": pc.LocalDescription().SDP})
	ans := readMsg(t, m.ws, "rtc")["sdp"].(string)
	if !strings.Contains(ans, "x-google-start-bitrate=") {
		t.Error("la respuesta no dice a qué tasa empezar")
	}
	if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeAnswer, SDP: ans}); err != nil {
		t.Fatal(err)
	}
	go m.readWS(m.ws)
	go func() {
		tick := time.NewTicker(time.Second / 30)
		defer tick.Stop()
		for i := 0; ; i++ {
			select {
			case <-m.stop:
				return
			case <-tick.C:
				m.track.WriteSample(media.Sample{Data: m.aus[i%len(m.aus)], Duration: time.Second / 30})
			}
		}
	}()
	return m
}

func (m *rtcPhone) readWS(c *websocket.Conn) {
	c.SetReadDeadline(time.Time{})
	for {
		_, b, err := c.ReadMessage()
		if err != nil {
			return
		}
		var x struct {
			T string
			C *webrtc.ICECandidateInit
		}
		json.Unmarshal(b, &x)
		switch {
		case x.T == "rtcok":
			m.ok.Store(true)
		case x.T == "ice" && x.C != nil:
			m.pc.AddICECandidate(*x.C)
		}
	}
}

func (m *rtcPhone) phone() *phone {
	m.r.e.mu.Lock()
	defer m.r.e.mu.Unlock()
	return m.r.e.phones[m.id]
}

func (m *rtcPhone) frames() uint32 {
	p := m.phone()
	if p == nil {
		return 0
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return uint32(p.seq)
}

// El vídeo por WebRTC no depende de la conexión de siempre: aunque se corte, sigue, los
// avisos van por el canal directo y al volver el móvil se reengancha donde estaba.
func TestRTCSurvivesWebSocketLoss(t *testing.T) {
	r := newRig(t)
	m := newRTCPhone(t, r, "movilrtc0001")
	waitFor(t, "vídeo por WebRTC", func() bool {
		st := r.e.State()
		return m.ok.Load() && len(st.Phones) == 1 && st.Phones[0].Path == "rtc" && st.Phones[0].Width == 640 && st.Status == "live"
	})
	p := m.phone()
	waitFor(t, "el canal de avisos", func() bool { _, dc := p.t.get(); return dc != nil })

	m.ws.Close()
	waitFor(t, "la baja de la conexión de siempre", func() bool { return !p.t.hasBase() })
	n := m.frames()
	waitFor(t, "que siga llegando vídeo sin WebSocket", func() bool { return m.frames() > n+15 })
	cfgs := m.dcCfg.Load()
	a := defaultAdjust()
	a.Mirror = true
	r.e.SetAdjust(m.id, a)
	waitFor(t, "un ajuste por el canal directo", func() bool { return m.dcCfg.Load() > cfgs })

	if hi := m.hello("sesion0001"); hi["resumed"] != true {
		t.Errorf("al volver no se ha reenganchado: %v", hi)
	}
	go m.readWS(m.ws)
	if m.phone() != p || !p.rtcLive.Load() {
		t.Error("al volver se ha rehecho el móvil y se ha perdido el WebRTC")
	}
	n = m.frames()
	waitFor(t, "que siga el vídeo al volver", func() bool { return m.frames() > n+15 })

	// Sin ninguna de las dos, el móvil se ha ido.
	m.ws.Close()
	waitFor(t, "la segunda baja", func() bool { return !p.t.hasBase() })
	m.pc.Close()
	waitFor(t, "que se dé de baja al móvil", func() bool { return len(r.e.State().Phones) == 0 })
}

// Si la página se recarga (otra sesión), se empieza de cero.
func TestRTCReloadStartsOver(t *testing.T) {
	r := newRig(t)
	m := newRTCPhone(t, r, "movilrtc0002")
	waitFor(t, "vídeo por WebRTC", func() bool { return m.ok.Load() })
	p := m.phone()
	if hi := m.hello("sesion0002"); hi["resumed"] != false {
		t.Errorf("otra página no puede reanudar la de antes: %v", hi)
	}
	waitFor(t, "que se cierre el WebRTC de antes", func() bool {
		p.mu.Lock()
		defer p.mu.Unlock()
		return p.rtc == nil
	})
	if m.phone() == p {
		t.Error("sigue siendo el móvil de antes")
	}
}

// Cada configuración lleva su número: por dos caminos, una vieja puede llegar la última.
func TestConfigsAreNumbered(t *testing.T) {
	r := newRig(t)
	c := dialWS(t, r, "wss")
	c.WriteJSON(map[string]string{"t": "hello", "id": "movilnumeros", "name": "x", "session": "sesion0003"})
	last := readMsg(t, c, "config")["n"].(float64)
	for i := range 3 {
		a := defaultAdjust()
		a.Zoom = float64(i + 2)
		r.e.SetAdjust("movilnumeros", a)
		n := readMsg(t, c, "config")["n"].(float64)
		if n <= last {
			t.Errorf("la configuración %v llega después de la %v", n, last)
		}
		last = n
	}
}

func TestStartBitrateVP8(t *testing.T) {
	sdp := "a=rtpmap:96 VP8/90000\r\na=rtcp-fb:96 nack\r\na=rtpmap:97 rtx/90000\r\na=fmtp:97 apt=96\r\n" +
		"a=rtpmap:102 H264/90000\r\na=fmtp:102 packetization-mode=1\r\n"
	got := withStartBitrate(sdp, 2000)
	for _, want := range []string{"a=fmtp:96 x-google-start-bitrate=2000\r\n", "a=fmtp:102 packetization-mode=1;x-google-start-bitrate=2000\r\n", "a=fmtp:97 apt=96\r\n"} {
		if !strings.Contains(got, want) {
			t.Errorf("falta %q en\n%s", want, got)
		}
	}
	if strings.Count(got, "x-google-start-bitrate") != 2 {
		t.Errorf("de más:\n%s", got)
	}
}

// Lo último que quedaba por decodificar puede salir cuando WebRTC ya se ha cerrado: ni lo
// da por vivo otra vez ni borra la media con la que se compara la otra conexión.
func TestRTCUpAfterDrop(t *testing.T) {
	r := newRig(t)
	c := dialWS(t, r, "wss")
	c.WriteJSON(map[string]string{"t": "hello", "id": "movilcarrera", "name": "x", "session": "sesion0004"})
	readMsg(t, c, "config")
	r.e.mu.Lock()
	p := r.e.phones["movilcarrera"]
	r.e.mu.Unlock()
	p.mu.Lock()
	p.rtcAvg, p.rtcTried = 10, true
	p.mu.Unlock()
	r.e.rtcUp(p)
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.rtcLive.Load() || p.rtcAvg != 10 || !p.rtcTried {
		t.Errorf("vivo=%v media=%v comparando=%v", p.rtcLive.Load(), p.rtcAvg, p.rtcTried)
	}
	if _, dc := p.t.get(); dc != nil {
		t.Error("queda un canal directo de una conexión cerrada")
	}
}
