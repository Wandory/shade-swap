// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import "./Route.sol";

interface Positions {
    function nextTokenId() external view returns(uint256);
    function ownerOf(uint256) external view returns(address);
    function getPositionLiquidity(uint256) external view returns(uint128);
    function modifyLiquidities(bytes calldata,uint256) external payable;
}
interface StateView {
    function getSlot0(bytes32) external view returns(uint160,int24,uint24,uint24);
}

// Only the fee collector can execute a batch. Gas is paid externally.
// No withdrawal or arbitrary call. Residual ETH and wOCT roll into the next batch.
contract LiquidityVault is Pool {
    Positions constant MANAGER = Positions(0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e);
    StateView constant VIEW = StateView(0x7fFE42C4a5DEeA5b0feC41C94C136Cf115597227);
    uint constant Q = 1 << 96;
    address public owner;
    event Invested(uint indexed id,uint liquidity,uint ethUsed,uint tokensUsed);
    constructor() {
        require(block.chainid == 1);
        owner = msg.sender;
    }
    receive() external payable {}

    function invest(uint128 amount,uint128 buy,uint128 minimum,uint deadline) external {
        require(msg.sender == owner && amount <= address(this).balance);
        require(block.timestamp <= deadline && deadline <= block.timestamp + 300 && buy < amount);
        uint start = address(this).balance;
        uint prior = WOCT.balanceOf(address(this));
        trade(true,buy,minimum,deadline);
        uint tokens = WOCT.balanceOf(address(this));
        require(tokens <= type(uint128).max);
        (uint id,uint liquidity) = mint(amount-buy,uint128(tokens),deadline);
        uint used = start-address(this).balance;
        uint spent = tokens-WOCT.balanceOf(address(this));
        require(used <= amount && used >= uint(amount)*99/100 && spent >= (tokens-prior)*99/100);
        emit Invested(id,liquidity,used,spent);
    }
    function mint(uint128 eth,uint128 tokens,uint deadline) private returns(uint id,uint liquidity) {
        Key memory key = Key(address(0),address(WOCT),3000,60,0x890681CfF5AD2069F020027f41f5f68F6a292000);
        (uint price,,,) = VIEW.getSlot0(keccak256(abi.encode(key)));
        require(price > 0 && price <= type(uint128).max);
        uint a = uint(eth)*price/Q;
        uint b = uint(tokens)*Q/price;
        liquidity = a < b ? a : b;
        require(liquidity > 0 && liquidity <= type(uint128).max);
        require(WOCT.approve(address(PERMIT),tokens));
        PERMIT.approve(address(WOCT),address(MANAGER),tokens,uint48(deadline));
        id = MANAGER.nextTokenId();
        bytes[] memory p = new bytes[](3);
        p[0] = abi.encode(key,int24(-887220),int24(887220),liquidity,eth,tokens,owner,bytes(""));
        p[1] = abi.encode(address(0),address(WOCT));
        p[2] = abi.encode(address(0),address(this));
        MANAGER.modifyLiquidities{value:eth}(abi.encode(hex"020d14",p),deadline);
        require(MANAGER.ownerOf(id)==owner && MANAGER.getPositionLiquidity(id)==liquidity);
        PERMIT.approve(address(WOCT),address(MANAGER),0,0);
        require(WOCT.approve(address(PERMIT),0));
    }
}

contract LiquidityEntry is Pool {
    Bridge constant BRIDGE=Bridge(0xE7eD69b852fd2a1406080B26A37e8E04e7dA4caE);
    event Order(bytes32 indexed ticket,uint256 amount,address indexed payee,uint256 fee);
    constructor(string memory octA,uint128 minimum,uint deadline,bytes32 ticket,address payable payee,uint256 fee,LiquidityVault vault) payable {
        uint lp = msg.value/200;
        require(msg.value<=type(uint128).max && bytes(octA).length==47);
        require(lp>0 && fee>lp && fee<msg.value && payee!=address(0));
        require(address(vault).codehash == keccak256(type(LiquidityVault).runtimeCode) && vault.owner()==payee);
        trade(true,uint128(msg.value-fee),minimum,deadline);
        (bool paid,)=payee.call{value:fee-lp}("");
        (bool funded,)=address(vault).call{value:lp}("");
        require(paid && funded);
        uint v=WOCT.balanceOf(address(this));
        require(v>=minimum && WOCT.approve(address(BRIDGE),v));
        BRIDGE.burnToOctra(octA,v);
        require(WOCT.balanceOf(address(this))==0 && address(this).balance==0);
        emit Order(ticket,v,payee,fee);
    }
}
