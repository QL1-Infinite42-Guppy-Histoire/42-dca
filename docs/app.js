"use strict";
/* 42 DCA frontend — hand-rolled ABI/RPC (no external dependencies).
   Contract: GuppyDCA (see contracts/GuppyDCA.sol). The contract picks the
   best route itself; this page only quotes for display and sends the
   user's own transactions. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NATIVE = window.NATIVE_SENTINEL.toLowerCase();
const ROUTER = window.ROUTER_ADDRESS;
const FACTORY = window.FACTORY_ADDRESS;
const BASES = window.DCA_BASES.map((a) => a.toLowerCase());
const SEL = {
  createPlan: "0x85278dde", execute: "0xfe0d94c1", cancel: "0x40e58ee5",
  pause: "0x136439dd", resume: "0x414000b5", topUp: "0xde643a71",
  getPlan: "0x26cd5274", getUserPlans: "0xb703981b", nextPlanId: "0x5f8d26b2",
  quoteBest: "0x7c6ce286", approve: "0x095ea7b3", allowance: "0xdd62ed3e",
  balanceOf: "0x70a08231", symbol: "0x95d89b41", decimals: "0x313ce567",
  getAmountsOut: "0xd06ca61f", getPair: "0xe6a43905",
};
const TOKENS = [
  { symbol: "42", name: "42 (native)", address: NATIVE, decimals: 18, color: "#ff007a" },
  { symbol: "USDT", name: "Bridged USDT", address: "0xc2684966e5c95b2bc636fb4a1f3da9ad23d94753", decimals: 18, color: "#26a17b" },
  { symbol: "QOM", name: "QOM", address: "0x53465cbbba5b14f5dc00794330f0f4afb30eaa1d", decimals: 18, color: "#7c5cff" },
  { symbol: "FISH", name: "FISH", address: "0x2c32120a12b754272d9e85c57f64b50ca2c43513", decimals: 18, color: "#1b9bd8" },
  { symbol: "ZAP", name: "ZAP", address: "0x89195ca5c954b6f99b78f4a2aa5435a75dc5b256", decimals: 18, color: "#f5a623" },
  { symbol: "DONT", name: "Dont Panic", address: "0xfaa842c8871f7f99c183f77871f79ce07dd056cd", decimals: 18, color: "#111827" },
  { symbol: "CAT42", name: "CAT42", address: "0x7386719ebbbeb4d810ff89027bfb8a1cdf696310", decimals: 18, color: "#e86aa8" },
  { symbol: "CAW", name: "CAW", address: "0xce8aee7148daa8943453239c42b7b93f984a49f0", decimals: 18, color: "#4b5563" },
  { symbol: "HAWK", name: "HAWK", address: "0x4e3e79981a64d5678e2e70fd7b4b9550c2b41db2", decimals: 18, color: "#b45309" },
  { symbol: "KET", name: "KET", address: "0xb749d42e6004db590b2f04f32b87485402a061e2", decimals: 18, color: "#0a7d42" },
  { symbol: "FOXXEY", name: "FOXXEY", address: "0x68d5a28d3bf09a32d3b9c35714ab7a6166ae2a00", decimals: 18, color: "#ea580c" },
  { symbol: "MARVIN", name: "MARVIN", address: "0xa307362f8a756722541dde6255aecf64f35ba337", decimals: 18, color: "#334155" },
  { symbol: "O", name: "O", address: "0xf4c14c0322e361f35eb9465c992fb1c21c91c156", decimals: 18, color: "#0f766e" },
  { symbol: "OSAK", name: "OSAK", address: "0x404f3a213ff6c5d654f4e95e6a7ed098b1c3d3b3", decimals: 18, color: "#9333ea" },
  { symbol: "st42", name: "Staked 42", address: "0x78f40e828a92af9e137ff7660e52ac8b0f1d121e", decimals: 18, color: "#2563eb" },
];
const FISH = "0x2c32120a12b754272d9e85c57f64b50ca2c43513";

const STR = {
  ja: {
    connect: "ウォレット接続", tagline: "任意のトークンを、任意の間隔で、自動で積み立てる。",
    tabCreate: "積立を作る", tabPlans: "マイプラン",
    payLabel: "1回あたり支払う", buyLabel: "買う（1回あたり目安）",
    intervalLabel: "間隔", countLabel: "回数", budgetLabel: "総予算（預ける額）",
    advanced: "詳細設定", slippage: "スリッページ許容",
    startNow: "今すぐ開始する（1回目をすぐに購入）",
    floorLabel: "価格の下限（任意）",
    floorDesc: "作成時の見積もりより、この%を超えて割高になったら買わずに待つ。空欄＝下限なし",
    floorUnit: "%まで許容",
    sumFloor: "最低受取量（1回）",
    pFloor: "下限",
    balance: (v, s) => `残高 ${v} ${s}`,
    route: (r) => `ルート ${r}`, noRoute: "ルートが見つかりません",
    actionConnect: "ウォレットを接続", actionStart: "積立を開始する",
    actionApprove: "承認して積立を開始する", actionBusy: "処理中…",
    sumPerDay: "1日あたり", sumTotal: "合計", sumReceive: "受取合計の目安（現在価格）",
    sumEnd: "終了予定", sumFee: "手数料", sumFeeVal: "0（ガスはkeeper負担）",
    times: (n) => `${n}回`,
    warnSame: "支払う通貨と買う通貨が同じです。",
    warnAmount: "1回あたりの金額を入力してください。",
    warnInterval: "間隔は5分以上にしてください（コントラクトの最小値）。",
    warnCount: "回数は1回以上にしてください。",
    warnFishPay: "注意：FISHで支払うと、預ける時に25%が焼却され、返金時にもう一度25%が焼却されます。FISHを「買う」側は問題ありません。",
    warnNoRoute: "この組み合わせは現在ルート（流動性）が見つかりません。プランは作れますが、ルートができるまで購入は実行されません。",
    warnNoContract: "コントラクトが未デプロイのため、まだ積立を作れません。",
    statusApprove: "承認の署名をお願いします…", statusCreate: "積立作成の署名をお願いします…",
    statusWaiting: "トランザクションの確定を待っています…",
    statusDone: "積立を開始しました。マイプランで確認できます。",
    statusErr: (m) => `エラー：${m}`,
    plansConnect: "ウォレットを接続すると、あなたのプランが表示されます。",
    plansEmpty: "まだプランがありません。「積立を作る」から始められます。",
    plansNoContract: "コントラクトが未デプロイです。",
    refresh: "再読み込み",
    stActive: "実行中", stPaused: "一時停止中", stDone: "完了", stCancelled: "キャンセル済み",
    pEvery: (amt, sym, iv) => `${amt} ${sym} を ${iv}`,
    pNext: "次回購入", pRemaining: "残り予算", pBought: "累計購入", pCount: "購入回数",
    pDueNow: "まもなく（keeperが実行）",
    btnPause: "一時停止", btnResume: "再開", btnCancel: "キャンセルして返金",
    btnTopUp: "予算を追加", btnExecute: "今すぐ実行", btnTopUpGo: "追加する",
    confirmCancel: "キャンセルして残り予算を返金しますか？",
    faqTitle: "仕組みと注意点",
    footer: "コミュニティによる開発 — 公式サービスではありません。",
    contract: (a) => `コントラクト ${a}`,
    tokenTitle: "トークンを選ぶ", customLabel: "任意のトークンアドレスを入力", customAdd: "追加",
    customBad: "アドレスの形式が正しくありません。", customFail: "トークン情報を読めませんでした。",
    deployText: "コントラクトがまだデプロイされていません。1回の署名でデプロイすると、このサイトで積立が使えるようになります（ガス代のみ・少額）。",
    deployBtn: "コントラクトをデプロイする",
    deployDone: (a) => `デプロイ完了：${a}（このアドレスを共有してください）`,
    everyMin: (n) => `${n}分ごと`, everyHour: (n) => `${n}時間ごと`, everyDay: (n) => `${n}日ごと`, everySec: (n) => `${n}秒ごと`,
    faq: [
      ["どういう仕組み？", "総予算をコントラクトに預けると、設定した間隔ごとに1回分が自動で交換され、買ったトークンはその都度あなたのウォレットに届きます。例えば「0.2 USDTを1時間ごとに42へ、50回」なら、10 USDTを預けるだけです。"],
      ["誰が実行するの？ガス代は？", "keeper（自動実行ボット）が期限の来たプランを実行し、ガス代もkeeperが払います。実行は誰でも可能で、ルート選択と最低受取額はコントラクト自身が決めるため、keeperが悪い価格で買うことはできません。keeperが止まっても、マイプランの「今すぐ実行」から自分で実行できます。"],
      ["預けたお金は安全？", "コントラクトに管理者はおらず、デプロイした人でも他人の予算を引き出すことはできません。資金が出るのは「定期購入であなたに届く」か「あなたがキャンセルして返金される」場合だけです。いつでもキャンセルでき、残りは全額戻ります。ただしスマートコントラクト全般のリスク（バグ等）はゼロではありません。少額から試してください。"],
      ["手数料は？", "このサイト／コントラクトの手数料は0です。交換そのものにはDEXのプール手数料（価格に含まれる）がかかります。1回あたり0.01 USDT未満のプランは、ガス代の都合でkeeperの自動実行対象外です（自分での実行は可能）。"],
      ["任意のトークンって本当に任意？", "一覧にないトークンもアドレス入力で選べます。ただしDon't Panic DEXに流動性（ペア）がある組み合わせでないと購入できません。ルートは「直接」または「42 / USDT / FISH / QOM / ZAP / DONT のうち1つ、または2つを中継（例：USDT→42→FISH→ZAP）」の中で最良のものが自動で選ばれます。"],
      ["FISHの注意点", "FISHを「買う」のは問題ありません（全額届きます）。FISHで「支払う」と、預ける時に25%が焼却され、返金時にもう一度25%が焼却されます。これはFISHトークン自体の仕様です。"],
      ["価格が下がったら？", "DCAは価格に関係なく定期購入する手法で、利益を保証しません。買ったトークンの価格変動リスクはそのまま負います。"],
    ],
  },
  en: {
    connect: "Connect wallet", tagline: "Buy any token, at any interval, automatically.",
    tabCreate: "Create DCA", tabPlans: "My plans",
    payLabel: "You pay per buy", buyLabel: "You buy (est. per buy)",
    intervalLabel: "Interval", countLabel: "Number of buys", budgetLabel: "Total budget (deposit)",
    advanced: "Advanced", slippage: "Slippage tolerance",
    startNow: "Start now (first buy immediately)",
    floorLabel: "Price floor (optional)",
    floorDesc: "Skip buys while the price is more than this % worse than the quote at creation. Blank = no floor",
    floorUnit: "% worse max",
    sumFloor: "Min received / buy",
    pFloor: "Floor",
    balance: (v, s) => `Balance ${v} ${s}`,
    route: (r) => `Route ${r}`, noRoute: "No route found",
    actionConnect: "Connect wallet", actionStart: "Start DCA",
    actionApprove: "Approve & start DCA", actionBusy: "Working…",
    sumPerDay: "Per day", sumTotal: "Total", sumReceive: "Est. total received (at current price)",
    sumEnd: "Ends around", sumFee: "Fee", sumFeeVal: "0 (keeper pays gas)",
    times: (n) => `${n} buys`,
    warnSame: "Pay token and buy token are the same.",
    warnAmount: "Enter an amount per buy.",
    warnInterval: "Interval must be at least 5 minutes (contract minimum).",
    warnCount: "Number of buys must be at least 1.",
    warnFishPay: "Warning: paying WITH FISH burns 25% on deposit and another 25% on refund. Buying FISH is fine.",
    warnNoRoute: "No route (liquidity) found for this pair right now. You can still create the plan; buys will run once a route exists.",
    warnNoContract: "The contract is not deployed yet, so plans cannot be created.",
    statusApprove: "Please sign the approval…", statusCreate: "Please sign the plan creation…",
    statusWaiting: "Waiting for confirmation…",
    statusDone: "DCA started. See My plans.",
    statusErr: (m) => `Error: ${m}`,
    plansConnect: "Connect your wallet to see your plans.",
    plansEmpty: "No plans yet. Create one from the Create tab.",
    plansNoContract: "Contract not deployed yet.",
    refresh: "Refresh",
    stActive: "Active", stPaused: "Paused", stDone: "Completed", stCancelled: "Cancelled",
    pEvery: (amt, sym, iv) => `${amt} ${sym} ${iv}`,
    pNext: "Next buy", pRemaining: "Budget left", pBought: "Total bought", pCount: "Buys done",
    pDueNow: "due now (keeper will run it)",
    btnPause: "Pause", btnResume: "Resume", btnCancel: "Cancel & refund",
    btnTopUp: "Add budget", btnExecute: "Execute now", btnTopUpGo: "Add",
    confirmCancel: "Cancel and refund the remaining budget?",
    faqTitle: "How it works & risks",
    footer: "Developed by the community — not an official service.",
    contract: (a) => `Contract ${a}`,
    tokenTitle: "Select a token", customLabel: "Paste any token address", customAdd: "Add",
    customBad: "That is not a valid address.", customFail: "Could not read that token.",
    deployText: "The contract is not deployed yet. One signature deploys it and enables DCA on this site (gas only, small).",
    deployBtn: "Deploy the contract",
    deployDone: (a) => `Deployed: ${a} (please share this address)`,
    everyMin: (n) => `every ${n} min`, everyHour: (n) => `every ${n} h`, everyDay: (n) => `every ${n} d`, everySec: (n) => `every ${n} s`,
    faq: [
      ["How does it work?", "Deposit a total budget into the contract; every interval, one slice is swapped automatically and the bought tokens land in your wallet each time. Example: deposit 10 USDT for '0.2 USDT into 42, every hour, 50 times'."],
      ["Who executes? Who pays gas?", "A keeper bot executes due plans and pays the gas. Execution is permissionless, and the contract itself picks the best route and enforces a minimum output, so the keeper cannot fill at a bad price. If the keeper stops, you can press 'Execute now' yourself."],
      ["Is my deposit safe?", "The contract has no admin: not even the deployer can withdraw anyone's budget. Funds only leave as scheduled buys paid to you, or a refund when you cancel. Cancel anytime for a full refund of the remainder. Smart-contract risk is never zero — start small."],
      ["Fees?", "This site/contract charges 0. The swap itself pays the DEX pool fee (inside the price). Plans under 0.01 USDT per buy are skipped by the keeper for gas reasons (manual execution still works)."],
      ["Really any token?", "Yes — paste any token address. It needs liquidity (a pair) on Don't Panic DEX. Routes considered: direct, or via one or two of 42 / USDT / FISH / QOM / ZAP / DONT (e.g. USDT→42→FISH→ZAP), best quote wins."],
      ["FISH warning", "Buying FISH is fine (arrives in full). Paying WITH FISH burns 25% on deposit and another 25% on refund — that is the FISH token's own behaviour."],
      ["What if the price falls?", "DCA buys on schedule regardless of price and does not guarantee profit. You carry the price risk of what you buy."],
    ],
  },
};

let lang = localStorage.getItem("dca-lang") || "ja";
const t = (k, ...a) => { const v = STR[lang][k]; return typeof v === "function" ? v(...a) : v; };

const state = {
  account: null,
  pay: TOKENS[1],           // USDT
  buy: TOKENS[0],           // 42
  slippageBps: 200,
  quoteOut: null,           // BigInt raw
  quotePath: null,
  payBalance: null,         // BigInt raw
  modalSide: "pay",
  busy: false,
};
function dcaAddress() {
  return (window.DCA_ADDRESS || localStorage.getItem("dca-address") || "").toLowerCase();
}

/* ---------- units ---------- */
function parseUnits(str, decimals) {
  if (typeof str !== "string") return null;
  str = str.trim().replace(/,/g, "");
  if (!/^\d*(\.\d*)?$/.test(str) || str === "" || str === ".") return null;
  const [i, f = ""] = str.split(".");
  const frac = (f + "0".repeat(decimals)).slice(0, decimals);
  try { return BigInt(i || "0") * 10n ** BigInt(decimals) + BigInt(frac || "0"); } catch { return null; }
}
function formatUnits(raw, decimals, maxFrac = 6) {
  if (raw === null || raw === undefined) return "—";
  const neg = raw < 0n; if (neg) raw = -raw;
  const base = 10n ** BigInt(decimals);
  const i = raw / base; let f = (raw % base).toString().padStart(decimals, "0");
  f = f.slice(0, maxFrac).replace(/0+$/, "");
  const intStr = i.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + intStr + (f ? "." + f : "");
}
function fmtNum(x, maxFrac = 6) {
  if (!isFinite(x)) return "—";
  return x.toLocaleString("en-US", { maximumFractionDigits: maxFrac });
}

