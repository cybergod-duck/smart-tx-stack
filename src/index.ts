import { YellowstoneStream } from './stream';
import { BundleSubmitter } from './bundle';
import { LifecycleLogger } from './lifecycle';
import { CONFIG } from './config';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  console.log('=== Smart TX Stack — Tip Intelligence Agent ===');
  console.log(`Network: ${CONFIG.network} | Target submissions: ${CONFIG.targetSubmissions}`);
  console.log('================================================\n');

  if (!CONFIG.walletKey) { console.error('[Fatal] WALLET_PRIVATE_KEY not set in .env'); process.exit(1); }
  if (!CONFIG.openrouterKey) { console.error('[Fatal] OPENROUTER_API_KEY not set in .env'); process.exit(1); }

  const stream = new YellowstoneStream();
  const submitter = new BundleSubmitter();
  const logger = new LifecycleLogger();

  await stream.connect();
  console.log('[Main] Waiting for first slot...');
  let currentSlot = await stream.getCurrentSlot();
  console.log(`[Main] Starting at slot ${currentSlot}\n`);
  stream.on('slot', (info: any) => { currentSlot = info.slot; });

  // Inject failures at positions 3 and 7 (0-indexed) to meet 2-failure requirement
  const failurePositions = new Set([3, 7]);
  let i = 0;

  while (logger.getResults().length < CONFIG.targetSubmissions) {
    const isFailureInjection = CONFIG.injectFailures && failurePositions.has(i);
    console.log(`\n[Main] Submission ${logger.getResults().length + 1}/${CONFIG.targetSubmissions}${isFailureInjection ? ' [⚠️  FAILURE INJECTION]' : ''}`);

    const result = await submitter.submitBundle(currentSlot, 0, isFailureInjection);
    logger.record(result);

    // Auto-retry on expired blockhash
    if (result.status === 'failed' && result.failureClass === 'expired_blockhash' && logger.getResults().length < CONFIG.targetSubmissions) {
      console.log('[Main] Auto-retry: refreshing blockhash and resubmitting...');
      await sleep(500);
      const retry = await submitter.submitBundle(currentSlot, 1, false);
      retry.bundleId = result.bundleId + '_retry';
      logger.record(retry);
    }

    i++;
    if (logger.getResults().length < CONFIG.targetSubmissions) await sleep(2500);
  }

  logger.save();
  const results = logger.getResults();
  console.log(`\n=== DONE === ${results.filter(r => r.status !== 'failed').length} success / ${results.filter(r => r.status === 'failed').length} failed`);
  console.log('lifecycle_log.md is ready. Send it to Perplexity.');
  stream.disconnect();
  process.exit(0);
}

main().catch(err => { console.error('[Fatal]', err); process.exit(1); });
