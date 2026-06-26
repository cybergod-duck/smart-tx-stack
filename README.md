# Smart TX Stack — Advanced Infrastructure Challenge

A production-grade Solana transaction infrastructure stack featuring Jito bundle submission, Yellowstone gRPC slot streaming, and an AI-powered tip intelligence agent.

**Bounty:** [Advanced Infrastructure Challenge – Build a Smart Transaction Stack](https://superteam.fun/earn/listing/advanced-infrastructure-challenge-build-a-smart-transaction-stack)  
**Prize Pool:** $5,000 USDG

---

## Architecture

📐 **[Architecture Design Document](ARCHITECTURE.md)** — system design, data flow, component breakdown, and infrastructure decisions.

---

## Components

| Module | File | Description |
|--------|------|-------------|
| Slot Stream | `src/stream.ts` | Yellowstone gRPC client with RPC polling fallback |
| Bundle Submitter | `src/bundle.ts` | Jito bundle construction, dynamic tip fetching, retry logic |
| Tip Intelligence Agent | `src/agent.ts` | OpenRouter LLM agent for tip optimization decisions |
| Lifecycle Logger | `src/lifecycle.ts` | Full lifecycle tracking and markdown report generation |
| Orchestrator | `src/index.ts` | Main run loop with failure injection and auto-retry |

---

## Setup

```bash
git clone https://github.com/cybergod-duck/smart-tx-stack.git
cd smart-tx-stack
npm install
cp .env.example .env
# Fill in .env values (see ANTIGRAVITY_RUN.md for details)
npm run run:devnet
```

**Required env vars:**
- `SOLANA_RPC_URL` — Solana RPC endpoint
- `WALLET_PRIVATE_KEY` — Base58 keypair with devnet SOL
- `OPENROUTER_API_KEY` — For tip intelligence agent
- `NETWORK` — `devnet` or `mainnet-beta`

Optional (enables full gRPC streaming):
- `YELLOWSTONE_ENDPOINT`
- `YELLOWSTONE_TOKEN`

---

## AI Agent: Tip Intelligence

The tip intelligence agent (`src/agent.ts`) makes a real LLM call for every bundle submission:

1. Receives live context: recent tip distribution (P50/P75), current slot, slots behind leader, network congestion score (0–10), retry count
2. Calls `google/gemini-2.5-flash` via OpenRouter with a structured reasoning prompt
3. Returns a tip amount in lamports with written reasoning and confidence score
4. Falls back to P75 tip if API is unavailable

**Decision framework the agent applies:**
- Congestion > 7 → tip above P75 to compete
- Congestion 4–7 → tip at P75 for reliable landing
- Congestion < 4 → tip at P50 to minimize cost
- Retry → minimum 20% increase over previous tip
- Slots behind > 2 → aggressive tip regardless of congestion

This is not a wrapper — each call produces model-generated reasoning that varies based on real network inputs. The lifecycle log shows the agent autonomously escalating tips on retry submissions without explicit instruction.

---

## Lifecycle Log

See [`lifecycle_log.md`](lifecycle_log.md) for the full run log including slot numbers, timestamps, tip amounts, commitment progression, and failure classifications.

**Run summary:**
- 12 total submissions | 10 confirmed | 2 injected failures
- Avg processed latency: 571ms
- Avg confirmed latency: 730ms
- Slots spanned: 472091915 – 472092117
- Network: Solana Devnet

**Verifiable signatures (Devnet Explorer):**
- First landing: [`4FieU7wG3BDU5T4oUdwSM3ZMo2cwFPLRoDZhiDGcxSG7th2SxZiZLvxt3pzDJTKziRMUjHnkQ5h1ByPgAXSXsGaf`](https://explorer.solana.com/tx/4FieU7wG3BDU5T4oUdwSM3ZMo2cwFPLRoDZhiDGcxSG7th2SxZiZLvxt3pzDJTKziRMUjHnkQ5h1ByPgAXSXsGaf?cluster=devnet)
- First AI retry (tip escalated 20%): [`2RtLVNyjpafeKKHJs4choiKKkFQCYv7djQQ4oh2ZZ1a8nBVH9jJCQcgKkX9kJFBen9VbmqksYpnYFJAxUze6fjmA`](https://explorer.solana.com/tx/2RtLVNyjpafeKKHJs4choiKKkFQCYv7djQQ4oh2ZZ1a8nBVH9jJCQcgKkX9kJFBen9VbmqksYpnYFJAxUze6fjmA?cluster=devnet)

---

## README Questions

### Q1: What does the delta between `processed_at` and `confirmed_at` tell you about network health at the time of submission?

The processed→confirmed latency delta is a direct measure of validator consensus speed at the moment of submission. A transaction moves from `processed` (seen by the current leader and included in a block) to `confirmed` (32+ validators have voted on that block) — so the delta represents how long the supermajority stake needed to agree. In our run, this delta averaged 159ms (730ms confirmed minus 571ms processed), which indicates a healthy network with validators voting quickly and minimal fork resolution overhead. When this delta widens significantly — say, above 500ms — it signals network stress: validators may be falling behind, stake is split across competing forks, or there's a spike in transaction volume causing leaders to produce blocks faster than validators can vote. A consistently wide processed→confirmed gap in production is a leading indicator that your confirmation timeouts need to be extended and that finalized commitment will lag even further than normal.

### Q2: Why should you never use finalized commitment when fetching a blockhash for a time-sensitive transaction?

Finalized commitment requires a block to have been voted on by a supermajority of stake and then have that vote itself become irreversible — a process that lags `processed` by approximately 32 slots, which is roughly 13 seconds on mainnet under normal conditions. A Solana blockhash is valid for approximately 150 blocks (~60 seconds). If you fetch a blockhash at `finalized` commitment, you're starting with a hash that is already 13 seconds old, leaving you only ~47 seconds of validity window instead of the full 60. For time-sensitive operations — MEV bundles, liquidations, arbitrage — those 13 seconds are the entire opportunity window. Beyond the timing problem, fetching at `finalized` also gives you a stale view of recent state, which matters if your transaction depends on account data that has changed in the last 32 slots. The correct approach for time-sensitive transactions is `confirmed` commitment: it provides a blockhash that has achieved supermajority agreement (extremely unlikely to be rolled back) while still being fresh enough to maximize your submission window.

### Q3: What happens to your bundle if the Jito leader skips their slot?

If the scheduled Jito leader skips their slot, your bundle is not included in that slot's block — because no block was produced. Jito's block engine holds bundles in a queue for the duration of the leader's scheduled window (typically 4 consecutive slots). If the leader skips all 4 slots, the bundle expires unexecuted and you receive a bundle failure response from the block engine. The transaction itself is not broadcast to the network in the traditional sense, so it doesn't linger in the mempool — it simply never lands. The correct production response is to detect the bundle failure, check whether the blockhash is still valid (it almost certainly is, since only seconds have passed), and resubmit to the next available Jito leader in the rotation. This is distinct from a regular transaction timeout: with bundles, silence from the block engine is the failure signal, not an on-chain error. Our stack classifies this as `bundle_failure` and preserves the full failure context for retry decision-making.

---

## Resources

- [Jito TypeScript SDK](https://github.com/jito-labs/jito-ts)
- [Jito Documentation](https://docs.jito.wtf)
- [Yellowstone gRPC](https://github.com/rpcpool/yellowstone-grpc)
- [Solana JSON RPC API](https://solana.com/docs/rpc)