/* ---------- ABI helpers ---------- */
const encAddr = (a) => a.toLowerCase().replace("0x", "").padStart(64, "0");
const encUint = (v) => BigInt(v).toString(16).padStart(64, "0");
const encBool = (b) => encUint(b ? 1 : 0);
function words(hex) {
  const h = hex.replace(/^0x/, "");
  const out = [];
  for (let i = 0; i + 64 <= h.length; i += 64) out.push(h.slice(i, i + 64));
  return out;
}
const wordUint = (w) => BigInt("0x" + w);
const wordAddr = (w) => "0x" + w.slice(24).toLowerCase();

/* ---------- RPC reads ---------- */
let rpcId = 0;
async function rpcBatch(calls) {
  // calls: [[to, data], ...] -> [resultHex|null, ...]
  const payload = calls.map(([to, data]) => ({
    jsonrpc: "2.0", id: ++rpcId, method: "eth_call", params: [{ to, data }, "latest"],
  }));
  let lastErr;
  for (const url of window.RPC_URLS) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error("RPC HTTP " + res.status);
      const out = await res.json();
      const byId = new Map(out.map((r) => [r.id, r]));
      return payload.map((p) => {
        const r = byId.get(p.id);
        return r && r.result ? r.result : null;
      });
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("RPC unreachable");
}
async function rpcMethod(method, params) {
  let lastErr;
  for (const url of window.RPC_URLS) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) });
      const j = await res.json();
      if (j.error) throw new Error(j.error.message || "RPC error");
      return j.result;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("RPC unreachable");
}

