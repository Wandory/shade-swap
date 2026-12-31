import { mountActivity } from './statistics.js'

const chapters = [
  [
    'start',
    'Start here',
    `
<p class="introText">Shade Swap routes a payment through two temporary Octra wallets. Your browser runs the private transfer. Ethereum contracts handle the trades on either side.</p>
<div class="docAlert"><b>Experimental software</b>Start with a small amount you can afford to lose. Keep this browser open until delivery. A quote is an estimate, and recovery can require extra gas.</div>
<h3>Before you sign</h3>
<ol><li>Connect your wallet. Select the sending network and asset under Swap from. Check the token contract when two assets share a symbol. An unavailable balance can mean a network read failed.</li>
<li>Choose the asset and network under To. Paste an address that can receive that asset on that exact network. The same address format can be valid on several networks.</li>
<li>Enter an amount and leave enough native currency for your own transaction fees. Check the route icons, expected output, price impact and fees. A small input can be mostly consumed by fixed costs.</li>
<li>Review the wallet prompts. The key message and the payment are separate. A network switch or token approval may add a prompt. Stop if the asset, chain or value differs from what you selected.</li>
<li>After sending, open History to find the swap again. Keep your site data until delivery. Check the destination balance and the last route step before deleting anything.</li></ol>
<p>Already paid and lost the window? Go straight to <a href="#docs/recovery">Resume and recover</a>. Never make a second deposit to restart a pending route.</p>`,
  ],
  [
    'route',
    'Route overview',
    `
<p>There are three possible parts. Every normal route uses the Ethereum–Octra round trip. The first and last exchanges depend on your asset choices.</p>
<div class="docFigure"><b>Example route</b><div class="stops"><span>USDG<small>Robinhood</small></span><i>→</i><span>ETH<small>Ethereum</small></span><i>→</i><span class="focusStop">A → B<small>Octra</small></span><i>→</i><span>ETH<small>Ethereum</small></span><i>→</i><span>USDC<small>Arbitrum</small></span></div><small>NEAR Intents handles the outer exchanges. Only the middle transfer uses Octra’s private balance.</small></div>
<h3>Which steps can disappear?</h3>
<p>Starting with native ETH on Ethereum skips the first exchange. Receiving native ETH on Ethereum skips the last one. ETH on a different network still needs delivery to that network. If both sides need conversion, each has its own 1Click order, status and deposit window.</p>
<p>The dashboard expands the route into confirmed steps. A transaction hash means the app can look up an attempt. A check mark means that step’s confirmation condition passed. In a multi-network swap, the Ethereum payout may only fund the final exchange.</p>`,
  ],
  [
    'quote',
    'Quotes and limits',
    `
<p>The app requests service terms and reads the Ethereum pool near the latest block. It simulates a purchase of wrapped OCT and a sale of the amount left after wallet A’s fee reserve. Both use the same block so the preview compares one market snapshot.</p>
<h3>Three independent limits</h3>
<ul><li><b>Time.</b> The relay issues a four-minute quote. The direct deposit flow checks for at least ten seconds remaining before submission. A separate 1Click order has its own deadline. A stale quote before payment can be refreshed.</li>
<li><b>Liquidity.</b> A larger trade can receive a worse average price. The preview compares the round trip with a much smaller trade. Even if the market stays still, the two pool trades cost money.</li>
<li><b>Bridge capacity.</b> The Ethereum bridge has separate burn and mint limits per transaction and per UTC day. The app checks both directions and checks again before the return lock. Other users can consume capacity in the meantime.</li></ul>
<p>If the bridge is paused or the relay cannot cover the route, a new payment may be blocked. Changing the thread count has no effect on liquidity or network limits.</p>`,
  ],
  [
    'keys',
    'Signatures and keys',
    `
<p>The free wallet message includes the site host and a unique swap ID. Some prompts still say “Veil”, the internal name used by the signing format. Check the domain and ID. This signature is sensitive even though signing the message spends no funds.</p>
<div class="docFigure"><b>One signature on this device</b><div class="trunk">HKDF · SHA-256 · swap ID</div><div class="branches"><span>Wallet A<small>Send</small></span><span>Wallet B<small>Receive</small></span><span>Deposit key<small>Route funding</small></span></div></div>
<p>The browser uses the swap ID as salt and a distinct label for each 256-bit result. The Octra engine creates both identities from the derived seeds. For a market exit, a separate Ethereum key is derived from route material, the swap ID, the destination asset and the recipient. This gives the route a place to receive returned ETH without asking you to type a second address.</p>
<p>The app checks both Octra addresses when restoring keys. Reproduction requires the same signature bytes. A different account, message, signing method or wallet that produces a different signature can prevent restoration. Never paste the signature, seed or recovery material into a support chat.</p>`,
  ],
  [
    'entry',
    'Deposit and purchase',
    `
<h3>Optional entry through NEAR Intents</h3><p>1Click quotes the source asset into native ETH. An order defines the deposit instructions, output address, expiry and refund terms. The source wallet sends the payment. The app monitors detection and conversion, then uses the route’s temporary wallet to continue with the ETH that arrived. Sending to an old deposit address can leave funds outside the active order.</p>
<h3>Direct Ethereum entry</h3><p>The app checks the connected account, service terms, local storage, bridge limits and expected deployment proxy. It simulates the transaction. Your payment creates the Entry contract, so a wallet may show contract creation instead of a transfer to an existing address.</p>
<p>Entry sets aside the gas and relay budget and the <a href="#docs/liquidity">0.5% liquidity fee</a>. It trades the remaining ETH for wOCT, sends the budget to the fee collector and the liquidity fee to the vault, then burns wOCT through the bridge for wallet A. The purchase has a minimum and a deadline. An Ethereum revert rolls back this transaction’s state changes but can still cost gas. It does not roll back an earlier cross-chain exchange.</p>
<p>The browser checks the transaction sender, value and creation data, waits for another block and matches the Order and BurnInitiated events against the route. The confirmed burn supplies the actual amount for the next steps.</p>`,
  ],
  [
    'octra',
    'The private transfer',
    `
<div class="docFigure"><b>How the balance changes</b><div class="stops"><span>A<small>Public OCT</small></span><i>→</i><span class="focusStop">Encrypt<small>Balance A</small></span><i>→</i><span class="focusStop">Stealth<small>Output</small></span><i>→</i><span class="focusStop">Claim<small>Balance B</small></span><i>→</i><span>B<small>Public OCT</small></span></div></div>
<h3>01 · Release and funding</h3><p>The app waits until A has at least the amount burned and checks that this new account has not already sent a transaction. It keeps a fee reserve on A. The service funds B separately for its Octra operations, rounding funding up in increments of 0.05 OCT. This avoids a direct A-to-B fee payment.</p>
<h3>02 · Register B, then A</h3><p>Each account registers its encryption key through a key_switch transaction. The browser checks the current runtime, the network’s proof policy, the account nonce and the fee. A fresh registration expects a missing key and no prior outgoing operations.</p>
<h3>03 · Encrypt on A</h3><p>The amount entering the private transfer equals the confirmed amount minus A’s reserve. A moves that amount from its public balance to an encrypted balance. The boundary amount can be observed. The browser reads the resulting cipher before using it as an input.</p>
<h3>04 · Send a stealth output</h3><p>A creates a one-time output using B’s public key. The transaction targets the stealth operation. It carries an ephemeral public key, a tag, an encrypted amount, a claim commitment and proofs. It does not use a normal public transfer addressed to B.</p>
<h3>05 · Detect and claim</h3><p>The browser scans for the output for B. Detection only means it found a candidate. The engine checks the encrypted amount and claim material, then builds B’s claim using the output ID. Confirmation credits B’s encrypted balance. A delay here may reflect indexing or confirmation time.</p>
<h3>06 · Decrypt on B</h3><p>B converts the private amount back to a public OCT balance for the bridge. The app checks the current encrypted balance and prepares the proof for the remaining balance. The amount becoming public again is a key <a href="#docs/privacy">privacy limitation</a>.</p>`,
  ],
  [
    'kernel',
    'Octra proof engine',
    `
<p>Shade Swap builds the proof engine from the Octra WebCLI code bundled with the project. Its C++ wrapper uses the PVAC, stealth and key migration libraries. Emscripten compiles the browser build to WebAssembly. A Web Worker runs the calculations away from the interface.</p>
<div class="docFigure"><b>One operation</b><div class="stops"><span>Read<small>Node state</small></span><i>→</i><span>Build<small>Local worker</small></span><i>→</i><span>Check<small>Route inputs</small></span><i>→</i><span>Submit<small>Signed data</small></span></div></div>
<h3>What a proof covers</h3><p>A cipher represents an encrypted amount. A commitment binds an amount to a hidden random value. The engine builds proofs that relate the encrypted value to the commitment. Range proofs cover the amounts or remaining balances required by the operation. These checks let the network validate a balance change. They cannot hide timing, network requests or amounts exposed at the public boundaries.</p>
<h3>What can run early</h3><p>The browser can prepare key registration while waiting for the bridge. Once the amount and keys are known, independent proof work can overlap. A signed operation still needs the right account, nonce, fee, keys, cipher and network profile. The app checks applicable inputs before using a prepared result. If the node explicitly rejects an early result, the app can discard it and rebuild.</p>
<h3>What must wait</h3><p>Claiming needs a matching output. A return lock needs spendable funds. The app checks the returned hash against the signed transaction and advances only after confirmation. A lost network response is handled separately from a definite rejection.</p>`,
  ],
  [
    'threads',
    'Threads and timing',
    `
<p>Open Threads below the swap form. The maximum is the number of logical processors reported by the browser, capped at 32. The recommended setting uses roughly three quarters of that maximum, with at least four where available. A thread setting is a request to the browser. It does not reserve physical CPU cores.</p>
<h3>Choosing a setting</h3><p>Start with Recommended. Use a lighter preset if the device gets hot or other apps slow down. Compare the local benchmark on the same device before increasing the limit. The setting is saved in this browser. More threads can help independent proofs, but memory pressure and thermal throttling can erase the benefit.</p>
<p>The parallel engine needs a cross-origin isolated page and shared memory. Some in-wallet browsers only allow the single-thread engine. If parallel startup fails, the worker can fall back to one thread. Separate wallet workers can still handle independent tasks.</p>
<h3>Keeping the route moving</h3><p>Keep the original tab open. When supported, the floating window helps the browser keep work active while you change tabs. It cannot prevent sleep, a phone suspending the browser, or the operating system closing a tab. A faster proof engine does not shorten a bridge epoch. Historical averages include earlier software and pauses.</p>`,
  ],
  [
    'bridge',
    'Return bridge',
    `
<p>Once B has public OCT, the app checks bridge availability and capacity. B signs the lock call with the computed Ethereum payout address. The browser reads the successful Octra contract receipt and records its epoch, the network’s batch of operations.</p>
<div class="docFigure"><b>Two different confirmations</b><div class="stops"><span>Lock<small>Octra receipt</small></span><i>→</i><span>Wait<small>Epoch header</small></span><i>→</i><span>Match<small>Bridge claim</small></span><i>→</i><span>Mint<small>Ethereum</small></span></div></div>
<p>The bridge must make the epoch header and claim data available. The relay checks the epoch, leaf, recipient and amount. A young epoch or a lagging bridge node can leave the route waiting long after local proofs finish. Sending another deposit cannot advance the epoch.</p>
<p>When the claim is ready, the relay submits the Ethereum mint. Wrapped OCT arrives at the predetermined payout address. Seeing wOCT at that address before the contract exists is possible by design.</p>`,
  ],
  [
    'payout',
    'Payout contract',
    `
<h3>Who deploys it?</h3><p>The relay normally pays Ethereum gas to deploy the payout contract through a CREATE2 proxy. The browser computes its address from the proxy, a route salt and the creation code, including constructor arguments. Those arguments bind the beneficiary, amount, minimum and applicable settlement permissions. Each saved route keeps its contract version.</p>
<p>For a direct payout, the contract exchanges wOCT for ETH and pays the beneficiary. The browser checks the Paid event from the expected contract and verifies the recipient and amount. A manual wOCT recovery is a different result.</p>
<h3>When the price moves</h3><p>With market settlement enabled, the quote shown at the start is not a guaranteed minimum. If the current return quote is below the original floor, the relay compares quotes near the head and 25 blocks back. A fall greater than 10% between those samples makes it wait. Otherwise it can submit a revised minimum of 98% of the newer quote.</p>
<p>That 2% margin applies to the new quote. It does not cap the loss relative to the amount you saw at the start. Low liquidity, another price move, a failed transaction or a service outage can still delay settlement or require recovery.</p>`,
  ],
  [
    'delivery',
    'Final delivery',
    `
<p>When you request a different asset or network, the payout can fund a 1Click deposit directly. The contract checks the order cutoff, minimum ETH input and whether the deposit address has code. If the checks pass and the transfer succeeds, the Paid event names the order’s deposit address.</p>
<h3>If the order cannot take ETH</h3><p>If the window closed, the amount fell below the order minimum or the direct send failed, ETH goes to the route beneficiary. For automatic market exits this is a temporary retry wallet derived in the browser. It is not necessarily the address you entered for the final token.</p>
<p>The browser can request a new quote for the remaining ETH and sign a payment from that wallet. Gas is deducted first. It saves the signed payment before broadcast so a lost response does not trigger a new payment. After a forwarded payment, a retry requires a confirmed return. The automatic path limits retry-wallet sends to two to preserve the remaining balance.</p>
<h3>Reading the final status</h3><p>Payment detected means the provider saw funds. Processing means delivery is still pending. Incomplete deposit, expired, failed and refunded are not successful delivery. A local timeout asks you to check the order and does not prove that the payment failed. Check the provider order and refund destination before trying anything else. The final asset and network should match your selection, even when the previous row says ETH.</p>`,
  ],
  [
    'fees',
    'Fees and amounts',
    `
<p>The quote and Money panel show two separate charges, <b>Gas &amp; relay</b> and <a href="#docs/liquidity">Liquidity · 0.5%</a>. Dollar values are estimates. Compare actual and expected amounts in the same asset at the same stage.</p>
<div class="docFigure"><b>Gas and relay budget in ETH</b><div class="trunk">Gas price in wei × 2,500,000 ÷ 10¹⁸</div><small>At 1 gwei the gas and relay budget is 0.0025 ETH. The liquidity fee is calculated separately.</small></div>
<p>The service uses a fixed gas budget with room for gas prices to rise while the route runs. It is not a percentage of the deposit or an exact reimbursement of the final gas bill. The collection wallet and Ethereum relay are separate. Operating balances can be topped up in batches. The Octra fee account separately sends funds to B.</p>
<ul><li><b>Source payment.</b> Wallet gas and any approval are separate. An external conversion can have its own fees and refund costs.</li><li><b>Pool trades.</b> The configured pool has a 0.3% fee tier per direction. The executable quote reflects pool pricing. Avoid subtracting the same charge twice.</li><li><b>Octra.</b> A keeps a reserve from the purchased amount. B receives a separate fee top-up. The return amount is the confirmed purchase less A’s reserve.</li><li><b>Delivery.</b> Exchange rates can move independently on both sides. A retry spends additional Ethereum gas.</li></ul>
<p>For example, receiving 98 instead of an expected 100 of the same token gives (98 ÷ 100 − 1) × 100 = −2%. A favorable change can also produce a positive difference.</p>`,
  ],
  [
    'liquidity',
    'Liquidity fee and vault',
    `
<p>Shade Swap charges 0.5% once on the ETH entering the private route. For a swap starting on another network, this is the ETH left after conversion and the deposit gas reserve. After a completed external deposit, open History and choose Check leftover ETH to return any spendable gas balance to the original Ethereum account. This is a public transfer and requires the original wallet signature. The contract rounds down to whole wei. There is no second liquidity fee at payout.</p>
<div class="docFigure"><b>Example deposit</b><div class="trunk">0.1 ETH × 0.5% = 0.0005 ETH to the vault</div><small>The gas and relay budget comes out of the remaining 0.0995 ETH before the wOCT purchase.</small></div>
<h3>How the pool gets funded</h3>
<ol><li>The entry contract sends the entire liquidity fee to the Ethereum vault.</li><li>The fee wallet runs a scheduled check. Once the vault reaches its configured threshold (0.01 ETH by default), the wallet can trigger a batch. High gas costs, limited operating funds or price movement can delay it.</li><li>The vault swaps roughly half the batch for wOCT and pairs it with ETH in a new full-range Uniswap v4 position. The fee wallet pays gas separately. Trading costs and rounding affect the amount added. Leftover ETH and wOCT carry over.</li></ol>
<p>The fee wallet owns each position NFT and can transfer it or withdraw liquidity. Positions are not locked. Swap users do not receive LP shares.</p>
<div class="docFigure"><b>Liquidity vault · Ethereum mainnet</b><a class="vaultAddress" href="https://etherscan.io/address/0x070F5481F0d52a55f46b76457670B74B6083f6cA" target="_blank" rel="noopener noreferrer">0x070F5481F0d52a55f46b76457670B74B6083f6cA</a><small>Open the address on Etherscan to inspect transfers and batches. This is not a swap deposit address.</small></div>
<p>Review the <a href="https://github.com/Wandory/shade-swap/blob/main/contracts/Liquidity.sol" target="_blank" rel="noopener noreferrer">contract source</a> and <a href="https://github.com/Wandory/shade-swap/blob/main/deploy/topup.mjs" target="_blank" rel="noopener noreferrer">batch checks</a> on GitHub.</p>`,
  ],
  [
    'mcp',
    'AI Agents & MCP',
    `<p>Use Shade Swap inside Octra CLI. Ask a compatible agent for a quote, review the fees and approve the deposit yourself in Octra. The integration is experimental.</p>
    <h3>Connect Shade</h3>
    <p>Install Octra CLI and connect your agent first. Read the <a href="https://github.com/Wandory/shade-mcp#quick-start" target="_blank" rel="noopener noreferrer">requirements and permissions</a>. Use the <a href="https://github.com/Wandory/shade-mcp#quick-start" target="_blank" rel="noopener noreferrer">one-command installer</a> in PowerShell on Windows or Terminal on macOS and Linux. Restart Octra and unlock your workspace.</p>
    <p>Shade checks for Codex, Kimi and Antigravity. User-level MCP registrations can also be available outside Octra. Codex has been tested. Other agents are experimental. Your local model slot stays available.</p>
    <p>Claude in Octra 0.6.4 can use optional Handoffs. Unlock Octra before installing and choose a paid reply limit if you want this feature. The instruction pin, requests and replies cost OCT separately. The limit covers reply attempts for up to one hour.</p>
    <h3>Try a quote</h3>
    <p>Ask your connected agent, "Check my ETH balance and quote 0.0035 ETH from Ethereum to Base through Shade Swap. Show fees and estimated payout in USD." A quote moves no funds. Alternatively, send <code>@shade start</code> in Octra to use direct commands.</p>
    <h3>Review a swap</h3>
    <p>Specify the amount, networks and recipient. Open Approvals in Octra and check the proposal ID, wallet, amount, deposit destination, final recipient in the reason and expiry. Reject unexpected or expired proposals. The payout can change during the route.</p>
    <p>Keep the adapter and profile available until delivery. Ask "What is the status of my Shade swap?" before retrying. Do not send a second deposit to resume a route.</p>
    <h3>What agents can access</h3>
    <p>The four tools are <code>shade_wallets</code>, <code>shade_quote</code>, <code>shade_draft</code> and <code>shade_progress</code>. Shade MCP can queue a proposal. It cannot sign or approve it. Other clients may handle permissions differently.</p>
    <p>Shared chat and tool results may expose balances, amounts and both addresses to agents and their providers. Codex may also request local file and shell access. Never share keys, passwords or recovery phrases. Read the <a href="https://github.com/Wandory/shade-mcp/blob/main/docs/octra-cli.md" target="_blank" rel="noopener noreferrer">permissions and recovery guide</a> before using real funds.</p>`,
  ],
  [
    'privacy',
    'Privacy and storage',
    `
<p>The private step removes the ordinary public transfer from A directly to B. It does not make a swap untraceable. An observer can compare amounts and timing at encryption and decryption, especially when few other transfers occur.</p>
<h3>Who can see what?</h3><ul><li><b>Public chains.</b> Deposits, fees, bridge activity, public balance changes, contract deployments and payouts leave records. Reusing an address adds another link.</li><li><b>Relay.</b> A relay request includes both Octra addresses, the Ethereum source and payout target, route terms and entry hash. The service can associate those legs. It keeps operational records including quotes, reservations, pending broadcasts, jobs, signed transaction attempts and settlement timestamps. After the relay records a confirmed settlement, these records are eligible for deletion after 30 days during quote refresh. Unprepared quotes expire from storage after a day. Reservations count toward capacity for 15 minutes before binding and 24 hours after the last verified request once bound. Prepared orders without a verified outcome may remain indefinitely because a payment can arrive without a browser update. This does not cover backups or aggregate statistics.</li><li><b>NEAR Intents.</b> The provider sees the orders it handles, including the relevant deposit, recipient and refund instructions.</li><li><b>Network providers.</b> RPC services can observe requests, network metadata and addresses queried for balances. A wallet or extension can also observe interactions.</li></ul>
<h3>What stays on this device?</h3><p>History uses local browser storage and normally survives a refresh. IndexedDB stores pending signed transactions and an encrypted copy of unfinished route keys. A non-exportable AES-GCM key in the same browser protects the saved copy. This does not protect against a compromised browser or malicious code running with site access.</p>
<p>Clearing site data can remove your ability to resume. Deleting a record does not erase public chain data or the relay’s operational records. Keep screenshots, backups and full route details private.</p>`,
  ],
  [
    'recovery',
    'Resume and recover',
    `
<h3>The tab closed</h3><ol><li>Return to the same site, browser profile and device. Open History. Select the original record and check the last confirmed step.</li><li>Reconnect the starting account if prompted. If the saved keys cannot be opened, the app may ask for the original key message again.</li><li>Clearing site data removes local history. For older JSON backups, go to Settings → How the route works → Legacy backups. Only import a file you saved yourself.</li></ol>
<h3>The wallet sent a payment but the screen stopped</h3><p>Check the transaction in the wallet first. If a hash is missing, verify the existing payment before taking action. The app can rebroadcast the same saved Octra transaction after a delay. A fresh deposit creates a separate payment.</p>
<h3>Automatic payout stopped</h3><p>Read the current step and error. Manual recovery appears only for eligible routes and states. Depending on the stage, you may need to deploy a contract, pay gas yourself or collect wOCT instead of ETH. The beneficiary controls contract recovery. A connected source account does not automatically have those rights. Manual actions can expose additional links between addresses.</p>
<p>For a bug report, share the step name, browser, device and sanitized error. Remove addresses, amounts, order identifiers and hashes from screenshots. Never send a seed phrase, signature or private key.</p>`,
  ],
  [
    'metrics',
    'Reading Analytics',
    `
<p><a href="#analytics">Analytics</a> counts confirmed Ethereum payouts observed by the relay. The volume is ETH paid out, including ETH forwarded into an external order. It does not measure source deposits, manual recovery or final delivery on another chain.</p>
<p>A reporting period closes at a UTC day boundary after at least 15 new payouts. The first period also includes six earlier payouts. This reduces exposure but cannot rule out correlations using public chain data or known payments. A batch can span several days. Its date is the last included UTC day. Volumes are rounded before publication. Time is the average from the Ethereum quote to observed payout confirmation, including waits and interruptions. Early routes predate speed improvements.</p>
<p>Median, P90 and the share under 20 minutes use newly recorded batches only. P90 means 90% of payouts were observed within that time. The ledger compares groups by publication day, not individual trade dates. Funding covers confirmed transfers from the fee collector, published in groups of at least three. Only the combined ETH spend and transfer count are published. Market simulations use shared server requests with fixed sizes. The server sees the connection IP and briefly retains request times for rate limiting.</p><p>Stage times and network shares come from completed records in this browser only. They are never uploaded for analytics. Both network charts weight each route by its ETH payout. The bridge interval includes lock through mint. Local proof tests time one benchmark, separate from transfer confirmation.</p><p>Market charts use independent read-only pool simulations and Ethereum bridge limits. They describe the shared market, including activity outside Shade Swap. They do not reconstruct individual orders or estimate the identity of users.</p>`,
  ],
]

