// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Nine2Five desk mining
/// @notice Nobody deposits. Holding `holdAmount` of $925 qualifies an address for one of `seats`
/// desks on the floor; the desk's level and how worn it is decide the share of each epoch's
/// emission that address earns. Upgrading and refurbishing are the only ways $925 leaves a wallet:
/// half of every fee is burned, half stays here and extends the emission runway.
///
/// There is no owner and no admin key. $925 is a fixed-supply token launched elsewhere (Pons), so
/// this contract cannot mint: it pays out of the balance it was funded with. Lifetime emission is
/// capped at 2 * BASE_EMISSION * HALVING_EPOCHS, and `fund` tops the vault up at any time.
///
/// Appearance and nickname live here too, so the 3D floor can be rendered straight from chain state
/// with no indexer in between.
contract Nine2Five {
    using SafeERC20 for IERC20;

    uint256 public constant EPOCH = 1 days;
    uint8 public constant LEVEL_CAP = 5;
    uint256 public constant ONE = 1e18;

    /// A desk loses 2% of its output per epoch and bottoms out at 35%, which keeps the $925 sink
    /// alive after every desk has reached the level cap.
    uint256 public constant WEAR_PER_EPOCH = 0.02e18;
    uint256 public constant CONDITION_FLOOR = 0.35e18;
    uint256 public constant REFURB_RATE = 1.4e18; // $925 per point of mining power restored

    uint256 public constant BURN_BPS = 5000;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    uint256 public constant BASE_EMISSION = 100_000e18; // per epoch, before any halving
    uint256 public constant HALVING_EPOCHS = 1000;
    /// Every $925 this contract can ever pay out, summed over all halvings.
    uint256 public constant LIFETIME_EMISSION = 2 * BASE_EMISSION * HALVING_EPOCHS;

    uint256 private constant ACC = 1e18; // accumulator precision

    struct Desk {
        uint8 level; // 0 = no seat
        uint8 character;
        uint8 skin;
        uint64 refurbishedAt; // when condition was last 100%
        uint64 settledAt; // last accrual settlement
        bytes32 nickname;
        uint256 accAtSettle;
        uint256 owed; // settled $925 not yet claimed
        uint256 claimed; // lifetime
    }

    /// One row of the floor, for reading the whole office in a single call.
    struct Agent {
        address account;
        uint8 level;
        uint8 character;
        uint8 skin;
        bytes32 nickname;
        uint256 condition;
        uint256 power;
        uint256 pending;
        uint256 claimed;
    }

    IERC20 public immutable token;
    uint64 public immutable startTime;
    uint256 public immutable seats;
    uint256 public immutable holdAmount;

    mapping(address => Desk) public desks;
    address[] public roster;
    mapping(address => uint256) private rosterAt; // 1-indexed, 0 = not seated

    uint256 public totalLevelPower;
    uint256 public accPerPower;
    uint64 public lastAccUpdate;
    uint256 public reserved; // sum of every desk's unclaimed `owed`
    uint256 public burned;

    event Enrolled(address indexed account, uint8 character, uint8 skin, bytes32 nickname);
    event LookChanged(address indexed account, uint8 character, uint8 skin, bytes32 nickname);
    event Upgraded(address indexed account, uint8 level, uint256 cost);
    event Refurbished(address indexed account, uint256 cost);
    event Claimed(address indexed account, uint256 amount);
    event Left(address indexed account);
    event Evicted(address indexed account, address indexed by);
    event Spent(address indexed account, uint256 amount, uint256 burnedAmount);
    event Funded(address indexed from, uint256 amount);

    error BadInput();
    error NoSeat();
    error HasSeat();
    error FloorFull();
    error HoldTooLow();
    error AtLevelCap();
    error NothingToClaim();
    error VaultEmpty();
    error StillQualified();

    constructor(IERC20 token_, uint256 seats_, uint256 holdAmount_) {
        require(address(token_) != address(0) && seats_ > 0 && holdAmount_ > 0, BadInput());
        token = token_;
        seats = seats_;
        holdAmount = holdAmount_;
        startTime = uint64(block.timestamp);
        lastAccUpdate = uint64(block.timestamp);
    }

    // --- the desk ------------------------------------------------------------

    /// Mining power of a desk at full condition. 1-indexed by level.
    function levelPower(uint8 level) public pure returns (uint256) {
        require(level >= 1 && level <= LEVEL_CAP, BadInput());
        uint256[5] memory t = [uint256(1000), 1600, 2560, 4100, 6550];
        return t[level - 1];
    }

    /// $925 to move from `level` to `level + 1`. Reverts at the cap.
    function upgradeCost(uint8 level) public pure returns (uint256) {
        require(level >= 1 && level < LEVEL_CAP, AtLevelCap());
        uint256[4] memory t = [uint256(5_000e18), 12_000e18, 28_000e18, 65_000e18];
        return t[level - 1];
    }

    /// Condition of a desk right now, 1e18 = brand new.
    function condition(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        return d.level == 0 ? 0 : _conditionAt(d.refurbishedAt, block.timestamp);
    }

    /// Effective mining power: level power scaled by condition.
    function power(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        return d.level == 0 ? 0 : levelPower(d.level) * _conditionAt(d.refurbishedAt, block.timestamp) / ONE;
    }

    /// $925 to restore a desk to full condition. Scales with how much power is missing, so a desk
    /// left at the floor costs the most and a fresh one costs nothing.
    function refurbishCost(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        if (d.level == 0) return 0;
        uint256 missing = ONE - _conditionAt(d.refurbishedAt, block.timestamp);
        return levelPower(d.level) * REFURB_RATE * missing / ONE;
    }

    // --- seats ---------------------------------------------------------------

    function claimSeat(uint8 character, uint8 skin, bytes32 nickname) external {
        Desk storage d = desks[msg.sender];
        require(d.level == 0, HasSeat());
        require(roster.length < seats, FloorFull());
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());
        require(nickname != bytes32(0), BadInput());

        _settle(msg.sender); // snapshots the accumulator before this desk starts earning
        d.level = 1;
        d.character = character;
        d.skin = skin;
        d.nickname = nickname;
        d.refurbishedAt = uint64(block.timestamp);
        totalLevelPower += levelPower(1);

        roster.push(msg.sender);
        rosterAt[msg.sender] = roster.length;
        emit Enrolled(msg.sender, character, skin, nickname);
    }

    /// Change character, skin tone or nickname without touching the desk.
    function setLook(uint8 character, uint8 skin, bytes32 nickname) external {
        Desk storage d = desks[msg.sender];
        require(d.level != 0, NoSeat());
        require(nickname != bytes32(0), BadInput());
        d.character = character;
        d.skin = skin;
        d.nickname = nickname;
        emit LookChanged(msg.sender, character, skin, nickname);
    }

    /// Give up the seat. Anything already earned stays claimable.
    function leaveSeat() external {
        require(desks[msg.sender].level != 0, NoSeat());
        _settle(msg.sender);
        _vacate(msg.sender);
        emit Left(msg.sender);
    }

    /// Free the seat of an address that no longer holds enough $925. Permissionless, so the floor
    /// cannot be squatted by wallets that have sold out. Their earned balance stays claimable once
    /// they hold again.
    function evict(address who) external {
        require(desks[who].level != 0, NoSeat());
        require(token.balanceOf(who) < holdAmount, StillQualified());
        _settle(who);
        _vacate(who);
        emit Evicted(who, msg.sender);
    }

    // --- the two sinks -------------------------------------------------------

    function upgrade() external {
        Desk storage d = desks[msg.sender];
        require(d.level != 0, NoSeat());
        require(d.level < LEVEL_CAP, AtLevelCap());
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());

        uint256 cost = upgradeCost(d.level);
        _settle(msg.sender); // earn at the old level right up to this moment
        totalLevelPower = totalLevelPower - levelPower(d.level) + levelPower(d.level + 1);
        d.level += 1;
        _spend(cost);
        emit Upgraded(msg.sender, d.level, cost);
    }

    function refurbish() external {
        Desk storage d = desks[msg.sender];
        require(d.level != 0, NoSeat());
        uint256 cost = refurbishCost(msg.sender);
        require(cost > 0, BadInput());
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());

        _settle(msg.sender); // accrue at the worn condition before resetting it
        d.refurbishedAt = uint64(block.timestamp);
        _spend(cost);
        emit Refurbished(msg.sender, cost);
    }

    // --- payout --------------------------------------------------------------

    function claim() external returns (uint256 amount) {
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());
        _settle(msg.sender);
        Desk storage d = desks[msg.sender];
        amount = d.owed;
        require(amount > 0, NothingToClaim());
        require(token.balanceOf(address(this)) >= amount, VaultEmpty());

        d.owed = 0;
        d.claimed += amount;
        reserved -= amount;
        token.safeTransfer(msg.sender, amount);
        emit Claimed(msg.sender, amount);
    }

    /// Top the emission vault up. Anyone may call it; there is no way to take it back out.
    function fund(uint256 amount) external {
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(msg.sender, amount);
    }

    // --- views ---------------------------------------------------------------

    function epoch() public view returns (uint256) {
        return (block.timestamp - startTime) / EPOCH;
    }

    /// $925 emitted across the whole floor in the current epoch.
    function emissionPerEpoch() public view returns (uint256) {
        uint256 h = epoch() / HALVING_EPOCHS;
        return h > 255 ? 0 : BASE_EMISSION >> h;
    }

    /// $925 on hand that is not already owed to someone.
    function vault() public view returns (uint256) {
        uint256 bal = token.balanceOf(address(this));
        return bal > reserved ? bal - reserved : 0;
    }

    /// Everything an address has earned and not claimed, including the unsettled part.
    function pendingOf(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        if (d.level == 0) return d.owed;
        uint256 raw = levelPower(d.level) * (_accNow() - d.accAtSettle) / ACC;
        return d.owed + raw * _avgCondition(d.refurbishedAt, d.settledAt, block.timestamp) / ONE;
    }

    function seatsTaken() external view returns (uint256) {
        return roster.length;
    }

    /// One slice of the floor, for drawing the office without an indexer.
    function floor(uint256 offset, uint256 limit) external view returns (Agent[] memory out) {
        uint256 n = roster.length;
        if (offset >= n) return new Agent[](0);
        uint256 end = offset + limit > n ? n : offset + limit;
        out = new Agent[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            out[i - offset] = agent(roster[i]);
        }
    }

    function agent(address who) public view returns (Agent memory) {
        Desk storage d = desks[who];
        return Agent({
            account: who,
            level: d.level,
            character: d.character,
            skin: d.skin,
            nickname: d.nickname,
            condition: condition(who),
            power: power(who),
            pending: pendingOf(who),
            claimed: d.claimed
        });
    }

    // --- internal ------------------------------------------------------------

    /// Emission is a fixed schedule in closed form, so a window of any length costs the same gas:
    /// every halving fully passed contributes its whole period, and the current one is pro-rated.
    function _cumEmission(uint256 t) internal view returns (uint256) {
        uint256 elapsed = t - startTime;
        uint256 period = HALVING_EPOCHS * EPOCH;
        uint256 h = elapsed / period;
        if (h > 255) return LIFETIME_EMISSION; // the remainder is dust
        uint256 passed = LIFETIME_EMISSION - (LIFETIME_EMISSION >> h);
        return passed + (BASE_EMISSION >> h) * (elapsed % period) / EPOCH;
    }

    function _accNow() internal view returns (uint256) {
        uint256 p = totalLevelPower;
        if (p == 0 || block.timestamp == lastAccUpdate) return accPerPower;
        return accPerPower + (_cumEmission(block.timestamp) - _cumEmission(lastAccUpdate)) * ACC / p;
    }

    function _updateAcc() internal {
        accPerPower = _accNow();
        lastAccUpdate = uint64(block.timestamp);
    }

    function _conditionAt(uint256 refurbishedAt, uint256 t) internal pure returns (uint256) {
        uint256 wear = WEAR_PER_EPOCH * (t - refurbishedAt) / EPOCH;
        return wear >= ONE - CONDITION_FLOOR ? CONDITION_FLOOR : ONE - wear;
    }

    /// Mean condition across [t0, t1]: a trapezoid over the sloped part and a rectangle once the
    /// desk has bottomed out.
    function _avgCondition(uint256 refurbishedAt, uint256 t0, uint256 t1) internal pure returns (uint256) {
        if (t1 <= t0) return ONE;
        uint256 tFloor = refurbishedAt + (ONE - CONDITION_FLOOR) * EPOCH / WEAR_PER_EPOCH;
        if (t0 >= tFloor) return CONDITION_FLOOR;
        uint256 end = t1 < tFloor ? t1 : tFloor;
        uint256 area = (_conditionAt(refurbishedAt, t0) + _conditionAt(refurbishedAt, end)) * (end - t0) / 2
            + CONDITION_FLOOR * (t1 - end);
        return area / (t1 - t0);
    }

    /// Credit a desk for everything it earned since its last settlement. Called before any change to
    /// its level or condition, so one window always has a single level and a single wear line.
    ///
    /// ponytail: the accumulator is exact on level power, and condition is applied as the window's
    /// mean rather than integrated against a changing denominator. The gap is second order and not
    /// steerable by the caller, since it only moves when *other* desks change. Integrate per desk
    /// only if the floor ever gets large enough for that to matter.
    function _settle(address who) internal {
        _updateAcc();
        Desk storage d = desks[who];
        if (d.level != 0) {
            uint256 raw = levelPower(d.level) * (accPerPower - d.accAtSettle) / ACC;
            if (raw > 0) {
                // Whatever condition shaves off is never credited, so it stays in the vault and
                // lengthens the runway instead of being handed to the rest of the floor.
                uint256 credit = raw * _avgCondition(d.refurbishedAt, d.settledAt, block.timestamp) / ONE;
                d.owed += credit;
                reserved += credit;
            }
        }
        d.accAtSettle = accPerPower;
        d.settledAt = uint64(block.timestamp);
    }

    /// Pull a fee in, burn half, keep half. The kept half is indistinguishable from vault funding,
    /// which is the whole point: the sinks refill the pool everyone is paid from.
    function _spend(uint256 amount) internal {
        token.safeTransferFrom(msg.sender, address(this), amount);
        uint256 burn = amount * BURN_BPS / 10_000;
        burned += burn;
        if (burn > 0) token.safeTransfer(DEAD, burn);
        emit Spent(msg.sender, amount, burn);
    }

    function _vacate(address who) internal {
        Desk storage d = desks[who];
        totalLevelPower -= levelPower(d.level);
        d.level = 0;

        uint256 i = rosterAt[who];
        address last = roster[roster.length - 1];
        roster[i - 1] = last;
        rosterAt[last] = i;
        roster.pop();
        rosterAt[who] = 0;
    }
}
