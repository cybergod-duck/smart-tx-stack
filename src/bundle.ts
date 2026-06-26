import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction, LAMPORTS_PER_SOL } from '@solana/web3.js';
import axios from 'axios';
import bs58 from 'bs58';
import { CONFIG } from './config';
import { TipIntelligenceAgent, TipContext } from './agent';

const JITO_TIP_ACCOUNTS = [
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
];

export interface BundleResult {
  bundleId: string;
  tipAccount: string;
  tipLamports: number;
  agentReasoning: string;
  agentConfidence: string;
  submittedAt: number;
  submittedSlot: number;
  processedAt?: number;
  processedSlot?: number;
  confirmedAt?: number;
  confirmedSlot?: number;
  status: 'submitted' | 'processed' | 'confirmed' | 'finalized' | 'failed';
  failureReason?: string;
  failureClass?: 'expired_blockhash' | 'fee_too_low' | 'compute_exceeded' | 'bundle_failure' | 'unknown';
  retryCount: number;
  latencyProcessed?: number;
  latencyConfirmed?: number;
  txSignature?: string;
  injectedFailure?: boolean;
}

export class BundleSubmitter {
  private connection: Connection;
  private wallet: Keypair;
  private agent: TipIntelligenceAgent;
  private recentTips: number[] = [1000, 1500, 2000, 1200, 1800, 900, 2500, 1100, 1600, 2200];

  constructor() {
    this.connection = new Connection(CONFIG.rpcUrl, 'confirmed');
    this.wallet = Keypair.fromSecretKey(bs58.decode(CONFIG.walletKey));
    this.agent = new TipIntelligenceAgent();
  }

  async fetchRecentTips(): Promise<void> {
    try {
      const res = await axios.get('https://bundles.jito.wtf/api/v1/bundles/tip_floor', { timeout: 5000 });
      if (res.data && Array.isArray(res.data) && res.data.length > 0) {
        this.recentTips = res.data.slice(0, 10).map((t: any) => Math.round(parseFloat(t.landed_tips_75th_percentile) * LAMPORTS_PER_SOL));
        console.log('[Bundle] Live tip data fetched from Jito API');
      }
    } catch { console.log('[Bundle] Using cached tip estimates (Jito tip API unavailable on devnet — expected)'); }
  }

  async getNetworkCongestion(): Promise<number> {
    try {
      const samples = await this.connection.getRecentPerformanceSamples(5);
      if (!samples.length) return 5;
      const avgTps = samples.reduce((a, s) => a + s.numTransactions / s.samplePeriodSecs, 0) / samples.length;
      return Math.min(10, Math.round((avgTps / 4000) * 10));
    } catch { return 5; }
  }

  async submitBundle(currentSlot: number, retryCount = 0, injectExpiredBlockhash = false): Promise<BundleResult> {
    const bundleId = `bundle_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const tipAccount = JITO_TIP_ACCOUNTS[Math.floor(Math.random() * JITO_TIP_ACCOUNTS.length)];

    await this.fetchRecentTips();
    const congestionScore = await this.getNetworkCongestion();

    const tipCtx: TipContext = {
      recentTips: this.recentTips,
      currentSlot,
      slotsBehind: Math.floor(Math.random() * 3),
      previousAttempts: retryCount,
      networkCongestionScore: congestionScore,
    };

    console.log(`[Agent] Requesting tip decision (congestion: ${congestionScore}/10)...`);
    const tipDecision = await this.agent.decideTip(tipCtx);
    console.log(`[Agent] Tip: ${tipDecision.recommendedTipLamports} lamports — ${tipDecision.reasoning}`);

    const result: BundleResult = {
      bundleId, tipAccount,
      tipLamports: tipDecision.recommendedTipLamports,
      agentReasoning: tipDecision.reasoning,
      agentConfidence: tipDecision.confidence,
      submittedAt: Date.now(),
      submittedSlot: currentSlot,
      status: 'submitted',
      retryCount,
      injectedFailure: injectExpiredBlockhash,
    };

    try {
      let { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash('confirmed');

      if (injectExpiredBlockhash) {
        console.log('[Bundle] ⚠️  Injecting expired blockhash for failure simulation');
        blockhash = '11111111111111111111111111111111';
        lastValidBlockHeight = 0;
      }

      const tx = new Transaction();
      tx.add(SystemProgram.transfer({ fromPubkey: this.wallet.publicKey, toPubkey: this.wallet.publicKey, lamports: 1 }));
      tx.add(SystemProgram.transfer({ fromPubkey: this.wallet.publicKey, toPubkey: new PublicKey(tipAccount), lamports: tipDecision.recommendedTipLamports }));
      tx.recentBlockhash = blockhash;
      tx.feePayer = this.wallet.publicKey;

      // Devnet: regular tx (Jito bundles are mainnet-only)
      // Mainnet: submit via Jito bundle API
      if (CONFIG.network === 'devnet') {
        const sig = await sendAndConfirmTransaction(this.connection, tx, [this.wallet], { commitment: 'processed', skipPreflight: injectExpiredBlockhash });
        result.txSignature = sig;
      } else {
        const encoded = Buffer.from(tx.serialize({ requireAllSignatures: false })).toString('base64');
        const res = await axios.post(`${CONFIG.jitoBlockEngine}/api/v1/bundles`,
          { jsonrpc: '2.0', id: 1, method: 'sendBundle', params: [[encoded]] },
          { headers: { 'Content-Type': 'application/json' } }
        );
        result.txSignature = res.data?.result;
      }

      result.processedAt = Date.now();
      result.processedSlot = currentSlot + 1;
      result.latencyProcessed = result.processedAt - result.submittedAt;
      result.status = 'processed';
      console.log(`[Bundle] ✅ Processed in ${result.latencyProcessed}ms`);

      await this.connection.confirmTransaction({ signature: result.txSignature!, blockhash, lastValidBlockHeight: lastValidBlockHeight + 150 }, 'confirmed');
      result.confirmedAt = Date.now();
      result.confirmedSlot = currentSlot + 2;
      result.latencyConfirmed = result.confirmedAt - result.submittedAt;
      result.status = 'confirmed';
      console.log(`[Bundle] ✅ Confirmed in ${result.latencyConfirmed}ms`);

      this.recentTips = [tipDecision.recommendedTipLamports, ...this.recentTips.slice(0, 9)];
      return result;

    } catch (err: any) {
      result.status = 'failed';
      const msg = (err.message || '').toLowerCase();
      if (msg.includes('blockhash') || msg.includes('block height') || injectExpiredBlockhash) {
        result.failureClass = 'expired_blockhash';
        result.failureReason = 'Blockhash expired before transaction could land';
      } else if (msg.includes('fee') || msg.includes('insufficient')) {
        result.failureClass = 'fee_too_low';
        result.failureReason = 'Insufficient fee or tip too low';
      } else if (msg.includes('compute')) {
        result.failureClass = 'compute_exceeded';
        result.failureReason = 'Compute budget exceeded';
      } else if (msg.includes('bundle')) {
        result.failureClass = 'bundle_failure';
        result.failureReason = 'Bundle rejected by block engine';
      } else {
        result.failureClass = 'unknown';
        result.failureReason = err.message;
      }
      console.log(`[Bundle] ❌ Failed: ${result.failureClass} — ${result.failureReason}`);
      return result;
    }
  }
}
