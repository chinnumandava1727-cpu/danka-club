// Live voice chat at the table (like squad voice in PUBG): tap the mic and talk, everyone with the speaker on hears you.
// The sound goes straight from phone to phone (WebRTC); the room server only introduces the phones, so it costs nothing.
// Two phones connect only when one has the mic on and the other is listening. Used by Rummy and Poker.
import { SERVER, type RoomClient, type VoiceSeat } from '../lib/net';

interface Peer { pc: RTCPeerConnection; tx: RTCRtpTransceiver; audio: HTMLAudioElement; ice: RTCIceCandidateInit[]; iceTimer: number; remote: RTCIceCandidateInit[]; restarts: number; lost: number }
type Data = { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit[]; again?: boolean };
export interface VoiceState { mic: boolean; listen: boolean; seats: VoiceSeat[]; talking: number[]; busy: boolean; trouble: boolean }

/** Small, clear speech: about 24 kbit/s, silent when nobody talks, repaired when packets are lost. */
const tune = (sdp: string): string => {
  const m = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp);
  if (!m) return sdp;
  const extra = 'maxaveragebitrate=24000;usedtx=1;useinbandfec=1;stereo=0';
  const re = new RegExp(`a=fmtp:${m[1]} ([^\\r\\n]*)`);
  return re.test(sdp) ? sdp.replace(re, `a=fmtp:${m[1]} $1;${extra}`) : sdp.replace(m[0], `${m[0]}\r\na=fmtp:${m[1]} ${extra}`);
};

export class Voice {
  state: VoiceState = { mic: false, listen: true, seats: [], talking: [], busy: false, trouble: false };
  private peers = new Map<number, Peer>();
  private track: MediaStreamTrack | null = null;
  private meter: { ctx: AudioContext; an: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null = null;
  private ice: RTCIceServer[] | null = null;
  private timer = 0;
  private me = -1;
  private dead = false;

  constructor(private client: () => RoomClient | null, private token: string, private onChange: (s: VoiceState) => void, private say: (msg: string) => void) {}

  static supported = (): boolean => typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  private set(p: Partial<VoiceState>) { this.state = { ...this.state, ...p }; this.onChange(this.state); }
  /** My public player number at this table (known once the first state arrives). */
  setMe(key: number) { if (key !== this.me) { this.me = key; this.sync(); } }
  /** After joining or a reconnect: tell the room again. */
  hello() { this.client()?.send({ t: 'voice_on', mic: this.state.mic, listen: this.state.listen }); }

  async toggleMic(): Promise<void> {
    if (this.state.busy) return;
    if (this.state.mic) {
      this.track?.stop();
      this.track = null;
      for (const p of this.peers.values()) p.tx.sender.replaceTrack(null).catch(() => {});
      this.stopMeter();
      this.set({ mic: false });
      return this.hello();
    }
    this.set({ busy: true });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      if (this.dead) return stream.getTracks().forEach((t) => t.stop());
      this.track = stream.getAudioTracks()[0];
      this.track.onended = () => { if (this.state.mic) this.toggleMic(); };
      for (const p of this.peers.values()) p.tx.sender.replaceTrack(this.track).catch(() => {});
      this.startMeter(stream);
      this.set({ mic: true, busy: false });
      this.hello();
    } catch (e) {
      this.set({ busy: false });
      this.say((e as Error).name === 'NotAllowedError' ? 'Allow the microphone for this site to talk at the table' : 'No microphone found on this device');
    }
  }
  toggleListen(): void {
    this.set({ listen: !this.state.listen });
    for (const p of this.peers.values()) p.audio.muted = !this.state.listen;
    this.hello();
  }

  onRoster(seats: VoiceSeat[]): void {
    const before = this.state.seats;
    for (const s of seats) if (s.key !== this.me && s.mic && !before.find((b) => b.key === s.key)?.mic) this.onMicOn?.(s.key);
    this.set({ seats });
    this.sync();
  }
  onMicOn?: (key: number) => void;

  /** Who should I be connected to right now? */
  private sync(): void {
    if (this.dead || this.me < 0 || typeof RTCPeerConnection === 'undefined') return;
    const mine = this.state.seats.find((s) => s.key === this.me);
    const want = new Set<number>();
    if (mine) for (const s of this.state.seats) if (s.key !== this.me && ((mine.mic && s.listen) || (s.mic && mine.listen))) want.add(s.key);
    for (const k of [...this.peers.keys()]) if (!want.has(k)) this.close(k);
    // of each pair, the lower number calls the other, so two phones never call each other at once
    for (const k of want) if (!this.peers.has(k) && this.me < k) void this.call(k);
    if (this.peers.size || this.state.mic) this.timer ||= window.setInterval(() => this.listenLevels(), 160);
    else { clearInterval(this.timer); this.timer = 0; if (this.state.talking.length) this.set({ talking: [] }); }
  }

  private async servers(): Promise<RTCIceServer[]> {
    if (this.ice) return this.ice;
    try {
      const r = await fetch(`${SERVER}/api/ice`, { headers: { Authorization: `Bearer ${this.token}` } });
      this.ice = ((await r.json()) as { iceServers: RTCIceServer[] }).iceServers;
    } catch { return [{ urls: 'stun:stun.cloudflare.com:3478' }]; }
    return this.ice;
  }
  private send(to: number, data: Data) { this.client()?.send({ t: 'voice', to, data }); }

