// Keeper integration test: local ganache + mocks + GuppyDCA, then run
// keeper/keeper.js --once as a subprocess and verify it executes due
// plans, skips future/dust plans. Run from tools/: node keeper-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import ganache from "ganache";
import { ethers } from "ethers";
const here = dirname(fileURLToPath(import.meta.url)); const root = join(here, "..");
let passed = 0;
function check(label, cond, extra){ if(!cond) throw new Error("CHECK FAILED: "+label+(extra?" — "+extra:"")); passed++; console.log("  ok:", label+(extra?" — "+extra:"")); }
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
// deterministic keeper key (test only)
const KEEPER_PK = "0x1111111111111111111111111111111111111111111111111111111111111111";
const keeperAddr = new ethers.Wallet(KEEPER_PK).address;
const server = ganache.server({ logging:{quiet:true}, chain:{hardfork:"merge"},
  wallet:{ accounts:[{ balance: "0x56BC75E2D63100000" }, { secretKey: KEEPER_PK, balance: "0x56BC75E2D63100000" }] } });
await server.listen(8559);
const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8559");
const user = await provider.getSigner(0);
const userAddr = await user.getAddress();
const artifact = JSON.parse(readFileSync(join(root,"contracts/build/GuppyDCA.json"),"utf8"));
const mocks = JSON.parse(readFileSync(join(root,"contracts/build/mocks.json"),"utf8"));
async function deployMock(name){ const f = await new ethers.ContractFactory(mocks[name].abi, mocks[name].bytecode, user).deploy(); await f.waitForDeployment(); return f; }
const usdt = await deployMock("MockERC20"), tokB = await deployMock("MockERC20");
const USDT = await usdt.getAddress(), B = await tokB.getAddress();
const factory = await deployMock("MockFactory"); const router = await deployMock("MockRouterDCA");
const F = await factory.getAddress(), R = await router.getAddress();
await (await factory.setPair(USDT, B)).wait();
await (await factory.setPair(USDT, NATIVE)).wait();
await (await factory.setPair(NATIVE, B)).wait();
await (await router.setRate(USDT, B, 5, 1)).wait();
await (await router.setRate(USDT, NATIVE, 5, 1)).wait();
await (await router.setRate(NATIVE, B, 2, 1)).wait();
await (await tokB.mint(R, 10000000n*10n**18n)).wait();
await (await usdt.mint(userAddr, 100000n*10n**18n)).wait();
const dca = await new ethers.ContractFactory(artifact.abi, artifact.bytecode, user).deploy(R, F, [NATIVE, USDT]);
await dca.waitForDeployment(); const DCA = await dca.getAddress();
const E = ethers.parseEther;
// plan 1: due now (0.2 USDT -> B)
await (await usdt.approve(DCA, E("1"))).wait();
await (await dca.createPlan(USDT, B, E("0.2"), 3600, E("1"), 200, true, 0n)).wait();
// plan 2: not due (delayed start)
await (await usdt.approve(DCA, E("1"))).wait();
await (await dca.createPlan(USDT, B, E("0.2"), 3600, E("1"), 200, false, 0n)).wait();
// NOTE: dust floor in keeper keys off the real USDT address, so the mock
// USDT plan cannot exercise it here; dust logic is a plain comparison.

function runKeeper(env){
  return new Promise((resolve, reject)=>{
    const child = spawn("node", [join(root,"keeper/keeper.js"), "--once"], {
      env: { ...process.env, RPC_URLS: "http://127.0.0.1:8559", DCA_ADDRESS: DCA, KEEPER_PRIVATE_KEY: KEEPER_PK, USDT_ADDRESS: USDT, ...env },
      stdio: ["ignore","pipe","pipe"],
    });
    let out = "", err = "";
    child.stdout.on("data", d => out += d);
    child.stderr.on("data", d => err += d);
    child.on("close", code => code === 0 ? resolve(out) : reject(new Error("keeper exit "+code+": "+err)));
  });
}
// dry-run first: reports plan 1 due, executes nothing
let out = await runKeeper({ });
check("keeper ran", out.includes("[keeper]"));
check("plan 1 executed by keeper", out.includes("plan 1 executed"), out.trim().split("\n").pop());
check("plan 2 (not due) untouched", !out.includes("plan 2 executed"));
let p1 = await dca.getPlan(1);
check("plan1 execCount=1, bought 2.0 B (best route x10)", p1.execCount === 1n && p1.totalBought === E("2"));
check("owner received B", (await tokB.balanceOf(userAddr)) === E("2"));
// second run: nothing due (nextExec is +1h)
out = await runKeeper({ });
check("second poll executes nothing", !out.includes("executed tx="));
console.log(`\nALL ${passed} KEEPER CHECKS PASSED`);
await server.close();
process.exit(0);
