# 42 DCA

Dollar-cost averaging on **42 Chain** (chainId 421018): buy any token, at
any interval, automatically. Deposit a budget once — e.g. 10 USDT for
"0.2 USDT into [42] every hour, 50 times" — and each slice is swapped on
schedule, with the bought tokens landing in your wallet every time.

Site: https://ql1-infinite42-guppy-histoire.github.io/42-dca/
(Uniswap-style UI, Japanese / English.)

Contract v2 (42 Chain): `0x5d29ae14762f86bb9e3d452465fac1d07e2d1ec3`
(deployed 2026-12-29; price floor `minOutPerBuy` + paused-topUp fix
from the same-day self-audit). v1
`0x9a84a3d73fdf6b1ed617d8f0ab43e07d630ec466` is superseded;
verified router/factory/bases and live `quoteBest` — two-intermediate
routes already win, e.g. 0.2 USDT -> 42 via FISH -> ZAP pays ~0.9%
more than via FISH alone.

## How it works

- `contracts/GuppyDCA.sol` — the whole product. **No admin, no fee.**
  Nobody, including the deployer, can withdraw or redirect anyone's
  budget. Funds only leave as scheduled buys paid to the plan owner, or
  as a refund when the owner cancels (anytime, full remainder).
- `execute(planId)` is **permissionless**. A keeper bot normally calls it
  and pays the gas, but the executor controls nothing: the contract
  itself quotes the direct route and every one- and two-intermediate
  route through the immutable bases (42 / USDT / FISH / QOM / ZAP /
  DONT — e.g. USDT -> 42 -> FISH -> ZAP),
  picks the best, and swaps atomically with
  `amountOutMin = bestQuote × (1 − slippageBps)`.
- Timing is enforced on-chain (min interval 5 minutes; after each buy
  the next is scheduled one interval later, so missed buys never burst).
- Deposits are recorded by measured balance delta, so fee-on-transfer
  pay tokens (FISH burns 25% on plain transfers) record what arrived.
  Buying FISH arrives in full; paying *with* FISH loses 25% on deposit
  and again on refund — disclosed in the UI.
- Native [42] is the sentinel `0xEeee…EEeE` on both sides (the Don't
  Panic router's `WETH()`; factory pairs are keyed by it — verified
  live 2026-12-29: 0.2 USDT → ≈1.046 [42] via FISH).
- Keeper policy (disclosed on the site): plans under 0.01 USDT per buy
  are skipped by the keeper for gas reasons; manual execution still
  works. Gas per execution is roughly 0.003 [42] (≈ $0.0005).

## Layout

- `contracts/` — `GuppyDCA.sol` + test mocks
- `tools/` — `compile.mjs` (solc, evmVersion paris — pre-Shanghai chain,
  no PUSH0), `test.mjs` (36 local-EVM checks), `keeper-test.mjs`
- `keeper/` — the execution bot (env-only secrets) + systemd unit
- `docs/` — the static site (GitHub Pages). Until the canonical contract
  address is pinned in `docs/config.js`, the site offers a one-signature
  Deploy button and remembers the address in localStorage.

## Keeper on a VPS (systemd)

```bash
sudo useradd -r guppykeeper || true
sudo mkdir -p /opt/42-dca && sudo cp -r keeper /opt/42-dca/
cd /opt/42-dca/keeper && sudo npm install --omit=dev
sudo cp .env.example .env   # fill in DCA_ADDRESS + KEEPER_PRIVATE_KEY — never commit
sudo cp guppy-dca-keeper.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now guppy-dca-keeper
journalctl -u guppy-dca-keeper -f
```

## Local development

```bash
cd tools && npm install && node compile.mjs && node test.mjs && node keeper-test.mjs
```

Developed by the community — not an official Don't Panic / Infinite service.
