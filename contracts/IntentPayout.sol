// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import "./Route.sol";

// The ETH refund wallet retains recovery rights, never the 1Click deposit.
contract IntentPayout is Pool {
    address public immutable deposit;
    uint128 public immutable minInput;
    uint64 public immutable cutoff;
    address public immutable beneficiary;
    uint128 public immutable amount;
    uint128 public immutable minimum;
    address public immutable relay;
    bool private busy;
    event Paid(address indexed recipient, uint256 amount);

    constructor(address dest, uint128 value, uint128 floor, address payer,
                address order, uint128 minIn, uint64 until) {
        require(dest != address(0) && value > 0 && floor > 0);
        require(order != address(0) && order != dest && minIn > 0);
        deposit = order;
        minInput = minIn;
        cutoff = until;
        beneficiary = dest;
        amount = value;
        minimum = floor;
        relay = payer;
    }

    receive() external payable {}
    function settle() external { _settle(minimum); }
    function settleFor(uint128 floor) external {
        require((msg.sender == beneficiary || msg.sender == relay) && floor > 0);
        _settle(floor);
    }

    function _settle(uint128 floor) private {
        require(!busy && WOCT.balanceOf(address(this)) >= amount);
        busy = true;
        require(WOCT.approve(address(PERMIT), amount));
        PERMIT.approve(address(WOCT), address(ROUTER), amount, uint48(block.timestamp + 60));
        trade(false, amount, floor, block.timestamp);
        uint value = address(this).balance;
        require(value >= floor);
        address recipient = beneficiary;
        if (block.timestamp < cutoff && value >= minInput && deposit.code.length == 0) {
            (bool sent,) = deposit.call{value:value}("");
            if (sent) recipient = deposit;
        }
        if (recipient == beneficiary) {
            (bool ok,) = beneficiary.call{value:value}("");
            require(ok);
        }
        emit Paid(recipient, value);
    }

    function recover() external {
        require(msg.sender == beneficiary && !busy);
        require(WOCT.transfer(beneficiary, WOCT.balanceOf(address(this))));
    }
}
