// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";
import {StockDrop} from "../src/StockDrop.sol";

/// env: TOKEN_925 (the $925 contract Pons created), OWNER_ADDRESS, PUBLISHER_ADDRESS,
/// GUARDIAN_ADDRESS. Optional: SEATS (default 200), HOLD_AMOUNT in wei (default 1M, which is
/// 0.1% of a 1,000,000,000 supply).
///
/// The office needs no funding. It emits no token and holds no reward: agents are paid by
/// StockDrop out of a pool funded in USDG, and every $925 fee the office takes is burned.
/// StockDrop is the thing that needs topping up - see contracts/NOTES-reward-math.md.
contract Deploy is Script {
    // Tokenised stocks already live on Robinhood Chain.
    address constant MSFT = 0xe93237C50D904957Cf27E7B1133b510C669c2e74;
    address constant AAPL = 0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9;
    address constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;
    /// Global Dollar, per Paxos and Robinhood's own chain contract list. The pool is funded in this:
    /// the dev tops it up weekly, and the publisher hands it out like any other asset.
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;

    function run() external {
        address token = vm.envAddress("TOKEN_925");
        uint256 seats = vm.envOr("SEATS", uint256(200));
        uint256 hold = vm.envOr("HOLD_AMOUNT", uint256(1_000_000e18)); // 0.1% of a 1B supply

        // Asset, and the desk level it is reserved for. USDG and native ETH sit at tier 1 so the
        // lowest desk on the floor always has something to be paid in and the weekly top-up can be
        // handed out the day it lands. Above that, exactly one asset per level: an upgrade costs 120
        // $925 and buys breadth, so a level that unlocks nothing is a dead purchase, and the app
        // tells the holder what the next level adds.
        //
        // Nothing is registered at tier 5. That is deliberate rather than a gap: the corner office
        // is where new listings land, so anything added after launch goes in through setAsset at
        // tier 5 and the top desk is the first that can be paid in it.
        address[] memory stocks = new address[](5);
        uint8[] memory tiers = new uint8[](5);
        (stocks[0], tiers[0]) = (address(0), 1); // native ETH, so a drop can also be paid in gas
        (stocks[1], tiers[1]) = (USDG, 1);
        (stocks[2], tiers[2]) = (MSFT, 2);
        (stocks[3], tiers[3]) = (AAPL, 3);
        (stocks[4], tiers[4]) = (NVDA, 4);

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
