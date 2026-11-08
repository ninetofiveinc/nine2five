// Robinhood Chain access: the office contract, the $925 token, and the stock drops.
//
// Everything here is optional. Until the token is launched on Pons and the addresses below are
// filled in, `configured()` is false and the interface keeps running on sample data. Override any
// address for testing with ?office=0x..&token=0x..&drops=0x.. so a deployment can be pointed at
// without a rebuild.
import {
  createPublicClient, createWalletClient, custom, defineChain, erc20Abi, http,
  parseAbi, hexToString, stringToHex, zeroAddress, formatUnits,
} from 'viem';

export const rh = defineChain({
  id: 4663,
  name: 'Robinhood Chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  // The official endpoint is blocked on some networks; publicnode answers eth_call in full.
  rpcUrls: { default: { http: ['https://robinhood-rpc.publicnode.com'] } },
  blockExplorers: { default: { name: 'Blockscout', url: 'https://robinhoodchain.blockscout.com' } },
});

const DEPLOYED = {
  office: zeroAddress,
  token: zeroAddress,   // $925, created by Pons at launch
  drops: zeroAddress,
};

// Guarded so this module can be imported outside a browser: the checks exercise the pure helpers
// below without standing a page up, and an address override from the URL is not worth a hard
// dependency on there being a URL.
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const pick = (key) => {
  const q = params.get(key);
  return /^0x[0-9a-fA-F]{40}$/.test(q ?? '') ? q : DEPLOYED[key];
};
export const ADDRESS = { office: pick('office'), token: pick('token'), drops: pick('drops') };

/// True once the office contract exists, which is what switches the interface from sample data to
/// chain state.
export const configured = () => ADDRESS.office !== zeroAddress;

export const explore = (hashOrAddress) =>
  `${rh.blockExplorers.default.url}/${hashOrAddress.length > 42 ? 'tx' : 'address'}/${hashOrAddress}`;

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

export const publicClient = createPublicClient({ chain: rh, transport: http() });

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
  const [epoch, burned, seats, seatsTaken, totalPower, holdAmount] = await Promise.all([
    read('epoch'), read('burned'),
    read('seats'), read('seatsTaken'), read('totalCardPower'), read('holdAmount'),
  ]);
  return { epoch, burned, seats, seatsTaken, totalPower, holdAmount };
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
export const ASSET_NAMES = {
  '0x0000000000000000000000000000000000000000': { symbol: 'ETH', name: 'Ether', decimals: 18 },
  '0x5fc5360d0400a0fd4f2af552add042d716f1d168': { symbol: 'USDG', name: 'Global Dollar', decimals: 6 },
  '0xe93237c50d904957cf27e7b1133b510c669c2e74': { symbol: 'MSFT', name: 'Microsoft', decimals: 18 },
  '0xaf3d76f1834a1d425780943c99ea8a608f8a93f9': { symbol: 'AAPL', name: 'Apple', decimals: 18 },
  '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec': { symbol: 'NVDA', name: 'NVIDIA', decimals: 18 },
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
const wallet = (account) =>
  createWalletClient({ chain: rh, transport: custom(window.ethereum), account });

async function send(account, functionName, args = []) {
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
  const client = wallet(account);
  const hash = await client.writeContract({
    address: ADDRESS.token, abi: erc20Abi, functionName: 'approve', args: [ADDRESS.office, amount],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
