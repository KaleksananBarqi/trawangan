// Decoder Protobuf biner zero-dependency untuk paket `protoc.v2` WebSocket CFD Bitunix (`/b/ws-cfd-market/`).
// Payload server datang dalam bentuk Protobuf mentah tanpa kompresi (meski query URL memuat `compress=2`).

export const BITUNIX_CFD_WS_MESSAGE_TYPE = {
  INVALID: 0,
  BEST_PRICE: 1,
  MARKET: 2,
  KLINE: 3,
} as const;

export type BitunixCfdWsMessageType =
  (typeof BITUNIX_CFD_WS_MESSAGE_TYPE)[keyof typeof BITUNIX_CFD_WS_MESSAGE_TYPE];

export interface BitunixCfdWsKline {
  ts: string;
  symbol: string;
  time: number;
  open: string;
  close: string;
  high: string;
  low: string;
}

export interface BitunixCfdWsBestPrice {
  ts: string;
  symbol: string;
  bid: string;
  ask: string;
  mid: string;
  rate: string;
}

export interface BitunixCfdWsMarket24h {
  ts: string;
  symbol: string;
  open: string;
  close: string;
  high: string;
  low: string;
  rose1h: string;
  rose4h: string;
  rose24h: string;
  rose7d: string;
  rose40d: string;
}

export interface BitunixCfdWsItem {
  channel: string;
  messageType: number;
  kline?: BitunixCfdWsKline;
  price?: BitunixCfdWsBestPrice;
  market?: BitunixCfdWsMarket24h;
}

export interface BitunixCfdWsPushMessage {
  showId: string;
  clientId: string;
  event: string;
  items: BitunixCfdWsItem[];
  ts: string;
  pong?: number;
  ping?: number;
}

const textDecoder = new TextDecoder('utf-8');

class ProtoReader {
  private readonly buf: Uint8Array;
  public pos: number;
  public readonly end: number;

  constructor(buf: Uint8Array, start = 0, end = buf.length) {
    this.buf = buf;
    this.pos = start;
    this.end = end;
  }

  public hasMore(): boolean {
    return this.pos < this.end;
  }

  public readVarint(): number {
    let result = 0;
    let shift = 0;
    while (this.pos < this.end) {
      const byte = this.buf[this.pos++];
      if (shift < 28) {
        result |= (byte & 0x7f) << shift;
      } else {
        // Hindari overflow bitwise 32-bit untuk integer > 2^31
        result += (byte & 0x7f) * Math.pow(2, shift);
      }
      if ((byte & 0x80) === 0) {
        return result >>> 0 >= 0 && shift < 28 ? result >>> 0 : result;
      }
      shift += 7;
      if (shift > 63) {
        throw new Error('Varint Protobuf melebihi batas 64-bit.');
      }
    }
    throw new Error('Varint Protobuf terpotong sebelum akhir buffer.');
  }

  public readBytesSlice(): { start: number; end: number } {
    const len = this.readVarint();
    const start = this.pos;
    const end = start + len;
    if (end > this.end) {
      throw new Error('Field length-delimited Protobuf melebihi batas buffer.');
    }
    this.pos = end;
    return { start, end };
  }

  public readString(): string {
    const { start, end } = this.readBytesSlice();
    return textDecoder.decode(this.buf.subarray(start, end));
  }

  public skip(wireType: number): void {
    switch (wireType) {
      case 0: // Varint
        this.readVarint();
        return;
      case 1: // 64-bit
        if (this.pos + 8 > this.end) throw new Error('Field 64-bit terpotong.');
        this.pos += 8;
        return;
      case 2: // Length-delimited
        this.readBytesSlice();
        return;
      case 5: // 32-bit
        if (this.pos + 4 > this.end) throw new Error('Field 32-bit terpotong.');
        this.pos += 4;
        return;
      default:
        throw new Error(`Wire type Protobuf tidak didukung: ${wireType}`);
    }
  }

  public subReader(): ProtoReader {
    const { start, end } = this.readBytesSlice();
    return new ProtoReader(this.buf, start, end);
  }
}

function decodeKline(reader: ProtoReader): BitunixCfdWsKline {
  const out: BitunixCfdWsKline = {
    ts: '',
    symbol: '',
    time: 0,
    open: '',
    close: '',
    high: '',
    low: '',
  };
  while (reader.hasMore()) {
    const tag = reader.readVarint();
    const field = tag >>> 3;
    const wire = tag & 0x7;
    if (field === 1 && wire === 2) out.ts = reader.readString();
    else if (field === 2 && wire === 2) out.symbol = reader.readString();
    else if (field === 3 && wire === 0) out.time = reader.readVarint();
    else if (field === 4 && wire === 2) out.open = reader.readString();
    else if (field === 5 && wire === 2) out.close = reader.readString();
    else if (field === 6 && wire === 2) out.high = reader.readString();
    else if (field === 7 && wire === 2) out.low = reader.readString();
    else reader.skip(wire);
  }
  return out;
}