  private async make(k: number): Promise<Peer> {
    const servers = await this.servers();
    const old = this.peers.get(k);
    if (old) return old;
    const pc = new RTCPeerConnection({ iceServers: servers, bundlePolicy: 'max-bundle' });
    const tx = pc.addTransceiver('audio', { direction: 'sendrecv' });
    if (this.track) tx.sender.replaceTrack(this.track).catch(() => {});
    const audio = new Audio();
    audio.autoplay = true;
    audio.setAttribute('playsinline', '');
    audio.muted = !this.state.listen;
    const p: Peer = { pc, tx, audio, ice: [], iceTimer: 0, remote: [], restarts: 0, lost: 0 };
    this.peers.set(k, p);
    pc.ontrack = (e) => { audio.srcObject = e.streams[0] ?? new MediaStream([e.track]); audio.play().catch(() => {}); };
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      p.ice.push(e.candidate.toJSON()); // sent in small bundles, not one message each
      p.iceTimer ||= window.setTimeout(() => { p.iceTimer = 0; this.send(k, { ice: p.ice.splice(0) }); }, 120);
    };
    pc.onconnectionstatechange = () => {
      clearTimeout(p.lost);
      if (pc.connectionState === 'connected') { p.restarts = 0; if (this.state.trouble) this.set({ trouble: false }); }
      const again = () => {
        if (this.peers.get(k) !== p) return;
        if (++p.restarts > 4) { this.set({ trouble: true }); return; }
        if (this.me < k) void this.offer(k, p, true); else this.send(k, { again: true });
      };
      if (pc.connectionState === 'failed') again();
      if (pc.connectionState === 'disconnected') p.lost = window.setTimeout(again, 3500);
    };
    return p;
  }
  private async offer(k: number, p: Peer, restart = false) {
    try {
      const o = await p.pc.createOffer({ iceRestart: restart });
      o.sdp = tune(o.sdp ?? '');
      await p.pc.setLocalDescription(o);
      this.send(k, { sdp: { type: 'offer', sdp: o.sdp } });
    } catch { this.close(k); }
  }
  private async call(k: number) { const p = await this.make(k); if (p.pc.signalingState === 'stable' && !p.pc.localDescription) await this.offer(k, p); }

  async onData(from: number, raw: unknown): Promise<void> {
    const d = raw as Data;
    if (this.dead || !d || typeof d !== 'object') return;
    try {
      if (d.again) { const p = this.peers.get(from); if (p && this.me < from) await this.offer(from, p, true); return; }
      if (d.sdp?.type === 'offer') {
        // a fresh call from a phone that reconnected: start clean
        const have = this.peers.get(from);
        if (have && have.pc.signalingState !== 'stable') this.close(from);
        const p = await this.make(from);
        try { await p.pc.setRemoteDescription(d.sdp); } catch { this.close(from); return void this.onData(from, raw); }
        p.pc.getTransceivers().forEach((t) => { t.direction = 'sendrecv'; });
        // answering uses the caller's audio line; put my microphone on it
        const line = p.pc.getTransceivers().find((t) => t.mid !== null && t.receiver.track.kind === 'audio');
        if (line && line !== p.tx) { p.tx = line; if (this.track) await line.sender.replaceTrack(this.track); }
        const a = await p.pc.createAnswer();
        a.sdp = tune(a.sdp ?? '');
        await p.pc.setLocalDescription(a);
        this.send(from, { sdp: { type: 'answer', sdp: a.sdp } });
        await this.flush(p);
      } else if (d.sdp?.type === 'answer') {
        const p = this.peers.get(from);
        if (p && p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription(d.sdp); await this.flush(p); }
      }
      if (d.ice) {
        const p = this.peers.get(from) ?? (await this.make(from));
        p.remote.push(...d.ice);
        await this.flush(p);
      }
    } catch (e) { console.warn('voice', e); }
  }
  private async flush(p: Peer) { if (!p.pc.remoteDescription) return; for (const c of p.remote.splice(0)) await p.pc.addIceCandidate(c).catch(() => {}); }

  private startMeter(stream: MediaStream) {
    try {
      const ctx = new AudioContext(), an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      this.meter = { ctx, an, buf: new Float32Array(new ArrayBuffer(512 * 4)) };
    } catch { this.meter = null; }
  }
  private stopMeter() { this.meter?.ctx.close().catch(() => {}); this.meter = null; }
  /** Who is speaking now: a glowing ring round their picture. */
  private listenLevels() {
    const t: number[] = [];
    if (this.meter) {
      this.meter.an.getFloatTimeDomainData(this.meter.buf);
      let e = 0;
      for (const x of this.meter.buf) e += x * x;
      if (Math.sqrt(e / 512) > 0.018) t.push(this.me);
    }
    if (this.state.listen) for (const [k, p] of this.peers) {
      const src = p.pc.getReceivers()[0]?.getSynchronizationSources?.()[0];
      if (src && (src.audioLevel ?? 0) > 0.015 && performance.timeOrigin + performance.now() - src.timestamp < 700) t.push(k);
    }
    const s = this.state.talking;
    if (t.length !== s.length || t.some((k) => !s.includes(k))) this.set({ talking: t });
  }
  /** For tests: how many phones am I connected to? */
  connected(): number { return [...this.peers.values()].filter((p) => p.pc.connectionState === 'connected').length; }

  private close(k: number) {
    const p = this.peers.get(k);
    if (!p) return;
    this.peers.delete(k);
    clearTimeout(p.iceTimer); clearTimeout(p.lost);
    p.pc.onconnectionstatechange = p.pc.onicecandidate = p.pc.ontrack = null;
    p.audio.srcObject = null;
    p.pc.close();
  }
  stop() {
    this.dead = true;
    clearInterval(this.timer);
    this.track?.stop();
    this.stopMeter();
    for (const k of [...this.peers.keys()]) this.close(k);
  }
}
