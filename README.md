# Shade Swap

Shade Swap routes a swap through a private transfer on Octra. The browser creates two temporary Octra wallets, builds proofs locally and tracks the route through payout. NEAR Intents handles conversions on either side when the selected asset is different from native ETH on Ethereum.

**Experimental mainnet software.** The contracts have not been independently audited. Funds can be lost. Local development starts with live execution disabled.

## How a swap works

1. **Deposit.** The sender pays in ETH or converts another asset to ETH through NEAR Intents.
2. **Bridge in.** The entry contract buys wOCT on Ethereum and burns it through the bridge for Octra wallet A.
3. **Private transfer.** The browser prepares proofs for the transfer from wallet A to wallet B. Keep the tab open while the swap runs.
4. **Bridge out.** Wallet B bridges back to Ethereum. The payout contract sells wOCT for ETH.
5. **Delivery.** ETH goes to the recipient or through NEAR Intents for conversion to the requested asset.

### Privacy and recovery

The private transfer hides part of the route. Public transactions, similar amounts and timing can still suggest a connection, especially when traffic is low. The relay processes order data and keeps operational records in SQLite. External providers see the requests they handle.

Swap history and recovery data depend on the original browser profile. Clearing site data can remove access to unfinished swaps. A page refresh normally preserves these records.

### Costs

The [live app](https://shadeswapp.xyz/#docs/liquidity) charges 0.5% of the ETH entering the private route, separately from the gas and relay budget. The entire fee goes to the [Ethereum vault](https://etherscan.io/address/0x070F5481F0d52a55f46b76457670B74B6083f6cA). The fee collector triggers batches of 0.01 ETH by default and owns the resulting full-range wOCT/ETH positions. See [liquidity accounting and deployment](docs/liquidity.md).

## Run locally

Install Node.js 24.9 or later in the 24.x line. Run these commands from the repository root. On Windows, use `npm.cmd` if PowerShell blocks the npm script.

```sh
npm ci
npm test
npm run dev
```

Open [localhost on port 4173](http://127.0.0.1:4173). The development command builds the frontend once and starts the local service. Rebuild after frontend changes. Live quotes depend on external RPC services. No production keys are needed for the test suite.

The licensed Basel Grotesk fonts are excluded. Local builds use fallback fonts. The optional `VITE_OCT_RELAY` setting supplies a public address for the operator top-up page. Never put secrets in frontend build variables.

## Project guide

| Area | Start here |
| --- | --- |
| Swap form and dashboard | [app.js](app.js), [style.css](style.css) |
| Route execution and local state | [workflow.js](workflow.js), [vault.js](vault.js), [journal.js](journal.js) |
| Cross-chain conversions | [intents.js](intents.js), [deposit.js](deposit.js), [market.js](market.js) |
| Ethereum contracts and quotes | [contracts](contracts/), [route.js](route.js), [engine.js](engine.js) |
| Octra and browser proofs | [octra.js](octra.js), [wasm](wasm/) |
| Relay and operations | [service.mjs](service.mjs), [deploy](deploy/) |
| Analytics | [activity.mjs](activity.mjs), [analytics.js](analytics.js) |
| Verification | [Unit tests](tests/unit/), [browser checks](tests/browser/) |

Some internal names still use Veil. Existing signatures, storage keys and contract artifacts depend on those identifiers.

## Verification

- `npm test` runs the unit and relay tests.
- `npm run build` creates the frontend in `dist/`.
- `npm run check-ui` exercises a simulated swap against the running local build. Set `CHROME` to a Chromium executable if auto-detection fails.
- `npm run simulate:liquidity` uses Ethereum RPC state overrides without broadcasting transactions.

## Operator notes

Keep the relay and fee signer in separate accounts. Deploy from a clean checkout with configuration outside the working tree. Preserve the SQLite database and versioned contract artifacts across upgrades. Outstanding payouts depend on their original bytecode. Review the [deployment scripts](deploy/) before running them on a server.
