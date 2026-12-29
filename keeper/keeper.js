// GuppyDCA keeper for 42 Chain.
// Polls the DCA contract and calls execute(planId) for every due plan.
// The contract itself picks the best route and enforces timing/budget,
// so this bot controls nothing about the trade — it only pays gas.
// Anyone else can execute too; this keeper is a convenience, not a
// trust point. Keys/address come ONLY from env vars — see .env.example.
// Usage: node keeper.js [--dry-run] [--once]
import { ethers } from "ethers";

const DRY = process.argv.includes("--dry-run");
const ONCE = process.argv.includes("--once");
const RPC_URLS = [...new Set((process.env.RPC_URLS ||
  "https://evm-rpc.infinitedrive.xyz,https://evm-rpc-infinitepanda.xyz,https://evm-rpc-infinite.mschihuahua.org")
  .split(",").map((s) => s.trim()).filter(Boolean))];
const CONTRACT = process.env.DCA_ADDRESS || "";
const PK = process.env.KEEPER_PRIVATE_KEY || "";
const POLL_MS = Number(process.env.POLL_MS || 20000);
// Gas guard: below this keeper-wallet balance (default 0.005 [42]) the
// keeper keeps scanning/logging but stops sending execute transactions.
const GAS_MIN_RESERVE = BigInt(process.env.GAS_MIN_RESERVE || "5000000000000000");
// Dust floor: plans paying in USDT with amountPerBuy below this (default
// 0.01 USDT) are skipped by THIS keeper (gas would eat the trade).
// The plan stays active and anyone can still execute it manually.
// Disclosed on the site.
const DUST_MIN_USDT_RAW = BigInt(process.env.DUST_MIN_USDT_RAW || "10000000000000000");
const USDT = (process.env.USDT_ADDRESS || "0xc2684966e5c95b2bc636fb4a1f3da9ad23d94753").toLowerCase();
const MAX_EXEC_PER_POLL = Number(process.env.MAX_EXEC_PER_POLL || 20);

if (!CONTRACT) { console.error("[keeper] DCA_ADDRESS env is required"); process.exit(1); }
if (!PK && !DRY) { console.error("[keeper] KEEPER_PRIVATE_KEY env is required (or use --dry-run)"); process.exit(1); }

const ABI = [
  "function nextPlanId() view returns (uint256)",
  "function getPlan(uint256 id) view returns (tuple(address owner,address payToken,address buyToken,uint256 amountPerBuy,uint256 intervalSec,uint256 nextExec,uint256 remaining,uint256 spent,uint256 totalBought,uint256 execCount,uint256 slippageBps,bool active,bool cancelled,uint256 minOutPerBuy,bool paused))",
  "function execute(uint256 id)",
  "function quoteBest(address payToken,address buyToken,uint256 amountIn) view returns (uint256,address[])",
  "event Executed(uint256 indexed id, uint256 amountIn, uint256 amountOut, address[] path, uint256 execCount, uint256 remaining)",
];

let rpcIdx = 0;
let provider, wallet, dca;
function connect() {
  provider = new ethers.JsonRpcProvider(RPC_URLS[rpcIdx % RPC_URLS.length]);
  wallet = PK ? new ethers.Wallet(PK, provider) : null;
  dca = new ethers.Contract(CONTRACT, ABI, wallet || provider);
}
connect();

const dustLogAt = new Map();
const failLogAt = new Map();
function throttled(map, key, ms) {
  const now = Date.now();
  if (now - (map.get(key) || 0) < ms) return true;
  map.set(key, now);
  return false;
}

async function poll() {
  const nextId = Number(await dca.nextPlanId());
  const nowSec = Math.floor(Date.now() / 1000);
  let executed = 0;
  // scan in chunks of parallel reads
  const ids = [];
  for (let i = 1; i < nextId; i++) ids.push(i);
  for (let c = 0; c < ids.length; c += 25) {
    const chunk = ids.slice(c, c + 25);
    const plans = await Promise.all(chunk.map((id) => dca.getPlan(id).catch(() => null)));
    for (let j = 0; j < chunk.length; j++) {
      const id = chunk[j], p = plans[j];
      if (!p || !p.active || p.cancelled) continue;
      if (p.remaining < p.amountPerBuy) continue;
      if (Number(p.nextExec) > nowSec) continue;
      // Dust floor in USDT value for ANY pay token, so nobody can
      // grief the keeper's gas with worthless micro-plans in other
      // tokens. Manual execute stays permissionless either way.
      let valueUsdt = p.amountPerBuy;
      if (p.payToken.toLowerCase() !== USDT) {
        try { [valueUsdt] = await dca.quoteBest(p.payToken, USDT, p.amountPerBuy); }
        catch { valueUsdt = 0n; }
      }
      if (valueUsdt < DUST_MIN_USDT_RAW) {
        if (!throttled(dustLogAt, id, 10 * 60 * 1000))
          console.log(`[keeper] plan ${id} skipped: buy value below dust floor (~${ethers.formatEther(valueUsdt)} USDT)`);
        continue;
      }
      if (executed >= MAX_EXEC_PER_POLL) return;
      if (DRY) {
        console.log(`[keeper][dry-run] plan ${id} due: ${ethers.formatEther(p.amountPerBuy)} of ${p.payToken} -> ${p.buyToken} for ${p.owner}`);
        executed++;
        continue;
      }
      const bal = await provider.getBalance(wallet.address);
      if (bal < GAS_MIN_RESERVE) {
        if (!throttled(failLogAt, "gas", 10 * 60 * 1000))
          console.warn(`[keeper] gas reserve low: ${ethers.formatEther(bal)} [42] — not executing`);
        return;
      }
      try {
        const tx = await dca.execute(id, { gasLimit: 1500000 });
        const rc = await tx.wait();
        executed++;
        let detail = "";
        for (const log of rc.logs) {
          try {
            const ev = dca.interface.parseLog(log);
            if (ev && ev.name === "Executed")
              detail = ` in=${ethers.formatEther(ev.args.amountIn)} out=${ethers.formatEther(ev.args.amountOut)} path=${ev.args.path.join(">")} count=${ev.args.execCount} remaining=${ethers.formatEther(ev.args.remaining)}`;
          } catch { /* not our event */ }
        }
        console.log(`[keeper] plan ${id} executed tx=${rc.hash} gasUsed=${rc.gasUsed}${detail}`);
      } catch (e) {
        // e.g. NO_ROUTE (liquidity gone) or a race with another executor.
        // The plan stays active; retry next poll, log at most 1/10min.
        if (!throttled(failLogAt, id, 10 * 60 * 1000))
          console.warn(`[keeper] plan ${id} execute failed: ${String(e.shortMessage || e.message || e).slice(0, 160)}`);
      }
    }
  }
}

async function main() {
  console.log(`[keeper] GuppyDCA keeper contract=${CONTRACT} rpc=${RPC_URLS[rpcIdx]} poll=${POLL_MS}ms dry=${DRY} wallet=${wallet ? wallet.address : "(none)"}`);
  for (;;) {
    try {
      await poll();
    } catch (e) {
      console.warn(`[keeper] poll failed (${RPC_URLS[rpcIdx % RPC_URLS.length]}): ${String(e.shortMessage || e.message || e).slice(0, 160)} — rotating RPC`);
      rpcIdx++;
      connect();
    }
    if (ONCE) break;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}
main().catch((e) => { console.error("[keeper] fatal", e); process.exit(1); });
