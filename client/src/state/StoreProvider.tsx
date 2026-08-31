import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Item } from '@raasto/shared';
import { deviceLabel, peerId } from '../lib/device.js';
import { api, ApiError } from '../lib/api.js';
import { UploadQueue, type UploadTask } from '../lib/uploads.js';
import { useToast } from '../components/Toaster.js';
import {
  storeReducer,
  initialStoreState,
  type StoreState,
} from './reducer.js';

export interface StoreValue {
  name: string;
  state: StoreState;
  uploads: UploadTask[];
  addFiles: (files: File[]) => void;
  addText: (content: string) => Promise<boolean>;
  editItem: (id: string, content: string) => Promise<boolean>;
  deleteItem: (item: Item) => Promise<void>;
  clearAll: () => Promise<void>;
  retryUpload: (id: string) => void;
  cancelUpload: (id: string) => void;
  refetch: () => Promise<void>;
  /** Peer presence and signalling ride the one event stream this provider
   *  owns; direct transfer subscribes here rather than opening a second. */
  peerBus: EventTarget;
  self: { id: string; label: string };
}

const StoreContext = createContext<StoreValue | null>(null);

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore outside StoreProvider');
  return value;
}

export function StoreProvider({ name, children }: { name: string; children: ReactNode }) {
  const [state, dispatch] = useReducer(storeReducer, initialStoreState);
  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const { toast } = useToast();
  const queueRef = useRef<UploadQueue | null>(null);
  const peerBus = useRef<EventTarget>(new EventTarget()).current;
  const self = useRef({ id: peerId(), label: deviceLabel() }).current;

  const refetch = useCallback(async () => {
    try {
      const snapshot = await api.snapshot(name);
      dispatch({ type: 'snapshot', snapshot });
    } catch (err) {
      dispatch({
        type: 'snapshot-error',
        code: err instanceof ApiError ? err.code : 'INTERNAL',
      });
    }
  }, [name]);

  useEffect(() => {
    const queue = new UploadQueue(name, {
      onChange: setUploads,
      onItem: (item, seq) => dispatch({ type: 'local-item', item, seq }),
      onError: (message) => toast('error', message),
    });
    queueRef.current = queue;
    return () => {
      queue.destroy();
      queueRef.current = null;
    };
  }, [name, toast]);

  const locked = state.raasto?.locked === true;

  useEffect(() => {
    let closed = false;
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const open = () => {
      if (closed || locked || es) return;
      es = new EventSource(api.eventsUrl(name, self));
      es.onopen = () => {
        dispatch({ type: 'connection', value: 'live' });
        // catch up on anything missed while disconnected
        void refetch();
      };
      es.onerror = () => {
        dispatch({ type: 'connection', value: 'offline' });
        // EventSource retries on its own only while CONNECTING; a stream the
        // browser marks CLOSED (a proxy 502 during a restart, a non-2xx) is
        // dead for good, and without this timer the page stays silently stale
        // until a tab switch
        if (es?.readyState === EventSource.CLOSED && !retryTimer && !closed) {
          es.close();
          es = null;
          retryTimer = setTimeout(() => {
            retryTimer = null;
            open();
          }, 5000);
        }
      };
      es.addEventListener('item:added', (e) => {
        const { item, seq } = JSON.parse((e as MessageEvent).data);
        dispatch({ type: 'item-added', item, seq });
      });
      es.addEventListener('item:updated', (e) => {
        const { item, seq } = JSON.parse((e as MessageEvent).data);
        dispatch({ type: 'item-updated', item, seq });
      });
      es.addEventListener('item:deleted', (e) => {
        const { id, seq } = JSON.parse((e as MessageEvent).data);
        dispatch({ type: 'item-deleted', id, seq });
      });
      es.addEventListener('raasto:cleared', (e) => {
        const { seq } = JSON.parse((e as MessageEvent).data);
        dispatch({ type: 'cleared', seq });
      });
      es.addEventListener('raasto:expired', () => {
        dispatch({ type: 'expired' });
        es?.close();
      });
      for (const name of ['peer:list', 'peer:joined', 'peer:left', 'peer:signal'] as const) {
        es.addEventListener(name, (e) => {
          peerBus.dispatchEvent(
            new CustomEvent(name, { detail: JSON.parse((e as MessageEvent).data) }),
          );
        });
      }
      // a reconnect means a new peer identity everywhere else; start clean
      es.addEventListener('open', () => peerBus.dispatchEvent(new CustomEvent('peer:reset')));
    };

    void refetch();
    open();

    // iOS kills background SSE streams: revive on return to foreground
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void refetch();
      if (!es || es.readyState === EventSource.CLOSED) {
        es?.close();
        es = null;
        open();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    // A closing tab never gets a clean SSE close on the server — say goodbye
    // with a beacon so it doesn't haunt other devices' lists until the dead
    // socket times out. persisted means bfcache: the page may come back with
    // this same connection, so that case sends nothing.
    const onPageHide = (e: PageTransitionEvent) => {
      if (e.persisted) return;
      navigator.sendBeacon(api.leaveUrl(name, self.id));
    };
    window.addEventListener('pagehide', onPageHide);

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', onPageHide);
      es?.close();
    };
  }, [name, refetch, locked, self, peerBus]);

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const max = state.limits?.maxFileSizeBytes ?? Infinity;
      const ok = files.filter((f) => f.size <= max);
      const rejected = files.length - ok.length;
      if (rejected > 0) {
        toast(
          'error',
          `${rejected} file${rejected > 1 ? 's' : ''} exceed${rejected > 1 ? '' : 's'} the ${Math.round(max / (1024 * 1024))} MB limit.`,
        );
      }
      queueRef.current?.enqueue(ok);
    },
    [state.limits, toast],
  );

  const addText = useCallback(
    async (content: string): Promise<boolean> => {
      try {
        const { item, seq } = await api.createInline(name, content);
        dispatch({ type: 'local-item', item, seq });
        return true;
      } catch (err) {
        toast('error', err instanceof ApiError ? err.message : 'Could not add that.');
        return false;
      }
    },
    [name, toast],
  );

  const editItem = useCallback(
    async (id: string, content: string): Promise<boolean> => {
      try {
        const { item, seq } = await api.updateItem(name, id, content);
        dispatch({ type: 'local-item', item, seq });
        return true;
      } catch (err) {
        toast('error', err instanceof ApiError ? err.message : 'Could not save changes.');
        return false;
      }
    },
    [name, toast],
  );

  const deleteItem = useCallback(
    async (item: Item) => {
      dispatch({ type: 'local-delete', id: item.id });
      try {
        await api.deleteItem(name, item.id);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ITEM_NOT_FOUND') return;
        toast('error', 'Could not delete that — it may be back in a moment.');
        void refetch();
      }
    },
    [name, refetch, toast],
  );

  const clearAll = useCallback(async () => {
    dispatch({ type: 'local-clear' });
    try {
      await api.clearAll(name);
      toast('success', 'Raasto cleared.');
    } catch {
      toast('error', 'Could not clear the raasto.');
      void refetch();
    }
  }, [name, refetch, toast]);

  const retryUpload = useCallback((id: string) => queueRef.current?.retry(id), []);
  const cancelUpload = useCallback((id: string) => queueRef.current?.cancel(id), []);

  const value = useMemo<StoreValue>(
    () => ({
      name,
      state,
      uploads,
      addFiles,
      addText,
      editItem,
      deleteItem,
      clearAll,
      retryUpload,
      cancelUpload,
      refetch,
      peerBus,
      self,
    }),
    [name, state, uploads, addFiles, addText, editItem, deleteItem, clearAll, retryUpload, cancelUpload, refetch, peerBus, self],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
