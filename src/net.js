import Peer from 'peerjs';

// Serverless multiplayer: one player hosts (star topology over WebRTC), others join by room code.
// The free PeerJS cloud broker only brokers the handshake; game traffic is peer to peer.
const PFX = 'mmr-midnight-';
export const newCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[(Math.random() * 32) | 0]).join('');

export class Net {
  constructor(onMsg, onClose) { this.onMsg = onMsg; this.onClose = onClose; this.conns = new Map(); this.isHost = false; this.id = null; this.peer = null; }
  get active() { return !!this.peer; }
  host(code) {
    this.isHost = true;
    return new Promise((res, rej) => {
      this.peer = new Peer(PFX + code); this.id = PFX + code;
      this.peer.on('open', () => res(code)); this.peer.on('error', (e) => { this.leave(); rej(e); });
      this.peer.on('connection', (c) => this._attach(c));
    });
  }
  join(code) {
    return new Promise((res, rej) => {
      this.peer = new Peer();
      const timer = setTimeout(() => { this.leave(); rej(new Error('Could not reach that room. Check the code.')); }, 12000);
      this.peer.on('error', (e) => { clearTimeout(timer); this.leave(); rej(e); });
      this.peer.on('open', (id) => {
        this.id = id; const c = this.peer.connect(PFX + code, { reliable: true });
        c.on('open', () => { clearTimeout(timer); this._attach(c); res(); });
      });
    });
  }
  _attach(c) {
    const add = () => this.conns.set(c.peer, c);
    if (c.open) add(); else c.on('open', add);
    c.on('data', (m) => {
      if (this.isHost && m.r) for (const [id, o] of this.conns) if (id !== c.peer && o.open) o.send({ ...m, from: c.peer });
      this.onMsg({ ...m, from: c.peer });
    });
    c.on('close', () => { this.conns.delete(c.peer); this.onClose(c.peer); });
    c.on('error', () => { this.conns.delete(c.peer); this.onClose(c.peer); });
  }
  send(m) { for (const c of this.conns.values()) if (c.open) c.send(m); }
  leave() { try { this.peer && this.peer.destroy(); } catch { /* already closed */ } this.peer = null; this.conns.clear(); this.isHost = false; this.id = null; }
}
