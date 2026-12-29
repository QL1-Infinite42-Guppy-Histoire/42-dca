// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}
interface IFactory { function getPair(address tokenA, address tokenB) external view returns (address pair); }
interface IRouter {
    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts);
    function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts);
    function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts);
    function swapExactETHForTokens(uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external payable returns (uint256[] memory amounts);
}

/// @title GuppyDCA — dollar-cost averaging (recurring buys) on 42 Chain.
/// @notice Deposit a budget once, then the contract buys `amountPerBuy`
/// worth of `buyToken` every `intervalSec` until the budget runs out.
/// Example: deposit 10 USDT, amountPerBuy 0.2 USDT, interval 1 hour ->
/// 50 automatic buys of [42] (or any token), one per hour.
/// Design points:
///  - NO admin / owner. Nobody — including the deployer — can withdraw,
///    redirect, or pause anyone else's plan. The only way funds leave is
///    a scheduled buy paying the plan owner, or the owner cancelling /
///    withdrawing the remainder. There is no fee.
///  - execute(planId) is permissionless: a keeper bot normally calls it
///    (and pays the gas), but anyone can, so plans keep running even if
///    the keeper stops. The executor chooses NOTHING about the trade:
///    the contract itself quotes the direct route and every
///    one- and two-intermediate route through the immutable base
///    tokens, picks
///    the best quote, and swaps atomically with
///    amountOutMin = bestQuote * (1 - slippageBps). A keeper therefore
///    cannot fill at a bad route; it can only trigger a due buy.
///    Price protection beyond that is the plan's optional
///    minOutPerBuy floor: execute() reverts while the best quote is
///    below it, so a manipulated or crashed price cannot force a buy
///    worse than the owner accepted at creation. (The same-tx quote
///    alone cannot do this — it is computed after any manipulation.)
///  - Timing is enforced on-chain: a buy cannot run before nextExec,
///    and after each buy nextExec = now + intervalSec, so missed buys
///    never burst back-to-back.
///  - Deposits are recorded by MEASURED balance delta, so
///    fee-on-transfer pay tokens (e.g. FISH, which burns 25% on plain
///    transfers) record what actually arrived. Buying FISH is fine
///    (pair -> owner arrives in full); paying WITH FISH loses 25% on
///    deposit and again on refund — the UI warns about this.
///  - Native [42] is the sentinel address 0xEeee...EEeE on both sides
///    (the Don't Panic router's WETH() is that sentinel, and factory
///    pairs are keyed by it — verified live 2026-12-29).
contract GuppyDCA {
    address public constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;
    uint256 public constant MIN_INTERVAL = 300;          // 5 minutes
    uint256 public constant MAX_INTERVAL = 365 days;
    uint256 public constant MAX_SLIPPAGE_BPS = 2000;     // 20%

    address public immutable router;
    address public immutable factory;
    address[] public bases; // intermediate-route candidates (immutable after deploy)

    struct Plan {
        address owner;
        address payToken;
        address buyToken;
        uint256 amountPerBuy;
        uint256 intervalSec;
        uint256 nextExec;
        uint256 remaining;    // budget still held for this plan
        uint256 spent;        // total payToken spent on buys
        uint256 totalBought;  // sum of swap outputs (pair-out; fee-on-transfer buy tokens may deliver less)
        uint256 execCount;
        uint256 slippageBps;
        bool active;
        bool cancelled;
        uint256 minOutPerBuy; // price floor: min buyToken per execution (0 = none)
        bool paused;          // owner-paused (vs completed: active=false, paused=false)
    }
    mapping(uint256 => Plan) public plans;
    mapping(address => uint256[]) private _userPlans;
    uint256 public nextPlanId = 1;

    bool private _locked;
    modifier nonReentrant() { require(!_locked, "REENTRANCY"); _locked = true; _; _locked = false; }

    event PlanCreated(uint256 indexed id, address indexed owner, address payToken, address buyToken, uint256 amountPerBuy, uint256 intervalSec, uint256 budgetHeld, uint256 slippageBps, uint256 nextExec, uint256 minOutPerBuy);
    event Executed(uint256 indexed id, uint256 amountIn, uint256 amountOut, address[] path, uint256 execCount, uint256 remaining);
    event PlanCancelled(uint256 indexed id, uint256 refunded);
    event PlanPaused(uint256 indexed id);
    event PlanResumed(uint256 indexed id, uint256 nextExec);
    event ToppedUp(uint256 indexed id, uint256 held, uint256 remaining);
    event PlanUpdated(uint256 indexed id, uint256 amountPerBuy, uint256 intervalSec, uint256 slippageBps, uint256 minOutPerBuy);

    constructor(address _router, address _factory, address[] memory _bases) {
        require(_router != address(0) && _factory != address(0), "ZERO_ADDR");
        require(_bases.length >= 1 && _bases.length <= 12, "BAD_BASES");
        router = _router;
        factory = _factory;
        for (uint256 i = 0; i < _bases.length; i++) {
            require(_bases[i] != address(0), "ZERO_BASE");
            bases.push(_bases[i]);
        }
    }
    receive() external payable {}

    function basesLength() external view returns (uint256) { return bases.length; }
    function getPlan(uint256 id) external view returns (Plan memory) { return plans[id]; }
    function getUserPlans(address user) external view returns (uint256[] memory) { return _userPlans[user]; }

    /// @notice Create a plan and deposit its budget in one transaction.
    /// For native-[42] payment send budget as msg.value; for ERC20 pay
    /// tokens approve this contract for `budget` first.
    function createPlan(
        address payToken, address buyToken,
        uint256 amountPerBuy, uint256 intervalSec, uint256 budget,
        uint256 slippageBps, bool startImmediately, uint256 minOutPerBuy
    ) external payable nonReentrant returns (uint256 id) {
        require(payToken != address(0) && buyToken != address(0), "ZERO_TOKEN");
        require(payToken != buyToken, "SAME_TOKEN");
        require(amountPerBuy > 0, "ZERO_AMOUNT");
        require(intervalSec >= MIN_INTERVAL && intervalSec <= MAX_INTERVAL, "BAD_INTERVAL");
        require(budget >= amountPerBuy, "BUDGET_TOO_SMALL");
        require(slippageBps <= MAX_SLIPPAGE_BPS, "SLIPPAGE_TOO_HIGH");
        uint256 held = _deposit(payToken, budget);
        require(held >= amountPerBuy, "NOTHING_HELD"); // fee-on-transfer pay tokens arrive reduced
        id = nextPlanId++;
        uint256 nextExec = startImmediately ? block.timestamp : block.timestamp + intervalSec;
        Plan storage p = plans[id];
        p.owner = msg.sender;
        p.payToken = payToken;
        p.buyToken = buyToken;
        p.amountPerBuy = amountPerBuy;
        p.intervalSec = intervalSec;
        p.nextExec = nextExec;
        p.remaining = held;
        p.slippageBps = slippageBps;
        p.active = true;
        p.minOutPerBuy = minOutPerBuy;
        _userPlans[msg.sender].push(id);
        emit PlanCreated(id, msg.sender, payToken, buyToken, amountPerBuy, intervalSec, held, slippageBps, nextExec, minOutPerBuy);
    }

    /// @notice Add budget to an existing plan (owner only). Reactivates a
    /// completed plan (next buy due immediately); a paused plan stays
    /// paused until resume() is called.
    function topUp(uint256 id, uint256 amount) external payable nonReentrant {
        Plan storage p = plans[id];
        require(p.owner == msg.sender, "NOT_PLAN_OWNER");
        require(!p.cancelled, "CANCELLED");
        require(amount > 0, "ZERO_AMOUNT");
        uint256 held = _deposit(p.payToken, amount);
        require(held > 0, "NOTHING_HELD");
        p.remaining += held;
        if (!p.active && !p.paused && p.remaining >= p.amountPerBuy) {
            p.active = true;
            p.nextExec = block.timestamp;
        }
        emit ToppedUp(id, held, p.remaining);
    }

    /// @notice Run one due buy. Permissionless — the caller pays gas and
    /// controls nothing else (route and min-out are computed here).
    function execute(uint256 id) external nonReentrant {
        Plan storage p = plans[id];
        require(p.active && !p.cancelled, "NOT_ACTIVE");
        require(block.timestamp >= p.nextExec, "TOO_EARLY");
        require(p.remaining >= p.amountPerBuy, "BUDGET_EXHAUSTED");
        (uint256 bestOut, address[] memory path) = _bestRoute(p.payToken, p.buyToken, p.amountPerBuy);
        require(bestOut > 0 && path.length >= 2, "NO_ROUTE");
        require(bestOut >= p.minOutPerBuy, "PRICE_BELOW_FLOOR");
        uint256 minOut = (bestOut * (10000 - p.slippageBps)) / 10000;
        if (minOut < p.minOutPerBuy) minOut = p.minOutPerBuy;
        if (minOut == 0) minOut = 1;
        // effects before interactions
        p.remaining -= p.amountPerBuy;
        p.spent += p.amountPerBuy;
        p.execCount += 1;
        p.nextExec = block.timestamp + p.intervalSec;
        if (p.remaining < p.amountPerBuy) p.active = false; // completed (leftover stays withdrawable)
        uint256 amountOut;
        uint256 deadline = block.timestamp + 300;
        if (p.payToken == NATIVE) {
            uint256[] memory amounts = IRouter(router).swapExactETHForTokens{value: p.amountPerBuy}(minOut, path, p.owner, deadline);
            amountOut = amounts[amounts.length - 1];
        } else if (p.buyToken == NATIVE) {
            require(IERC20(p.payToken).approve(router, p.amountPerBuy), "APPROVE_FAILED");
            uint256[] memory amounts = IRouter(router).swapExactTokensForETH(p.amountPerBuy, minOut, path, p.owner, deadline);
            amountOut = amounts[amounts.length - 1];
        } else {
            require(IERC20(p.payToken).approve(router, p.amountPerBuy), "APPROVE_FAILED");
            uint256[] memory amounts = IRouter(router).swapExactTokensForTokens(p.amountPerBuy, minOut, path, p.owner, deadline);
            amountOut = amounts[amounts.length - 1];
        }
        p.totalBought += amountOut;
        emit Executed(id, p.amountPerBuy, amountOut, path, p.execCount, p.remaining);
    }

    /// @notice Cancel and refund the remaining budget to the owner.
    function cancel(uint256 id) external nonReentrant {
        Plan storage p = plans[id];
        require(p.owner == msg.sender, "NOT_PLAN_OWNER");
        require(!p.cancelled, "CANCELLED");
        p.cancelled = true;
        p.active = false;
        uint256 refund = p.remaining;
        p.remaining = 0;
        if (refund > 0) _payout(p.payToken, p.owner, refund);
        emit PlanCancelled(id, refund);
    }

    function pause(uint256 id) external {
        Plan storage p = plans[id];
        require(p.owner == msg.sender, "NOT_PLAN_OWNER");
        require(p.active && !p.cancelled, "NOT_ACTIVE");
        p.active = false;
        p.paused = true;
        emit PlanPaused(id);
    }

    /// @notice Resume a paused plan; the next buy becomes due immediately.
    function resume(uint256 id) external {
        Plan storage p = plans[id];
        require(p.owner == msg.sender, "NOT_PLAN_OWNER");
        require(!p.active && !p.cancelled, "NOT_PAUSED");
        require(p.remaining >= p.amountPerBuy, "BUDGET_EXHAUSTED");
        p.active = true;
        p.paused = false;
        p.nextExec = block.timestamp;
        emit PlanResumed(id, p.nextExec);
    }

    function updatePlan(uint256 id, uint256 amountPerBuy, uint256 intervalSec, uint256 slippageBps, uint256 minOutPerBuy) external {
        Plan storage p = plans[id];
        require(p.owner == msg.sender, "NOT_PLAN_OWNER");
        require(!p.cancelled, "CANCELLED");
        require(amountPerBuy > 0, "ZERO_AMOUNT");
        require(intervalSec >= MIN_INTERVAL && intervalSec <= MAX_INTERVAL, "BAD_INTERVAL");
        require(slippageBps <= MAX_SLIPPAGE_BPS, "SLIPPAGE_TOO_HIGH");
        p.amountPerBuy = amountPerBuy;
        p.intervalSec = intervalSec;
        p.slippageBps = slippageBps;
        p.minOutPerBuy = minOutPerBuy;
        emit PlanUpdated(id, amountPerBuy, intervalSec, slippageBps, minOutPerBuy);
    }

    /// @notice Best quote over the same candidate routes execute() uses.
    function quoteBest(address payToken, address buyToken, uint256 amountIn)
        external view returns (uint256 bestOut, address[] memory bestPath)
    {
        return _bestRoute(payToken, buyToken, amountIn);
    }

    function _bestRoute(address payToken, address buyToken, uint256 amountIn)
        internal view returns (uint256 bestOut, address[] memory bestPath)
    {
        // direct
        {
            address[] memory path = new address[](2);
            path[0] = payToken; path[1] = buyToken;
            uint256 out = _quotePath(path, amountIn);
            if (out > bestOut) { bestOut = out; bestPath = path; }
        }
        // one intermediate through each base
        for (uint256 i = 0; i < bases.length; i++) {
            address a = bases[i];
            if (a == payToken || a == buyToken) continue;
            address[] memory path = new address[](3);
            path[0] = payToken; path[1] = a; path[2] = buyToken;
            uint256 out = _quotePath(path, amountIn);
            if (out > bestOut) { bestOut = out; bestPath = path; }
        }
        // two intermediates through ordered base pairs (e.g.
        // USDT -> 42 -> FISH -> ZAP). Most candidates die on the first
        // getPair check, so the extra quoting stays cheap.
        for (uint256 i = 0; i < bases.length; i++) {
            address a = bases[i];
            if (a == payToken || a == buyToken) continue;
            if (IFactory(factory).getPair(payToken, a) == address(0)) continue;
            for (uint256 j = 0; j < bases.length; j++) {
                address b = bases[j];
                if (b == payToken || b == buyToken || b == a) continue;
                address[] memory path = new address[](4);
                path[0] = payToken; path[1] = a; path[2] = b; path[3] = buyToken;
                uint256 out = _quotePath(path, amountIn);
                if (out > bestOut) { bestOut = out; bestPath = path; }
            }
        }
        if (bestOut == 0) bestPath = new address[](0);
    }

    function _quotePath(address[] memory path, uint256 amountIn)
        internal view returns (uint256)
    {
        for (uint256 i = 0; i + 1 < path.length; i++) {
            if (IFactory(factory).getPair(path[i], path[i + 1]) == address(0)) return 0;
        }
        try IRouter(router).getAmountsOut(amountIn, path) returns (uint256[] memory amounts) {
            return amounts[amounts.length - 1];
        } catch {
            return 0;
        }
    }

    function _deposit(address payToken, uint256 amount) internal returns (uint256 held) {
        if (payToken == NATIVE) {
            require(msg.value == amount, "VALUE_MISMATCH");
            return amount;
        }
        require(msg.value == 0, "UNEXPECTED_VALUE");
        uint256 before = IERC20(payToken).balanceOf(address(this));
        require(IERC20(payToken).transferFrom(msg.sender, address(this), amount), "TRANSFER_IN_FAILED");
        held = IERC20(payToken).balanceOf(address(this)) - before;
    }

    function _payout(address token, address to, uint256 amount) internal {
        if (token == NATIVE) {
            (bool ok, ) = payable(to).call{value: amount}("");
            require(ok, "NATIVE_SEND_FAILED");
        } else {
            require(IERC20(token).transfer(to, amount), "REFUND_FAILED");
        }
    }
}
