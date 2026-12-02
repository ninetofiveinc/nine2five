// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";

/// The deployed office against the real $925, on a fork of Elysium:
///
///   forge test --match-contract ForkTest --fork-url https://rpc.elysium.kinetiq.xyz -vv
///
/// The unit tests use a mock token that does whatever an ERC-20 should. The real one was created by
/// a launchpad and is a 45-byte proxy nobody here has read, and the office has no owner and cannot
/// be pointed at another. Every fee is a transfer to the dead address, so a token that taxed
/// transfers, or refused that recipient, would make every lever on every desk revert for good.
/// This is the test that it does not.
///
/// A plain `forge test` has no chain 99901 to talk to, so it passes without running.
contract ForkTest is Test {
    Nine2Five constant OFFICE = Nine2Five(0x18549BA5E65190d4254CE9184E24b78F54ad9333);
    IERC20 constant TOKEN = IERC20(0x1928E398cfEEC8479CAC7cAa901cBf6bf25ab2b1);
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;
    /// An ordinary wallet that held 37.8M on 3 December 2026. If it has sold, pick another.
    address constant HOLDER = 0xFF6FA10814ad06168c4127F0BD3067F8c830baf4;

    function test_a_real_holder_takes_a_desk_and_pays_every_fee() public {
        if (block.chainid != 99901) return;
        uint256 hold = OFFICE.holdAmount();
        require(TOKEN.balanceOf(HOLDER) >= hold + 1_000e18, "HOLDER no longer holds enough - pick another");

        uint256 deadBefore = TOKEN.balanceOf(DEAD);
        uint256 burnedBefore = OFFICE.burned();
        uint256 seatsBefore = OFFICE.seatsTaken();

        vm.startPrank(HOLDER);
        OFFICE.claimSeat(0, 0, bytes32("fork"));
        assertEq(OFFICE.seatsTaken(), seatsBefore + 1, "the seat was not taken");

        TOKEN.approve(address(OFFICE), type(uint256).max);
        OFFICE.upgrade();
        OFFICE.fitCard(2);
        vm.warp(block.timestamp + 3 days);          // let the desk wear, so there is something to repair
        uint256 repair = OFFICE.refurbishCost(HOLDER);
        assertGt(repair, 0, "three days of wear cost nothing to repair");
        OFFICE.refurbish();
        vm.stopPrank();

        uint256 fees = OFFICE.upgradeCost(1) + OFFICE.cardCost(2) + repair;
        // Exactly the fees, and all of them: no tax taken on the way, nothing left in the office.
        assertEq(TOKEN.balanceOf(DEAD) - deadBefore, fees, "the dead address did not receive every fee");
        assertEq(OFFICE.burned() - burnedBefore, fees, "the office's own count disagrees");
        assertEq(TOKEN.balanceOf(address(OFFICE)), 0, "the office is holding tokens");
    }
}