function decodeBestPrice(reader: ProtoReader): BitunixCfdWsBestPrice {
  const out: BitunixCfdWsBestPrice = {
    ts: '',
    symbol: '',
    bid: '',
    ask: '',
    mid: '',
    rate: '',
  };
  while (reader.hasMore()) {
    const tag = reader.readVarint();
    const field = tag >>> 3;
    const wire = tag & 0x7;
    if (field === 1 && wire === 2) out.ts = reader.readString();
    else if (field === 2 && wire === 2) out.symbol = reader.readString();
    else if (field === 3 && wire === 2) out.bid = reader.readString();
    else if (field === 4 && wire === 2) out.ask = reader.readString();
    else if (field === 5 && wire === 2) out.mid = reader.readString();
    else if (field === 6 && wire === 2) out.rate = reader.readString();
    else reader.skip(wire);
  }
  return out;
}

function decodeMarket24h(reader: ProtoReader): BitunixCfdWsMarket24h {
  const out: BitunixCfdWsMarket24h = {
    ts: '',
    symbol: '',
    open: '',
    close: '',
    high: '',
    low: '',
    rose1h: '',
    rose4h: '',
    rose24h: '',
    rose7d: '',
    rose40d: '',
  };
  while (reader.hasMore()) {
    const tag = reader.readVarint();
    const field = tag >>> 3;
    const wire = tag & 0x7;
    if (field === 1 && wire === 2) out.ts = reader.readString();
    else if (field === 2 && wire === 2) out.symbol = reader.readString();
    else if (field === 3 && wire === 2) out.open = reader.readString();
    else if (field === 4 && wire === 2) out.close = reader.readString();
    else if (field === 5 && wire === 2) out.high = reader.readString();
    else if (field === 6 && wire === 2) out.low = reader.readString();
    else if (field === 7 && wire === 2) out.rose1h = reader.readString();
    else if (field === 8 && wire === 2) out.rose4h = reader.readString();
    else if (field === 9 && wire === 2) out.rose24h = reader.readString();
    else if (field === 10 && wire === 2) out.rose7d = reader.readString();
    else if (field === 11 && wire === 2) out.rose40d = reader.readString();
    else reader.skip(wire);
  }
  return out;
}

function decodeItem(reader: ProtoReader): BitunixCfdWsItem {
  const out: BitunixCfdWsItem = {
    channel: '',
    messageType: 0,
  };
  while (reader.hasMore()) {
    const tag = reader.readVarint();
    const field = tag >>> 3;
    const wire = tag & 0x7;
    if (field === 1 && wire === 2) out.channel = reader.readString();
    else if (field === 2 && wire === 0) out.messageType = reader.readVarint();
    else if (field === 3 && wire === 2) out.kline = decodeKline(reader.subReader());
    else if (field === 4 && wire === 2) out.price = decodeBestPrice(reader.subReader());
    else if (field === 5 && wire === 2) out.market = decodeMarket24h(reader.subReader());
    else reader.skip(wire);
  }
  return out;
}

/**
 * Mengurai satu frame biner `protoc.v2.PushMessage` dari WebSocket CFD Bitunix.
 */
export function decodeBitunixCfdPushMessage(
  data: ArrayBuffer | Uint8Array
): BitunixCfdWsPushMessage {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const reader = new ProtoReader(bytes);
  const out: BitunixCfdWsPushMessage = {
    showId: '',
    clientId: '',
    event: '',
    items: [],
    ts: '',
  };

  while (reader.hasMore()) {
    const tag = reader.readVarint();
    const field = tag >>> 3;
    const wire = tag & 0x7;
    if (field === 1 && wire === 2) out.showId = reader.readString();
    else if (field === 2 && wire === 2) out.clientId = reader.readString();
    else if (field === 3 && wire === 2) out.event = reader.readString();
    else if (field === 4 && wire === 2) out.items.push(decodeItem(reader.subReader()));
    else if (field === 5 && wire === 2) out.ts = reader.readString();
    else if (field === 6 && wire === 0) out.pong = reader.readVarint();
    else if (field === 7 && wire === 0) out.ping = reader.readVarint();
    else reader.skip(wire);
  }

  return out;
}
