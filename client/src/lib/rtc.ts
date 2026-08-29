import type { IceServerConfig, SignalEnvelope, TransferOffer } from '@raasto/shared';

/* ---------------------------------------------------------------------------
 * Direct transfer over a WebRTC data channel.
 *
 * WebRTC is the only browser-to-browser transport there is, so the question
 * is not which one but how fast it can be driven. Three things decide that,
 * and all three are settings the default naive implementation gets wrong:
 *
 *   1. Chunk size. SCTP negotiates a maximum message size — 256 KB between
 *      current browsers. Sending 16 KB chunks because that was the safe old
 *      value costs 16x the per-message overhead.
 *
 *   2. Backpressure. The usual `setTimeout(0)` polling loop on
 *      `bufferedAmount` sleeps for whole milliseconds at a time and never
 *      keeps the pipe full. The 'bufferedamountlow' event resumes the moment
 *      the queue drains, which is the difference between tens of Mbps and
 *      hundreds.
 *
 *   3. Read-ahead. Reading a slice off disk and sending it are both waits.
 *      Overlapping them means the network is never idle waiting for the disk.
 *
 * On one Wi-Fi network the connection is a direct host-to-host candidate pair
 * and nothing — not this server, not STUN — sits in the path.
 * ------------------------------------------------------------------------- */

/**
 * Let this much sit in the send queue before pausing to let it drain.
 * Chrome throws "send queue is full" past 16 MB, and the check happens
 * before a chunk is added, so this plus one chunk has to stay under it.
 */
const HIGH_WATER = 4 * 1024 * 1024;
/** Resume once it falls back to this. Never zero: that stalls the pipe. */
const LOW_WATER = 1 * 1024 * 1024;
/** Give up on a handshake that never completes. */
export const CONNECT_TIMEOUT_MS = 20_000;

export type TransferStatus =
  | 'connecting'
  | 'awaiting'
  | 'transferring'
  | 'done'
  | 'error'
  | 'cancelled';

export interface Transfer {
  id: string;
  peerId: string;
  peerLabel: string;
  direction: 'send' | 'receive';
  name: string;
  size: number;
  mime: string;
  moved: number;
  status: TransferStatus;
  /** Bytes per second over the last sample window; 0 until one exists. */
  rate: number;
  error?: string;
  /** Receive side, once complete and not streamed straight to disk. */
  blob?: Blob;
}

export type SignalSender = (envelope: Omit<SignalEnvelope, 'from'>) => void;

/**
 * True for addresses that only mean something on the local network. A public
 * address here would be the router's, and a host candidate pointing at it is
 * noise — the reflexive candidate already covers that path.
 */
export function isLanAddress(ip: string): boolean {
  if (/^10\./.test(ip) || /^192\.168\./.test(ip)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  if (/^169\.254\./.test(ip)) return true;
  const lower = ip.toLowerCase();
  // unique-local and link-local IPv6
  return /^f[cd]/.test(lower) || lower.startsWith('fe80:');
}

/**
 * Browsers publish local candidates as `<uuid>.local`, so the other device has
 * to resolve them over multicast DNS. Plenty of routers drop multicast and
 * plenty of phones never answer, which leaves two devices on the same Wi-Fi
 * with nothing but a reflexive candidate pointing at their shared public
 * address — a path that only works if the router hairpins, and most do not.
 *
 * The server saw the real address this candidate came from. Pair it with the
 * port already in the candidate and offer it as one more thing to try. It
 * costs one extra pair in the checklist and does not replace the mDNS one,
 * which still wins when multicast does work.
 */
export function derivedCandidate(
  candidate: RTCIceCandidateInit,
  fromIp: string | undefined,
): RTCIceCandidateInit | null {
  const line = candidate.candidate;
  if (!line || !fromIp || !isLanAddress(fromIp)) return null;
  // candidate:<foundation> <component> <transport> <priority> <address> <port> typ ...
  const parts = line.split(' ');
  if (parts.length < 8 || parts[7] !== 'host') return null;
  if (!parts[4]?.endsWith('.local')) return null;
  if (parts[4] === fromIp) return null;
  parts[4] = fromIp;
  return { ...candidate, candidate: parts.join(' ') };
}

/** Whatever SCTP agreed to, floored at the old-safe value and capped at 256 KB. */
export function chunkSizeFor(pc: RTCPeerConnection): number {
  const negotiated = pc.sctp?.maxMessageSize ?? 0;
  if (!negotiated) return 64 * 1024;
  return Math.max(16 * 1024, Math.min(negotiated, 256 * 1024));
}

/**
 * Resolves when the channel's send queue has drained below the low mark —
 * or when the transfer is aborted or the channel closes, so a cancel never
 * leaves a send loop parked on an event that will not come. Callers re-check
 * the signal and channel state after every wait.
 */
function drained(channel: RTCDataChannel, signal?: AbortSignal): Promise<void> {
  if (channel.bufferedAmount <= LOW_WATER) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      channel.removeEventListener('bufferedamountlow', done);
      channel.removeEventListener('close', done);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    channel.addEventListener('bufferedamountlow', done);
    channel.addEventListener('close', done);
    signal?.addEventListener('abort', done);
  });
}

