# Protocol liquidity

The [live deployment](https://shadeswapp.xyz/#docs/liquidity) collects a 0.5% fee. A fresh checkout has collection and signing disabled by default.

| Ethereum mainnet | Details |
| --- | --- |
| Vault | [0x070F5481F0d52a55f46b76457670B74B6083f6cA](https://etherscan.io/address/0x070F5481F0d52a55f46b76457670B74B6083f6cA) |
| Deployment | [Transaction in block 26743783](https://etherscan.io/tx/0x1fe3f83d7074e65cefb567a7b4a3c43251de011caa7ff5812eb183c4116c3641) |
| Position owner | [Fee collector](https://etherscan.io/address/0xd233Cc0E2d322488c5C1504061E80B1Ac861B3ab) |
| Batch | 0.01 ETH per eligible run by default |
| Pool | [Uniswap v4 wOCT/ETH](../engine.js), 0.3% fee tier |

The [entry contract](../contracts/Liquidity.sol) sends the entire liquidity fee to the vault. For example, 0.1 ETH entering the route contributes 0.0005 ETH. The vault is not a swap deposit address. The [scheduled signer](../deploy/topup.mjs) prioritizes relay funding and checks gas costs, available funds and [price movement](../liquidity.mjs) before calling the vault. Reaching the batch threshold does not guarantee immediate execution.

The ETH entering the private route is charged once. For non-ETH inputs this is after the inbound conversion and deposit gas reserve. The liquidity portion is floor(input wei / 200). The existing gas and relay allowance is separate. Old tickets keep their original deployment. The relay never budgets liquidity revenue for payouts.

Each new entry forwards the liquidity portion to a dedicated vault. The fee wallet pays gas separately. Each batch swaps approximately half into wOCT and mints a new full-range Uniswap v4 NFT to that wallet. Dust stays in the vault for future batches. LP ownership is transferable, not burned or locked. Pool trading fees, price movement and impermanent loss apply. Vault funds have no general withdrawal path. Review the contracts independently before committing funds.

## Mainnet runbook

1. Run npm run contracts:liquidity with the locked compiler and check that both JSON artifacts are unchanged. Run npm run simulate:liquidity with an Ethereum RPC supporting state overrides. It simulates a mint and entry without a key.
2. Pause veil-topup.timer and wait for pending fee wallet transactions to settle. In the isolated fee signer environment only, set FEE_ADDRESS to the existing public collector and run node deploy/deploy-vault.mjs for a dry run. Verify the predicted vault and budget. Only for approved deployment, set EXPECTED_VAULT and MAX_DEPLOY_ETH and repeat with --broadcast. Save the receipt. Never redeploy after an uncertain response without checking the nonce and existing code.
3. Set LIQUIDITY_VAULT in both relay and fee signer environments. Only the fee signer needs FEE_KEY. Setup creates /etc/veil/lp.env with mode 0600, using the existing fee signer batch size, then the relay setting, then 0.01. Keep this root-owned file limited to a single LP_BATCH_ETH=0.01 line (maximum 0.1 ETH). Both services read this public setting after their private environment files, so it takes precedence. Remove conflicting batch settings from those files. Never put keys, access tokens or service flags in the shared file. Without the file both services should use the default. Restart the relay after changing the batch size. Enable ENABLED=yes and LP_LIVE=yes for the fee signer. Restart its timer. It prioritizes operating top-ups, checks the vault code and owner, compares quotes 30 blocks apart, simulates and caps gas before signing. Monitor receipts and vault balances. High costs or price impact can defer batches. Lower the batch size if needed.
4. Deploy the new UI and service together. Drain older inbound cross-chain routes before switching ENABLE_LIQUIDITY_FEE=yes on the relay. Verify a quote before accepting deposits. Disable that flag to stop new collection. Leave the signer running to process remaining funds. A final residual balance may require a smaller batch size.
