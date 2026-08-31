import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  IceServerConfig,
  PeerInfo,
  SignalEnvelope,
  SsePeerJoinedPayload,
  SsePeerLeftPayload,
  SsePeerListPayload,
  TransferOffer,
} from '@raasto/shared';
import { api } from '../lib/api.js';
import {
  PeerLink,
  RateMeter,
  blobSink,
  chunkSizeFor,
  fileSystemSink,
  receiveFile,
  sendFile,
  type Sink,
  type Transfer,
} from '../lib/rtc.js';
import { useStore } from './StoreProvider.js';
import { useToast } from '../components/Toaster.js';

export interface DirectValue {
  /** True once the deployment says direct transfer is on and ICE is loaded. */
  ready: boolean;
  peers: PeerInfo[];
  transfers: Transfer[];
  send: (peerId: string, files: File[]) => void;
  /** Files waiting on "direct or into the raasto?". Null when nothing is. */
  choice: File[] | null;
  /** Returns true when it took the files — the caller must not upload them. */
  offer: (files: File[]) => boolean;
  /** A peer id sends direct; null means "let it upload normally". */
  resolveChoice: (peerId: string | null) => File[] | null;
  accept: (transferId: string) => void;
  decline: (transferId: string) => void;
  cancel: (transferId: string) => void;
  dismiss: (transferId: string) => void;
  /** After a failed direct send, put the same file on the raasto instead. */
  fallbackToUpload: (transferId: string) => void;
}

const DirectContext = createContext<DirectValue | null>(null);

export function useDirect(): DirectValue {
  const value = useContext(DirectContext);
  if (!value) throw new Error('useDirect outside DirectProvider');
  return value;
}

interface Pending {
  offer: TransferOffer;
  resolve: (sink: Sink) => void;
  reject: () => void;
  channel: RTCDataChannel;
}

/** The one thing a receiver ever says back on a transfer channel. */
const DECLINED = '{"declined":true}';

