// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import "./Route.sol";

// Use with eth_call only. Never deploy this test fixture.
contract Check is Pool {
 constructor(bool fallbackOnly) payable {
   trade(true,uint128(msg.value),1,block.timestamp);
   uint128 bought=uint128(WOCT.balanceOf(address(this)));
   require(bought>0);
   Payout exit=new Payout(payable(address(this)),bought,fallbackOnly ? type(uint128).max : uint128(1),address(0));
   require(WOCT.transfer(address(exit),bought));
   if(fallbackOnly) {
     try exit.settle(){revert("floor");}catch {}
     exit.recover();
     require(WOCT.balanceOf(address(this))==bought);
   } else {
     exit.settle();
     require(address(this).balance>msg.value*9/10);
   }
   uint result=address(this).balance;
   assembly {mstore(0,result) return(0,32)}
 }
}
