# Mumbai Midnight Run

Open-world night street racing across Mumbai and Navi Mumbai, built with Three.js. Drive from Colaba, Marine Drive and the Bandra-Worli Sea Link through Bandra Kurla Complex, the Vashi Bridge, Nerul and Belapur to Panvel, or cross Atal Setu. Race friends online.

- **Map**: real coordinates for 60 districts, the coast, Thane Creek, the harbour, Powai Lake and ~35 named roads, plus generated street grids and buildings.
- **Modes**: free roam, Grand Run (Colaba to Panvel), Atal Setu Sprint, Northern Express (Dahisar to Vashi).
- **Multiplayer**: host a room, share the 5 letter code or invite link. Peer to peer over WebRTC via PeerJS (no game server).
- **Controls**: WASD or arrows, Space handbrake drift, Shift nitro, R reset, M map, C camera, V sound. Touch controls on phones and tablets.

```bash
npm install
npm run dev      # local
npm run build    # production build in dist/
```

Deployed on Vercel (static Vite build). Players behind strict corporate NATs may fail to connect because no TURN relay is configured.
