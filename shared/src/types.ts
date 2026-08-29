export type ItemType = 'file' | 'image' | 'link' | 'text';

export interface ItemMeta {
  width?: number;
  height?: number;
  lang?: string;
  host?: string;
  /** Page title fetched server-side for link items. */
  title?: string;
  /** A proxied favicon exists for this link item. */
  iconMime?: string;
  /** First lines of an uploaded text file, captured at upload. */
  snippet?: string;
  /** Entry count of an uploaded ZIP archive. */
  entries?: number;
}

export interface Item {
  id: string;
  raastoId: string;
  type: ItemType;
  groupId: string | null;
  name: string | null;
  mime: string | null;
  size: number;
  content: string | null;
  meta: ItemMeta;
  createdAt: number;
  updatedAt: number;
}

export interface RaastoInfo {
  name: string;
  exists: boolean;
  seq: number;
  expiresAt: number | null;
  totalBytes: number;
  createdAt: number | null;
  /** A PIN has been set on this address. */
  claimed: boolean;
  /** Claimed and this request holds no valid session — contents withheld. */
  locked: boolean;
}

export interface RaastoLimits {
  maxFileSizeBytes: number;
  maxRaastoTotalBytes: number;
  maxTextLength: number;
  maxItemsPerRaasto: number;
  retentionHours: number;
}

export interface RaastoSnapshot {
  raasto: RaastoInfo;
  items: Item[];
  limits: RaastoLimits;
}

export interface CreateInlineItemRequest {
  type?: 'text' | 'link';
  content: string;
  name?: string;
}

export interface UpdateItemRequest {
  content: string;
  name?: string;
}

export type SseEventName =
  | 'connected'
  | 'item:added'
  | 'item:updated'
  | 'item:deleted'
  | 'raasto:cleared'
  | 'raasto:expired'
  | 'peer:list'
  | 'peer:joined'
  | 'peer:left'
  | 'peer:signal';

export interface SseConnectedPayload {
  seq: number;
}

export interface SseItemPayload {
  item: Item;
  seq: number;
}

export interface SseItemDeletedPayload {
  id: string;
  seq: number;
}

export interface SseClearedPayload {
  seq: number;
}

/* ---------------------------------------------------------------------------
 * Direct transfer (peer-to-peer).
 *
 * The server never sees a byte of a direct transfer. It only does what a
 * browser cannot do for itself: tell two tabs that the other exists, and pass
 * the handful of SDP/ICE messages they need to find each other. Everything
 * after that is a WebRTC data channel between the two devices.
 * ------------------------------------------------------------------------- */

/** Another device with this raasto open. Labels are self-reported. */
export interface PeerInfo {
  id: string;
  label: string;
}

export type SignalKind = 'offer' | 'answer' | 'ice' | 'bye';

export interface SignalEnvelope {
  from: string;
  to: string;
  kind: SignalKind;
  /** SDP for offer/answer, an ICE candidate for 'ice', null for 'bye'. */
  payload: unknown;
  /**
   * The address the server saw this signal come from, stamped server-side and
   * never read from the request body. Browsers publish local candidates as
   * mDNS `.local` names, which the other device often cannot resolve; this is
   * what lets it try the real address instead. Only the device being
   * handshaked with ever sees it — the same device that is about to learn it
   * anyway by connecting.
   */
  fromIp?: string;
}

export interface SsePeerListPayload {
  /** Everyone already here, this connection excluded. */
  peers: PeerInfo[];
  self: string;
}

export interface SsePeerJoinedPayload {
  peer: PeerInfo;
}

export interface SsePeerLeftPayload {
  id: string;
}

/** Mirrors RTCIceServer, declared here because shared has no DOM types. */
export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceConfig {
  iceServers: IceServerConfig[];
  /** False when the deployment has turned direct transfer off entirely. */
  enabled: boolean;
}

/** Sent over the control channel before the bytes start. */
export interface TransferOffer {
  transferId: string;
  name: string;
  size: number;
  mime: string;
}

export type ErrorCode =
  | 'RAASTO_NAME_INVALID'
  | 'RAASTO_NOT_FOUND'
  | 'ITEM_NOT_FOUND'
  | 'ITEM_NOT_EDITABLE'
  | 'NO_FILE'
  | 'FILE_TOO_LARGE'
  | 'RAASTO_QUOTA_EXCEEDED'
  | 'ITEM_LIMIT_REACHED'
  | 'TEXT_TOO_LONG'
  | 'INVALID_REQUEST'
  | 'RATE_LIMITED'
  | 'STORAGE_FULL'
  | 'LOCKED'
  | 'PIN_INVALID'
  | 'ALREADY_CLAIMED'
  | 'NOT_CLAIMED'
  | 'PEER_NOT_FOUND'
  | 'NOT_FOUND'
  | 'INTERNAL';

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
  };
}
