/**
 * Team voice chat: WebRTC peer-to-peer mesh (max 4 per team) with Socket.IO
 * signalling relayed by the game server. Audio never passes through or is
 * recorded by the server.
 *
 * NAT traversal uses public STUN by default. Players behind strict/symmetric
 * NATs need a TURN server (external service, e.g. coturn or a paid provider)
 * configured through VITE_ICE_SERVERS — not included.
 */
import type { Socket } from 'socket.io-client';

const ICE: RTCIceServer[] = (() => {
  try {
    const env = import.meta.env.VITE_ICE_SERVERS as string | undefined;
    if (env) return JSON.parse(env);
  } catch {}
  return [{ urls: 'stun:stun.l.google.com:19302' }];
})();

export interface VoicePeer {
  socketId: string;
  playerId: string;
  name: string;
  level: number;
  muted: boolean; // muted locally by me
  state: RTCPeerConnectionState | 'new';
}

type Listener = (peers: VoicePeer[], micOn: boolean, myLevel: number) => void;

export class VoiceChat {
  stream: MediaStream | null = null;
  pcs = new Map<string, RTCPeerConnection>();
  audios = new Map<string, HTMLAudioElement>();
  analysers = new Map<string, AnalyserNode>();
  peers = new Map<string, VoicePeer>();
  micOn = true;
  actx: AudioContext | null = null;
  myAnalyser: AnalyserNode | null = null;
  timer: number | null = null;
  listener: Listener | null = null;
  joined = false;

  constructor(private socket: Socket) {}

  private emitState() {
    const lvl = this.myAnalyser ? this.level(this.myAnalyser) : 0;
    this.listener?.([...this.peers.values()], this.micOn, this.micOn ? lvl : 0);
  }

  private level(a: AnalyserNode) {
    const d = new Uint8Array(a.fftSize);
    a.getByteTimeDomainData(d);
    let sum = 0;
    for (const v of d) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / d.length) * 4);
  }

  async join(onUpdate: Listener) {
    this.listener = onUpdate;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    this.actx = new AudioContext();
    this.myAnalyser = this.actx.createAnalyser();
    this.myAnalyser.fftSize = 512;
    this.actx.createMediaStreamSource(this.stream).connect(this.myAnalyser);
    this.socket.on('voice:peer-joined', this.onPeerJoined);
    this.socket.on('voice:peer-left', this.onPeerLeft);
    this.socket.on('voice:signal', this.onSignal);
    const res: any = await new Promise((r) => this.socket.emit('voice:join', null, r));
    if (!res?.ok) {
      this.leave();
      throw new Error(res?.error || 'تعذر الانضمام للصوت');
    }
    this.joined = true;
    // newcomer calls everyone already in the channel
    for (const p of res.peers as { socketId: string; playerId: string; name: string }[]) {
      this.addPeer(p);
      await this.call(p.socketId);
    }
    this.timer = window.setInterval(() => {
      for (const [sid, a] of this.analysers) {
        const peer = this.peers.get(sid);
        if (peer) peer.level = peer.muted ? 0 : this.level(a);
      }
      this.emitState();
    }, 150);
  }

  private addPeer(p: { socketId: string; playerId: string; name: string }) {
    if (!this.peers.has(p.socketId)) this.peers.set(p.socketId, { ...p, level: 0, muted: false, state: 'new' });
  }

  private pc(sid: string) {
    let pc = this.pcs.get(sid);
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: ICE });
    this.pcs.set(sid, pc);
    for (const t of this.stream!.getTracks()) pc.addTrack(t, this.stream!);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.socket.emit('voice:signal', { to: sid, signal: { type: 'candidate', candidate: e.candidate.toJSON() } });
    };
    pc.onconnectionstatechange = () => {
      const peer = this.peers.get(sid);
      if (peer) peer.state = pc!.connectionState;
      this.emitState();
    };
    pc.ontrack = (e) => {
      let audio = this.audios.get(sid);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        this.audios.set(sid, audio);
      }
      audio.srcObject = e.streams[0];
      audio.muted = this.peers.get(sid)?.muted ?? false;
      audio.play().catch(() => {});
      if (this.actx) {
        const an = this.actx.createAnalyser();
        an.fftSize = 512;
        this.actx.createMediaStreamSource(e.streams[0]).connect(an);
        this.analysers.set(sid, an);
      }
    };
    return pc;
  }

  private async call(sid: string) {
    const pc = this.pc(sid);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.socket.emit('voice:signal', { to: sid, signal: { type: 'offer', sdp: offer.sdp } });
  }

  private onPeerJoined = (p: { socketId: string; playerId: string; name: string }) => {
    this.addPeer(p);
    this.emitState();
  };

  private onPeerLeft = ({ socketId }: { socketId: string }) => {
    this.pcs.get(socketId)?.close();
    this.pcs.delete(socketId);
    this.audios.get(socketId)?.pause();
    this.audios.delete(socketId);
    this.analysers.delete(socketId);
    this.peers.delete(socketId);
    this.emitState();
  };

  private onSignal = async ({ from, signal }: { from: string; signal: any }) => {
    try {
      const pc = this.pc(from);
      if (signal.type === 'offer') {
        await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        this.socket.emit('voice:signal', { to: from, signal: { type: 'answer', sdp: ans.sdp } });
      } else if (signal.type === 'answer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
      } else if (signal.type === 'candidate') {
        await pc.addIceCandidate(signal.candidate);
      }
    } catch (e) {
      console.warn('voice signal error', e);
    }
  };

  setMic(on: boolean) {
    this.micOn = on;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
    this.emitState();
  }

  setPeerMuted(sid: string, muted: boolean) {
    const p = this.peers.get(sid);
    if (p) p.muted = muted;
    const a = this.audios.get(sid);
    if (a) a.muted = muted;
    this.emitState();
  }

  leave() {
    if (this.joined) this.socket.emit('voice:leave');
    this.joined = false;
    if (this.timer) clearInterval(this.timer);
    this.socket.off('voice:peer-joined', this.onPeerJoined);
    this.socket.off('voice:peer-left', this.onPeerLeft);
    this.socket.off('voice:signal', this.onSignal);
    for (const pc of this.pcs.values()) pc.close();
    for (const a of this.audios.values()) a.pause();
    this.pcs.clear();
    this.audios.clear();
    this.peers.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.actx?.close().catch(() => {});
    this.actx = null;
  }
}