/** A smoothed byte rate — raw deltas are too spiky to render. */
export class RateMeter {
  private last = 0;
  private at = 0;
  private rate = 0;

  sample(total: number, now: number): number {
    if (this.at === 0) {
      this.at = now;
      this.last = total;
      return 0;
    }
    const dt = now - this.at;
    if (dt < 250) return this.rate;
    const instant = ((total - this.last) * 1000) / dt;
    // exponential smoothing; first real sample seeds it outright
    this.rate = this.rate === 0 ? instant : this.rate * 0.6 + instant * 0.4;
    this.at = now;
    this.last = total;
    return this.rate;
  }
}

/**
 * One peer connection to one other device, reused for every transfer with it.
 * The offering side is whichever device sends first; the other answers.
 */
export class PeerLink {
  readonly pc: RTCPeerConnection;
  private makingOffer = false;
  private queuedRemoteCandidates: RTCIceCandidateInit[] = [];
  private onChannel: ((c: RTCDataChannel) => void) | null = null;

  constructor(
    readonly peerId: string,
    iceServers: IceServerConfig[],
    private readonly send: SignalSender,
    /** Tie-break for offer glare; each side derives the opposite value. */
    private readonly polite = false,
  ) {
    this.pc = new RTCPeerConnection({
      iceServers: iceServers as RTCIceServer[],
      // gather before anyone asks, so the handshake is not waiting on ICE
      iceCandidatePoolSize: 4,
    });

    this.pc.onicecandidate = (e) => {
      if (e.candidate) send({ to: peerId, kind: 'ice', payload: e.candidate.toJSON() });
    };
    this.pc.ondatachannel = (e) => this.onChannel?.(e.channel);
  }

  set channelHandler(fn: (c: RTCDataChannel) => void) {
    this.onChannel = fn;
  }

  get connected(): boolean {
    return this.pc.connectionState === 'connected';
  }

  /** Opens a channel for one transfer and drives the offer if needed. */
  async openChannel(label: string): Promise<RTCDataChannel> {
    const channel = this.pc.createDataChannel(label, {
      // a file is worthless with a hole in it: reliable and in order
      ordered: true,
    });
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = LOW_WATER;

    if (this.pc.signalingState === 'stable' && !this.makingOffer) {
      this.makingOffer = true;
      try {
        const offer = await this.pc.createOffer();
        await this.pc.setLocalDescription(offer);
        this.send({ to: this.peerId, kind: 'offer', payload: this.pc.localDescription?.toJSON() });
      } finally {
        this.makingOffer = false;
      }
    }

    if (channel.readyState === 'open') return channel;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), CONNECT_TIMEOUT_MS);
      channel.onopen = () => {
        clearTimeout(timer);
        resolve(channel);
      };
      channel.onerror = () => {
        clearTimeout(timer);
        reject(new Error('channel-failed'));
      };
    });
  }

  async accept(envelope: SignalEnvelope): Promise<void> {
    if (envelope.kind === 'offer') {
      // Glare: both devices offered at once. The polite side rolls its own
      // offer back and answers; the impolite side ignores the incoming offer
      // and lets its own stand. Data channels ride SCTP in-band, so both
      // sides' channels open once either offer/answer round completes.
      if (this.pc.signalingState !== 'stable') {
        if (!this.polite) return;
        await this.pc.setLocalDescription({ type: 'rollback' });
      }
      await this.pc.setRemoteDescription(envelope.payload as RTCSessionDescriptionInit);
      await this.flushCandidates();
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.send({ to: this.peerId, kind: 'answer', payload: this.pc.localDescription?.toJSON() });
      return;
    }
    if (envelope.kind === 'answer') {
      if (this.pc.signalingState !== 'have-local-offer') return;
      await this.pc.setRemoteDescription(envelope.payload as RTCSessionDescriptionInit);
      await this.flushCandidates();
      return;
    }
    if (envelope.kind === 'ice') {
      const candidate = envelope.payload as RTCIceCandidateInit;
      const derived = derivedCandidate(candidate, envelope.fromIp);
      const all = derived ? [candidate, derived] : [candidate];
      // candidates can outrun the description they belong to
      if (!this.pc.remoteDescription) {
        this.queuedRemoteCandidates.push(...all);
        return;
      }
      for (const c of all) {
        await this.pc.addIceCandidate(c).catch(() => {
          // a candidate the other side could not use is not fatal
        });
      }
    }
  }

  private async flushCandidates(): Promise<void> {
    const queued = this.queuedRemoteCandidates;
    this.queuedRemoteCandidates = [];
    for (const c of queued) {
      await this.pc.addIceCandidate(c).catch(() => {});
    }
  }

  close(): void {
    try {
      this.pc.close();
    } catch {
      // already gone
    }
  }
}

/**
 * Pushes one file down an open channel as fast as it will take it. The
 * metadata goes first as one text frame; everything after it is raw bytes,
 * so there is no per-chunk framing to parse on the other side.
 */
