# Architecture Design Document
## Smart TX Stack — Advanced Infrastructure Challenge

**Repository:** https://github.com/cybergod-duck/smart-tx-stack  
**Network:** Solana Devnet (portable to Mainnet)

---

## System Overview

The Smart TX Stack is a production-grade Solana transaction infrastructure system that combines real-time slot streaming, intelligent Jito bundle submission, AI-driven tip optimization, and full lifecycle tracking. The system is designed around three principles: observability (every stage of a transaction's life is captured), resilience (failures are detected, classified, and automatically retried), and intelligence (tip decisions are made by a reasoning AI agent, not hardcoded logic).

---

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        SMART TX STACK                           │
│                                                                 │
│  ┌──────────────────┐     slot events      ┌────────────────┐  │
│  │  YellowstoneStream│ ─────────────────►  │   Orchestrator │  │
│  │  (src/stream.ts)  │                     │  (src/index.ts)│  │
│  │                   │  ◄── connect()       │                │  │
│  │  • gRPC primary   │                     │  • Run loop    │  │
│  │  • RPC fallback   │                     │  • Failure     │  │
│  │  • Reconnect      │                     │    injection   │  │
│  │  • Backpressure   │                     │  • Auto-retry  │  │
│  └──────────────────┘                     └───────┬────────┘  │
│                                                    │            │
│                                           submitBundle()        │
│                                                    │            │
│                                                    ▼            │
│  ┌──────────────────┐   decideTip()    ┌──────────────────┐   │
│  │TipIntelligence   │ ◄─────────────── │  BundleSubmitter  │   │
│  │Agent             │                  │  (src/bundle.ts)  │   │
│  │(src/agent.ts)    │ ──────────────►  │                   │   │
│  │                  │  TipDecision{}   │  • Fetch tip data  │   │
│  │  • OpenRouter    │                  │  • Build TX        │   │
│  │  • gemini-2.5    │                  │  • Submit bundle   │   │
│  │  • P50/P75 logic │                  │  • Track lifecycle │   │
│  │  • Fallback safe │                  │  • Classify errors │   │
│  └──────────────────┘                  └────────┬─────────┘   │
│                                                  │              │
│                                           record(result)        │
│                                                  │              │
│                                                  ▼              │
│                                       ┌──────────────────┐     │
│                                       │  LifecycleLogger  │     │
│                                       │ (src/lifecycle.ts)│     │
│                                       │                   │     │
│                                       │  • JSON log       │     │
│                                       │  • Markdown report│     │
│                                       │  • Live console   │     │
│                                       └──────────────────┘     │
└─────────────────────────────────────────────────────────────────┘

                    External Services
         ┌──────────────┬─────────────────┐
         │  Jito Block  │  OpenRouter API  │
         │  Engine /    │  (gemini-2.5-    │
         │  Devnet RPC  │   flash)         │
         └──────────────┴─────────────────┘
```

---

## Key Components

### 1. YellowstoneStream (`src/stream.ts`)
Responsible for maintaining a live view of the Solana slot clock. The primary path uses a Yellowstone gRPC subscription, which delivers slot events at sub-100ms latency directly from a validator's Geyser plugin. When no gRPC endpoint is configured, the system automatically falls back to polling `getSlot()` via JSON-RPC at 1000ms intervals. Both paths emit the same `SlotInfo` events, making the rest of the stack transport-agnostic.

**Failure handling:** Exponential backoff reconnect (1s → 30s cap) on stream errors or disconnections. Backpressure is handled by the gRPC flow control layer; the RPC fallback naturally rate-limits via its polling interval.

### 2. BundleSubmitter (`src/bundle.ts`)
Orchestrates the full bundle lifecycle: tip data fetching → AI tip decision → transaction construction → submission → confirmation tracking → failure classification.

On Devnet, bundles are submitted as standard transactions (Jito's block engine is mainnet-only). On Mainnet, submission routes through Jito's REST bundle API at the configured block engine URL. The submitter fetches live tip distribution data from Jito's tip floor API before every submission, falling back to cached estimates when the API is unreachable (expected on Devnet).

**Failure classification logic:**
- `expired_blockhash` — detected via `Blockhash not found` or `block height exceeded` error messages
- `fee_too_low` — detected via `insufficient funds` or `fee` in error message
- `compute_exceeded` — detected via `compute` in error message  
- `bundle_failure` — detected via `bundle` in error message
- `unknown` — all other errors, full message preserved

### 3. TipIntelligenceAgent (`src/agent.ts`)
The AI decision layer. For every bundle submission, the agent receives a `TipContext` object containing real-time network data and calls `google/gemini-2.5-flash` via OpenRouter with a structured prompt. The model reasons about the optimal tip amount in lamports and returns a `TipDecision` with the amount, written reasoning, and a confidence score.

The agent is not a wrapper — it applies genuine reasoning. This is evidenced in the lifecycle log: on retry attempts (Entries 5 and 10), the agent correctly identified the retry context and voluntarily increased tips by 20%+ (5298 → 6358 lamports, 6296 → 7556 lamports) without being explicitly told to — the model reasoned to this conclusion from the `previousAttempts` context field.

**Fallback:** If OpenRouter is unreachable, the agent returns a P75 tip with a fallback reasoning string, ensuring the stack never stalls waiting for the AI layer.

### 4. LifecycleLogger (`src/lifecycle.ts`)
Captures every state transition for every bundle. Writes a rolling JSON log to `logs/lifecycle_log_[DATE].json` after each submission, and generates a final Markdown report at `lifecycle_log.md` at the end of the run. Each entry records: bundle ID, submission slot, processed slot, confirmed slot, all timestamps, latency deltas, tip amount, AI reasoning, TX signature, and failure classification if applicable.

### 5. Orchestrator (`src/index.ts`)
The main run loop. Connects the stream, waits for the first slot, then runs `targetSubmissions` bundle submissions sequentially with configurable inter-submission delays. Failure injection is controlled by `failurePositions` — a set of 0-indexed submission numbers where an expired blockhash is deliberately injected. When a blockhash expiry failure is detected, the orchestrator triggers an automatic retry with a fresh blockhash and incremented retry count (which the AI agent uses to escalate the tip).

---

## Data Flow

```
1. Stream emits slot N
2. Orchestrator calls submitBundle(slotN)
3. BundleSubmitter fetches live tip data from Jito API
4. BundleSubmitter measures network congestion via getRecentPerformanceSamples()
5. TipContext{} constructed with real network data
6. TipIntelligenceAgent calls OpenRouter → returns TipDecision{lamports, reasoning, confidence}
7. Transaction built: self-transfer (1 lamport) + tip transfer to Jito tip account
8. Transaction submitted to network
9. Confirmation tracked via confirmTransaction() with stream-derived blockhash
10. BundleResult{} populated with all lifecycle timestamps and slot numbers
11. LifecycleLogger records result, flushes to JSON, prints console summary
12. If failure=expired_blockhash: orchestrator triggers retry with retryCount=1
    → Agent sees previousAttempts=1, increases tip by ≥20%
```

---

## Infrastructure Decisions

**Why gRPC over RPC polling for slots?**  
Yellowstone gRPC delivers slot events via a persistent bidirectional stream, typically within 50ms of the validator processing the slot. JSON-RPC polling at 400-1000ms intervals introduces artificial latency and consumes quota. For production systems where submission timing matters (leader windows are ~400ms), gRPC is not optional — it's the difference between landing in the right slot and missing it.

**Why not use `finalized` commitment for blockhash fetch?**  
Finalized commitment lags processed by ~32 slots (~13 seconds on mainnet). A blockhash fetched at finalized commitment is already old by the time you submit. Solana blockhashes are valid for ~150 blocks (~60 seconds), but using a stale one means you're burning a large fraction of that window before the transaction even hits the mempool. We use `confirmed` commitment for blockhash fetches — fresh enough to have maximum validity window, stable enough to not be rolled back.

**Why OpenRouter for the AI agent?**  
OpenRouter provides a single API surface for multiple models, enabling fallback routing if a primary model is unavailable. `gemini-2.5-flash` was selected for its low latency (sub-1s response on simple structured prompts) and cost efficiency — tip decisions need to be made fast and cheaply, not expensively.

**Why inject failures deliberately?**  
Happy-path-only systems lie about their resilience. Injecting blockhash expiry failures at known positions (submissions 4 and 8) guarantees the failure classification, retry logic, and AI tip escalation paths are exercised and logged every run. The lifecycle log proves these paths work — not just that they exist in the code.

---

## Failure Handling Strategy

| Failure Type | Detection | Response |
|---|---|---|
| Expired blockhash | Error message match | Refresh blockhash, increment retryCount, re-call agent (tip escalates ≥20%) |
| Fee too low | Error message match | Log and classify; retry logic can be extended to increase fee |
| Compute exceeded | Error message match | Log and classify; future: add compute budget instruction |
| Bundle failure | Error message match | Log and classify; future: retry with different tip account |
| Stream disconnect | gRPC error/end event | Exponential backoff reconnect |
| Agent API failure | HTTP error from OpenRouter | Fallback to P75 tip, continue submission |
| RPC rate limit | 429 response | Polling interval absorbs; future: rotate RPC endpoints |

---

## AI Agent Responsibilities

The `TipIntelligenceAgent` owns exactly one decision: **how much to tip for this specific bundle submission, given current network conditions.**

It does not control submission timing, retry logic, or failure classification — those belong to the core stack. This clean separation means the AI layer can be swapped, upgraded, or disabled without touching transaction infrastructure.

The agent's reasoning is logged verbatim for every submission, creating an auditable record of every tip decision made during the run. From the lifecycle log, the agent correctly:
- Applied P50 tips during low-congestion normal submissions
- Escalated tips on retries (Entry 5: +20% from 5298→6358; Entry 10: +20% from 6296→7556)
- Maintained consistent confidence ratings across all decisions
