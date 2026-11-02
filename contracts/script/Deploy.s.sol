// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {Nine2Five} from "../src/Nine2Five.sol";
import {StockDrop} from "../src/StockDrop.sol";

/// env: TOKEN_925 (the $925 contract Pons created), OWNER_ADDRESS, PUBLISHER_ADDRESS,
/// GUARDIAN_ADDRESS. Optional: SEATS (default 200), HOLD_AMOUNT in wei (default 5M, which is
/// 0.5% of a 1,000,000,000 supply).
///
/// After deploying, the office still needs funding: approve $925 to it and call fund(). The
/// schedule can pay out at most Nine2Five.LIFETIME_EMISSION in total, so anything less than that
/// shortens the runway rather than breaking anything.
contract Deploy is Script {
    // Tokenised stocks already live on Robinhood Chain.
    address constant MSFT = 0xe93237C50D904957Cf27E7B1133b510C669c2e74;
    address constant AAPL = 0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9;
    address constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;

    function run() external {
        address token = vm.envAddress("TOKEN_925");
        uint256 seats = vm.envOr("SEATS", uint256(200));
        uint256 hold = vm.envOr("HOLD_AMOUNT", uint256(5_000_000e18));

        address[] memory stocks = new address[](4);
        stocks[0] = address(0); // native ETH, so a drop can also be paid in gas
        stocks[1] = MSFT;
        stocks[2] = AAPL;
        stocks[3] = NVDA;

        vm.startBroadcast();
        Nine2Five office = new Nine2Five(IERC20(token), seats, hold);
        StockDrop drops = new StockDrop(
            vm.envAddress("OWNER_ADDRESS"),
            vm.envAddress("PUBLISHER_ADDRESS"),
            vm.envAddress("GUARDIAN_ADDRESS"),
            stocks
        );
        vm.stopBroadcast();

        console.log("Nine2Five", address(office));
        console.log("StockDrop", address(drops));
        console.log("seats", seats);
        console.log("hold", hold);
    }
}
