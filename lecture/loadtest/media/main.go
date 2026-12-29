// Loopback-only WebRTC load test. No external ICE, TURN, StudyGram or account credentials.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"net"
	"os"
	"runtime"
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pion/rtp"
	"github.com/pion/webrtc/v4"
)

type pair struct{ send, receive *webrtc.PeerConnection }
type report struct {
	Students, Publishers, AudioPaths, HeardAll, Packets, Expected, Invalid, WriteErrors                   int
	Seconds, ConnectSeconds, P95PeerMs, P95FirstPacketMs, P95MaxGapMs, MaxGapMs, DeliveryPercent, HeapMiB float64
}
type counter struct {
	seen             []bool
	n, invalid       int
	first, last, gap time.Duration
}

func check(err error) {
	if err != nil {
		panic(err)
	}
}
func p95(a []float64) float64    { sort.Float64s(a); return a[(len(a)*95-1)/100] }
func ms(d time.Duration) float64 { return float64(d.Microseconds()) / 1000 }
func parallel(n, width int, fn func(int)) {
	sem := make(chan struct{}, width)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		sem <- struct{}{}
		wg.Add(1)
		go func(j int) { defer wg.Done(); defer func() { <-sem }(); fn(j) }(i)
	}
	wg.Wait()
}
func link(api *webrtc.API, source *webrtc.TrackLocalStaticRTP, handle func(*rtp.Packet)) pair {
	sender, err := api.NewPeerConnection(webrtc.Configuration{})
	check(err)
	receiver, err := api.NewPeerConnection(webrtc.Configuration{})
	check(err)
	ready := make(chan struct{}, 2)
	for _, pc := range []*webrtc.PeerConnection{sender, receiver} {
		var once sync.Once
		pc.OnConnectionStateChange(func(s webrtc.PeerConnectionState) {
			if s == webrtc.PeerConnectionStateConnected {
				once.Do(func() { ready <- struct{}{} })
			}
		})
	}
	receiver.OnTrack(func(t *webrtc.TrackRemote, _ *webrtc.RTPReceiver) {
		for {
			packet, _, err := t.ReadRTP()
			if err != nil {
				return
			}
			handle(packet)
		}
	})
	track, err := sender.AddTrack(source)
	check(err)
	go func() {
		for {
			if _, _, err := track.ReadRTCP(); err != nil {
				return
			}
		}
	}()
	offer, err := sender.CreateOffer(nil)
	check(err)
	done := webrtc.GatheringCompletePromise(sender)
	check(sender.SetLocalDescription(offer))
	<-done
	check(receiver.SetRemoteDescription(*sender.LocalDescription()))
	answer, err := receiver.CreateAnswer(nil)
	check(err)
	done = webrtc.GatheringCompletePromise(receiver)
	check(receiver.SetLocalDescription(answer))
	<-done
	check(sender.SetRemoteDescription(*receiver.LocalDescription()))
	timer := time.NewTimer(15 * time.Second)
	defer timer.Stop()
	for i := 0; i < 2; i++ {
		select {
		case <-ready:
		case <-timer.C:
			panic("local WebRTC connection timeout")
		}
	}
	return pair{sender, receiver}
}
func main() {
	n := flag.Int("students", 25, "25, 100 or 300 students in addition to one teacher")
	pubs := flag.Int("speakers", 1, "one teacher or teacher plus two invited students")
	secs := flag.Int("seconds", 20, "5 through 120")
	file := flag.String("frames", "frames.json", "Opus frames from signal.cjs")
	flag.Parse()
	if (*n != 25 && *n != 100 && *n != 300) || (*pubs != 1 && *pubs != 3) || *secs < 5 || *secs > 120 {
		panic("invalid test size")
	}
	data, err := os.ReadFile(*file)
	check(err)
	var frames [][]byte
	check(json.Unmarshal(data, &frames))
	if len(frames) != 50 {
		panic("need one second of Opus frames")
	}
	for _, f := range frames {
		if len(f) != 80 {
			panic("expected 32 kbit/s Opus")
		}
	}
	var engine webrtc.SettingEngine
	engine.SetNetworkTypes([]webrtc.NetworkType{webrtc.NetworkTypeUDP4})
	engine.SetIncludeLoopbackCandidate(true)
	local := func(ip net.IP) bool { return ip.IsLoopback() }
	engine.SetIPFilter(local)
	engine.SetRemoteIPFilter(local)
	media := &webrtc.MediaEngine{}
	opus := webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeOpus, ClockRate: 48000, Channels: 2, SDPFmtpLine: "minptime=10;useinbandfec=1"}
	check(media.RegisterCodec(webrtc.RTPCodecParameters{RTPCodecCapability: opus, PayloadType: 111}, webrtc.RTPCodecTypeAudio))
	api := webrtc.NewAPI(webrtc.WithSettingEngine(engine), webrtc.WithMediaEngine(media))
	count := *n * *pubs // Guests are students. Each voice goes to everyone except its source.
	packets := *secs * 50
	stats := report{Students: *n, Publishers: *pubs, AudioPaths: count, Expected: count * packets}
	pcs := make([]pair, count+*pubs)
	times := make([]float64, len(pcs))
	var origin time.Time
	var start sync.Once
	var writing atomic.Int64
	makeTrack := func(i int) *webrtc.TrackLocalStaticRTP {
		track, err := webrtc.NewTrackLocalStaticRTP(opus, fmt.Sprint(i), "pilot")
		check(err)
		return track
	}
	sources := make([]*webrtc.TrackLocalStaticRTP, *pubs)
	relays := make([]*webrtc.TrackLocalStaticRTP, *pubs)
	begin := time.Now()
	for i := 0; i < *pubs; i++ {
		sources[i], relays[i] = makeTrack(i), makeTrack(i)
		before := time.Now()
		pcs[count+i] = link(api, sources[i], func(p *rtp.Packet) {
			if err := relays[i].WriteRTP(p); err != nil {
				writing.Add(1)
			}
		})
		times[count+i] = ms(time.Since(before))
	}
	totals := make([]counter, count)
	var locks [64]sync.Mutex
	parallel(count, 16, func(i int) {
		totals[i].seen = make([]bool, packets)
		before := time.Now()
		pcs[i] = link(api, relays[i / *n], func(p *rtp.Packet) {
			start.Do(func() { panic("unexpected media before start") })
			now := time.Since(origin)
			mu := &locks[i%len(locks)]
			mu.Lock()
			defer mu.Unlock()
			r := &totals[i]
			idx := int(p.Timestamp/960) - 1
			if idx < 0 || idx >= packets || !bytes.Equal(frames[idx%50], p.Payload) {
				r.invalid++
				return
			}
			if r.seen[idx] {
				return
			}
			if r.n == 0 {
				r.first = now
			} else if now-r.last > r.gap {
				r.gap = now - r.last
			}
			r.last = now
			r.n++
			r.seen[idx] = true
		})
		times[i] = ms(time.Since(before))
	})
	stats.ConnectSeconds = time.Since(begin).Seconds()
	stats.P95PeerMs = p95(times)
	time.Sleep(500 * time.Millisecond)
	start.Do(func() { origin = time.Now() })
	for i := 0; i < packets; i++ {
		time.Sleep(time.Until(origin.Add(time.Duration(i) * 20 * time.Millisecond)))
		for j, t := range sources {
			p := &rtp.Packet{Header: rtp.Header{Version: 2, SequenceNumber: uint16(i + 1), Timestamp: uint32((i + 1) * 960), SSRC: uint32(j + 1), PayloadType: 111}, Payload: frames[i%50]}
			if err := t.WriteRTP(p); err != nil {
				writing.Add(1)
			}
		}
	}
	stats.Seconds = time.Since(origin).Seconds() + .02
	time.Sleep(1500 * time.Millisecond)
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	stats.HeapMiB = float64(mem.HeapAlloc) / (1024 * 1024)
	first := make([]float64, count)
	gaps := make([]float64, count)
	voiceCount := make([]int, *n+1)
	for i := range totals {
		mu := &locks[i%len(locks)]
		mu.Lock()
		r := totals[i]
		mu.Unlock()
		stats.Packets += r.n
		stats.Invalid += r.invalid
		first[i] = ms(r.first)
		gaps[i] = ms(r.gap)
		student := (i%*n + i / *n + 1) % (*n + 1)
		if r.n > 0 {
			voiceCount[student]++
		}
	}
	for i, voices := range voiceCount {
		expected := *pubs
		if i < *pubs {
			expected--
		}
		if i > 0 && voices == expected {
			stats.HeardAll++
		}
	}
	stats.WriteErrors = int(writing.Load())
	stats.P95FirstPacketMs = p95(first)
	stats.P95MaxGapMs = p95(gaps)
	stats.MaxGapMs = gaps[len(gaps)-1]
	stats.DeliveryPercent = 100 * float64(stats.Packets) / float64(stats.Expected)
	parallel(len(pcs), 20, func(i int) { pcs[i].send.Close(); pcs[i].receive.Close() })
	check(json.NewEncoder(os.Stdout).Encode(stats))
	if stats.Invalid != 0 || stats.HeardAll != *n || stats.WriteErrors != 0 || stats.DeliveryPercent < 99.9 {
		os.Exit(2)
	}
}
