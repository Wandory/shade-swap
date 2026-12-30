// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import "./Route.sol";

// Only for eth_call with synthetic funds. No on-chain deployment.
contract Trial is Pool {
 constructor(uint128 reserve) payable {
   require(msg.value>0 && msg.value<=type(uint128).max);
   trade(true,uint128(msg.value),1,block.timestamp);
   uint bought=WOCT.balanceOf(address(this));
   require(bought>reserve && bought<=type(uint128).max);
   uint128 net=uint128(bought)-reserve;
   Payout exit=new Payout(payable(address(this)),net,1,address(0));
   require(WOCT.transfer(address(exit),net));
   exit.settle();
   uint result=address(this).balance;
   require(result>0);
   bytes memory report=abi.encode(bought,net,result);
   assembly {return(add(report,32),mload(report))}
 }
}