export function mountPages($, near, finishedAt) {
  const docs = $('docsPanel'),
    activity = mountActivity($('analyticsPanel'), near, finishedAt)
  docs.innerHTML =
    '<div class="reading"><div class="eyebrow">Shade Swap / Docs</div><h1>How Shade Swap works</h1>' +
    chapters
      .map(
        ([id, title, body], i) =>
          '<div class="chapter" id="chapter-' +
          id +
          '"><h2><a href="#docs/' +
          id +
          '">' +
          title +
          '</a></h2>' +
          body +
          (i === chapters.length - 1
            ? '<a href="#docs">Back to top ↑</a>'
            : '') +
          '</div>',
      )
      .join('') +
    '</div><aside class="contents"><label for="docSearch">On this page</label><input id="docSearch" type="search" placeholder="Find a topic"><div class="docLinks">' +
    chapters
      .map(
        ([id, title], i) =>
          '<a href="#docs/' +
          id +
          '"><small>' +
          String(i + 1).padStart(2, '0') +
          '</small>' +
          title +
          '</a>',
      )
      .join('') +
    `</div><small hidden id="noDocs">No matching topics</small></aside>
    <div class="chapterBar" role="navigation" aria-label="Documentation">
      <button id="topics" aria-haspopup="dialog">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 5h1m4 0h9M3 10h1m4 0h9M3 15h1m4 0h9"/></svg>
        <span id="topicName"></span>
      </button>
      <button id="prevTopic" aria-label="Previous topic"></button>
      <button id="nextTopic" aria-label="Next topic"></button>
      <div class="chapterTrack"><div id="chapterProgress"></div></div>
    </div>`
  const links = [...docs.querySelectorAll('.docLinks a')],
    blocks = [...docs.querySelectorAll('.chapter')]
  const search = $('docSearch')
  const contents = docs.querySelector('.contents')
  const sheet = document.createElement('dialog')
  sheet.className = 'topicSheet'
  sheet.setAttribute('aria-label', 'Documentation topics')
  sheet.innerHTML = '<button aria-label="Close topics">×</button>'
  document.body.append(sheet)
  function closeTopics() {
    if (!sheet.open) return
    sheet.close()
    docs.append(contents)
    search.value = ''
    search.oninput()
  }
  sheet.querySelector('button').onclick = closeTopics
  sheet.oncancel = closeTopics
  sheet.onclick = (event) => {
    const link = event.target.closest('a')
    if (link) {
      closeTopics()
      if (link.hash === location.hash) navigate()
    } else if (
      event.target === sheet &&
      event.clientY < sheet.getBoundingClientRect().top
    )
      closeTopics()
  }
  matchMedia('(max-width:850px)').addEventListener('change', closeTopics)
  $('topics').onclick = () => {
    sheet.append(contents)
    sheet.showModal()
    const list = links[active].parentElement
    list.scrollTop = links[active].offsetTop - list.clientHeight / 2
  }
  search.oninput = () => {
    const q = search.value.trim().toLowerCase()
    links.forEach(
      (a, i) => (a.hidden = !blocks[i].textContent.toLowerCase().includes(q)),
    )
    $('noDocs').hidden = links.some((a) => !a.hidden)
  }
  search.onkeydown = (e) => {
    if (e.key === 'Enter') links.find((a) => !a.hidden)?.click()
  }
  let active = -1
  $('prevTopic').onclick = () => links[active - 1]?.click()
  $('nextTopic').onclick = () => links[active + 1]?.click()
  function highlight() {
    if (docs.hidden) return
    const i =
      window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2
        ? blocks.length - 1
        : Math.max(
            0,
            blocks.findLastIndex((b) => b.getBoundingClientRect().top <= 100),
          )
    if (active === i) return
    active = i
    links.forEach((a, j) => {
      if (j === i) a.setAttribute('aria-current', 'location')
      else a.removeAttribute('aria-current')
    })
    $('topicName').textContent = chapters[i][1]
    $('topics').setAttribute(
      'aria-label',
      'All topics, ' +
        (i + 1) +
        ' of ' +
        chapters.length +
        ', ' +
        chapters[i][1],
    )
    $('prevTopic').disabled = i === 0
    $('nextTopic').disabled = i === chapters.length - 1
    $('chapterProgress').style.width = ((i + 1) / chapters.length) * 100 + '%'
    const list = links[i].parentElement
    if (!links[i].hidden)
      list.scrollTop = links[i].offsetTop - list.clientHeight / 2
  }
  window.addEventListener('scroll', highlight, { passive: true })
  function navigate() {
    closeTopics()
    const [tab, id] = location.hash
      .replace(/^#activity$/, '#analytics')
      .split('/')
    const current = ['#docs', '#analytics'].includes(tab) ? tab : '#swap'
    for (const link of document.querySelectorAll('.tabs a[href^="#"]')) {
      const selected = link.hash === current
      $(link.hash.slice(1) + 'Panel').hidden = !selected
      if (selected) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    if (current === '#analytics') activity(id === 'lp')
    else
      $('analyticsPanel').querySelector('button[aria-expanded="true"]')?.click()
    const target = current === '#docs' && $('chapter-' + id)
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
    highlight()
  }
  docs.addEventListener('click', (e) => {
    if (e.target.closest('a')?.hash === location.hash) navigate()
  })
  window.addEventListener('hashchange', navigate)
  navigate()
}
