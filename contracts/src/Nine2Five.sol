// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Nine2Five desk mining
/// @notice Nobody deposits. Holding `holdAmount` of $925 qualifies an address for one of `seats`
/// desks on the floor. A desk has two levers and they do different jobs:
///
///   - the **card** decides how fast it mines. Mining power is the card's power scaled by how worn
///     the desk is, and that is the whole of an address's share of each epoch's drop.
///   - the **level** decides what it is allowed to be paid in. Nothing here reads it; it is the tier
///     `StockDrop` filters its assets by, so level 1 draws USDC and level 5 draws the whole
///     catalogue. Level never changes how much an agent earns, only the shape of it.
///
/// That split is deliberate. Power is zero-sum - when everyone upgrades, everyone's share returns to
/// where it started - so a lever that only sells power is a treadmill. Breadth is not zero-sum: a
/// level 4 desk paid in an equity takes nothing from the desk beside it.
///
/// **This contract pays nothing.** It mints no token and holds no reward: agents are paid in real
/// assets by `StockDrop`, out of a pool funded in USDC, split by the mining power recorded here.
/// What this contract does is decide who is at a desk, how fast it runs and what it may be paid in -
/// and destroy $925.
///
/// Every fee is burned outright. Fitting a card, levelling up and refurbishing are the only ways
/// $925 leaves a wallet, and all of it goes to the dead address. Nothing accrues here, nothing is
/// held here, and there is nothing to withdraw: this contract's only effect on supply is downward.
///
/// There is no owner and no admin key.
///
/// Appearance and nickname live here too, so the 3D floor can be rendered straight from chain state
/// with no indexer in between.
contract Nine2Five {
    using SafeERC20 for IERC20;

    uint256 public constant EPOCH = 1 days;
    uint8 public constant LEVEL_CAP = 5;
    uint8 public constant CARD_CAP = 3;
    uint256 public constant ONE = 1e18;

    /// A desk wears out and bottoms out at 35%, which keeps the $925 sink alive after every desk has
    /// reached the cap. How fast it wears is the card's: the fast cards run hot.
    uint256 public constant CONDITION_FLOOR = 0.35e18;
    /// $925 per point of mining power restored. Set so a full cycle of upkeep costs about what the
    /// card itself did - the top card wears out in three weeks and refurbishing it from the floor
    /// is roughly its own price again. Any higher and upkeep is the only decision in the game.
    uint256 public constant REFURB_RATE = 0.18e18;

    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    struct Desk {
        uint8 level; // 0 = no seat; 1..LEVEL_CAP is the asset tier StockDrop reads
        uint8 card; // 0..CARD_CAP-1, and the only thing that decides mining power
        uint8 character;
        uint8 skin;
        uint64 refurbishedAt; // when condition was last 100%, re-anchored when a card is fitted
        bytes32 nickname;
    }

    /// One row of the floor, for reading the whole office in a single call.
    struct Agent {
        address account;
        uint8 level;
        uint8 card;
        uint8 character;
        uint8 skin;
        bytes32 nickname;
        uint256 condition;
        uint256 power;
    }

    IERC20 public immutable token;
    uint64 public immutable startTime;
    uint256 public immutable seats;
    uint256 public immutable holdAmount;

    mapping(address => Desk) public desks;
    address[] public roster;
    mapping(address => uint256) private rosterAt; // 1-indexed, 0 = not seated

    uint256 public totalCardPower;
    uint256 public burned;

    event Enrolled(address indexed account, uint8 character, uint8 skin, bytes32 nickname);
    event LookChanged(address indexed account, uint8 character, uint8 skin, bytes32 nickname);
    event Upgraded(address indexed account, uint8 level, uint256 cost);
    event CardFitted(address indexed account, uint8 card, uint256 cost);
    event Refurbished(address indexed account, uint256 cost);
    event Left(address indexed account);
    event Evicted(address indexed account, address indexed by);
    event Burned(address indexed account, uint256 amount);

    error BadInput();
    error NoSeat();
    error HasSeat();
    error FloorFull();
    error HoldTooLow();
    error AtLevelCap();
    error StillQualified();

    constructor(IERC20 token_, uint256 seats_, uint256 holdAmount_) {
        require(address(token_) != address(0) && seats_ > 0 && holdAmount_ > 0, BadInput());
        token = token_;
        seats = seats_;
        holdAmount = holdAmount_;
        startTime = uint64(block.timestamp);
    }

    // --- the card: how fast a desk mines -------------------------------------

    /// Mining power of a card at full condition. A faster card earns more, wears the desk out
    /// quicker and costs more to keep in condition, so the top card is not simply the right answer.
    function cardPower(uint8 card) public pure returns (uint256) {
        require(card < CARD_CAP, BadInput());
        uint256[3] memory t = [uint256(1000), 1450, 2100];
        return t[card];
    }

    /// $925 to fit a card. The card every desk starts with is free; it cannot be sold back.
    ///
    /// Both paid cards cost the same on purpose. What separates them is upkeep: the Arbiter mines
    /// 1.45x the Quant but wears 1.87x as fast, so the slower card is the more efficient one and
    /// the choice is whether you can carry the running cost, not whether you can afford the box.
    function cardCost(uint8 card) public pure returns (uint256) {
        require(card < CARD_CAP, BadInput());
        uint256[3] memory t = [uint256(0), 240e18, 240e18];
        return t[card];
    }

    /// Condition lost per epoch, per card.
    function cardWear(uint8 card) public pure returns (uint256) {
        require(card < CARD_CAP, BadInput());
        uint256[3] memory t = [uint256(0.02e18), 0.024e18, 0.0394e18];
        return t[card];
    }

    // --- the level: what a desk may be paid in -------------------------------

    /// $925 to move from `level` to `level + 1`. Reverts at the cap. This buys a licence tier, not
    /// power: see the note on the contract. Flat, because every step buys the same kind of thing -
    /// one more row on the list of assets this desk may be paid in.
    function upgradeCost(uint8 level) public pure returns (uint256) {
        require(level >= 1 && level < LEVEL_CAP, AtLevelCap());
        uint256[4] memory t = [uint256(120e18), 120e18, 120e18, 120e18];
        return t[level - 1];
    }

    // --- the desk ------------------------------------------------------------

    /// Condition of a desk right now, 1e18 = brand new.
    function condition(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        return d.level == 0 ? 0 : _conditionAt(d.refurbishedAt, cardWear(d.card), block.timestamp);
    }

    /// Power a desk would mine at full condition.
    function ratedPower(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        return d.level == 0 ? 0 : cardPower(d.card);
    }

    /// Effective mining power: the card's power scaled by condition. This is the number the drop
    /// publisher splits each epoch's pool by.
    function power(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        if (d.level == 0) return 0;
        return cardPower(d.card) * _conditionAt(d.refurbishedAt, cardWear(d.card), block.timestamp) / ONE;
    }

    /// $925 to restore a desk to full condition. Scales with how much power is missing, so a desk
    /// left at the floor costs the most, a fresh one costs nothing, and a fast card costs more.
    function refurbishCost(address who) public view returns (uint256) {
        Desk storage d = desks[who];
        if (d.level == 0) return 0;
        uint256 missing = ONE - _conditionAt(d.refurbishedAt, cardWear(d.card), block.timestamp);
        return cardPower(d.card) * REFURB_RATE * missing / ONE;
    }

    // --- seats ---------------------------------------------------------------

    function claimSeat(uint8 character, uint8 skin, bytes32 nickname) external {
        Desk storage d = desks[msg.sender];
        require(d.level == 0, HasSeat());
        require(roster.length < seats, FloorFull());
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());
        require(nickname != bytes32(0), BadInput());

        d.level = 1;
        d.card = 0;
        d.character = character;
        d.skin = skin;
        d.nickname = nickname;
        d.refurbishedAt = uint64(block.timestamp);
        totalCardPower += cardPower(0);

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

    /// Give up the seat. Drops already committed to this address stay claimable from StockDrop:
    /// nothing about a published root depends on still being seated.
    function leaveSeat() external {
        require(desks[msg.sender].level != 0, NoSeat());
        _vacate(msg.sender);
        emit Left(msg.sender);
    }

    /// Free the seat of an address that no longer holds enough $925. Permissionless, so the floor
    /// cannot be squatted by wallets that have sold out.
    function evict(address who) external {
        require(desks[who].level != 0, NoSeat());
        require(token.balanceOf(who) < holdAmount, StillQualified());
        _vacate(who);
        emit Evicted(who, msg.sender);
    }

    // --- the three sinks -----------------------------------------------------

    /// Buy the next asset tier. It changes nothing about how fast this desk mines.
    function upgrade() external {
        Desk storage d = desks[msg.sender];
        require(d.level != 0, NoSeat());
        require(d.level < LEVEL_CAP, AtLevelCap());
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());

        uint256 cost = upgradeCost(d.level);
        d.level += 1;
        _burn(cost);
        emit Upgraded(msg.sender, d.level, cost);
    }

    function fitCard(uint8 card) external {
        Desk storage d = desks[msg.sender];
        require(d.level != 0, NoSeat());
        require(card < CARD_CAP && card != d.card, BadInput());
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());

        // Carry the condition the desk is actually in across to the new card's wear line. Leaving
        // `refurbishedAt` alone would re-read the same instant against a different slope: a faster
        // card would jump the desk toward the floor, a slower one would hand back condition nobody
        // paid for.
        //
        // ponytail: the clamp cannot bite on a real chain, where block.timestamp is ~1.7e9 and the
        // longest possible look-back is 32.5 days. It is here so a test chain starting at timestamp
        // 1 cannot underflow.
        uint256 cond = _conditionAt(d.refurbishedAt, cardWear(d.card), block.timestamp);
        uint256 back = (ONE - cond) * EPOCH / cardWear(card);
        d.refurbishedAt = uint64(block.timestamp > back ? block.timestamp - back : 0);

        totalCardPower = totalCardPower - cardPower(d.card) + cardPower(card);
        d.card = card;

        uint256 cost = cardCost(card);
        if (cost > 0) _burn(cost);
        emit CardFitted(msg.sender, card, cost);
    }

    function refurbish() external {
        Desk storage d = desks[msg.sender];
        require(d.level != 0, NoSeat());
        uint256 cost = refurbishCost(msg.sender);
        require(cost > 0, BadInput());
        require(token.balanceOf(msg.sender) >= holdAmount, HoldTooLow());

        d.refurbishedAt = uint64(block.timestamp);
        _burn(cost);
        emit Refurbished(msg.sender, cost);
    }

    // --- views ---------------------------------------------------------------

    /// Which epoch the office is in. The drop publisher draws once per epoch against this.
    function epoch() public view returns (uint256) {
        return (block.timestamp - startTime) / EPOCH;
    }

    function seatsTaken() external view returns (uint256) {
        return roster.length;
    }

    /// One slice of the floor, for drawing the office and for splitting a drop, without an indexer.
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
            card: d.card,
            character: d.character,
            skin: d.skin,
            nickname: d.nickname,
            condition: condition(who),
            power: power(who)
        });
    }

    // --- internal ------------------------------------------------------------

    function _conditionAt(uint256 refurbishedAt, uint256 wearRate, uint256 t) internal pure returns (uint256) {
        uint256 wear = wearRate * (t - refurbishedAt) / EPOCH;
        return wear >= ONE - CONDITION_FLOOR ? CONDITION_FLOOR : ONE - wear;
    }

    /// Every fee goes straight to the dead address. It never touches this contract's balance, so
    /// there is nothing here to withdraw, nothing to account for and no way for a fee to be
    /// anything other than destroyed.
    function _burn(uint256 amount) internal {
        burned += amount;
        token.safeTransferFrom(msg.sender, DEAD, amount);
        emit Burned(msg.sender, amount);
    }

    function _vacate(address who) internal {
        Desk storage d = desks[who];
        totalCardPower -= cardPower(d.card);
        d.level = 0;
        d.card = 0;

        uint256 i = rosterAt[who];
        address last = roster[roster.length - 1];
        roster[i - 1] = last;
        rosterAt[last] = i;
        roster.pop();
        rosterAt[who] = 0;
    }
}