/* ---------- quote (display only; contract re-quotes at execution) ---------- */
function candidatePaths(pay, buy) {
  const paths = [[pay, buy]];
  const mids = BASES.filter((b) => b !== pay && b !== buy);
  for (const a of mids) paths.push([pay, a, buy]);
  for (const a of mids) for (const b of mids) if (b !== a) paths.push([pay, a, b, buy]);
  return paths;
}
function encodeAmountsOut(amount, path) {
  return SEL.getAmountsOut + encUint(amount) + encUint(64) + encUint(path.length) + path.map(encAddr).join("");
}
async function fetchQuote() {
  const amount = parseUnits($("amountInput").value, state.pay.decimals);
  state.quoteOut = null; state.quotePath = null;
  if (!amount || amount === 0n || state.pay.address === state.buy.address) { renderQuote(); return; }
  try {
    const dca = dcaAddress();
    if (dca) {
      const [res] = await rpcBatch([[dca, SEL.quoteBest + encAddr(state.pay.address) + encAddr(state.buy.address) + encUint(amount)]]);
      if (res) {
        const w = words(res);
        const out = wordUint(w[0]);
        const off = Number(wordUint(w[1])) / 32;
        const len = Number(wordUint(w[off]));
        const path = [];
        for (let i = 0; i < len; i++) path.push(wordAddr(w[off + 1 + i]));
        if (out > 0n) { state.quoteOut = out; state.quotePath = path; }
      }
    } else {
      const paths = candidatePaths(state.pay.address, state.buy.address);
      const results = await rpcBatch(paths.map((p) => [ROUTER, encodeAmountsOut(amount, p)]));
      let best = 0n, bestPath = null;
      results.forEach((res, i) => {
        if (!res) return;
        const w = words(res);
        const len = Number(wordUint(w[1]));
        if (len < 2) return;
        const out = wordUint(w[1 + len]);
        if (out > best) { best = out; bestPath = paths[i]; }
      });
      if (best > 0n) { state.quoteOut = best; state.quotePath = bestPath; }
    }
  } catch { /* quote is display-only */ }
  renderQuote();
  renderSummary();
}
function symOf(addr) {
  const tk = TOKENS.find((x) => x.address === addr.toLowerCase());
  return tk ? tk.symbol : addr.slice(0, 6) + "…";
}
function renderQuote() {
  if (state.quoteOut !== null) {
    $("quoteOutput").value = formatUnits(state.quoteOut, state.buy.decimals, 6);
    $("routeLabel").textContent = state.quotePath ? t("route", state.quotePath.map(symOf).join(" → ")) : "";
  } else {
    $("quoteOutput").value = "—";
    const amount = parseUnits($("amountInput").value, state.pay.decimals);
    $("routeLabel").textContent = amount && state.pay.address !== state.buy.address ? t("noRoute") : "";
  }
}

