// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20Mock} from "openzeppelin-contracts/contracts/mocks/token/ERC20Mock.sol";
import {StockDrop} from "../src/StockDrop.sol";

contract StockDropTest is Test {
    /// Mirrors ETH. A public constant is not reachable through the contract type.
    address constant ETH = address(0);

    StockDrop drops;
    ERC20Mock nvda;
    ERC20Mock weth;

    address owner = makeAddr("owner");
    address publisher = makeAddr("publisher");
    address guardian = makeAddr("guardian");
    address ava = makeAddr("ava");
    address noah = makeAddr("noah");

    function setUp() public {
        nvda = new ERC20Mock();
        weth = new ERC20Mock();

        address[] memory assets = new address[](3);
        uint8[] memory tiers = new uint8[](3);
        (assets[0], tiers[0]) = (address(weth), 1); // any seat
        (assets[1], tiers[1]) = (address(nvda), 4); // a trading desk
        (assets[2], tiers[2]) = (ETH, 1);
        drops = new StockDrop(owner, publisher, guardian, assets, tiers);

        nvda.mint(address(this), 10_000e18);
        nvda.approve(address(drops), type(uint256).max);
        drops.fund(address(nvda), 1_000e18);
    }

    // --- merkle helpers ------------------------------------------------------
    // OpenZeppelin's StandardMerkleTree: the leaf is double-hashed, and internal nodes hash their
    // children in sorted order so a proof needs no direction bits.

    function _leaf(address account, address asset, uint256 cumulative) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(account, asset, cumulative))));
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    /// A two-leaf tree, which is all these tests need: the root, and each leaf's one-step proof.
    function _tree(bytes32 a, bytes32 b)
        internal
        pure
        returns (bytes32 root, bytes32[] memory proofA, bytes32[] memory proofB)
    {
        root = _pair(a, b);
        proofA = new bytes32[](1);
        proofA[0] = b;
        proofB = new bytes32[](1);
        proofB[0] = a;
    }

    function _one(address asset, uint256 amount) internal pure returns (address[] memory a, uint256[] memory n) {
        a = new address[](1);
        n = new uint256[](1);
        a[0] = asset;
        n[0] = amount;
    }

    /// Publish a root and let the challenge window pass, which is what a claim needs.
    function _settle(bytes32 root, address asset, uint256 committed) internal {
        (address[] memory a, uint256[] memory n) = _one(asset, committed);
        vm.prank(publisher);
        drops.publish(root, a, n);
        skip(drops.CHALLENGE_DELAY() + 1);
        drops.promote();
    }

    // --- the catalogue -------------------------------------------------------

    function test_constructor_records_assets_and_tiers() public view {
        assertTrue(drops.allowed(address(nvda)));
        assertEq(drops.tierOf(address(nvda)), 4);
        assertEq(drops.tierOf(address(weth)), 1);
        assertEq(drops.tierOf(ETH), 1);
    }

    function test_constructor_rejects_a_mismatched_tier_list() public {
        address[] memory assets = new address[](2);
        uint8[] memory tiers = new uint8[](1);
        vm.expectRevert(StockDrop.BadInput.selector);
        new StockDrop(owner, publisher, guardian, assets, tiers);
    }

    function test_only_the_owner_may_recut_a_tier() public {
        vm.prank(ava);
        vm.expectRevert(StockDrop.Unauthorized.selector);
        drops.setAsset(address(nvda), true, 3);

        vm.prank(owner);
        drops.setAsset(address(nvda), true, 3);
        assertEq(drops.tierOf(address(nvda)), 3);
    }

    function test_funding_an_unlisted_asset_is_refused() public {
        ERC20Mock rogue = new ERC20Mock();
        rogue.mint(address(this), 1e18);
        rogue.approve(address(drops), 1e18);
        vm.expectRevert(StockDrop.NotAllowed.selector);
        drops.fund(address(rogue), 1e18);
    }

    // --- the release cap -----------------------------------------------------

    function test_a_root_may_commit_five_percent_of_the_free_balance_a_day() public {
        skip(1 days);
        (address[] memory a, uint256[] memory n) = _one(address(nvda), 50e18 + 1);
        vm.prank(publisher);
        vm.expectRevert(abi.encodeWithSelector(StockDrop.OverCap.selector, address(nvda)));
        drops.publish(bytes32(uint256(1)), a, n);

        (a, n) = _one(address(nvda), 50e18);
        vm.prank(publisher);
        drops.publish(bytes32(uint256(1)), a, n);
    }

    function test_only_the_publisher_publishes() public {
        skip(1 days);
        (address[] memory a, uint256[] memory n) = _one(address(nvda), 1e18);
        vm.prank(ava);
        vm.expectRevert(StockDrop.Unauthorized.selector);
        drops.publish(bytes32(uint256(1)), a, n);
    }

    function test_assets_must_be_strictly_ascending() public {
        skip(1 days);
        address[] memory a = new address[](2);
        uint256[] memory n = new uint256[](2);
        (a[0], a[1]) = (address(nvda), address(nvda));
        (n[0], n[1]) = (1e18, 2e18);
        vm.prank(publisher);
        vm.expectRevert(StockDrop.BadInput.selector);
        drops.publish(bytes32(uint256(1)), a, n);
    }

    // --- the challenge window ------------------------------------------------

    function test_a_root_is_not_live_until_the_window_passes() public {
        skip(1 days);
        bytes32 leafA = _leaf(ava, address(nvda), 20e18);
        bytes32 leafB = _leaf(noah, address(nvda), 10e18);
        (bytes32 root, bytes32[] memory proofA,) = _tree(leafA, leafB);

        (address[] memory a, uint256[] memory n) = _one(address(nvda), 30e18);
        vm.prank(publisher);
        drops.publish(root, a, n);

        vm.prank(ava);
        vm.expectRevert(StockDrop.BadProof.selector); // the live root is still zero
        drops.claim(address(nvda), 20e18, proofA);

        skip(drops.CHALLENGE_DELAY() + 1);
        vm.prank(ava);
        drops.claim(address(nvda), 20e18, proofA);
        assertEq(nvda.balanceOf(ava), 20e18);
    }

    function test_the_guardian_can_veto_inside_the_window() public {
        skip(1 days);
        (address[] memory a, uint256[] memory n) = _one(address(nvda), 30e18);
        vm.prank(publisher);
        drops.publish(bytes32(uint256(7)), a, n);

        vm.prank(guardian);
        drops.veto();
        assertEq(drops.committed(address(nvda)), 0);
        assertEq(drops.root(), bytes32(0));

        // The vetoed root also gives back the time it consumed, so the next cap is not punished.
        (a, n) = _one(address(nvda), 50e18);
        vm.prank(publisher);
        drops.publish(bytes32(uint256(8)), a, n);
    }

    function test_nobody_else_can_veto_and_not_after_the_window() public {
        skip(1 days);
        (address[] memory a, uint256[] memory n) = _one(address(nvda), 30e18);
        vm.prank(publisher);
        drops.publish(bytes32(uint256(7)), a, n);

        vm.prank(ava);
        vm.expectRevert(StockDrop.Unauthorized.selector);
        drops.veto();

        skip(drops.CHALLENGE_DELAY() + 1);
        vm.prank(guardian);
        vm.expectRevert(StockDrop.NothingToVeto.selector);
        drops.veto();
    }

    // --- claiming ------------------------------------------------------------

    function test_a_claim_pays_the_difference_not_the_total() public {
        skip(1 days);
        bytes32 leafA = _leaf(ava, address(nvda), 20e18);
        bytes32 leafB = _leaf(noah, address(nvda), 10e18);
        (bytes32 root, bytes32[] memory proofA,) = _tree(leafA, leafB);
        _settle(root, address(nvda), 30e18);

        vm.prank(ava);
        drops.claim(address(nvda), 20e18, proofA);
        assertEq(nvda.balanceOf(ava), 20e18);

        vm.prank(ava);
        vm.expectRevert(StockDrop.NothingToClaim.selector);
        drops.claim(address(nvda), 20e18, proofA);

        // A later root raises the cumulative; only the new part is paid.
        skip(1 days);
        bytes32 leafA2 = _leaf(ava, address(nvda), 35e18);
        (bytes32 root2, bytes32[] memory proofA2,) = _tree(leafA2, leafB);
        _settle(root2, address(nvda), 45e18);

        vm.prank(ava);
        drops.claim(address(nvda), 35e18, proofA2);
        assertEq(nvda.balanceOf(ava), 35e18);
    }

    function test_a_forged_amount_is_refused() public {
        skip(1 days);
        bytes32 leafA = _leaf(ava, address(nvda), 20e18);
        bytes32 leafB = _leaf(noah, address(nvda), 10e18);
        (bytes32 root, bytes32[] memory proofA,) = _tree(leafA, leafB);
        _settle(root, address(nvda), 30e18);

        vm.prank(ava);
        vm.expectRevert(StockDrop.BadProof.selector);
        drops.claim(address(nvda), 25e18, proofA);

        // And somebody else cannot spend Ava's leaf.
        vm.prank(noah);
        vm.expectRevert(StockDrop.BadProof.selector);
        drops.claim(address(nvda), 20e18, proofA);
    }

    function test_claims_cannot_exceed_what_was_committed() public {
        skip(1 days);
        bytes32 leafA = _leaf(ava, address(nvda), 30e18);
        bytes32 leafB = _leaf(noah, address(nvda), 30e18);
        (bytes32 root, bytes32[] memory proofA, bytes32[] memory proofB) = _tree(leafA, leafB);
        _settle(root, address(nvda), 50e18); // the tree promises 60, the bucket released 50

        vm.prank(ava);
        drops.claim(address(nvda), 30e18, proofA);
        vm.prank(noah);
        vm.expectRevert(StockDrop.OverCommitted.selector);
        drops.claim(address(nvda), 30e18, proofB);
    }

    /// The tier gate lives in the publisher, not here: this contract will pay a tier-4 asset to
    /// anyone the tree names. The test exists so nobody "fixes" that by reading tierOf in claim -
    /// a drop is earned across an epoch, and a check at claim time gets both ends of it wrong.
    function test_claim_does_not_read_the_tier() public {
        skip(1 days);
        assertEq(drops.tierOf(address(nvda)), 4);
        bytes32 leafA = _leaf(ava, address(nvda), 20e18);
        bytes32 leafB = _leaf(noah, address(nvda), 10e18);
        (bytes32 root, bytes32[] memory proofA,) = _tree(leafA, leafB);
        _settle(root, address(nvda), 30e18);

        vm.prank(ava); // ava has no desk anywhere, let alone a level 4 one
        drops.claim(address(nvda), 20e18, proofA);
        assertEq(nvda.balanceOf(ava), 20e18);
    }

    // --- native ETH ----------------------------------------------------------

    function test_eth_funds_and_pays_out() public {
        vm.deal(address(this), 10 ether);
        drops.fund{value: 4 ether}(ETH, 4 ether);
        skip(1 days);

        bytes32 leafA = _leaf(ava, ETH, 0.1 ether);
        bytes32 leafB = _leaf(noah, ETH, 0.05 ether);
        (bytes32 root, bytes32[] memory proofA,) = _tree(leafA, leafB);
        _settle(root, ETH, 0.15 ether);

        vm.prank(ava);
        drops.claim(ETH, 0.1 ether, proofA);
        assertEq(ava.balance, 0.1 ether);
    }

    function test_eth_funding_must_match_the_value_sent() public {
        vm.deal(address(this), 1 ether);
        vm.expectRevert(StockDrop.BadInput.selector);
        drops.fund{value: 0.5 ether}(ETH, 1 ether);
    }

    // --- the way out ---------------------------------------------------------

    function test_withdraw_waits_and_can_be_cancelled() public {
        vm.prank(owner);
        uint256 id = drops.proposeWithdraw(address(nvda), 100e18, owner);

        vm.prank(owner);
        vm.expectRevert(StockDrop.NotReady.selector);
        drops.executeWithdraw(id);

        vm.prank(owner);
        drops.cancelWithdraw(id);
        skip(drops.WITHDRAW_DELAY() + 1);
        vm.prank(owner);
        vm.expectRevert(StockDrop.NotReady.selector);
        drops.executeWithdraw(id);
    }

    function test_withdraw_cannot_take_what_is_owed_to_someone() public {
        skip(1 days);
        bytes32 leafA = _leaf(ava, address(nvda), 30e18);
        bytes32 leafB = _leaf(noah, address(nvda), 20e18);
        (bytes32 root,,) = _tree(leafA, leafB);
        _settle(root, address(nvda), 50e18);

        vm.prank(owner);
        uint256 id = drops.proposeWithdraw(address(nvda), 960e18, owner);
        skip(drops.WITHDRAW_DELAY() + 1);
        vm.prank(owner);
        vm.expectRevert(StockDrop.OverUnallocated.selector);
        drops.executeWithdraw(id);

        // 950 is exactly what is left once the committed 50 is set aside.
        vm.prank(owner);
        id = drops.proposeWithdraw(address(nvda), 950e18, owner);
        skip(drops.WITHDRAW_DELAY() + 1);
        vm.prank(owner);
        drops.executeWithdraw(id);
        assertEq(nvda.balanceOf(owner), 950e18);
    }

    receive() external payable {}
}
