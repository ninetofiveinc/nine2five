// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20Mock} from "openzeppelin-contracts/contracts/mocks/token/ERC20Mock.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";

contract Nine2FiveTest is Test {
    uint256 constant HOLD = 5_000_000e18; // 0.5% of a 1B supply
    uint256 constant SEATS = 200;

    ERC20Mock token;
    Nine2Five office;

    address ava;
    address noah;
    address mia;

    function setUp() public {
        token = new ERC20Mock();
        office = new Nine2Five(IERC20(address(token)), SEATS, HOLD);
        token.mint(address(office), 200_000_000e18); // the whole lifetime emission

        address[3] memory cast = [makeAddr("ava"), makeAddr("noah"), makeAddr("mia")];
        (ava, noah, mia) = (cast[0], cast[1], cast[2]);
        for (uint256 i; i < cast.length; i++) {
            token.mint(cast[i], HOLD + 200_000e18);
            vm.prank(cast[i]);
            token.approve(address(office), type(uint256).max);
        }
    }

    function seat(address who) internal {
        vm.prank(who);
        office.claimSeat(1, 2, "Ava Marlow");
    }

    // --- seats ---------------------------------------------------------------

    function test_seat_needs_the_hold() public {
        address broke = makeAddr("broke");
        token.mint(broke, HOLD - 1);
        vm.prank(broke);
        vm.expectRevert(Nine2Five.HoldTooLow.selector);
        office.claimSeat(1, 1, "Broke");
    }

    function test_seat_sets_the_desk_and_the_look() public {
        seat(ava);
        Nine2Five.Agent memory a = office.agent(ava);
        assertEq(a.level, 1);
        assertEq(a.character, 1);
        assertEq(a.skin, 2);
        assertEq(a.nickname, "Ava Marlow");
        assertEq(a.condition, office.ONE());
        assertEq(a.power, 1000);
        assertEq(office.seatsTaken(), 1);
        assertEq(office.totalLevelPower(), 1000);
    }

    function test_seat_is_taken_only_once() public {
        seat(ava);
        vm.prank(ava);
        vm.expectRevert(Nine2Five.HasSeat.selector);
        office.claimSeat(1, 1, "again");
    }

    function test_floor_is_capped() public {
        Nine2Five small = new Nine2Five(IERC20(address(token)), 1, HOLD);
        vm.startPrank(ava);
        token.approve(address(small), type(uint256).max);
        small.claimSeat(0, 0, "a");
        vm.stopPrank();
        vm.prank(noah);
        vm.expectRevert(Nine2Five.FloorFull.selector);
        small.claimSeat(0, 0, "b");
    }

    // --- accrual -------------------------------------------------------------

    function test_one_desk_earns_the_whole_epoch() public {
        seat(ava);
        skip(1 days);
        // One day at full emission, averaged over a condition that fell from 1.00 to 0.98.
        assertApproxEqRel(office.pendingOf(ava), 100_000e18 * 99 / 100, 0.001e18);
    }

    function test_two_desks_split_by_level_power() public {
        seat(ava);
        seat(noah);
        vm.prank(noah);
        office.upgrade(); // level 2: 1600 against 1000
        skip(1 days);

        uint256 a = office.pendingOf(ava);
        uint256 n = office.pendingOf(noah);
        assertApproxEqRel(n * 1000, a * 1600, 0.001e18);
        assertApproxEqRel(a + n, 100_000e18 * 99 / 100, 0.001e18);
    }

    function test_a_late_desk_earns_nothing_retroactively() public {
        seat(ava);
        skip(10 days);
        seat(noah);
        assertEq(office.pendingOf(noah), 0);
        assertGt(office.pendingOf(ava), 0);
    }

    function test_an_empty_floor_emits_to_nobody() public {
        skip(30 days);
        seat(ava);
        skip(1 days);
        assertApproxEqRel(office.pendingOf(ava), 100_000e18 * 99 / 100, 0.001e18);
    }

    // --- wear and refurbish --------------------------------------------------

    function test_condition_decays_and_floors() public {
        seat(ava);
        skip(10 days);
        assertEq(office.condition(ava), 0.80e18);
        assertEq(office.power(ava), 800);
        skip(100 days);
        assertEq(office.condition(ava), office.CONDITION_FLOOR());
    }

    function test_refurbish_costs_the_power_it_restores_and_burns_half() public {
        seat(ava);
        skip(10 days); // condition 0.80, so 200 power missing
        uint256 cost = office.refurbishCost(ava);
        assertEq(cost, 1000 * 14 * 20 / 1000 * 1e18); // 1000 * 1.4 * 0.20 = 280

        uint256 before = token.balanceOf(ava);
        uint256 dead = token.balanceOf(office.DEAD());
        vm.prank(ava);
        office.refurbish();

        assertEq(token.balanceOf(ava), before - cost);
        assertEq(token.balanceOf(office.DEAD()) - dead, cost / 2);
        assertEq(office.burned(), cost / 2);
        assertEq(office.condition(ava), office.ONE());
    }

    /// Refurbishing must not re-price rewards that were already earned on a worn desk.
    function test_refurbish_cannot_backdate_earnings() public {
        seat(ava);
        skip(40 days); // long past the condition floor
        uint256 earnedWorn = office.pendingOf(ava);
        vm.prank(ava);
        office.refurbish();
        assertEq(office.pendingOf(ava), earnedWorn);
    }

    function test_a_fresh_desk_cannot_be_refurbished() public {
        seat(ava);
        assertEq(office.refurbishCost(ava), 0);
        vm.prank(ava);
        vm.expectRevert(Nine2Five.BadInput.selector);
        office.refurbish();
    }

    // --- upgrade -------------------------------------------------------------

    function test_upgrade_walks_to_the_cap_then_stops() public {
        seat(ava);
        uint256 spent;
        for (uint8 lv = 1; lv < 5; lv++) {
            spent += office.upgradeCost(lv);
            vm.prank(ava);
            office.upgrade();
        }
        assertEq(office.agent(ava).level, 5);
        assertEq(office.totalLevelPower(), 6550);
        assertEq(office.burned(), spent / 2);

        vm.prank(ava);
        vm.expectRevert(Nine2Five.AtLevelCap.selector);
        office.upgrade();
    }

    function test_upgrade_does_not_backdate_earnings() public {
        seat(ava);
        seat(noah);
        skip(1 days);
        uint256 before = office.pendingOf(ava);
        vm.prank(ava);
        office.upgrade();
        assertApproxEqRel(office.pendingOf(ava), before, 0.0001e18);
    }

    // --- payout --------------------------------------------------------------

    function test_claim_pays_and_clears() public {
        seat(ava);
        skip(1 days);
        uint256 owed = office.pendingOf(ava);
        uint256 before = token.balanceOf(ava);

        vm.prank(ava);
        uint256 paid = office.claim();

        assertApproxEqRel(paid, owed, 0.0001e18);
        assertEq(token.balanceOf(ava), before + paid);
        assertEq(office.pendingOf(ava), 0);
        assertEq(office.reserved(), 0);

        vm.prank(ava);
        vm.expectRevert(Nine2Five.NothingToClaim.selector);
        office.claim();
    }

    function test_claim_needs_the_hold() public {
        seat(ava);
        skip(1 days);
        vm.prank(ava);
        token.transfer(noah, HOLD);
        vm.prank(ava);
        vm.expectRevert(Nine2Five.HoldTooLow.selector);
        office.claim();
    }

    function test_vault_tracks_what_is_still_free() public {
        seat(ava);
        uint256 funded = office.vault();
        skip(1 days);
        vm.prank(ava);
        office.claim();
        assertApproxEqAbs(office.vault(), funded - 99_000e18, 100e18);
    }

    // --- leaving -------------------------------------------------------------

    function test_leaving_frees_the_seat_and_keeps_the_balance() public {
        seat(ava);
        seat(noah);
        skip(1 days);
        uint256 owed = office.pendingOf(ava);

        vm.prank(ava);
        office.leaveSeat();
        assertEq(office.seatsTaken(), 1);
        assertEq(office.agent(ava).level, 0);
        assertEq(office.totalLevelPower(), 1000);
        assertApproxEqRel(office.pendingOf(ava), owed, 0.0001e18);

        skip(1 days);
        assertApproxEqRel(office.pendingOf(ava), owed, 0.0001e18); // stops earning

        vm.prank(ava);
        assertGt(office.claim(), 0);
    }

    function test_eviction_only_below_the_hold() public {
        seat(ava);
        vm.prank(noah);
        vm.expectRevert(Nine2Five.StillQualified.selector);
        office.evict(ava);

        vm.prank(ava);
        token.transfer(mia, HOLD);
        vm.prank(noah);
        office.evict(ava);
        assertEq(office.seatsTaken(), 0);
    }

    function test_roster_survives_removal_from_the_middle() public {
        seat(ava);
        seat(noah);
        seat(mia);
        vm.prank(noah);
        office.leaveSeat();

        Nine2Five.Agent[] memory rows = office.floor(0, 10);
        assertEq(rows.length, 2);
        assertTrue(rows[0].account == ava && rows[1].account == mia);

        vm.prank(mia);
        office.leaveSeat();
        vm.prank(ava);
        office.leaveSeat();
        assertEq(office.seatsTaken(), 0);
    }

    // --- emission schedule ---------------------------------------------------

    function test_emission_halves_on_schedule() public {
        assertEq(office.emissionPerEpoch(), 100_000e18);
        skip(1000 days);
        assertEq(office.epoch(), 1000);
        assertEq(office.emissionPerEpoch(), 50_000e18);
        skip(1000 days);
        assertEq(office.emissionPerEpoch(), 25_000e18);
    }

    /// The schedule is a hard ceiling: nothing the floor does can draw more than the sum of all
    /// halvings, which is what the vault has to be funded with.
    function test_lifetime_emission_is_bounded() public {
        seat(ava);
        vm.warp(block.timestamp + 4000 days);
        assertLe(office.pendingOf(ava), office.LIFETIME_EMISSION());
        vm.prank(ava);
        office.claim();
        assertLe(token.balanceOf(ava) - HOLD - 200_000e18, office.LIFETIME_EMISSION());
    }

    function test_funding_is_one_way() public {
        uint256 before = office.vault();
        vm.prank(ava);
        office.fund(1_000e18);
        assertEq(office.vault(), before + 1_000e18);
    }

    // --- looks ---------------------------------------------------------------

    function test_look_can_change_without_touching_the_desk() public {
        seat(ava);
        skip(1 days);
        uint256 owed = office.pendingOf(ava);
        vm.prank(ava);
        office.setLook(7, 3, "Ava II");

        Nine2Five.Agent memory a = office.agent(ava);
        assertEq(a.character, 7);
        assertEq(a.skin, 3);
        assertEq(a.nickname, "Ava II");
        assertEq(a.level, 1);
        assertEq(office.pendingOf(ava), owed);
    }

    function test_look_needs_a_seat() public {
        vm.prank(ava);
        vm.expectRevert(Nine2Five.NoSeat.selector);
        office.setLook(1, 1, "nobody");
    }

    // --- the loop holds ------------------------------------------------------

    /// Every fee either burns or stays here, and every payout comes out of here. Nothing leaks.
    function test_fees_split_in_half_and_the_rest_stays() public {
        seat(ava);
        uint256 held = token.balanceOf(address(office));
        uint256 cost = office.upgradeCost(1);
        vm.prank(ava);
        office.upgrade();
        assertEq(token.balanceOf(address(office)), held + cost / 2);
        assertEq(token.balanceOf(office.DEAD()), cost / 2);
    }

    function testFuzz_shares_never_exceed_the_emission(uint8 levelA, uint8 levelB, uint32 secs) public {
        levelA = uint8(bound(levelA, 1, 5));
        levelB = uint8(bound(levelB, 1, 5));
        secs = uint32(bound(secs, 1, 365 days));

        seat(ava);
        seat(noah);
        for (uint8 i = 1; i < levelA; i++) {
            vm.prank(ava);
            office.upgrade();
        }
        for (uint8 i = 1; i < levelB; i++) {
            vm.prank(noah);
            office.upgrade();
        }
        skip(secs);

        uint256 paid = office.pendingOf(ava) + office.pendingOf(noah);
        uint256 scheduled = 100_000e18 * uint256(secs) / 1 days;
        assertLe(paid, scheduled + 1e12); // condition only ever shaves the payout down
    }
}
