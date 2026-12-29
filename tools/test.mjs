// Local EVM tests for GuppyDCA. Run from tools/: node compile.mjs && node test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ganache from "ganache";
import { ethers } from "ethers";
const here = dirname(fileURLToPath(import.meta.url)); const root = join(here, "..");
let passed = 0;
function check(label, cond, extra){ if(!cond) throw new Error("CHECK FAILED: "+label+(extra?" — "+extra:"")); passed++; console.log("  ok:", label+(extra?" — "+extra:"")); }
async function expectRevert(label, promise, match){ try{ await promise; }catch(e){ if(match && !String(e.message||e).includes(match)) console.log("    (revert msg:", String(e.message||e).slice(0,140),")"); passed++; console.log("  ok:", label, "— reverted"); return; } throw new Error("CHECK FAILED (expected revert): "+label); }
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const server = ganache.server({ logging:{quiet:true}, chain:{hardfork:"merge"} });
await server.listen(8557);
const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8557");
const [user, stranger] = await Promise.all([provider.getSigner(0), provider.getSigner(1)]);
const userAddr = await user.getAddress();
const artifact = JSON.parse(readFileSync(join(root,"contracts/build/GuppyDCA.json"),"utf8"));
const mocks = JSON.parse(readFileSync(join(root,"contracts/build/mocks.json"),"utf8"));
async function deployMock(name){ const f = await new ethers.ContractFactory(mocks[name].abi, mocks[name].bytecode, user).deploy(); await f.waitForDeployment(); return f; }
const usdt = await deployMock("MockERC20"), tokB = await deployMock("MockERC20"), base = await deployMock("MockERC20"), noPair = await deployMock("MockERC20"), tokX = await deployMock("MockERC20"), tokY = await deployMock("MockERC20");
const fot = await deployMock("MockFoTERC20"); // FISH-like
const USDT = await usdt.getAddress(), B = await tokB.getAddress(), BASE = await base.getAddress(), NP = await noPair.getAddress(), FOT = await fot.getAddress(), X = await tokX.getAddress(), Y = await tokY.getAddress();
const factory = await deployMock("MockFactory"); const router = await deployMock("MockRouterDCA");
const F = await factory.getAddress(), R = await router.getAddress();
for (const [a,b] of [[USDT,B],[USDT,BASE],[BASE,B],[USDT,NATIVE],[BASE,NATIVE],[USDT,FOT],[FOT,B],[NATIVE,B],[USDT,X],[X,Y],[Y,B]]) await (await factory.setPair(a,b)).wait();
// rates: USDT->B direct x5 ; USDT->BASE x3, BASE->B x2 => via BASE x6 (best)
// USDT->NATIVE x5 ; BASE->NATIVE x2 => via BASE x6 (best)
// USDT->FOT x4 ; FOT->B x2 ; NATIVE->B x2 ; BASE->B x2 (above)
// two-intermediate: USDT->X x3, X->Y x2, Y->B x2 => via X,Y x12 (best overall)
for (const [a,b,n,d] of [[USDT,B,5,1],[USDT,BASE,3,1],[BASE,B,2,1],[USDT,NATIVE,5,1],[BASE,NATIVE,2,1],[USDT,FOT,4,1],[FOT,B,2,1],[NATIVE,B,2,1],[USDT,X,3,1],[X,Y,2,1],[Y,B,2,1]]) await (await router.setRate(a,b,n,d)).wait();
for (const t of [usdt, tokB, base, tokX, tokY]) await (await t.mint(R, 10000000n*10n**18n)).wait();
await (await fot.mint(R, 10000000n*10n**18n)).wait();
await (await fot.setExempt(R, true)).wait(); // router/pair legs do not burn
await (await user.sendTransaction({to:R, value: ethers.parseEther("100")})).wait();
await (await usdt.mint(userAddr, 100000n*10n**18n)).wait();
await (await fot.mint(userAddr, 100000n*10n**18n)).wait();
const dca = await new ethers.ContractFactory(artifact.abi, artifact.bytecode, user).deploy(R, F, [NATIVE, USDT, BASE, X, Y]);
await dca.waitForDeployment(); const DCA = await dca.getAddress();
console.log("GuppyDCA local:", DCA);
const E = ethers.parseEther;
const rawBal = async (a)=>{ const res = await fetch("http://127.0.0.1:8557",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_getBalance",params:[a,"latest"]})}); const j = await res.json(); return BigInt(j.result); };
const advance = async (sec)=>{ await provider.send("evm_increaseTime",[sec]); await provider.send("evm_mine",[]); };

// quoteBest picks two-intermediate route (x12) over via-NATIVE (x10), via-BASE (x6), direct (x5)
{
  const [out, path] = await dca.quoteBest(USDT, B, E("0.2"));
  check("quoteBest picks best route x12 (two intermediates; X>Y and BASE>NATIVE tie)", out === E("2.4") && path.length === 4, `${ethers.formatEther(out)} via ${path.length} hops`);
  const [out2, path2] = await dca.quoteBest(USDT, NP, E("1"));
  check("quoteBest no route = 0/empty", out2 === 0n && path2.length === 0);
}

// 1) create plan: 0.2 USDT hourly, budget 1 USDT (5 buys), start immediately
await (await usdt.approve(DCA, E("1"))).wait();
await (await dca.createPlan(USDT, B, E("0.2"), 3600, E("1"), 200, true, 0n)).wait();
let p = await dca.getPlan(1);
check("plan1 created, budget held", p.remaining === E("1") && p.active === true && p.owner === userAddr);
check("getUserPlans lists plan1", (await dca.getUserPlans(userAddr)).length === 1);

// execute by a stranger (permissionless keeper) — best route pays 2.4 B
{
  const before = await tokB.balanceOf(userAddr);
  await (await dca.connect(stranger).execute(1,{gasLimit:800000})).wait();
  check("execute pays owner 2.4 B via best route", (await tokB.balanceOf(userAddr)) - before === E("2.4"));
  check("router saw 4-hop path (two intermediates)", (await router.lastPathLength()) === 4n);
  p = await dca.getPlan(1);
  check("remaining/spent/count updated", p.remaining === E("0.8") && p.spent === E("0.2") && p.execCount === 1n && p.totalBought === E("2.4"));
}
await expectRevert("second execute too early", dca.execute(1), "TOO_EARLY");

// advance 1h, execute again; then pause blocks execution
await advance(3605);
await (await dca.execute(1,{gasLimit:800000})).wait();
check("second buy after interval", (await dca.getPlan(1)).execCount === 2n);
await expectRevert("stranger cannot pause", dca.connect(stranger).pause(1), "NOT_PLAN_OWNER");
await (await dca.pause(1)).wait();
await advance(7205);
await expectRevert("paused plan cannot execute", dca.execute(1), "NOT_ACTIVE");
await (await dca.resume(1)).wait();
await (await dca.execute(1,{gasLimit:800000})).wait(); // resume makes it due immediately
check("resume -> immediate buy", (await dca.getPlan(1)).execCount === 3n);

// run to completion (2 buys left), leftover 0
await advance(3605); await (await dca.execute(1,{gasLimit:800000})).wait();
await advance(3605); await (await dca.execute(1,{gasLimit:800000})).wait();
p = await dca.getPlan(1);
check("plan completed after 5 buys", p.execCount === 5n && p.remaining === 0n && p.active === false && p.totalBought === E("12"));
await expectRevert("completed plan cannot execute", dca.execute(1), "NOT_ACTIVE");

// topUp reactivates a completed plan
await (await usdt.approve(DCA, E("0.4"))).wait();
await (await dca.topUp(1, E("0.4"))).wait();
p = await dca.getPlan(1);
check("topUp reactivates", p.active === true && p.remaining === E("0.4"));
await (await dca.execute(1,{gasLimit:800000})).wait();
check("buy after topUp", (await dca.getPlan(1)).execCount === 6n);

// cancel refunds remainder; stranger cannot cancel
await expectRevert("stranger cannot cancel", dca.connect(stranger).cancel(1), "NOT_PLAN_OWNER");
{
  const before = await usdt.balanceOf(userAddr);
  await (await dca.cancel(1)).wait();
  check("cancel refunds remaining 0.2 USDT", (await usdt.balanceOf(userAddr)) - before === E("0.2"));
  check("cancelled flag set", (await dca.getPlan(1)).cancelled === true);
}
await expectRevert("double cancel reverts", dca.cancel.staticCall(1), "CANCELLED");

// 2) buy native [42]: USDT -> NATIVE best via BASE x6
await (await usdt.approve(DCA, E("1"))).wait();
await (await dca.createPlan(USDT, NATIVE, E("0.2"), 3600, E("1"), 200, true, 0n)).wait();
{
  const before = await rawBal(userAddr);
  await (await dca.connect(stranger).execute(2,{gasLimit:800000})).wait(); // stranger pays gas, owner receives native
  check("buy native pays owner 1.2 [42]", (await rawBal(userAddr)) - before === E("1.2"));
}

// 3) pay native [42]: NATIVE -> B x2
await (await dca.createPlan(NATIVE, B, E("0.5"), 3600, E("1"), 200, true, 0n, {value: E("1")})).wait();
{
  const before = await tokB.balanceOf(userAddr);
  await (await dca.execute(3,{gasLimit:800000})).wait();
  check("pay native buys 1.0 B", (await tokB.balanceOf(userAddr)) - before === E("1"));
  const balBefore = await rawBal(userAddr);
  const tx = await dca.cancel(3); const rc = await tx.wait();
  const gas = rc.gasUsed * rc.gasPrice;
  check("cancel refunds 0.5 native (net of gas)", (await rawBal(userAddr)) - balBefore + gas === E("0.5"));
}

// 4) FISH-like pay token: deposit arrives at 75%, recorded measured
await (await fot.approve(DCA, E("4"))).wait();
await (await dca.createPlan(FOT, B, E("1"), 3600, E("4"), 200, true, 0n)).wait();
p = await dca.getPlan(4);
check("FoT deposit measured at 75% (3 of 4)", p.remaining === E("3"));
{
  const before = await tokB.balanceOf(userAddr);
  await (await dca.execute(4,{gasLimit:800000})).wait(); // FOT->B x2, contract->router leg exempt in mock (pair leg)
  check("FoT pay buy executes", (await tokB.balanceOf(userAddr)) - before === E("2"));
}

// 5) buy FISH-like token: pair -> owner arrives in full (router exempt)
await (await usdt.approve(DCA, E("1"))).wait();
await (await dca.createPlan(USDT, FOT, E("0.2"), 3600, E("1"), 200, true, 0n)).wait();
{
  const before = await fot.balanceOf(userAddr);
  await (await dca.execute(5,{gasLimit:800000})).wait(); // USDT->FOT x4 direct (via BASE: no BASE->FOT pair)
  check("buy FoT arrives in full 0.8", (await fot.balanceOf(userAddr)) - before === E("0.8"));
}

// 6) validation
await expectRevert("same token rejected", dca.createPlan(USDT, USDT, E("0.2"), 3600, E("1"), 200, true, 0n), "SAME_TOKEN");
await expectRevert("interval too short rejected", dca.createPlan(USDT, B, E("0.2"), 60, E("1"), 200, true, 0n), "BAD_INTERVAL");
await expectRevert("budget < amountPerBuy rejected", dca.createPlan(USDT, B, E("2"), 3600, E("1"), 200, true, 0n), "BUDGET_TOO_SMALL");
await expectRevert("slippage >20% rejected", dca.createPlan(USDT, B, E("0.2"), 3600, E("1"), 2001, true, 0n), "SLIPPAGE_TOO_HIGH");
await (await usdt.approve(DCA, E("1"))).wait();
await (await dca.createPlan(USDT, NP, E("0.2"), 3600, E("1"), 200, true, 0n)).wait();
await expectRevert("no-route execute reverts (funds stay)", dca.execute(6), "NO_ROUTE");
check("no-route plan budget intact", (await dca.getPlan(6)).remaining === E("1"));

// 7) updatePlan
await (await dca.updatePlan(6, E("0.5"), 7200, 100, E("5"))).wait();
p = await dca.getPlan(6);
check("updatePlan applies", p.amountPerBuy === E("0.5") && p.intervalSec === 7200n && p.slippageBps === 100n && p.minOutPerBuy === E("5"));
await expectRevert("stranger cannot update", dca.connect(stranger).updatePlan(6, E("1"), 3600, 100, 0n), "NOT_PLAN_OWNER");

// 8) startImmediately=false waits one interval
await (await usdt.approve(DCA, E("1"))).wait();
await (await dca.createPlan(USDT, B, E("0.2"), 3600, E("1"), 200, false, 0n)).wait();
await expectRevert("delayed start not due yet", dca.execute(7), "TOO_EARLY");
await advance(3605);
await (await dca.execute(7,{gasLimit:800000})).wait();
check("delayed start buys after interval", (await dca.getPlan(7)).execCount === 1n);


// 9) v2: price floor + paused topUp
{
  // floor above best quote (2.4) blocks execute; lowering floor unblocks
  await (await usdt.approve(DCA, E("1"))).wait();
  await (await dca.createPlan(USDT, B, E("0.2"), 3600, E("1"), 200, true, E("3"))).wait();
  const fid = Number(await dca.nextPlanId()) - 1;
  await expectRevert("execute blocked below price floor", dca.execute.staticCall(fid), "PRICE_BELOW_FLOOR");
  await (await dca.updatePlan(fid, E("0.2"), 3600, 200, E("2"))).wait();
  const before = await tokB.balanceOf(userAddr);
  await (await dca.execute(fid, {gasLimit: 800000})).wait();
  check("execute passes above price floor", (await tokB.balanceOf(userAddr)) - before === E("2.4"));
  // paused plan: topUp must NOT reactivate
  await (await dca.pause(fid)).wait();
  await (await usdt.approve(DCA, E("1"))).wait();
  await (await dca.topUp(fid, E("1"))).wait();
  let p = await dca.getPlan(fid);
  check("topUp keeps paused plan paused", p.active === false && p.paused === true);
  await (await dca.resume(fid)).wait();
  p = await dca.getPlan(fid);
  check("resume reactivates", p.active === true && p.paused === false);
}
console.log(`\nALL ${passed} CHECKS PASSED`);
await server.close();
process.exit(0);