function transferId(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Saves what arrived, once there is no writable stream doing it live. */
function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // give the download a moment to start before the URL stops resolving
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function DirectProvider({ children }: { children: ReactNode }) {
  const { name, peerBus, self, addFiles } = useStore();
  const { toast } = useToast();

  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<File[] | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);

  const ice = useRef<IceServerConfig[]>([]);
  const links = useRef(new Map<string, PeerLink>());
  // read inside callbacks that must not be rebuilt when the list changes,
  // or every peer arrival would tear down live connections
  const peersRef = useRef<PeerInfo[]>([]);
  const names = useRef(new Map<string, string>());
  // held so a failed direct send can take the other road without the person
  // having to find the file again
  const sent = useRef(new Map<string, File>());
  const pending = useRef(new Map<string, Pending>());
  const aborts = useRef(new Map<string, AbortController>());
  const meters = useRef(new Map<string, RateMeter>());

  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const patch = useCallback((id: string, fields: Partial<Transfer>) => {
    setTransfers((list) => list.map((t) => (t.id === id ? { ...t, ...fields } : t)));
    // A finished transfer is a notice, not a task. It says its piece and
    // goes. Failures stay: those have a decision attached to them.
    if (fields.status === 'done' || fields.status === 'cancelled') {
      clearTimeout(timers.current.get(id));
      timers.current.set(
        id,
        setTimeout(() => {
          timers.current.delete(id);
          setTransfers((list) => list.filter((t) => t.id !== id));
        }, 4000),
      );
    }
  }, []);

  const progress = useCallback(
    (id: string, moved: number) => {
      let meter = meters.current.get(id);
      if (!meter) {
        meter = new RateMeter();
        meters.current.set(id, meter);
      }
      const rate = meter.sample(moved, performance.now());
      patch(id, { moved, rate, status: 'transferring' });
    },
    [patch],
  );

  useEffect(() => {
    let cancelled = false;
    api
      .ice()
      .then((cfg) => {
        if (cancelled) return;
        ice.current = cfg.iceServers;
        setReady(cfg.enabled && typeof RTCPeerConnection !== 'undefined');
      })
      .catch(() => setReady(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const signal = useCallback(
    (envelope: Omit<SignalEnvelope, 'from'>) => {
      void api.signal(name, { ...envelope, from: self.id }).catch(() => {
        // the other tab closed mid-handshake; the transfer will time out
      });
    },
    [name, self.id],
  );

  /** The connection to one peer, created on first need by either side. */
  const linkTo = useCallback(
    (peerId: string): PeerLink => {
      const existing = links.current.get(peerId);
      if (existing && existing.pc.connectionState !== 'failed' && existing.pc.connectionState !== 'closed') {
        return existing;
      }
      existing?.close();

      // politeness must differ between the two ends; comparing ids does that
      const link = new PeerLink(peerId, ice.current, signal, self.id < peerId);
      link.channelHandler = (channel) => {
        const id = channel.label.startsWith('x:') ? channel.label.slice(2) : transferId();
        receiveFile(channel, {
          onOffer: (offer) => {
            names.current.set(id, offer.name);
            setTransfers((list) => [
              {
                id,
                peerId,
                peerLabel: peersRef.current.find((x) => x.id === peerId)?.label ?? 'A device',
                direction: 'receive',
                name: offer.name,
                size: offer.size,
                mime: offer.mime,
                moved: 0,
                status: 'awaiting',
                rate: 0,
              },
              ...list,
            ]);
            // resolved by accept(), rejected by decline() — chunks queue behind it
            return new Promise<Sink>((resolve, reject) => {
              pending.current.set(id, { offer, resolve, reject, channel });
            });
          },
          onProgress: (moved) => progress(id, moved),
          onDone: (blob) => {
            pending.current.delete(id);
            // a blob only comes back when nothing streamed it to disk already
            if (blob) download(blob, names.current.get(id) ?? 'file');
            patch(id, { status: 'done', blob, rate: 0 });
          },
          onError: (message) => {
            pending.current.delete(id);
            patch(id, { status: 'error', error: message });
          },
        });
      };
      links.current.set(peerId, link);
      return link;
    },
    [signal, progress, patch, self.id],
  );

  useEffect(() => {
    peersRef.current = peers;
  }, [peers]);

  useEffect(() => {
    const onList = (e: Event) => {
      const { peers: list } = (e as CustomEvent<SsePeerListPayload>).detail;
      // never this tab itself, and never the same id twice — a zombie
      // predecessor on the server can briefly produce either
      const seen = new Set([self.id]);
      setPeers(list.filter((p) => !seen.has(p.id) && Boolean(seen.add(p.id))));
    };
    const onJoined = (e: Event) => {
      const { peer } = (e as CustomEvent<SsePeerJoinedPayload>).detail;
      if (peer.id === self.id) return;
      setPeers((list) => (list.some((p) => p.id === peer.id) ? list : [...list, peer]));
    };
    const onLeft = (e: Event) => {
      const { id } = (e as CustomEvent<SsePeerLeftPayload>).detail;
      setPeers((list) => list.filter((p) => p.id !== id));
      links.current.get(id)?.close();
      links.current.delete(id);
    };
    const onSignal = (e: Event) => {
      const envelope = (e as CustomEvent<SignalEnvelope>).detail;
      if (envelope.to !== self.id) return;
      // a rejected handshake surfaces through the transfer's own timeout;
      // it must not become an unhandled rejection
      void linkTo(envelope.from)
        .accept(envelope)
        .catch(() => {});
    };
    const onReset = () => setPeers([]);

    peerBus.addEventListener('peer:list', onList);
    peerBus.addEventListener('peer:joined', onJoined);
    peerBus.addEventListener('peer:left', onLeft);
    peerBus.addEventListener('peer:signal', onSignal);
    peerBus.addEventListener('peer:reset', onReset);
    return () => {
      peerBus.removeEventListener('peer:list', onList);
      peerBus.removeEventListener('peer:joined', onJoined);
      peerBus.removeEventListener('peer:left', onLeft);
      peerBus.removeEventListener('peer:signal', onSignal);
      peerBus.removeEventListener('peer:reset', onReset);
    };
  }, [peerBus, self.id, linkTo]);

  useEffect(() => {
    const map = links.current;
    const pendingTimers = timers.current;
    return () => {
      for (const link of map.values()) link.close();
      map.clear();
      for (const t of pendingTimers.values()) clearTimeout(t);
      pendingTimers.clear();
    };
  }, []);

  const send = useCallback(
    (peerId: string, files: File[]) => {
      const peer = peers.find((p) => p.id === peerId);
      for (const file of files) {
        const id = transferId();
        const abort = new AbortController();
        aborts.current.set(id, abort);
        sent.current.set(id, file);
        setTransfers((list) => [
          {
            id,
            peerId,
            peerLabel: peer?.label ?? 'the other device',
            direction: 'send',
            name: file.name,
            size: file.size,
            mime: file.type || 'application/octet-stream',
            moved: 0,
            status: 'connecting',
            rate: 0,
          },
          ...list,
        ]);

        let declined = false;
        void (async () => {
          let channel: RTCDataChannel | null = null;
          try {
            const link = linkTo(peerId);
            channel = await link.openChannel(`x:${id}`);
            channel.onmessage = (e) => {
              if (e.data === DECLINED) declined = true;
            };
            patch(id, { status: 'awaiting' });
            const offer: TransferOffer = {
              transferId: id,
              name: file.name,
              size: file.size,
              mime: file.type || 'application/octet-stream',
            };
            await sendFile(channel, file, offer, (moved) => progress(id, moved), abort.signal, {
              chunkSize: chunkSizeFor(link.pc),
            });
            patch(id, { status: 'done', moved: file.size, rate: 0 });
            channel.close();
          } catch (err) {
            // however the send ended, closing the channel is what tells the
            // receiving side to stop waiting
            try {
              channel?.close();
            } catch {
              // already gone
            }
            aborts.current.delete(id);
            if (err instanceof DOMException && err.name === 'AbortError') {
              patch(id, { status: 'cancelled' });
              return;
            }
            if (declined) {
              patch(id, { status: 'cancelled', error: `${peer?.label ?? 'They'} declined` });
              return;
            }
            const message =
              err instanceof Error && err.message === 'timeout'
                ? 'No direct route to that device'
                : 'The direct transfer failed';
            patch(id, { status: 'error', error: message });
          }
        })();
      }
    },
    [peers, linkTo, patch, progress, toast],
  );

  const accept = useCallback(
    (id: string) => {
      const p = pending.current.get(id);
      if (!p) return;
      patch(id, { status: 'transferring' });

      // The tap that got us here is a user gesture, which is what the save
      // picker needs. Streaming to disk has no size ceiling; the blob path,
      // which is everything else, is bounded by what the tab can hold.
      const picker = (
        window as unknown as {
          showSaveFilePicker?: (o: { suggestedName?: string }) => Promise<FileSystemFileHandle>;
        }
      ).showSaveFilePicker;

      if (picker) {
        void picker({ suggestedName: p.offer.name })
          .then(async (handle) => {
            const writable = await handle.createWritable();
            p.resolve(fileSystemSink(writable));
          })
          .catch(() => {
            // picker dismissed: fall back rather than losing the transfer
            p.resolve(blobSink(p.offer.mime));
          });
        return;
      }
      p.resolve(blobSink(p.offer.mime));
    },
    [patch],
  );

  const decline = useCallback(
    (id: string) => {
      const p = pending.current.get(id);
      pending.current.delete(id);
      // tell the sender why before hanging up, or their side reports a
      // dropped connection for what was really an answer
      try {
        p?.channel.send(DECLINED);
      } catch {
        // channel already gone; closing below is enough
      }
      p?.reject();
      p?.channel.close();
      patch(id, { status: 'cancelled' });
    },
    [patch],
  );

  const cancel = useCallback(
    (id: string) => {
      aborts.current.get(id)?.abort();
      aborts.current.delete(id);
      const p = pending.current.get(id);
      if (p) {
        pending.current.delete(id);
        p.reject();
        p.channel.close();
      }
      patch(id, { status: 'cancelled' });
    },
    [patch],
  );

  const dismiss = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setTransfers((list) => list.filter((t) => t.id !== id));
    meters.current.delete(id);
    names.current.delete(id);
    sent.current.delete(id);
  }, []);

  const fallbackToUpload = useCallback(
    (id: string) => {
      const file = sent.current.get(id);
      if (file) addFiles([file]);
      dismiss(id);
    },
    [addFiles, dismiss],
  );

  /**
   * The fork in the road. With another device present there are two genuinely
   * different things a dropped file can be, so it asks rather than guessing —
   * one goes nowhere near the server, the other is the raasto as it has
   * always worked. With nobody else here there is no question to ask.
   */
  const offer = useCallback(
    (files: File[]): boolean => {
      if (!ready || files.length === 0 || peers.length === 0) return false;
      setChoice(files);
      return true;
    },
    [ready, peers.length],
  );

  const resolveChoice = useCallback(
    (peerId: string | null): File[] | null => {
      const files = choice;
      setChoice(null);
      if (!files) return null;
      if (peerId === null) return files;
      send(peerId, files);
      return null;
    },
    [choice, send],
  );

  const value = useMemo<DirectValue>(
    () => ({
      ready,
      peers,
      transfers,
      send,
      accept,
      decline,
      cancel,
      dismiss,
      fallbackToUpload,
      choice,
      offer,
      resolveChoice,
    }),
    [ready, peers, transfers, send, accept, decline, cancel, dismiss, fallbackToUpload, choice, offer, resolveChoice],
  );

  return <DirectContext.Provider value={value}>{children}</DirectContext.Provider>;
}
