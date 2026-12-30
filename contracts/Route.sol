// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
interface Token {
 function approve(address,uint256) external returns(bool);
 function transfer(address,uint256) external returns(bool);
 function balanceOf(address) external view returns(uint256);
}
interface Bridge {function burnToOctra(string calldata,uint256) external returns(uint64,bytes32);}
interface Router {function execute(bytes calldata,bytes[] calldata,uint256) external payable;}
interface Permit {function approve(address,address,uint160,uint48) external;}
abstract contract Pool {
 Token constant WOCT=Token(0x4647e1fE715c9e23959022C2416C71867F5a6E80);
 Router constant ROUTER=Router(0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af);
 Permit constant PERMIT=Permit(0x000000000022D473030F116dDEE9F6B43aC78BA3);
 struct Key {address c0;address c1;uint24 fee;int24 spacing;address hook;}
 struct Swap {Key key;bool buy;uint128 amount;uint128 minimum;bytes extra;}
 function trade(bool buy,uint128 amount,uint128 minimum,uint deadline) internal {
   require(block.chainid==1 && minimum>0 && amount>0);
   Key memory k=Key(address(0),address(WOCT),3000,60,0x890681CfF5AD2069F020027f41f5f68F6a292000);
   bytes[] memory p=new bytes[](3);
   p[0]=abi.encode(Swap(k,buy,amount,minimum,""));
   p[1]=abi.encode(buy?k.c0:k.c1,uint(amount));
   p[2]=abi.encode(buy?k.c1:k.c0,uint(minimum));
   bytes[] memory inner=new bytes[](1);
   inner[0]=abi.encode(hex"060c0f",p);
   ROUTER.execute{value:buy?amount:0}(hex"10",inner,deadline);
 }
}
contract Entry is Pool {
 Bridge constant BRIDGE=Bridge(0xE7eD69b852fd2a1406080B26A37e8E04e7dA4caE);
 event Order(bytes32 indexed ticket,uint256 amount,address indexed payee,uint256 fee);
 constructor(string memory octA,uint128 minimum,uint deadline,bytes32 ticket,address payable payee,uint256 fee) payable {
   require(msg.value<=type(uint128).max && bytes(octA).length==47);
   require(payee!=address(0) && fee<msg.value);
   trade(true,uint128(msg.value-fee),minimum,deadline);
   if(fee>0){(bool paid,)=payee.call{value:fee}("");require(paid);}
   uint v=WOCT.balanceOf(address(this));
   require(v>=minimum && WOCT.approve(address(BRIDGE),v));
   BRIDGE.burnToOctra(octA,v);
   require(WOCT.balanceOf(address(this))==0 && address(this).balance==0);
   emit Order(ticket,v,payee,fee);
 }
}
// Beneficiary and minimum output are committed in the CREATE2 address.
// No admin, no ability for the gas payer to change the beneficiary.
contract Payout is Pool {
 address payable public immutable beneficiary;
 uint128 public immutable amount;
 uint128 public immutable minimum;
 address public immutable relay;
 bool private busy;
 event Paid(address indexed recipient,uint256 amount);
 constructor(address payable dest,uint128 value,uint128 floor,address payer){
   require(dest!=address(0)&&value>0&&floor>0);
   beneficiary=dest;amount=value;minimum=floor;relay=payer;
 }
 receive() external payable {}
 function settle() external {_settle(minimum);}
 // The price can fall below the minimum while a route is under way. Then the
 // payout uses a fresh one. Never let just anyone choose it: they could move the
 // pool and buy the OCT for nothing in the same transaction.
 function settleFor(uint128 floor) external {
   require((msg.sender==beneficiary || (msg.sender==relay && relay!=address(0))) && floor>0);
   _settle(floor);
 }
 function _settle(uint128 floor) private {
   require(!busy && WOCT.balanceOf(address(this))>=amount);busy=true;
   require(WOCT.approve(address(PERMIT),amount));
   PERMIT.approve(address(WOCT),address(ROUTER),amount,uint48(block.timestamp+60));
   trade(false,amount,floor,block.timestamp);
   uint v=address(this).balance;
   require(v>=floor);
   (bool ok,)=beneficiary.call{value:v}("");require(ok);
   emit Paid(beneficiary,v);busy=false;
 }
 function recover() external {
   require(msg.sender==beneficiary && !busy);
   require(WOCT.transfer(beneficiary,WOCT.balanceOf(address(this))));
 }
}
