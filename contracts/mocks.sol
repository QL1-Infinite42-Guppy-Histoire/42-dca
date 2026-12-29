// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
// Test mocks for GuppyDCA (local ganache only — never deployed for real).
contract MockERC20 {
    string public name = "Mock"; string public symbol = "MOCK"; uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    event Transfer(address indexed from, address indexed to, uint256 v);
    event Approval(address indexed o, address indexed s, uint256 v);
    function mint(address to, uint256 v) external { balanceOf[to] += v; totalSupply += v; emit Transfer(address(0), to, v); }
    function approve(address s, uint256 v) external returns (bool) { allowance[msg.sender][s] = v; emit Approval(msg.sender, s, v); return true; }
    function transfer(address to, uint256 v) external returns (bool) { require(balanceOf[msg.sender] >= v, "BAL"); balanceOf[msg.sender] -= v; balanceOf[to] += v; emit Transfer(msg.sender, to, v); return true; }
    function transferFrom(address f, address to, uint256 v) external returns (bool) { require(balanceOf[f] >= v, "BAL"); require(allowance[f][msg.sender] >= v, "ALLOW"); allowance[f][msg.sender] -= v; balanceOf[f] -= v; balanceOf[to] += v; emit Transfer(f, to, v); return true; }
}
contract MockFactory {
    mapping(bytes32 => address) private pairs;
    function setPair(address a, address b) external { pairs[keccak256(abi.encodePacked(a,b))] = address(0xBEEF); pairs[keccak256(abi.encodePacked(b,a))] = address(0xBEEF); }
    function getPair(address a, address b) external view returns (address) { return pairs[keccak256(abi.encodePacked(a,b))]; }
}
/// Fee-on-transfer mock (FISH-like): burns 25% where neither side is exempt.
contract MockFoTERC20 {
    string public name = "MockFoT"; string public symbol = "FOT"; uint8 public decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public exempt;
    event Transfer(address indexed from, address indexed to, uint256 v);
    event Approval(address indexed o, address indexed s, uint256 v);
    function setExempt(address a, bool v) external { exempt[a] = v; }
    function mint(address to, uint256 v) external { balanceOf[to] += v; totalSupply += v; emit Transfer(address(0), to, v); }
    function approve(address s, uint256 v) external returns (bool) { allowance[msg.sender][s] = v; emit Approval(msg.sender, s, v); return true; }
    function _move(address f, address to, uint256 v) internal returns (uint256 got) {
        require(balanceOf[f] >= v, "BAL"); balanceOf[f] -= v;
        got = (exempt[f] || exempt[to]) ? v : (v * 3) / 4;
        balanceOf[to] += got; totalSupply -= (v - got);
        emit Transfer(f, to, got);
    }
    function transfer(address to, uint256 v) external returns (bool) { _move(msg.sender, to, v); return true; }
    function transferFrom(address f, address to, uint256 v) external returns (bool) { require(allowance[f][msg.sender] >= v, "ALLOW"); allowance[f][msg.sender] -= v; _move(f, to, v); return true; }
}
/// Router mock with per-pair rates so tests can prove best-route selection:
/// setRate(a, b, num, den) means 1 a -> num/den b along that hop.
contract MockRouterDCA {
    address public constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;
    struct Rate { uint256 num; uint256 den; }
    mapping(bytes32 => Rate) public rates;
    address[] public lastPath;
    function setRate(address a, address b, uint256 num, uint256 den) external { rates[keccak256(abi.encodePacked(a,b))] = Rate(num, den); }
    receive() external payable {}
    function _hop(address a, address b, uint256 v) internal view returns (uint256) {
        Rate memory r = rates[keccak256(abi.encodePacked(a,b))];
        require(r.den != 0, "NO_RATE");
        return (v * r.num) / r.den;
    }
    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory a) {
        a = new uint256[](path.length); uint256 v = amountIn; a[0] = v;
        for (uint256 i = 1; i < path.length; i++) { v = _hop(path[i-1], path[i], v); a[i] = v; }
    }
    function _record(address[] calldata path) internal { delete lastPath; for (uint256 i = 0; i < path.length; i++) lastPath.push(path[i]); }
    function lastPathLength() external view returns (uint256) { return lastPath.length; }
    function swapExactTokensForTokens(uint256 amountIn, uint256 minOut, address[] calldata path, address to, uint256) external returns (uint256[] memory a) {
        a = this.getAmountsOut(amountIn, path);
        require(a[a.length-1] >= minOut, "INSUFFICIENT_OUTPUT_AMOUNT");
        _record(path);
        require(MockERC20(path[0]).transferFrom(msg.sender, address(this), amountIn), "PULL");
        require(MockERC20(path[path.length-1]).transfer(to, a[a.length-1]), "PAY");
    }
    function swapExactTokensForETH(uint256 amountIn, uint256 minOut, address[] calldata path, address to, uint256) external returns (uint256[] memory a) {
        a = this.getAmountsOut(amountIn, path);
        require(a[a.length-1] >= minOut, "INSUFFICIENT_OUTPUT_AMOUNT");
        _record(path);
        require(MockERC20(path[0]).transferFrom(msg.sender, address(this), amountIn), "PULL");
        (bool ok,) = payable(to).call{value: a[a.length-1]}(""); require(ok, "ETH_PAY");
    }
    function swapExactETHForTokens(uint256 minOut, address[] calldata path, address to, uint256) external payable returns (uint256[] memory a) {
        a = this.getAmountsOut(msg.value, path);
        require(a[a.length-1] >= minOut, "INSUFFICIENT_OUTPUT_AMOUNT");
        _record(path);
        require(MockERC20(path[path.length-1]).transfer(to, a[a.length-1]), "PAY");
    }
}
