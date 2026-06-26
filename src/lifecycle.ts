import * as fs from 'fs';
import * as path from 'path';
import { BundleResult } from './bundle';

export class LifecycleLogger {
  private results: BundleResult[] = [];
  private logPath: string;

  constructor() {
    const logsDir = path.join(process.cwd(), 'logs');
    if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
    this.logPath = path.join(logsDir, `lifecycle_${new Date().toISOString().split('T')[0]}.json`);
  }

  record(result: BundleResult): void {
    this.results.push(result);
    fs.writeFileSync(this.logPath, JSON.stringify(this.results, null, 2));
    console.log(`\n[Log #${this.results.length}] ${result.bundleId} | ${result.status} | tip: ${result.tipLamports} lamports${result.failureClass ? ' | FAIL: ' + result.failureClass : ''}${result.txSignature ? ' | sig: ' + result.txSignature.slice(0, 16) + '...' : ''}`);
  }

  save(): void {
    const lines: string[] = [
      '# Lifecycle Log\n',
      `**Total:** ${this.results.length} | **Success:** ${this.results.filter(r => r.status !== 'failed').length} | **Failed:** ${this.results.filter(r => r.status === 'failed').length}\n`,
      `**Avg processed latency:** ${Math.round(this.results.filter(r => r.latencyProcessed).reduce((a, r) => a + r.latencyProcessed!, 0) / (this.results.filter(r => r.latencyProcessed).length || 1))}ms\n`,
      `**Avg confirmed latency:** ${Math.round(this.results.filter(r => r.latencyConfirmed).reduce((a, r) => a + r.latencyConfirmed!, 0) / (this.results.filter(r => r.latencyConfirmed).length || 1))}ms\n\n---\n`,
    ];
    this.results.forEach((r, i) => {
      lines.push(`## Entry ${i + 1}: \`${r.bundleId}\``);
      lines.push(`- **Status:** ${r.status}`);
      lines.push(`- **Submitted slot:** ${r.submittedSlot}`);
      lines.push(`- **Submitted at:** ${new Date(r.submittedAt).toISOString()}`);
      if (r.processedSlot) lines.push(`- **Processed slot:** ${r.processedSlot} (+${r.latencyProcessed}ms)`);
      if (r.confirmedSlot) lines.push(`- **Confirmed slot:** ${r.confirmedSlot} (+${r.latencyConfirmed}ms)`);
      lines.push(`- **Tip:** ${r.tipLamports} lamports`);
      lines.push(`- **AI reasoning:** ${r.agentReasoning}`);
      lines.push(`- **AI confidence:** ${r.agentConfidence}`);
      if (r.txSignature) lines.push(`- **TX signature:** \`${r.txSignature}\``);
      if (r.failureClass) lines.push(`- **Failure class:** ${r.failureClass}`);
      if (r.failureReason) lines.push(`- **Failure reason:** ${r.failureReason}`);
      if (r.injectedFailure) lines.push(`- **Note:** Injected failure for test coverage`);
      lines.push('');
    });
    const mdPath = path.join(process.cwd(), 'lifecycle_log.md');
    fs.writeFileSync(mdPath, lines.join('\n'));
    console.log(`\n[Logger] lifecycle_log.md saved`);
    console.log(`[Logger] Raw JSON saved to ${this.logPath}`);
  }

  getResults(): BundleResult[] { return this.results; }
}