export async function sendFile(
  channel: RTCDataChannel,
  file: File,
  offer: TransferOffer,
  onProgress: (moved: number) => void,
  signal: AbortSignal,
  tuning: { chunkSize: number; highWater?: number } = { chunkSize: 256 * 1024 },
): Promise<void> {
  const { chunkSize } = tuning;
  const highWater = tuning.highWater ?? HIGH_WATER;
  channel.send(JSON.stringify(offer));

  const readAt = (start: number): Promise<ArrayBuffer> =>
    file.slice(start, Math.min(start + chunkSize, file.size)).arrayBuffer();

  let offset = 0;
  // one chunk always in flight from disk while the previous one is on the wire
  let ahead: Promise<ArrayBuffer> | null = file.size > 0 ? readAt(0) : null;

  while (offset < file.size) {
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
    if (channel.readyState !== 'open') throw new Error('channel-closed');

    const buffer = await ahead!;
    const next = offset + buffer.byteLength;
    ahead = next < file.size ? readAt(next) : null;

    if (channel.bufferedAmount > highWater) await drained(channel, signal);
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
    if (channel.readyState !== 'open') throw new Error('channel-closed');

    channel.send(buffer);
    offset = next;
    onProgress(offset);
  }

  // the last bytes are queued, not delivered — wait for SCTP to drain them
  while (channel.bufferedAmount > 0 && channel.readyState === 'open') {
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
    await drained(channel, signal);
    if (channel.bufferedAmount > 0) await new Promise((r) => setTimeout(r, 20));
  }
}

/** Where received bytes go: straight to disk when the browser allows it. */
export interface Sink {
  write(chunk: ArrayBuffer): Promise<void> | void;
  finish(): Promise<Blob | undefined>;
  abort(): Promise<void> | void;
}

/**
 * A save-to-disk sink, when the File System Access API is available and the
 * user picked a destination. Nothing is held in memory, so file size is
 * bounded by the disk rather than the tab.
 */
export function fileSystemSink(writable: FileSystemWritableFileStream): Sink {
  return {
    write: (chunk) => writable.write(chunk),
    finish: async () => {
      await writable.close();
      return undefined;
    },
    abort: async () => {
      await writable.abort().catch(() => {});
    },
  };
}

/**
 * The everywhere-else sink. Chunks accumulate as Blob parts, which the
 * browser is free to spill to disk — unlike a growing ArrayBuffer, which is
 * not.
 */
export function blobSink(mime: string): Sink {
  let parts: BlobPart[] = [];
  return {
    write: (chunk) => {
      parts.push(chunk);
    },
    finish: async () => {
      const blob = new Blob(parts, { type: mime || 'application/octet-stream' });
      parts = [];
      return blob;
    },
    abort: () => {
      parts = [];
    },
  };
}

/**
 * Reads one file off a channel the other side has already opened. The first
 * message is the metadata; the rest are bytes until `size` of them arrive.
 */
export function receiveFile(
  channel: RTCDataChannel,
  hooks: {
    onOffer: (offer: TransferOffer) => Promise<Sink> | Sink;
    onProgress: (moved: number) => void;
    onDone: (blob: Blob | undefined) => void;
    onError: (message: string) => void;
  },
): void {
  channel.binaryType = 'arraybuffer';

  let offer: TransferOffer | null = null;
  let sink: Sink | null = null;
  let received = 0;
  // messages can arrive while the sink is still being opened
  let chain: Promise<void> = Promise.resolve();

  channel.onmessage = (event) => {
    if (typeof event.data === 'string') {
      try {
        offer = JSON.parse(event.data) as TransferOffer;
      } catch {
        hooks.onError('Malformed transfer header.');
        channel.close();
        return;
      }
      // onOffer may not resolve for a while — it waits on the person tapping
      // accept. Chunks that arrive meanwhile queue behind it in the chain
      // rather than being dropped, bounded by the sender's own high-water mark.
      const opening = Promise.resolve(hooks.onOffer(offer));
      chain = chain.then(async () => {
        try {
          sink = await opening;
        } catch {
          sink = null;
          channel.close();
          return;
        }
        // a zero-byte file has no chunks coming: the header is the whole
        // transfer, and waiting on bytes would hang the receiver forever
        if (offer && offer.size === 0 && sink) {
          const blob = await sink.finish();
          sink = null;
          hooks.onDone(blob);
          channel.close();
        }
      });
      return;
    }

    const chunk = event.data as ArrayBuffer;
    received += chunk.byteLength;
    const at = received;
    chain = chain.then(async () => {
      if (!sink || !offer) return;
      await sink.write(chunk);
      hooks.onProgress(at);
      if (at >= offer.size) {
        const blob = await sink.finish();
        hooks.onDone(blob);
        channel.close();
      }
    });
  };

  channel.onerror = () => {
    void chain.then(() => sink?.abort());
    hooks.onError('The connection dropped mid-transfer.');
  };

  channel.onclose = () => {
    // a declined transfer closes with no sink and is not an error
    if (offer && sink && received < offer.size) {
      void chain.then(() => sink?.abort());
      hooks.onError('The transfer ended early.');
    }
  };
}
