// Elysium access: the office contract, the $925 token, and the stock drops.
//
// Everything here is optional. Until the token is launched on Montra and the addresses below are
// filled in, `configured()` is false and the interface keeps running on sample data. Override any
// address for testing with ?office=0x..&token=0x..&drops=0x.. so a deployment can be pointed at
// without a rebuild.
import {
  createPublicClient, createWalletClient, custom, defineChain, erc20Abi, http,
  parseAbi, hexToString, stringToHex, zeroAddress, formatUnits,
} from 'viem';

// Kinetiq's L2 on Hyperliquid: an Arbitrum Orbit chain settling to HyperEVM, gas paid in HYPE.
//
// 99901 is this chain. 999 and 998 are HyperEVM mainnet and testnet - the chain Elysium settles
// *to*, not Elysium - and 1338/1339 belong to an unrelated chain that is also called Elysium.
// Three different things answer to the name, so the id is the only safe way to say which.
//
// This public RPC is shared by every user of the network. Anything the app depends on should go
// through a paid endpoint; verified live at block 11,732,520.
export const elysium = defineChain({
  id: 99901,
  name: 'Elysium',
  nativeCurrency: { name: 'Hyperliquid', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.elysium.kinetiq.xyz'] } },
  blockExplorers: { default: { name: 'Elysium Explorer', url: 'https://elysium.kinetiq.xyz/explorer' } },
  // From Kinetiq's contract-addresses page; the code at this address was read on 4 December 2026.
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
});

const DEPLOYED = {
  office: '0x18549BA5E65190d4254CE9184E24b78F54ad9333',
  token: '0x1928E398cfEEC8479CAC7cAa901cBf6bf25ab2b1',   // $925, created by Montra at launch
  drops: '0xfB5D12210ea54C4801FF4425b487C87b200Ea40C',
};

// Guarded so this module can be imported outside a browser: the checks exercise the pure helpers
// below without standing a page up, and an address override from the URL is not worth a hard
// dependency on there being a URL.
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const onOwnMachine = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const pick = (key) => {
  const q = params.get(key);
  if (!/^0x[0-9a-fA-F]{40}$/.test(q ?? '')) return DEPLOYED[key];
  // A link may always switch the chain off - the zero address is the sample floor, which is what
  // the landing's hero and the checks ask for. Pointing the app at a different contract is for a
  // developer's own machine only: on the live site that would be a link that asks a visitor's
  // wallet to approve $925 to a stranger's address.
  return onOwnMachine || /^0x0{40}$/.test(q) ? q : DEPLOYED[key];
};
export const ADDRESS = { office: pick('office'), token: pick('token'), drops: pick('drops') };

/// True once the office contract exists, which is what switches the interface from sample data to
/// chain state.
export const configured = () => ADDRESS.office !== zeroAddress;

export const explore = (hashOrAddress) =>
  `${elysium.blockExplorers.default.url}/${hashOrAddress.length > 42 ? 'tx' : 'address'}/${hashOrAddress}`;

export const officeAbi = parseAbi([
  'function claimSeat(uint8 character, uint8 skin, bytes32 nickname)',
  'function setLook(uint8 character, uint8 skin, bytes32 nickname)',
  'function leaveSeat()',
  'function upgrade()',
  'function fitCard(uint8 card)',
  'function refurbish()',
  'function epoch() view returns (uint256)',
  'function burned() view returns (uint256)',
  'function seats() view returns (uint256)',
  'function seatsTaken() view returns (uint256)',
  'function holdAmount() view returns (uint256)',
  'function totalCardPower() view returns (uint256)',
  'function startTime() view returns (uint64)',
  'function upgradeCost(uint8 level) pure returns (uint256)',
  'function cardPower(uint8 card) pure returns (uint256)',
  'function cardCost(uint8 card) pure returns (uint256)',
  'function cardWear(uint8 card) pure returns (uint256)',
  'function ratedPower(address who) view returns (uint256)',
  'function refurbishCost(address who) view returns (uint256)',
  'function agent(address who) view returns ((address account, uint8 level, uint8 card, uint8 character, uint8 skin, bytes32 nickname, uint256 condition, uint256 power))',
  'function floor(uint256 offset, uint256 limit) view returns ((address account, uint8 level, uint8 card, uint8 character, uint8 skin, bytes32 nickname, uint256 condition, uint256 power)[])',
  'error HoldTooLow()',
  'error FloorFull()',
  'error HasSeat()',
  'error NoSeat()',
  'error AtLevelCap()',
  'error StillQualified()',
  'error BadInput()',
]);

export const dropsAbi = parseAbi([
  'function root() view returns (bytes32)',
  'function tierOf(address asset) view returns (uint8)',
  'function allowed(address asset) view returns (bool)',
  'function unallocated(address asset) view returns (uint256)',
  'function committed(address asset) view returns (uint256)',
  'function claimedBy(address account, address asset) view returns (uint256)',
  'function claim(address asset, uint256 cumulative, bytes32[] proof)',
  'error BadProof()',
  'error NothingToClaim()',
]);

// Reads made in the same tick travel as one Multicall3 request. The public RPC answers a burst of
// separate requests with 429s - a page load was a dozen of them, and a refused one left the pool
// reading zero - so the page asks once instead.
export const publicClient = createPublicClient({ chain: elysium, transport: http(), batch: { multicall: true } });

// --- nicknames --------------------------------------------------------------
// The contract stores a nickname as one word of storage, so it round-trips through bytes32.
export const toNickname = (s) => stringToHex(s.slice(0, 31), { size: 32 });
export const fromNickname = (b) => {
  try { return hexToString(b, { size: 32 }).replace(/\0+$/, ''); } catch { return ''; }
};

// --- reads ------------------------------------------------------------------
const read = (functionName, args = []) =>
  publicClient.readContract({ address: ADDRESS.office, abi: officeAbi, functionName, args });

/// $925 held by an address. Reads 0 rather than throwing while the token does not exist yet.
export async function held(account) {
  if (ADDRESS.token === zeroAddress) return 0n;
  try {
    return await publicClient.readContract({
      address: ADDRESS.token, abi: erc20Abi, functionName: 'balanceOf', args: [account],
    });
  } catch { return 0n; }
}

export const tokens = (wei) => Number(formatUnits(wei, 18));

/// Network-wide figures for the top bar.
export async function readProtocol() {
  const [epoch, burned, seats, seatsTaken, totalPower, holdAmount, startTime] = await Promise.all([
    read('epoch'), read('burned'),
    read('seats'), read('seatsTaken'), read('totalCardPower'), read('holdAmount'), read('startTime'),
  ]);
  return { epoch, burned, seats, seatsTaken, totalPower, holdAmount, startTime };
}

/// Every desk on the floor, paged so a full office is one or two calls rather than one per agent.
export async function readFloor(page = 250) {
  const out = [];
  for (let offset = 0n; ; offset += BigInt(page)) {
    const rows = await read('floor', [offset, BigInt(page)]);
    out.push(...rows.map((r) => ({ ...r, nickname: fromNickname(r.nickname) })));
    if (rows.length < page) return out;
  }
}

export async function readAgent(account) {
  const r = await read('agent', [account]);
  return { ...r, nickname: fromNickname(r.nickname) };
}

/// What the reward pool holds, bucket by bucket: USDC (tier 1, every desk) and HYPE (tier 2).
/// `usdc` and `hype` are what nobody has been promised yet, which is what the floor still shares.
/// `toppedUsd` is everything ever paid in, in dollars: unallocated plus committed is balance plus
/// claimed, so it only ever goes up.
// ponytail: HYPE is priced off Uniswap v3's WHYPE/USDC pool on Elysium - one more read on the RPC
// this page already uses, rather than a third party on every visit. That pool is thin (about $160
// a side on 4 December 2026), so a single trade nudges the dollar figure. It only prices a display:
// desks are paid in HYPE itself. Read the deeper v4 pool through StateView if it gets jumpy.
const POOL_USDC = '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65';
const HYPE_USDC_POOL = '0xDa1D723b149736fD1D33373D5596612070c9eFBc';   // token0 USDC, token1 WHYPE
const slot0Abi = parseAbi(['function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)']);
export async function readPool() {
  if (ADDRESS.drops === zeroAddress) return { usdc: 0, hype: 0, hypeUsd: 0, toppedUsd: 0 };
  const drops = (functionName, asset) => publicClient.readContract({ address: ADDRESS.drops, abi: dropsAbi, functionName, args: [asset] });
  const [usdcFree, hypeFree, usdcOwed, hypeOwed, slot] = await Promise.all([
    drops('unallocated', POOL_USDC), drops('unallocated', zeroAddress), drops('committed', POOL_USDC), drops('committed', zeroAddress),
    // A price that cannot be read leaves HYPE uncounted rather than taking the dollar bucket down with it.
    publicClient.readContract({ address: HYPE_USDC_POOL, abi: slot0Abi, functionName: 'slot0' }).catch(() => null),
  ]);
  // sqrtPriceX96 squared is raw WHYPE per raw USDC, and twelve decimals separate the two tokens.
  const perUsdc = slot ? (Number(slot[0]) / 2 ** 96) ** 2 : 0;
  const hypeUsd = perUsdc > 0 ? 1e12 / perUsdc : 0;
  const usdc = Number(formatUnits(usdcFree, 6));
  const hype = Number(formatUnits(hypeFree, 18));
  return {
    usdc, hype, hypeUsd,
    toppedUsd: usdc + Number(formatUnits(usdcOwed, 6)) + (hype + Number(formatUnits(hypeOwed, 18))) * hypeUsd,
  };
}

// --- the creator fee on Montra ------------------------------------------------
// $925 trades in a Uniswap v4 pool behind Montra's hook, which keeps the creator's share of every
// trade's fee in HYPE. It moves in three steps, and each can be read: the hook holds what has
// accrued (`tab` plus `pendingCreator`); `distribute()` moves that to this pool's splitter, where
// it waits as `totalOwed`; and each recipient collects their share, which the splitter logs.
//
// Montra documents none of this. The splitter is what the hook's own `recipientOf(pool)` returns,
// the function names were recovered from the two contracts' bytecode, and the sum was checked
// against the splitter's Distributed events on 3 December 2026: 2.7248 HYPE distributed, 1.6040 of
// it collected and 1.1208 still owed. If Montra redeploys, this section reads nothing and says so.
const MONTRA_HOOK = '0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec';
const MONTRA_POOL = '0xf8672086b5d466d85bae6fee55b70419efeead1ebae629beb4dcf4d70b358055';
const MONTRA_SPLITTER = '0x01cf8ee0e285e15f831c772d4aa944339638ae94';
const SPLITTER_BORN = 15551543n;   // the block the splitter was initialised in
const montraAbi = parseAbi([
  'function tab(bytes32 pool) view returns (uint256)',
  'function pendingCreator(bytes32 pool) view returns (uint256)',
  'function totalOwed() view returns (uint256)',
  'event Collected(address indexed recipient, address indexed to, uint256 amount)',
]);

/// HYPE the token has earned in creator fees on Montra: what its recipients have already
/// collected, what is still waiting for them, and the two together.
export async function readCreatorFees() {
  const hype = (wei) => Number(formatUnits(wei, 18));
  const [tab, pending, owed] = await Promise.all([
    publicClient.readContract({ address: MONTRA_HOOK, abi: montraAbi, functionName: 'tab', args: [MONTRA_POOL] }),
    publicClient.readContract({ address: MONTRA_HOOK, abi: montraAbi, functionName: 'pendingCreator', args: [MONTRA_POOL] }),
    publicClient.readContract({ address: MONTRA_SPLITTER, abi: montraAbi, functionName: 'totalOwed' }),
  ]);
  // ponytail: one getLogs from the splitter's first block. The public RPC took a 5,000,000-block
  // range when this was written; at ten blocks a second that is under a week. If it ever refuses,
  // `collected` is null and the caller shows only what is waiting - page the range, or use an
  // indexer, then.
  const collected = await publicClient.getLogs({
    address: MONTRA_SPLITTER, event: montraAbi.find((x) => x.name === 'Collected'), fromBlock: SPLITTER_BORN, toBlock: 'latest',
  }).then((logs) => hype(logs.reduce((sum, l) => sum + l.args.amount, 0n))).catch(() => null);
  const waiting = hype(tab + pending + owed);
  return { collected, waiting, earned: waiting + (collected ?? 0) };
}

// --- the terminal watcher ---------------------------------------------------

/// A holder's key for `public/watch.mjs`: their own public address, base64url'd so it is short
/// enough to paste. It is deliberately not a secret and deliberately not a private key - the
/// watcher only ever reads, and nothing in this project will ever ask for a key that can sign.
export function watchKey(address) {
  const bytes = Uint8Array.from(String(address).replace(/^0x/, '').match(/../g).map((h) => parseInt(h, 16)));
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `n25_${b64}`;
}

/// The one line a holder pastes into a terminal. The script is served from this origin, so it is
/// always the build that matches the contracts the page is pointed at.
export const watchCommand = (address) =>
  `curl -fsSL ${location.origin}/watch.mjs -o watch.mjs && node watch.mjs ${watchKey(address)} ${location.origin}`;

// --- stock drops ------------------------------------------------------------
// The publisher writes every proof to a static file, so claiming needs no server: the page fetches
// it, asks the contract what each asset has already paid this address, and the difference is what
// is still owed. See tools/publish-drops.mjs.

/// The tickers the drops can arrive in. Addresses are the catalogue in Deploy.s.sol; anything not
/// listed still claims, it just shows as its own address.
///
/// Only tier 1 is listed. Tokenised equities exist in the Hyperliquid ecosystem but live on
/// HyperCore, the order book - not as ERC-20s on Elysium - and StockDrop transfers ERC-20s. Tiers
/// 2 to 5 are registered through setAsset once an ERC-20 representation exists, and this table
/// grows with them. Until then an upgrade buys a bigger share of the same two assets, which is why
/// `assetName` falls back on the address rather than throwing.
export const ASSET_NAMES = {
  '0x0000000000000000000000000000000000000000': { symbol: 'HYPE', name: 'Hyperliquid', decimals: 18 },
  // Verified on chain, not from a block explorer search: Kinetiq warns look-alikes exist.
  '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65': { symbol: 'USDC', name: 'USDC', decimals: 6 },
};
export const assetName = (address) =>
  ASSET_NAMES[String(address).toLowerCase()]
  ?? { symbol: `${String(address).slice(0, 6)}…`, name: 'Unlisted asset', decimals: 18 };

let dropFile = null;
const loadDrops = async () => {
  if (!dropFile) {
    dropFile = fetch('/drops.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);   // no file yet simply means no epoch has been published
  }
  return dropFile;
};

/// Turn the published proofs into the rows the panel shows, given what each asset has already paid.
///
/// Roots are cumulative, so a leaf says the total this address has ever been owed in that asset,
/// not what is new. What is still pullable is that total minus what the contract has already sent,
/// and a row that comes out at zero is one that has been claimed - it is dropped rather than shown
/// as a button that would revert.
export function dropRows(proofs, claimed = {}) {
  return (proofs ?? []).map((row) => {
    const meta = assetName(row.asset);
    const cumulative = BigInt(row.cumulative);
    const done = BigInt(claimed[String(row.asset).toLowerCase()] ?? 0n);
    const outstanding = cumulative > done ? cumulative - done : 0n;
    return { ...row, ...meta, cumulative, outstanding, amount: Number(formatUnits(outstanding, meta.decimals)) };
  }).filter((r) => r.outstanding > 0n);
}

/// Everything this address can still claim. Empty before the first publish.
export async function readDrops(account) {
  if (ADDRESS.drops === zeroAddress || !account) return [];
  const file = await loadDrops();
  const mine = file?.proofs?.[account.toLowerCase()];
  if (!mine?.length) return [];

  const claimed = {};
  await Promise.all(mine.map(async (row) => {
    claimed[String(row.asset).toLowerCase()] = await publicClient.readContract({
      address: ADDRESS.drops, abi: dropsAbi, functionName: 'claimedBy', args: [account, row.asset],
    }).catch(() => 0n);
  }));
  return dropRows(mine, claimed);
}

/// Pull one asset's drop. The proof comes from the file; the contract checks it against the root.
export const claimDrop = async (account, { asset, cumulative, proof }) => {
  await ready(account);
  const client = wallet(account);
  const { request } = await publicClient.simulateContract({
    address: ADDRESS.drops, abi: dropsAbi, functionName: 'claim',
    args: [asset, BigInt(cumulative), proof], account,
  });
  const hash = await client.writeContract(request);
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
};

export const readUpgradeCost = (level) => read('upgradeCost', [level]);
export const readRefurbishCost = (account) => read('refurbishCost', [account]);

// --- writes -----------------------------------------------------------------
// Every one of these asks the wallet to sign. None of them moves $925 out of the holder's control
// except the upgrade and refurbish fees, which are the two sinks.

// The wallet the person actually picked, handed over by wallet.js once they connect. Deliberately
// not window.ethereum: with two extensions installed that slot holds whichever loaded last, so
// reading it here would sign with a different wallet than the one that was chosen. Falls back to
// it only when nothing has been picked.
let signer = null;
export const setSigner = (p) => { signer = p; };

// Run before anything is signed, with the account that is meant to sign it. wallet.js supplies it:
// a reload forgets which extension was picked, and a person can change account or network between
// one click and the next, so the wallet is put back where it has to be every time, not once.
let ready = async () => {};
export const setReady = (fn) => { ready = fn; };

const wallet = (account) =>
  createWalletClient({ chain: elysium, transport: custom(signer ?? window.ethereum), account });

async function send(account, functionName, args = []) {
  await ready(account);
  const client = wallet(account);
  // Simulate first: a revert comes back as a named error instead of a failed transaction the
  // holder has already paid gas for.
  const { request } = await publicClient.simulateContract({
    address: ADDRESS.office, abi: officeAbi, functionName, args, account,
  });
  const hash = await client.writeContract(request);
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export const claimSeat = (account, { character, skin, nickname }) =>
  send(account, 'claimSeat', [character, skin, toNickname(nickname)]);
export const setLook = (account, { character, skin, nickname }) =>
  send(account, 'setLook', [character, skin, toNickname(nickname)]);
export const upgrade = (account) => send(account, 'upgrade');
export const fitCard = (account, card) => send(account, 'fitCard', [card]);
export const refurbish = (account) => send(account, 'refurbish');
export const leaveSeat = (account) => send(account, 'leaveSeat');

/// The sinks pull $925, so the office needs an allowance first. Only ever asks for what is short.
export async function approveIfNeeded(account, amount) {
  const allowance = await publicClient.readContract({
    address: ADDRESS.token, abi: erc20Abi, functionName: 'allowance', args: [account, ADDRESS.office],
  });
  if (allowance >= amount) return null;
  await ready(account);
  const client = wallet(account);
  const hash = await client.writeContract({
    address: ADDRESS.token, abi: erc20Abi, functionName: 'approve', args: [ADDRESS.office, amount],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
