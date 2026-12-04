// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console} from "forge-std/Test.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";
import {StockDrop} from "../src/StockDrop.sol";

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
    /// An ordinary wallet. It held 37.8M on 3 December 2026 and had sold by the 4th, so the test no
    /// longer depends on what it holds: see _stock below.
    address constant HOLDER = 0xFF6FA10814ad06168c4127F0BD3067F8c830baf4;
    /// Uniswap v4 keeps every pool's reserves in this one contract, so it always holds real $925
    /// (and real xStocks) to move on a fork.
    address constant POOL_MANAGER = 0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1;

    /// Gives HOLDER the real token out of the real pool, and checks it arrived whole on the way -
    /// a transfer tax would show here before it showed anywhere else.
    function _stock(uint256 need) internal {
        uint256 has = TOKEN.balanceOf(HOLDER);
        if (has >= need) return;
        vm.prank(POOL_MANAGER);
        TOKEN.transfer(HOLDER, need - has);
        assertEq(TOKEN.balanceOf(HOLDER), need, "a transfer of $925 did not arrive whole");
    }

    function test_a_real_holder_takes_a_desk_and_pays_every_fee() public {
        if (block.chainid != 99901) return;
        uint256 hold = OFFICE.holdAmount();
        _stock(hold + 1_000e18);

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

        // What floor() really returns for one desk, for checking the publisher's decoder against.
        console.logBytes(abi.encode(OFFICE.floor(0, 250)));
    }

    StockDrop constant DROPS = StockDrop(0xfB5D12210ea54C4801FF4425b487C87b200Ea40C);
    address constant PUBLISHER = 0x1A52A746af4837D9741cf86B753245228F31e581;
    address constant HYPE = address(0);

    /// The other half: the pool paying a desk. Funded in HYPE, a day passes, the publisher commits
    /// 4% of the bucket as a tree of one leaf, the guardian's half hour runs out, and the holder
    /// pulls it with an empty proof - the leaf is the root. Encoded the way tools/publish-drops.mjs
    /// and OpenZeppelin's StandardMerkleTree encode it, so this is also the contract's side of the
    /// agreement with that script.
    function test_a_funded_pool_pays_a_desk_through_a_published_root() public {
        if (block.chainid != 99901) return;

        vm.deal(address(this), 10 ether);
        DROPS.fund{value: 1 ether}(HYPE, 1 ether);
        vm.warp(block.timestamp + 1 days);

        uint256 share = vm.envOr("SHARE", uint256(0.04 ether));
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(HOLDER, HYPE, share))));
        console.logBytes32(leaf);
        address[] memory assets = new address[](1);
        uint256[] memory totals = new uint256[](1);
        totals[0] = DROPS.committed(HYPE) + share;

        vm.prank(PUBLISHER);
        DROPS.publish(leaf, assets, totals);

        // Inside the challenge window the root is not live, so the same claim has nothing to stand on.
        vm.prank(HOLDER);
        vm.expectRevert();
        DROPS.claim(HYPE, share, new bytes32[](0));

        vm.warp(block.timestamp + 31 minutes);
        uint256 before = HOLDER.balance;
        uint256 paidBefore = DROPS.claimed(HYPE);
        vm.prank(HOLDER);
        DROPS.claim(HYPE, share, new bytes32[](0));
        assertEq(HOLDER.balance - before, share, "the holder was not paid the committed share");
        assertEq(DROPS.claimed(HYPE) - paidBefore, share, "the pool's own count disagrees");

        // And only once.
        vm.prank(HOLDER);
        vm.expectRevert();
        DROPS.claim(HYPE, share, new bytes32[](0));
    }

    /// The wrapped xStocks as they exist on Elysium: the canonical bridge's copies of the ERC-4626
    /// wrappers Backed deploys on HyperEVM (wNVDAx 0xa8dd..50D5, wQQQx 0x4C1A..01f7, wSPYx
    /// 0xE7E5..B540), each read back through the gateway from both ends on 4 December 2026.
    address constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address constant WQQQX = 0x9039Ebd84eE2a0e198EB265E692390762995872C;
    address constant WSPYX = 0x437c847644ff22Cbcf0eA56896aA25504Aad93b4;

    /// Tiers 3 to 5, filled. Nothing about a tokenised stock is taken on trust here: the owner
    /// registers it, real shares are moved out of a real holder, funded, published and claimed, and
    /// every hop has to deliver exactly what was sent. A stock that taxed transfers, or screened the
    /// pool or the holder, would fail one of these lines - which is the question to settle before
    /// any money buys one.
    function test_the_three_xstocks_can_be_registered_funded_and_claimed() public {
        if (block.chainid != 99901) return;
        _stockReachesADesk(WNVDAX, 3);
        _stockReachesADesk(WQQQX, 4);
        _stockReachesADesk(WSPYX, 5);
    }

    function _stockReachesADesk(address stock, uint8 tier) internal {
        IERC20 token = IERC20(stock);
        uint256 amount = 0.5 ether;                    // half a share; all three have 18 decimals
        require(token.balanceOf(POOL_MANAGER) >= amount, "the v4 pools no longer hold half a share - move it from elsewhere");

        vm.prank(DROPS.owner());
        DROPS.setAsset(stock, true, tier);
        assertTrue(DROPS.allowed(stock), "the stock was not registered");
        assertEq(DROPS.tierOf(stock), tier, "the stock was registered at the wrong tier");

        vm.prank(POOL_MANAGER);
        token.transfer(address(this), amount);
        assertEq(token.balanceOf(address(this)), amount, "a transfer of the stock did not arrive whole");

        token.approve(address(DROPS), amount);
        uint256 freeBefore = DROPS.unallocated(stock);
        DROPS.fund(stock, amount);
        assertEq(DROPS.unallocated(stock) - freeBefore, amount, "the pool does not count what was funded");

        // A day on, the publisher commits the 4% it commits of any bucket, as a tree of one leaf.
        vm.warp(block.timestamp + 1 days);
        uint256 share = amount * 400 / 10_000;
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(HOLDER, stock, share))));
        address[] memory assets = new address[](1);
        uint256[] memory totals = new uint256[](1);
        assets[0] = stock;
        totals[0] = DROPS.committed(stock) + share;
        vm.prank(PUBLISHER);
        DROPS.publish(leaf, assets, totals);
        vm.warp(block.timestamp + 31 minutes);

        uint256 before = token.balanceOf(HOLDER);
        vm.prank(HOLDER);
        DROPS.claim(stock, share, new bytes32[](0));
        assertEq(token.balanceOf(HOLDER) - before, share, "the holder was not paid the committed shares");
        assertEq(DROPS.unallocated(stock), freeBefore + amount - share, "the bucket's arithmetic is off");
    }
}
