# Protocol liquidity (opt-in)

The ETH entering the private route is charged once. For non-ETH inputs this is after the inbound conversion and deposit gas reserve. The liquidity portion is floor(input wei / 200). The existing gas and relay allowance is separate. Old tickets keep their original deployment. The relay never budgets liquidity revenue for payouts.

Each new entry forwards the liquidity portion to a dedicated vault. The fee wallet pays gas separately. Each batch swaps approximately half into wOCT and mints a new full-range Uniswap v4 NFT to that wallet. Dust stays in the vault for future batches. LP ownership is transferable, not burned or locked. Pool trading fees, price movement and impermanent loss apply. Vault funds have no general withdrawal path. Review the contracts independently before committing funds.

## Mainnet runbook

1. Run npm run contracts:liquidity with the locked compiler and check that both JSON artifacts are unchanged. Run npm run simulate:liquidity with an Ethereum RPC supporting state overrides. It simulates a mint and entry without a key.
2. Pause veil-topup.timer and wait for pending fee wallet transactions to settle. In the isolated fee signer environment only, set FEE_ADDRESS to the existing public collector and run node deploy/deploy-vault.mjs for a dry run. Verify the predicted vault and budget. Only for approved deployment, set EXPECTED_VAULT and MAX_DEPLOY_ETH and repeat with --broadcast. Save the receipt. Never redeploy after an uncertain response without checking the nonce and existing code.
3. Set LIQUIDITY_VAULT in both relay and fee signer environments. Only the fee signer needs FEE_KEY. Set LP_BATCH_ETH (default 0.01 ETH, maximum 0.1) and enable ENABLED=yes and LP_LIVE=yes for the fee signer. Restart its timer. It prioritizes operating top-ups, checks the vault code and owner, compares quotes 30 blocks apart, simulates and caps gas before signing. Monitor receipts and vault balances. High costs or price impact can defer batches. Lower the batch size if needed.
4. Deploy the new UI and service together. Drain older inbound cross-chain routes before switching ENABLE_LIQUIDITY_FEE=yes on the relay. Verify a quote before accepting deposits. Disable that flag to stop new collection. Leave the signer running to process remaining funds. A final residual balance may require a smaller batch size.
