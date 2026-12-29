// 42 DCA — site config (42 Chain, chainId 421018).
// DCA_ADDRESS: the canonical shared GuppyDCA contract. Empty until the
// first deployment is signed; the site then offers a one-signature
// Deploy button and remembers the address in localStorage. Once the
// canonical address is pinned here, every visitor uses it.
window.DCA_ADDRESS = "0x9a84a3d73fdf6b1ed617d8f0ab43e07d630ec466"; // deployed 2026-12-29, tx 0x9fe7d883839c5602eecaf708193428f6ce7dbd88ae67f4109a80a9dcf8ba01c6
window.CHAIN_ID = 421018;
window.RPC_URLS = [
  "https://evm-rpc.infinitedrive.xyz",
  "https://evm-rpc-infinitepanda.xyz",
  "https://evm-rpc-infinite.mschihuahua.org",
];
window.ROUTER_ADDRESS = "0xBF07dFE35746894bAe373f63f4Bf2379F9BaFEc0";
window.FACTORY_ADDRESS = "0x3157C6AcA800D507af95Ab1466adBA3A6F11eE1a";
window.NATIVE_SENTINEL = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
window.EXPLORER = "https://scan.infinitedrive.xyz";
// Intermediate-route bases baked into the contract at deploy time.
// (USDC excluded: it has no pairs on this DEX — verified 2026-12-29.
//  BABY / FATHER excluded from the token list by policy.)
window.DCA_BASES = [
  "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE", // 42 (native)
  "0xc2684966e5c95b2bc636fb4a1f3da9ad23d94753", // USDT
  "0x2c32120a12b754272d9e85c57f64b50ca2c43513", // FISH
  "0x53465cbbba5b14f5dc00794330f0f4afb30eaa1d", // QOM
  "0x89195ca5c954b6f99b78f4a2aa5435a75dc5b256", // ZAP
  "0xfaa842c8871f7f99c183f77871f79ce07dd056cd", // DONT
];
