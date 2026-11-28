// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";
import {StockDrop} from "../src/StockDrop.sol";

/// env: TOKEN_925 (the $925 contract Montra created), OWNER_ADDRESS, PUBLISHER_ADDRESS,
/// GUARDIAN_ADDRESS. Optional: SEATS (default 200), HOLD_AMOUNT in wei (default 1M, which is
/// 0.1% of a 1,000,000,000 supply).
///
/// That 1B is a **choice made at launch, not a given**: Montra offers 1B, 10B, 100B or 1T. Pick
/// anything but 1B and this default is wrong by an order of magnitude or more, and it is immutable
/// once deployed. Set HOLD_AMOUNT explicitly if the launch supply is not 1B.
///
/// The office needs no funding. It emits no token and holds no reward: agents are paid by
/// StockDrop out of a pool funded in USDC, and every $925 fee the office takes is burned.
/// StockDrop is the thing that needs topping up - see contracts/NOTES-reward-math.md.
contract Deploy is Script {
    /// Elysium's USDC. Taken from Kinetiq's contract-addresses page and then verified on chain
    /// (symbol USDC, 6 decimals) rather than found by an explorer token search, because look-alike
    /// tokens exist and Kinetiq warns about them in its own docs. The pool is funded in this: the
    /// dev tops it up weekly, and the publisher hands it out like any other asset.
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;

    function run() external {
        address token = vm.envAddress("TOKEN_925");
        uint256 seats = vm.envOr("SEATS", uint256(200));
        uint256 hold = vm.envOr("HOLD_AMOUNT", uint256(1_000_000e18)); // 0.1% of a 1B supply

        // Asset, and the desk level it is reserved for.
        //
        // The ladder is laddered by **funding source**, which works only because each source happens
        // to arrive as a different asset:
        //
        //   tier 1  USDC  - the dev's own weekly top-up. Every desk on the floor is eligible, so the
        //                   lowest desk always has something to be paid in the day a top-up lands.
        //   tier 2  HYPE  - the creator fee $925 earns on Montra, which accrues in HYPE and needs no
        //                   conversion to enter the pool. A level-1 desk is paid dollars; a level-2
        //                   desk is also paid an asset that can move. That is what 120 $925 buys.
        //
        // Tiers 3 to 5 launch empty, held for revenue sources that do not exist yet. That is three
        // of the four upgrade steps buying nothing today - see docs/MIGRATION-elysium.md section 3.1.
        //
        // The equities these tiers were originally written for are reachable, just not directly:
        // xStocks are wrapped as ERC-20 on HyperEVM, and Elysium's ERC-20 gateway accepts standard
        // HyperEVM ERC-20s permissionlessly. So tiers 3+ fill through `setAsset` with no redeploy.
        //
        // One honesty note for whoever reads this next: the source-per-tier story is narrative, not
        // mechanism. Buckets here are keyed by asset, not by who funded them, so USDC from the
        // creator fee and USDC from the dev land in the same bucket. Nothing enforces the split.
        address[] memory stocks = new address[](2);
        uint8[] memory tiers = new uint8[](2);
        (stocks[0], tiers[0]) = (USDC, 1);
        (stocks[1], tiers[1]) = (address(0), 2); // native HYPE, so a drop can also be paid in gas

        vm.startBroadcast();
        Nine2Five office = new Nine2Five(IERC20(token), seats, hold);
        StockDrop drops = new StockDrop(
            vm.envAddress("OWNER_ADDRESS"),
            vm.envAddress("PUBLISHER_ADDRESS"),
            vm.envAddress("GUARDIAN_ADDRESS"),
            stocks,
            tiers
        );
        vm.stopBroadcast();

        console.log("Nine2Five", address(office));
        console.log("StockDrop", address(drops));
        console.log("seats", seats);
        console.log("hold", hold);
    }
}
