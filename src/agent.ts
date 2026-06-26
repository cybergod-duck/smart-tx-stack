import axios from 'axios';
import { CONFIG } from './config';

export interface TipDecision {
  recommendedTipLamports: number;
  reasoning: string;
  confidence: 'high' | 'medium' | 'low';
  model: string;
}

export interface TipContext {
  recentTips: number[];
  currentSlot: number;
  slotsBehind: number;
  previousAttempts: number;
  previousTipLamports?: number;
  networkCongestionScore: number;
}

export class TipIntelligenceAgent {
  private model = 'google/gemini-flash-1.5';

  async decideTip(ctx: TipContext): Promise<TipDecision> {
    const sorted = [...ctx.recentTips].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)];
    const p75 = sorted[Math.floor(sorted.length * 0.75)];
    const avg = Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length);

    const prompt = `You are an expert Solana transaction infrastructure agent specializing in Jito bundle tip optimization.

Current network conditions:
- Recent tip amounts (lamports): [${ctx.recentTips.join(', ')}]
- P50 tip: ${p50} lamports | P75 tip: ${p75} lamports | Avg: ${avg} lamports
- Current slot: ${ctx.currentSlot}
- Slots behind leader: ${ctx.slotsBehind}
- Network congestion score: ${ctx.networkCongestionScore}/10 (higher = more congested)
- Retry attempt: ${ctx.previousAttempts}${ctx.previousTipLamports ? `\n- Previous failed tip: ${ctx.previousTipLamports} lamports` : ''}

Decide the optimal tip in lamports to maximize landing probability while minimizing cost.

Reasoning framework:
1. Congestion > 7: tip above P75
2. Congestion 4-7: tip at P75
3. Congestion < 4: tip at P50
4. Retry: increase previous tip by at least 20%
5. Slots behind > 2: tip aggressively regardless of congestion

Respond ONLY in this exact JSON:
{"recommendedTipLamports": <integer>, "reasoning": "<2-3 sentences>", "confidence": "high|medium|low"}`;

    try {
      const response = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        { model: this.model, messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' }, temperature: 0.1 },
        { headers: { Authorization: `Bearer ${CONFIG.openrouterKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://github.com/cybergod-duck/smart-tx-stack', 'X-Title': 'Smart TX Stack Tip Intelligence' } }
      );
      const parsed = JSON.parse(response.data.choices[0].message.content);
      return { recommendedTipLamports: parsed.recommendedTipLamports, reasoning: parsed.reasoning, confidence: parsed.confidence, model: this.model };
    } catch (err: any) {
      console.error('[Agent] OpenRouter call failed:', err.message);
      return { recommendedTipLamports: p75, reasoning: `Fallback to P75 tip (${p75} lamports) due to agent API error. Safe default for reliable landing.`, confidence: 'medium', model: 'fallback' };
    }
  }
}