/* ---------- form state ---------- */
function intervalSec() {
  const n = parseFloat($("intervalNum").value);
  const unit = Number($("intervalUnit").value);
  if (!isFinite(n) || n <= 0) return 0;
  return Math.round(n * unit);
}
function intervalLabel(sec) {
  if (sec % 86400 === 0) return t("everyDay", sec / 86400);
  if (sec % 3600 === 0) return t("everyHour", sec / 3600);
  if (sec % 60 === 0) return t("everyMin", sec / 60);
  return t("everySec", sec);
}
function formValues() {
  const amount = parseUnits($("amountInput").value, state.pay.decimals);
  const budget = parseUnits($("budgetInput").value, state.pay.decimals);
  const count = parseInt($("countInput").value, 10);
  return { amount, budget, count: isFinite(count) ? count : 0, interval: intervalSec() };
}
function validate() {
  const { amount, budget, count, interval } = formValues();
  if (state.pay.address === state.buy.address) return t("warnSame");
  if (!amount || amount === 0n) return t("warnAmount");
  if (interval < 300) return t("warnInterval");
  if (!count || count < 1 || !budget || budget < amount) return t("warnCount");
  return null;
}
function floorMinOut() {
  const raw = ($("floorPct")?.value || "").trim();
  if (!raw || !state.quoteOut) return 0n;
  const pct = Number(raw);
  if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return 0n;
  return state.quoteOut * BigInt(Math.round((100 - pct) * 100)) / 10000n;
}
function renderSummary() {
  const { amount, budget, count, interval } = formValues();
  const rows = [];
  if (amount && interval > 0) {
    const perDay = Number(amount) / 10 ** state.pay.decimals * 86400 / interval;
    rows.push([t("sumPerDay"), `${fmtNum(perDay)} ${state.pay.symbol}`]);
  }
  const floorOut = floorMinOut();
  if (floorOut > 0n) rows.push([t("sumFloor"), `≥ ${formatUnits(floorOut, state.buy.decimals, 4)} ${state.buy.symbol}`]);
  if (budget && count) rows.push([t("sumTotal"), `${formatUnits(budget, state.pay.decimals)} ${state.pay.symbol}（${t("times", count)}）`]);
  if (state.quoteOut !== null && count) {
    rows.push([t("sumReceive"), `≈ ${formatUnits(state.quoteOut * BigInt(count), state.buy.decimals, 4)} ${state.buy.symbol}`]);
  }
  if (count && interval > 0) {
    const end = new Date(Date.now() + interval * (count - 1) * 1000 + ($("startNow").checked ? 0 : interval * 1000));
    rows.push([t("sumEnd"), end.toLocaleString(lang === "ja" ? "ja-JP" : "en-US", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })]);
  }
  rows.push([t("sumFee"), t("sumFeeVal")]);
  $("summary").innerHTML = rows.map(([k, v]) => `<div class="row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join("");
  // warnings
  const warn = validate();
  const extra = [];
  if (state.pay.address === FISH) extra.push(t("warnFishPay"));
  if (!warn && state.quoteOut === null && amount) extra.push(t("warnNoRoute"));
  if (!dcaAddress()) extra.push(t("warnNoContract"));
  const all = [warn, ...extra].filter(Boolean);
  $("formWarn").hidden = all.length === 0;
  $("formWarn").textContent = all.join(" ");
  renderActionBtn();
}
function renderActionBtn() {
  const btn = $("actionBtn");
  if (state.busy) { btn.textContent = t("actionBusy"); btn.disabled = true; return; }
  if (!state.account) { btn.textContent = t("actionConnect"); btn.disabled = false; return; }
  btn.textContent = state.pay.address === NATIVE ? t("actionStart") : t("actionApprove");
  btn.disabled = !!validate() || !dcaAddress();
}

/* ---------- token pills / modal ---------- */
function pillHTML(tk) {
  return `<span class="token-icon" style="background:${tk.color || "#6b7280"}">${esc(tk.symbol.slice(0, 4))}</span><span>${esc(tk.symbol)}</span><span aria-hidden="true">▾</span>`;
}
function renderPills() {
  $("payTokenBtn").innerHTML = pillHTML(state.pay);
  $("buyTokenBtn").innerHTML = pillHTML(state.buy);
  $("budgetSymbol").textContent = state.pay.symbol;
}
function openTokenModal(side) {
  state.modalSide = side;
  $("tokenModalTitle").textContent = t("tokenTitle");
  $("customTokenMsg").textContent = "";
  $("customTokenInput").value = "";
  $("tokenList").innerHTML = TOKENS.map((tk) => `
    <button type="button" class="token-row" data-addr="${tk.address}">
      <span class="token-icon" style="background:${tk.color}">${esc(tk.symbol.slice(0, 4))}</span>
      <span><span class="sym">${esc(tk.symbol)}</span><br><span class="nm">${esc(tk.name)}</span></span>
      <span class="addr">${tk.address === NATIVE ? "native" : tk.address.slice(0, 6) + "…" + tk.address.slice(-4)}</span>
    </button>`).join("");
  $("tokenList").querySelectorAll(".token-row").forEach((el) => {
    el.addEventListener("click", () => {
      const tk = TOKENS.find((x) => x.address === el.dataset.addr);
      if (tk) selectToken(tk);
    });
  });
  $("tokenModal").hidden = false;
}
function selectToken(tk) {
  if (state.modalSide === "pay") state.pay = tk; else state.buy = tk;
  $("tokenModal").hidden = true;
  renderPills(); syncBudgetFromCount(); fetchQuote(); fetchBalance(); renderSummary();
}
async function addCustomToken() {
  const addr = $("customTokenInput").value.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(addr)) { $("customTokenMsg").textContent = t("customBad"); return; }
  try {
    const [symRes, decRes] = await rpcBatch([[addr, SEL.symbol], [addr, SEL.decimals]]);
    if (!symRes || !decRes) throw new Error("no token");
    const w = words(symRes);
    let symbol = "?";
    if (w.length >= 3) {
      const len = Number(wordUint(w[1]));
      const hex = symRes.replace(/^0x/, "").slice(128, 128 + len * 2);
      symbol = decodeURIComponent(hex.replace(/([0-9a-f]{2})/gi, "%$1")) || "?";
    } else if (w.length === 1) {
      symbol = decodeURIComponent(w[0].replace(/00/g, "").replace(/([0-9a-f]{2})/gi, "%$1")) || "?";
    }
    const decimals = Number(wordUint(words(decRes)[0]));
    if (decimals > 36) throw new Error("bad decimals");
    const tk = { symbol: symbol.slice(0, 12), name: symbol, address: addr, decimals, color: "#6b7280" };
    if (!TOKENS.find((x) => x.address === addr)) TOKENS.push(tk);
    selectToken(tk);
  } catch { $("customTokenMsg").textContent = t("customFail"); }
}

