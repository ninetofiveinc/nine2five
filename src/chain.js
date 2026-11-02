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

const params = new URLSearchParams(location.search);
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
  'function refurbish()',
  'function claim() returns (uint256)',
  'function fund(uint256 amount)',
  'function epoch() view returns (uint256)',
  'function emissionPerEpoch() view returns (uint256)',
  'function vault() view returns (uint256)',
  'function burned() view returns (uint256)',
  'function seats() view returns (uint256)',
  'function seatsTaken() view returns (uint256)',
  'function holdAmount() view returns (uint256)',
  'function totalLevelPower() view returns (uint256)',
  'function startTime() view returns (uint64)',
  'function pendingOf(address who) view returns (uint256)',
  'function upgradeCost(uint8 level) pure returns (uint256)',
  'function refurbishCost(address who) view returns (uint256)',
  'function agent(address who) view returns ((address account, uint8 level, uint8 character, uint8 skin, bytes32 nickname, uint256 condition, uint256 power, uint256 pending, uint256 claimed))',
  'function floor(uint256 offset, uint256 limit) view returns ((address account, uint8 level, uint8 character, uint8 skin, bytes32 nickname, uint256 condition, uint256 power, uint256 pending, uint256 claimed)[])',
  'error HoldTooLow()',
  'error FloorFull()',
  'error HasSeat()',
  'error NoSeat()',
  'error AtLevelCap()',
  'error NothingToClaim()',
  'error VaultEmpty()',
  'error StillQualified()',
  'error BadInput()',
]);

export const dropsAbi = parseAbi([
  'function root() view returns (bytes32)',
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
  const [epoch, emission, vault, burned, seats, seatsTaken, totalPower, holdAmount] = await Promise.all([
    read('epoch'), read('emissionPerEpoch'), read('vault'), read('burned'),
    read('seats'), read('seatsTaken'), read('totalLevelPower'), read('holdAmount'),
  ]);
  return { epoch, emission, vault, burned, seats, seatsTaken, totalPower, holdAmount };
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
export const refurbish = (account) => send(account, 'refurbish');
export const claimRewards = (account) => send(account, 'claim');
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
