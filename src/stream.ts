import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { CONFIG } from './config';
import { EventEmitter } from 'events';

export interface SlotInfo {
  slot: number;
  parentSlot: number;
  status: 'processed' | 'confirmed' | 'finalized';
  timestamp: number;
}

export class YellowstoneStream extends EventEmitter {
  private stream: any;
  private reconnectDelay = 1000;
  private maxReconnectDelay = 30000;

  async connect(): Promise<void> {
    if (!CONFIG.yellowstoneEndpoint) {
      console.log('[Stream] No Yellowstone endpoint — using RPC slot polling fallback');
      this.startRpcFallback();
      return;
    }
    try {
      const packageDef = protoLoader.loadSync(
        `${__dirname}/../proto/geyser.proto`,
        { keepCase: true, longs: String, enums: String, defaults: true, oneofs: true }
      );
      const proto = grpc.loadPackageDefinition(packageDef) as any;
      const creds = CONFIG.yellowstoneToken
        ? grpc.credentials.combineChannelCredentials(
            grpc.credentials.createSsl(),
            grpc.credentials.createFromMetadataGenerator((_, cb) => {
              const meta = new grpc.Metadata();
              meta.add('x-token', CONFIG.yellowstoneToken);
              cb(null, meta);
            })
          )
        : grpc.credentials.createInsecure();
      const client = new proto.geyser.Geyser(CONFIG.yellowstoneEndpoint, creds);
      this.subscribeToSlots(client);
      console.log('[Stream] Yellowstone gRPC connected');
    } catch (err) {
      console.warn('[Stream] gRPC init failed, falling back to RPC polling:', err);
      this.startRpcFallback();
    }
  }

  private subscribeToSlots(client: any): void {
    this.stream = client.subscribe();
    this.stream.on('data', (data: any) => {
      if (data.slot) {
        this.emit('slot', {
          slot: parseInt(data.slot.slot),
          parentSlot: parseInt(data.slot.parent || '0'),
          status: data.slot.status === 2 ? 'confirmed' : data.slot.status === 3 ? 'finalized' : 'processed',
          timestamp: Date.now(),
        } as SlotInfo);
        this.reconnectDelay = 1000;
      }
    });
    this.stream.on('error', () => this.scheduleReconnect(client));
    this.stream.on('end', () => this.scheduleReconnect(client));
    this.stream.write({ slots: { slots: {} }, accounts: {}, transactions: {}, blocks: {}, blocks_meta: {}, entry: {}, accounts_data_slice: [], commitment: 1 });
  }

  private scheduleReconnect(client: any): void {
    setTimeout(() => { this.subscribeToSlots(client); this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay); }, this.reconnectDelay);
  }

  private startRpcFallback(): void {
    const { Connection } = require('@solana/web3.js');
    const connection = new Connection(CONFIG.rpcUrl, 'processed');
    let lastSlot = 0;
    const poll = async () => {
      try {
        const slot = await connection.getSlot('processed');
        if (slot !== lastSlot) {
          lastSlot = slot;
          this.emit('slot', { slot, parentSlot: slot - 1, status: 'processed', timestamp: Date.now() } as SlotInfo);
        }
      } catch {}
      setTimeout(poll, 400);
    };
    poll();
    console.log('[Stream] RPC slot polling started');
  }

  getCurrentSlot(): Promise<number> {
    return new Promise(resolve => this.once('slot', (info: SlotInfo) => resolve(info.slot)));
  }

  disconnect(): void { if (this.stream) this.stream.cancel(); }
}
