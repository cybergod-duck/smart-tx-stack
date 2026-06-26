# Antigravity Run Instructions

Run these commands in order in the terminal. Do not skip steps.

## Step 1 — Clone and install
```bash
git clone https://github.com/cybergod-duck/smart-tx-stack.git
cd smart-tx-stack
npm install
```

## Step 2 — Create .env
```bash
cp .env.example .env
```

Open `.env` and set these values:
- `SOLANA_RPC_URL` — use `https://api.devnet.solana.com` (free)
- `WALLET_PRIVATE_KEY` — base58 private key of a devnet wallet with SOL
- `OPENROUTER_API_KEY` — already provided by Duck (check secure notes)
- `NETWORK=devnet`
- Leave `YELLOWSTONE_ENDPOINT` blank (RPC fallback will be used automatically)

## Step 3 — Get devnet SOL (if wallet is empty)
```bash
solana airdrop 2 <WALLET_ADDRESS> --url devnet
```
Or use the faucet at https://faucet.solana.com

## Step 4 — Run
```bash
npm run run:devnet
```

The script runs for ~5 minutes and will:
- Connect to slot stream
- Submit 12 bundles with AI tip decisions
- Inject 2 failures and auto-retry them
- Save `lifecycle_log.md` in the repo root when complete

## Step 5 — When done
Send `lifecycle_log.md` contents to Duck/Perplexity.
Also note any TX signatures — verifiable at https://explorer.solana.com/?cluster=devnet

## Notes
- You need ~0.1 devnet SOL total (tips are tiny amounts)
- Jito tip API will show a warning on devnet — that's expected, cached estimates are used
- If you see `WALLET_PRIVATE_KEY not set`, the .env wasn't saved correctly
