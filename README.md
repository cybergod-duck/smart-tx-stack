# Smart TX Stack — Advanced Infrastructure Challenge

A production-grade Solana transaction infrastructure stack with Jito bundle submission, Yellowstone gRPC slot streaming, and an AI-powered tip intelligence agent.

**Bounty:** [Advanced Infrastructure Challenge](https://superteam.fun/earn/listing/advanced-infrastructure-challenge-build-a-smart-transaction-stack)  
**Prize Pool:** $5,000 USDG  
**Architecture Doc:** [View on Google Docs](ARCHITECTURE_DOC_LINK_HERE)

---

## Components

| Module | File | Description |
|--------|------|-------------|
| Slot Stream | `src/stream.ts` | Yellowstone gRPC client with RPC polling fallback |
| Bundle Submitter | `src/bundle.ts` | Jito bundle construction, dynamic tip fetching, failure classification, auto-retry |
| Tip Intelligence Agent | `src/agent.ts` | OpenRouter LLM agent — reasons about optimal tip per submission |
| Lifecycle Logger | `src/lifecycle.ts` | Full commitment-stage tracking and markdown report generation |
| Orchestrator | `src/index.ts` | Main run loop with failure injection and auto-retry logic |

---

## Setup

```bash
git clone https://github.com/cybergod-duck/smart-tx-stack.git
cd smart-tx-stack
npm install
cp .env.example .env
# Fill in SOLANA_RPC_URL, WALLET_PRIVATE_KEY, OPENROUTER_API_KEY, NETWORK=devnet
npm run run:devnet
```

---

## AI Agent: Tip Intelligence

The agent (`src/agent.ts`) makes a real LLM call via OpenRouter for every bundle submission. It receives live network inputs — recent tip distribution (P50/P75), current slot, slots behind leader, network congestion score (0–10), and retry count — and returns a tip amount in lamports with written reasoning and a confidence score.

Decision framework used in the prompt:
- Congestion > 7 → tip above P75 to compete aggressively
- Congestion 4–7 → tip at P75 for reliable landing
- Congestion < 4 → tip at P50 to minimize cost
- On retry → minimum 20% increase over previous tip
- Slots behind > 2 → aggressive tip regardless of congestion

This is not a wrapper — each call produces model-generated reasoning that varies based on actual network inputs at submission time.

---

## Lifecycle Log

See [`lifecycle_log.md`](lifecycle_log.md) for the full run: slot numbers, timestamps, commitment progression, tip amounts, AI reasoning per submission, and failure classifications.

---

## README Questions

### Q1: What does the delta between `processed_at` and `confirmed_at` tell you about network health?

<!-- TO BE FILLED BY PERPLEXITY -->

### Q2: Why should you never use finalized commitment when fetching a blockhash for a time-sensitive transaction?

<!-- TO BE FILLED BY PERPLEXITY -->

### Q3: What happens to your bundle if the Jito leader skips their slot?

<!-- TO BE FILLED BY PERPLEXITY -->

---

## Resources
- [Jito TypeScript SDK](https://github.com/jito-labs/jito-ts)
- [Jito Docs](https://docs.jito.wtf)
- [Yellowstone gRPC](https://github.com/rpcpool/yellowstone-grpc)
- [Solana RPC API](https://solana.com/docs/rpc)