/* ---------- wallet ---------- */
async function connectWallet() {
  if (!window.ethereum) { setStatus(t("statusErr", "MetaMask等のウォレットが見つかりません")); return null; }
  const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
  state.account = accounts[0].toLowerCase();
  await ensureChain();
  renderConnect(); fetchBalance();
  return state.account;
}
async function ensureChain() {
  const hexId = "0x" + window.CHAIN_ID.toString(16);
  const cur = await window.ethereum.request({ method: "eth_chainId" });
  if (cur.toLowerCase() === hexId) return;
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch (e) {
    if (e && e.code === 4902) {
      await window.ethereum.request({ method: "wallet_addEthereumChain", params: [{
        chainId: hexId, chainName: "42 Chain",
        nativeCurrency: { name: "42", symbol: "42", decimals: 18 },
        rpcUrls: window.RPC_URLS, blockExplorerUrls: [window.EXPLORER],
      }] });
    } else throw e;
  }
}
function renderConnect() {
  $("connectBtn").textContent = state.account
    ? state.account.slice(0, 6) + "…" + state.account.slice(-4)
    : t("connect");
  renderActionBtn();
}
async function fetchBalance() {
  state.payBalance = null;
  $("payBalance").textContent = "";
  if (!state.account) return;
  try {
    let raw;
    if (state.pay.address === NATIVE) {
      raw = BigInt(await rpcMethod("eth_getBalance", [state.account, "latest"]));
    } else {
      const [res] = await rpcBatch([[state.pay.address, SEL.balanceOf + encAddr(state.account)]]);
      raw = res ? wordUint(words(res)[0]) : null;
    }
    state.payBalance = raw;
    if (raw !== null) $("payBalance").textContent = t("balance", formatUnits(raw, state.pay.decimals, 4), state.pay.symbol);
  } catch { /* display only */ }
}
async function sendTx(to, data, valueWei = 0n) {
  await ensureChain();
  const tx = { from: state.account, to, data };
  if (valueWei > 0n) tx.value = "0x" + valueWei.toString(16);
  const hash = await window.ethereum.request({ method: "eth_sendTransaction", params: [tx] });
  setStatus(t("statusWaiting"));
  for (let i = 0; i < 120; i++) {
    const rc = await rpcMethod("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (rc) {
      if (rc.status === "0x0") throw new Error("transaction reverted");
      return rc;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error("confirmation timeout");
}
function setStatus(msg) { $("statusLine").textContent = msg || ""; }

/* ---------- create plan ---------- */
async function createPlan() {
  const dca = dcaAddress();
  const { amount, budget, interval } = formValues();
  state.busy = true; renderActionBtn();
  try {
    if (state.pay.address !== NATIVE) {
      const [allowRes] = await rpcBatch([[state.pay.address, SEL.allowance + encAddr(state.account) + encAddr(dca)]]);
      const allowance = allowRes ? wordUint(words(allowRes)[0]) : 0n;
      if (allowance < budget) {
        setStatus(t("statusApprove"));
        await sendTx(state.pay.address, SEL.approve + encAddr(dca) + encUint(budget));
      }
    }
    setStatus(t("statusCreate"));
    const data = SEL.createPlan
      + encAddr(state.pay.address) + encAddr(state.buy.address)
      + encUint(amount) + encUint(interval) + encUint(budget)
      + encUint(state.slippageBps) + encBool($("startNow").checked) + encUint(floorMinOut());
    await sendTx(dca, data, state.pay.address === NATIVE ? budget : 0n);
    setStatus(t("statusDone"));
    fetchBalance();
    showPane("plans");
  } catch (e) {
    setStatus(t("statusErr", String(e.message || e).slice(0, 140)));
  } finally {
    state.busy = false; renderActionBtn();
  }
}

/* ---------- deploy (first run only) ---------- */
async function deployContract() {
  if (!state.account) { await connectWallet(); if (!state.account) return; }
  $("deployBtn").disabled = true;
  try {
    // constructor(address router, address factory, address[] bases)
    const args = encAddr(ROUTER) + encAddr(FACTORY) + encUint(96)
      + encUint(BASES.length) + BASES.map(encAddr).join("");
    await ensureChain();
    const hash = await window.ethereum.request({ method: "eth_sendTransaction",
      params: [{ from: state.account, data: window.DCA_BYTECODE + args }] });
    setStatus(t("statusWaiting"));
    let rc = null;
    for (let i = 0; i < 120 && !rc; i++) {
      rc = await rpcMethod("eth_getTransactionReceipt", [hash]).catch(() => null);
      if (!rc) await new Promise((r) => setTimeout(r, 2500));
    }
    if (!rc || rc.status === "0x0" || !rc.contractAddress) throw new Error("deploy failed");
    localStorage.setItem("dca-address", rc.contractAddress.toLowerCase());
    $("deployResult").textContent = t("deployDone", rc.contractAddress);
    setStatus("");
    renderDeploy(); renderSummary(); fetchQuote();
  } catch (e) {
    $("deployResult").textContent = t("statusErr", String(e.message || e).slice(0, 140));
  } finally {
    $("deployBtn").disabled = false;
  }
}
function renderDeploy() {
  const dca = dcaAddress();
  $("deployBanner").hidden = !!dca && !new URLSearchParams(location.search).has("deploy");
  $("contractLine").innerHTML = dca
    ? `${t("contract", "")}<a href="${window.EXPLORER}/address/${dca}" target="_blank" rel="noopener">${dca.slice(0, 10)}…${dca.slice(-6)}</a>`
    : "";
}

/* ---------- my plans ---------- */
function decodePlan(hex) {
  const w = words(hex);
  return {
    owner: wordAddr(w[0]), payToken: wordAddr(w[1]), buyToken: wordAddr(w[2]),
    amountPerBuy: wordUint(w[3]), intervalSec: Number(wordUint(w[4])),
    nextExec: Number(wordUint(w[5])), remaining: wordUint(w[6]),
    spent: wordUint(w[7]), totalBought: wordUint(w[8]),
    execCount: Number(wordUint(w[9])), slippageBps: Number(wordUint(w[10])),
    active: wordUint(w[11]) !== 0n, cancelled: wordUint(w[12]) !== 0n,
    minOutPerBuy: w[13] ? wordUint(w[13]) : 0n, paused: w[14] ? wordUint(w[14]) !== 0n : false,
  };
}
function tokenOf(addr) {
  return TOKENS.find((x) => x.address === addr.toLowerCase())
    || { symbol: addr.slice(0, 6) + "…", name: addr, address: addr.toLowerCase(), decimals: 18, color: "#6b7280" };
}
async function loadPlans() {
  const list = $("plansList");
  const dca = dcaAddress();
  if (!dca) { list.innerHTML = ""; $("plansEmpty").textContent = t("plansNoContract"); return; }
  if (!state.account) { list.innerHTML = ""; $("plansEmpty").textContent = t("plansConnect"); return; }
  $("plansEmpty").textContent = "…";
  try {
    const [idsRes] = await rpcBatch([[dca, SEL.getUserPlans + encAddr(state.account)]]);
    const w = words(idsRes);
    const len = Number(wordUint(w[1]));
    const ids = [];
    for (let i = 0; i < len; i++) ids.push(Number(wordUint(w[2 + i])));
    if (!ids.length) { list.innerHTML = ""; $("plansEmpty").textContent = t("plansEmpty"); return; }
    const results = await rpcBatch(ids.map((id) => [dca, SEL.getPlan + encUint(id)]));
    const now = Math.floor(Date.now() / 1000);
    list.innerHTML = ids.map((id, i) => {
      const p = decodePlan(results[i]);
      const pay = tokenOf(p.payToken), buy = tokenOf(p.buyToken);
      const total = p.spent + p.remaining;
      const pct = total > 0n ? Number(p.spent * 10000n / total) / 100 : 0;
      const status = p.cancelled ? ["stCancelled", "status-done"]
        : p.active ? ["stActive", "status-active"]
        : p.paused ? ["stPaused", "status-paused"] : ["stDone", "status-done"];
      const next = p.active
        ? (p.nextExec <= now ? t("pDueNow")
          : new Date(p.nextExec * 1000).toLocaleString(lang === "ja" ? "ja-JP" : "en-US", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))
        : "—";
      const due = p.active && p.nextExec <= now && p.remaining >= p.amountPerBuy;
      return `<div class="plan-card" data-id="${id}">
        <div class="plan-head">
          <span class="plan-title">#${id} ${esc(pay.symbol)} → ${esc(buy.symbol)}</span>
          <span class="status-badge ${status[1]}">${t(status[0])}</span>
        </div>
        <div class="plan-rows">
          <div>${esc(t("pEvery", formatUnits(p.amountPerBuy, pay.decimals), pay.symbol, intervalLabel(p.intervalSec)))}</div>
          <div><span class="k">${t("pNext")}:</span> ${next}</div>
          <div><span class="k">${t("pRemaining")}:</span> ${formatUnits(p.remaining, pay.decimals)} ${esc(pay.symbol)}
               · <span class="k">${t("pBought")}:</span> ${formatUnits(p.totalBought, buy.decimals, 4)} ${esc(buy.symbol)}
               · <span class="k">${t("pCount")}:</span> ${p.execCount}${p.minOutPerBuy > 0n ? ` · <span class="k">${t("pFloor")}:</span> ≥ ${formatUnits(p.minOutPerBuy, buy.decimals, 4)} ${esc(buy.symbol)}` : ""}</div>
        </div>
        <div class="progress"><div style="width:${pct}%"></div></div>
        <div class="plan-actions">
          ${p.active ? `<button type="button" data-act="pause">${t("btnPause")}</button>` : ""}
          ${!p.active && !p.cancelled && p.remaining >= p.amountPerBuy ? `<button type="button" data-act="resume">${t("btnResume")}</button>` : ""}
          ${due ? `<button type="button" data-act="execute">${t("btnExecute")}</button>` : ""}
          ${!p.cancelled ? `<button type="button" data-act="topup">${t("btnTopUp")}</button>` : ""}
          ${!p.cancelled ? `<button type="button" class="danger" data-act="cancel">${t("btnCancel")}</button>` : ""}
        </div>
        <div class="topup-row">
          <input type="text" inputmode="decimal" class="box-input topup-amount" placeholder="${esc(pay.symbol)}" aria-label="${t("btnTopUp")}">
          <button type="button" class="primary-btn small-btn" data-act="topup-go">${t("btnTopUpGo")}</button>
        </div>
      </div>`;
    }).join("");
    $("plansEmpty").textContent = "";
    list.querySelectorAll(".plan-card").forEach((card) => {
      const id = Number(card.dataset.id);
      card.querySelectorAll("[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => planAction(id, btn.dataset.act, card));
      });
    });
  } catch (e) {
    $("plansEmpty").textContent = t("statusErr", String(e.message || e).slice(0, 120));
  }
}
async function planAction(id, act, card) {
  const dca = dcaAddress();
  try {
    if (act === "topup") { card.querySelector(".topup-row").classList.toggle("open"); return; }
    if (act === "cancel" && !confirm(t("confirmCancel"))) return;
    if (act === "topup-go") {
      const [planRes] = await rpcBatch([[dca, SEL.getPlan + encUint(id)]]);
      const p = decodePlan(planRes);
      const pay = tokenOf(p.payToken);
      const amount = parseUnits(card.querySelector(".topup-amount").value, pay.decimals);
      if (!amount || amount === 0n) return;
      if (p.payToken !== NATIVE) {
        const [allowRes] = await rpcBatch([[p.payToken, SEL.allowance + encAddr(state.account) + encAddr(dca)]]);
        const allowance = allowRes ? wordUint(words(allowRes)[0]) : 0n;
        if (allowance < amount) {
          setStatus(t("statusApprove"));
          await sendTx(p.payToken, SEL.approve + encAddr(dca) + encUint(amount));
        }
      }
      await sendTx(dca, SEL.topUp + encUint(id) + encUint(amount), p.payToken === NATIVE ? amount : 0n);
    } else {
      const sel = { pause: SEL.pause, resume: SEL.resume, cancel: SEL.cancel, execute: SEL.execute }[act];
      await sendTx(dca, sel + encUint(id));
    }
    setStatus("");
    loadPlans(); fetchBalance();
  } catch (e) {
    setStatus(t("statusErr", String(e.message || e).slice(0, 140)));
  }
}

/* ---------- sync helpers ---------- */
function syncBudgetFromCount() {
  const amount = parseUnits($("amountInput").value, state.pay.decimals);
  const count = parseInt($("countInput").value, 10);
  if (amount && isFinite(count) && count > 0) {
    $("budgetInput").value = formatUnits(amount * BigInt(count), state.pay.decimals, 10).replace(/,/g, "");
  }
}
function syncCountFromBudget() {
  const amount = parseUnits($("amountInput").value, state.pay.decimals);
  const budget = parseUnits($("budgetInput").value, state.pay.decimals);
  if (amount && amount > 0n && budget) {
    $("countInput").value = String(Number(budget / amount));
  }
}
let quoteTimer = null;
function quoteSoon() { clearTimeout(quoteTimer); quoteTimer = setTimeout(fetchQuote, 350); }

/* ---------- panes / i18n ---------- */
function showPane(which) {
  $("tabCreate").classList.toggle("active", which === "create");
  $("tabPlans").classList.toggle("active", which === "plans");
  $("createPane").hidden = which !== "create";
  $("plansPane").hidden = which !== "plans";
  if (which === "plans") loadPlans();
}
function renderLang() {
  document.documentElement.lang = lang;
  $("langBtn").textContent = lang === "ja" ? "EN" : "日本語";
  $("tagline").textContent = t("tagline");
  $("tabCreate").textContent = t("tabCreate");
  $("tabPlans").textContent = t("tabPlans");
  $("payLabel").textContent = t("payLabel");
  $("buyLabel").textContent = t("buyLabel");
  $("intervalLabel").textContent = t("intervalLabel");
  $("countLabel").textContent = t("countLabel");
  $("budgetLabel").textContent = t("budgetLabel");
  $("advancedLabel").textContent = t("advanced");
  $("slippageLabel").textContent = t("slippage");
  $("startNowLabel").textContent = t("startNow");
  $("floorLabel").textContent = t("floorLabel");
  $("floorDesc").textContent = t("floorDesc");
  $("floorUnit").textContent = t("floorUnit");
  $("faqTitle").textContent = t("faqTitle");
  $("footerLine").textContent = t("footer");
  $("refreshPlansBtn").textContent = t("refresh");
  $("deployText").textContent = t("deployText");
  $("deployBtn").textContent = t("deployBtn");
  $("customTokenLabel").textContent = t("customLabel");
  $("customTokenBtn").textContent = t("customAdd");
  $("faqBody").innerHTML = STR[lang].faq.map(([q, a]) =>
    `<details><summary>${q}</summary><p>${a}</p></details>`).join("");
  const unitSel = $("intervalUnit");
  unitSel.options[0].textContent = lang === "ja" ? "分ごと" : "minutes";
  unitSel.options[1].textContent = lang === "ja" ? "時間ごと" : "hours";
  unitSel.options[2].textContent = lang === "ja" ? "日ごと" : "days";
  document.querySelectorAll("#intervalChips .chip").forEach((chip) => {
    const sec = Number(chip.dataset.sec);
    chip.textContent = intervalLabel(sec);
  });
  renderConnect(); renderQuote(); renderSummary(); renderDeploy();
  if (!$("plansPane").hidden) loadPlans();
}

/* ---------- wiring ---------- */
$("connectBtn").addEventListener("click", () => connectWallet().catch((e) => setStatus(t("statusErr", String(e.message || e).slice(0, 120)))));
$("langBtn").addEventListener("click", () => {
  lang = lang === "ja" ? "en" : "ja";
  localStorage.setItem("dca-lang", lang);
  renderLang();
});
$("tabCreate").addEventListener("click", () => showPane("create"));
$("tabPlans").addEventListener("click", () => showPane("plans"));
$("refreshPlansBtn").addEventListener("click", loadPlans);
$("payTokenBtn").addEventListener("click", () => openTokenModal("pay"));
$("buyTokenBtn").addEventListener("click", () => openTokenModal("buy"));
$("tokenModalClose").addEventListener("click", () => { $("tokenModal").hidden = true; });
$("tokenModal").addEventListener("click", (e) => { if (e.target === $("tokenModal")) $("tokenModal").hidden = true; });
$("customTokenBtn").addEventListener("click", addCustomToken);
$("flipBtn").addEventListener("click", () => {
  [state.pay, state.buy] = [state.buy, state.pay];
  renderPills(); syncBudgetFromCount(); fetchQuote(); fetchBalance(); renderSummary();
});
$("amountInput").addEventListener("input", () => { syncBudgetFromCount(); quoteSoon(); renderSummary(); });
$("countInput").addEventListener("input", () => { syncBudgetFromCount(); renderSummary(); });
$("budgetInput").addEventListener("input", () => { syncCountFromBudget(); renderSummary(); });
$("intervalNum").addEventListener("input", () => { markIntervalChips(); renderSummary(); });
$("intervalUnit").addEventListener("change", () => { markIntervalChips(); renderSummary(); });
$("startNow").addEventListener("change", renderSummary);
$("floorPct").addEventListener("input", renderSummary);
document.querySelectorAll("#intervalChips .chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const sec = Number(chip.dataset.sec);
    if (sec % 86400 === 0) { $("intervalNum").value = sec / 86400; $("intervalUnit").value = "86400"; }
    else if (sec % 3600 === 0) { $("intervalNum").value = sec / 3600; $("intervalUnit").value = "3600"; }
    else { $("intervalNum").value = sec / 60; $("intervalUnit").value = "60"; }
    markIntervalChips(); renderSummary();
  });
});
function markIntervalChips() {
  const sec = intervalSec();
  document.querySelectorAll("#intervalChips .chip").forEach((chip) => {
    chip.classList.toggle("active", Number(chip.dataset.sec) === sec);
  });
}
document.querySelectorAll("#slippageChips .chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    state.slippageBps = Number(chip.dataset.bps);
    document.querySelectorAll("#slippageChips .chip").forEach((c) => c.classList.toggle("active", c === chip));
  });
});
$("actionBtn").addEventListener("click", async () => {
  if (!state.account) { await connectWallet().catch((e) => setStatus(t("statusErr", String(e.message || e).slice(0, 120)))); return; }
  createPlan();
});
$("deployBtn").addEventListener("click", deployContract);
if (window.ethereum) {
  window.ethereum.on?.("accountsChanged", (accs) => {
    state.account = accs && accs[0] ? accs[0].toLowerCase() : null;
    renderConnect(); fetchBalance();
    if (!$("plansPane").hidden) loadPlans();
  });
}
setInterval(() => { if (!$("plansPane").hidden && state.account) loadPlans(); }, 30000);

/* ---------- init ---------- */
renderPills();
markIntervalChips();
renderLang();
fetchQuote();
if (window.ethereum) {
  window.ethereum.request({ method: "eth_accounts" }).then((accs) => {
    if (accs && accs[0]) { state.account = accs[0].toLowerCase(); renderConnect(); fetchBalance(); }
  }).catch(() => {});
}
