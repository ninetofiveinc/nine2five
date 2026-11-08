// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20Mock} from "openzeppelin-contracts/contracts/mocks/token/ERC20Mock.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";

contract Nine2FiveTest is Test {
    uint256 constant HOLD = 1_000_000e18; // 0.1% of a 1B supply
    uint256 constant SEATS = 200;
    uint256 constant FLOAT = 400_000e18; // spending money, on top of the hold

    ERC20Mock token;
    Nine2Five office;

    address ava;
    address noah;
    address mia;

    function setUp() public {
        token = new ERC20Mock();
        office = new Nine2Five(IERC20(address(token)), SEATS, HOLD);

        address[3] memory cast = [makeAddr("ava"), makeAddr("noah"), makeAddr("mia")];
        (ava, noah, mia) = (cast[0], cast[1], cast[2]);
        for (uint256 i; i < cast.length; i++) {
            token.mint(cast[i], HOLD + FLOAT);
            vm.prank(cast[i]);
            token.approve(address(office), type(uint256).max);
        }
    }

    function seat(address who) internal {
        vm.prank(who);
        office.claimSeat(1, 2, "Ava Marlow");
    }

    function fit(address who, uint8 card) internal {
        vm.prank(who);
        office.fitCard(card);
    }

    function levelUpTo(address who, uint8 level) internal {
        while (office.agent(who).level < level) {
            vm.prank(who);
            office.upgrade();
        }
    }

    // --- seats ---------------------------------------------------------------

    function test_seat_needs_the_hold() public {
        address broke = makeAddr("broke");
        token.mint(broke, HOLD - 1);
        vm.prank(broke);
        vm.expectRevert(Nine2Five.HoldTooLow.selector);
        office.claimSeat(1, 1, "Broke");
    }

    /// Qualifying is a balance check and nothing more. Nothing is transferred, so the holder keeps
    /// every token - that is the whole promise, and it is one line of the contract.
    function test_a_seat_moves_no_tokens() public {
        uint256 before = token.balanceOf(ava);
        seat(ava);
        assertEq(token.balanceOf(ava), before);
        assertEq(token.balanceOf(address(office)), 0);
    }

    function test_seat_sets_the_desk_and_the_look() public {
        seat(ava);
        Nine2Five.Agent memory a = office.agent(ava);
        assertEq(a.level, 1);
        assertEq(a.card, 0);
        assertEq(a.character, 1);
        assertEq(a.skin, 2);
        assertEq(a.nickname, "Ava Marlow");
        assertEq(a.condition, office.ONE());
        assertEq(a.power, 1000);
        assertEq(office.seatsTaken(), 1);
        assertEq(office.totalCardPower(), 1000);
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

    // --- the split: the card decides the share, the level decides its shape ---

    /// The whole point of the design. A desk on the bottom tier with the top card out-mines a desk
    /// on the top tier with the card it was issued with.
    function test_level_buys_breadth_not_power() public {
        seat(ava);
        fit(ava, 2); // level 1, best card
        seat(noah);
        levelUpTo(noah, 5); // level 5, stock card

        assertEq(office.agent(ava).level, 1);
        assertEq(office.agent(noah).level, 5);
        assertGt(office.power(ava), office.power(noah) * 2);
    }

    function test_upgrade_changes_no_power() public {
        seat(ava);
        seat(noah);
        skip(1 days);
        uint256 powerBefore = office.power(ava);
        uint256 totalBefore = office.totalCardPower();

        vm.prank(ava);
        office.upgrade();

        assertEq(office.agent(ava).level, 2);
        assertEq(office.power(ava), powerBefore);
        assertEq(office.totalCardPower(), totalBefore);
    }

    function test_upgrade_walks_to_the_cap_then_stops() public {
        seat(ava);
        uint256 spent;
        for (uint8 lv = 1; lv < 5; lv++) {
            spent += office.upgradeCost(lv);
            vm.prank(ava);
            office.upgrade();
        }
        assertEq(office.agent(ava).level, 5);
        assertEq(office.totalCardPower(), 1000); // untouched by every one of them
        assertEq(office.burned(), spent);

        vm.prank(ava);
        vm.expectRevert(Nine2Five.AtLevelCap.selector);
        office.upgrade();
    }

    // --- cards ---------------------------------------------------------------

    function test_card_table() public view {
        assertEq(office.cardPower(0), 1000);
        assertEq(office.cardPower(1), 1450);
        assertEq(office.cardPower(2), 2100);
        assertEq(office.cardCost(0), 0);
        assertEq(office.cardCost(2), 240e18);
        assertEq(office.cardWear(0), 0.02e18);
        assertEq(office.cardWear(2), 0.0394e18);
    }

    function test_fitting_a_card_moves_power() public {
        seat(ava);
        uint256 cost = office.cardCost(1);
        uint256 before = token.balanceOf(ava);

        fit(ava, 1);

        assertEq(office.agent(ava).card, 1);
        assertEq(office.power(ava), 1450);
        assertEq(office.totalCardPower(), 1450);
        assertEq(token.balanceOf(ava), before - cost);
        assertEq(office.burned(), cost);
    }

    /// A card changes the slope of the wear line, never where the desk currently sits on it.
    function test_fitting_a_card_carries_the_condition_across() public {
        seat(ava);
        skip(10 days); // 2.0%/epoch -> 0.80
        assertEq(office.condition(ava), 0.8e18);

        fit(ava, 2); // 3.94%/epoch from here
        assertApproxEqAbs(office.condition(ava), 0.8e18, 1e12);

        skip(10 days);
        assertApproxEqAbs(office.condition(ava), 0.406e18, 1e12);
    }

    function test_a_faster_card_costs_more_to_keep() public {
        seat(ava);
        seat(noah);
        fit(noah, 2);
        skip(10 days);
        // Same elapsed time, but the fast card is both worn further and dearer per point.
        assertGt(office.refurbishCost(noah), office.refurbishCost(ava) * 3);
    }

    function test_a_card_cannot_be_refitted_or_invented() public {
        seat(ava);
        vm.prank(ava);
        vm.expectRevert(Nine2Five.BadInput.selector);
        office.fitCard(0); // already has it

        vm.prank(ava);
        vm.expectRevert(Nine2Five.BadInput.selector);
        office.fitCard(3); // past the cap
    }

    function test_a_card_needs_a_seat() public {
        vm.prank(ava);
        vm.expectRevert(Nine2Five.NoSeat.selector);
        office.fitCard(1);
    }

    // --- wear and refurbish --------------------------------------------------

    function test_condition_decays_and_floors() public {
        seat(ava);
        skip(10 days);
        assertEq(office.condition(ava), 0.8e18);
        assertEq(office.power(ava), 800);
        skip(100 days);
        assertEq(office.condition(ava), office.CONDITION_FLOOR());
    }

    function test_refurbish_costs_the_power_it_restores() public {
        seat(ava);
        skip(10 days); // condition 0.80, so 200 power missing
        uint256 cost = office.refurbishCost(ava);
        assertEq(cost, 36e18); // 1000 * 0.18 * 0.20

        uint256 before = token.balanceOf(ava);
        vm.prank(ava);
        office.refurbish();

        assertEq(token.balanceOf(ava), before - cost);
        assertEq(office.burned(), cost);
        assertEq(office.condition(ava), office.ONE());
        assertEq(office.power(ava), 1000);
    }

    function test_a_fresh_desk_cannot_be_refurbished() public {
        seat(ava);
        assertEq(office.refurbishCost(ava), 0);
        vm.prank(ava);
        vm.expectRevert(Nine2Five.BadInput.selector);
        office.refurbish();
    }

    // --- the burn ------------------------------------------------------------

    /// Every fee is destroyed outright and the office never holds any of it. There is no balance
    /// here to withdraw, which is the reason there is no function to withdraw with.
    function test_every_fee_is_burned_whole() public {
        seat(ava);
        uint256 dead = token.balanceOf(office.DEAD());

        uint256 up = office.upgradeCost(1);
        vm.prank(ava);
        office.upgrade();

        uint256 cardFee = office.cardCost(2);
        fit(ava, 2);

        skip(10 days);
        uint256 refurb = office.refurbishCost(ava);
        vm.prank(ava);
        office.refurbish();

        uint256 total = up + cardFee + refurb;
        assertEq(office.burned(), total);
        assertEq(token.balanceOf(office.DEAD()) - dead, total);
        assertEq(token.balanceOf(address(office)), 0, "the office held part of a fee");
    }

    // --- leaving -------------------------------------------------------------

    function test_leaving_frees_the_seat() public {
        seat(ava);
        seat(noah);

        vm.prank(ava);
        office.leaveSeat();
        assertEq(office.seatsTaken(), 1);
        assertEq(office.agent(ava).level, 0);
        assertEq(office.power(ava), 0);
        assertEq(office.totalCardPower(), 1000);
    }

    /// Leaving must give back exactly the power the desk was holding, whatever card it was on.
    function test_leaving_returns_the_right_power() public {
        seat(ava);
        fit(ava, 2);
        seat(noah);
        assertEq(office.totalCardPower(), 2100 + 1000);
        vm.prank(ava);
        office.leaveSeat();
        assertEq(office.totalCardPower(), 1000);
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

    // --- epochs --------------------------------------------------------------

    function test_the_epoch_counts_days() public {
        assertEq(office.epoch(), 0);
        skip(1 days);
        assertEq(office.epoch(), 1);
        skip(29 days);
        assertEq(office.epoch(), 30);
    }

    // --- looks ---------------------------------------------------------------

    function test_look_can_change_without_touching_the_desk() public {
        seat(ava);
        skip(1 days);
        vm.prank(ava);
        office.setLook(7, 3, "Ava II");

        Nine2Five.Agent memory a = office.agent(ava);
        assertEq(a.character, 7);
        assertEq(a.skin, 3);
        assertEq(a.nickname, "Ava II");
        assertEq(a.level, 1);
    }

    function test_look_needs_a_seat() public {
        vm.prank(ava);
        vm.expectRevert(Nine2Five.NoSeat.selector);
        office.setLook(1, 1, "nobody");
    }

    // --- the floor as the publisher reads it ---------------------------------

    /// Mining power is the only thing a drop is split by, so the figures the publisher pulls have
    /// to be the ones the contract itself would compute, whatever each desk has been through.
    function testFuzz_the_floor_reports_what_it_computes(uint8 cardA, uint8 levelA, uint32 secs) public {
        cardA = uint8(bound(cardA, 0, 2));
        levelA = uint8(bound(levelA, 1, 5));
        secs = uint32(bound(secs, 1, 365 days));

        seat(ava);
        if (cardA != 0) fit(ava, cardA);
        levelUpTo(ava, levelA);
        skip(secs);

        Nine2Five.Agent[] memory rows = office.floor(0, 10);
        assertEq(rows[0].power, office.power(ava));
        assertEq(rows[0].condition, office.condition(ava));
        assertLe(rows[0].power, office.cardPower(cardA)); // condition only shaves down
        // Truncated the same way the contract truncates it: 1450 * 0.35 is 507.5, and a desk at the
        // floor reports 507. Comparing the scaled-up forms would fail on that half a point alone.
        assertGe(rows[0].power, office.cardPower(cardA) * 35 / 100); // and never past the floor
    }
}
