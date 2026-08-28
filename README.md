# 🟡 Stellar Tip Jar — Yellow Belt

Yellow Belt submission for **Stellar Journey to Mastery: Monthly Builder Challenges** (Rise In × Stellar).

**🌐 Live demo: https://stellar-yellow-belt.netlify.app** (Stellar testnet)

> Level 2 requirement: *Work with multi-wallet integrations, smart contracts, transaction handling, and real-time event synchronization.*

A tip jar dApp: anyone can tip XLM through a **Soroban smart contract**, which records totals on-chain and emits a `tip` event for every tip. The frontend connects to **any Stellar wallet** (Freighter, xBull, Albedo, Lobstr, Hana, …) and shows a **live feed of tips synced from on-chain contract events**.

## How each Level 2 requirement is covered

| Requirement | Where |
|---|---|
| Multi-wallet integrations | [`@creit.tech/stellar-wallets-kit`](https://stellarwalletskit.dev/) modal — Freighter, xBull, Albedo, Lobstr, Hana and more (`web/src/main.js`) |
| Smart contracts | `contracts/tipjar` — Soroban contract (Rust) with constructor, storage, token transfer via the native XLM Stellar Asset Contract, custom error, and unit tests |
| Transaction handling | Frontend builds `invokeContractFunction` transactions, simulates & prepares them via Soroban RPC, signs with the connected wallet, submits, and polls until finality |
| Real-time event synchronization | Contract publishes a `tip` event; the frontend polls Soroban RPC `getEvents` every 6s and renders new tips live, no refresh needed |

## Deployed on testnet

- **Contract:** [`CCLMVETAYYGDXHLXWRS2GVXAMMOUCLQJUUKWVRQXOSYMXCM64OVQCULM`](https://stellar.expert/explorer/testnet/contract/CCLMVETAYYGDXHLXWRS2GVXAMMOUCLQJUUKWVRQXOSYMXCM64OVQCULM)
- **First on-chain tip (via CLI):** [`30f1778f…`](https://stellar.expert/explorer/testnet/tx/30f1778f8160c95975266054457def14c87ee1cdf95f41e5eacbbd15f99e39db) — 10 XLM, emitted event `("tip", <tipper>) = (100000000, "first tip via CLI", 1)`

## Run it

```bash
# Contract: test & build
cargo test
stellar contract build

# Deploy your own instance (constructor args: owner + accepted token)
stellar keys generate deployer --network testnet --fund
stellar contract deploy \
  --wasm target/wasm32v1-none/release/tipjar.wasm \
  --source deployer --network testnet \
  -- --owner $(stellar keys address deployer) \
     --token $(stellar contract id asset --asset native --network testnet)

# Frontend
cd web
npm install
npm run dev
```

## Stack

- **Contract:** Rust, `soroban-sdk` 27 (events, instance storage, token client, `contracterror`, testutils)
- **Frontend:** Vite + vanilla JS, `@stellar/stellar-sdk` (Soroban RPC + Horizon), `@creit.tech/stellar-wallets-kit`
- **Network:** Stellar testnet (RPC `soroban-testnet.stellar.org`)

## Author

Aditya Wisnu Wardana — [@AdityaWisnuu](https://github.com/AdityaWisnuu) · White Belt: [stellar-white-belt](https://github.com/AdityaWisnuu/stellar-white-belt)
