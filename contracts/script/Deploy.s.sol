// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";
import {StockDrop} from "../src/StockDrop.sol";

/// env: TOKEN_925 (the $925 contract Montra created), OWNER_ADDRESS, PUBLISHER_ADDRESS,
/// GUARDIAN_ADDRESS. Optional: SEATS (default 200), HOLD_AMOUNT in wei (default 1M, which is
/// 0.1% of a 1,000,000,000 supply - the supply Montra fixes every launch at).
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

        // Asset, and the desk level it is reserved for. USDC and native HYPE sit at tier 1 so the
        // lowest desk on the floor always has something to be paid in and the weekly top-up can be
        // handed out the day it lands.
        //
        // Tiers 2 to 5 launch empty, and that is a real change from the Robinhood Chain plan rather
        // than an oversight. Those tiers pay in tokenised equities, which do exist in the
        // Hyperliquid ecosystem - xStocks on HyperCore spot, with EQX bringing more - but they live
        // on HyperCore, the order book, and not as ERC-20s on Elysium. StockDrop transfers ERC-20s,
        // so there is nothing here for it to send yet.
        //
        // This is safe to deploy into because the catalogue was always meant to grow: `setAsset` is
        // owner-callable and tier 5 was deliberately left empty for post-launch listings. The day
        // an ERC-20 equity exists on Elysium it is registered the same way. Until then an upgrade
        // still buys a larger share of the same two assets, and src/mining.js must say so - a level
        // sold as unlocking a ticker that cannot be paid out is a dead purchase.
        address[] memory stocks = new address[](2);
        uint8[] memory tiers = new uint8[](2);
        (stocks[0], tiers[0]) = (address(0), 1); // native HYPE, so a drop can also be paid in gas
        (stocks[1], tiers[1]) = (USDC, 1);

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
