import dotenv from 'dotenv';
dotenv.config();

export const CONFIG = {
  rpcUrl: process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com',
  yellowstoneEndpoint: process.env.YELLOWSTONE_ENDPOINT || '',
  yellowstoneToken: process.env.YELLOWSTONE_TOKEN || '',
  jitoBlockEngine: process.env.JITO_BLOCK_ENGINE_URL || 'https://mainnet.block-engine.jito.wtf',
  walletKey: process.env.WALLET_PRIVATE_KEY || '',
  openrouterKey: process.env.OPENROUTER_API_KEY || '',
  network: (process.env.NETWORK || 'devnet') as 'devnet' | 'mainnet-beta',
  targetSubmissions: 12,
  injectFailures: true,
};
