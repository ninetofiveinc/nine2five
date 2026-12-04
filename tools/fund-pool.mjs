// Put money into the reward pool.
//
//   node tools/fund-pool.mjs usdc 200     # 200 USDC
//   node tools/fund-pool.mjs hype 0.05    # 0.05 HYPE, the native currency
//   node tools/fund-pool.mjs wNVDAx 0.17  # a stock from src/assets.js, once it is registered
//   node tools/fund-pool.mjs 0xabc.. 12   # or anything else the owner has registered, by address
//
// StockDrop creates nothing - it divides what is inside it, and the publisher hands out only what is
// actually there. This is the weekly top-up.
//
// It has to go through fund(), not a plain transfer: the ERC20 path is safeTransferFrom, so the
// token needs approving first, and a transfer straight to the contract address emits no Funded event
// and is not what the contract expects. Two calls in the right order with the decimals read off
// chain is exactly the kind of thing that goes wrong once at 1am, so it lives in a script.
//
// cast would be the obvious tool. cast.exe is blocked by Application Control on this machine, and
// viem is already a dependency.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, erc20Abi, formatUnits, getAddress, http, isAddress, parseAbi, parseEther, parseUnits, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { elysium, ADDRESS, explore } from '../src/chain.js';
import { ASSETS, assetBy } from '../src/assets.js';

const fundAbi = parseAbi([
  'function fund(address asset, uint256 amount) payable',
  'function allowed(address asset) view returns (bool)',
]);

const die = (msg) => { console.error(msg); process.exit(1); };

const [which, amountArg] = process.argv.slice(2);
if (!which || !amountArg) die('usage: node tools/fund-pool.mjs <usdc|hype|0xasset> <amount>');

// --- inputs -------------------------------------------------------------------------------------
const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8')
    .split('\n')
    .map((line) => line.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);

// The funder is whoever is paying the top-up. Falls back to the deploy key so the first week needs
// nothing extra filled in.
const key = env.FUNDER_KEY || env.DEPLOYER_KEY;
if (!/^0x[0-9a-fA-F]{64}$/.test(key ?? '')) die('Set FUNDER_KEY (or DEPLOYER_KEY) in .env.deploy.');

if (ADDRESS.drops === zeroAddress) {
  die('src/chain.js has no drops address - deploy, then run node tools/record-deploy.mjs.');
}

// A ticker from the catalogue (usdc, hype, wNVDAx...), or the address of anything else registered.
const asset = assetBy(which)?.address
  ?? (isAddress(which) ? getAddress(which) : die(`Not an asset: ${which}. Known: ${ASSETS.map((a) => a.symbol).join(', ')}, or an address.`));

// --- clients ------------------------------------------------------------------------------------
const transport = http(env.ELYSIUM_RPC || undefined);
const publicClient = createPublicClient({ chain: elysium, transport });
const account = privateKeyToAccount(key);
const wallet = createWalletClient({ account, chain: elysium, transport });

const send = async (label, request) => {
  const hash = await wallet.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') die(`${label} reverted: ${explore(hash)}`);
  console.log(`${label}  ${explore(hash)}`);
};

// The catalogue is what claim() and the publisher read; funding an asset that is not in it would
// strand the balance until setAsset is called.
const allowed = await publicClient.readContract({
  address: ADDRESS.drops, abi: fundAbi, functionName: 'allowed', args: [asset],
});
if (!allowed) die(`${asset} is not in the catalogue - the owner must call setAsset first.`);

console.log(`pool    ${ADDRESS.drops}`);
console.log(`funder  ${account.address}`);

// --- native HYPE --------------------------------------------------------------------------------
// parseEther is right here despite the name: HYPE has 18 decimals, so it is the same conversion.
if (asset === zeroAddress) {
  const value = parseEther(amountArg);
  console.log(`sending ${amountArg} HYPE\n`);
  await send('fund', {
    address: ADDRESS.drops, abi: fundAbi, functionName: 'fund', args: [asset, value], value,
  });
} else {
  // --- ERC20 ------------------------------------------------------------------------------------
  // Decimals are read rather than assumed: USDC is 6, most tokenised stocks are 18, and getting it
  // wrong by a factor of a trillion is a one-way mistake.
  const [decimals, symbol, balance] = await Promise.all([
    publicClient.readContract({ address: asset, abi: erc20Abi, functionName: 'decimals' }),
    publicClient.readContract({ address: asset, abi: erc20Abi, functionName: 'symbol' }).catch(() => '?'),
    publicClient.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [account.address] }),
  ]);

  // The length check is not parseUnits' job: it rounds a too-precise amount rather than refusing
  // it, and silently sending a different number than the one typed is not something a funding
  // script should do.
  if (!/^\d+(\.\d+)?$/.test(amountArg)) die(`Not an amount: ${amountArg}`);
  const frac = amountArg.split('.')[1] ?? '';
  if (frac.length > decimals) die(`${symbol} has ${decimals} decimals - ${amountArg} is finer than that.`);
  const amount = parseUnits(amountArg, decimals);

  console.log(`sending ${amountArg} ${symbol} (${decimals} decimals)`);
  console.log(`balance ${formatUnits(balance, decimals)} ${symbol}\n`);
  if (balance < amount) die(`Not enough ${symbol}.`);

  const allowance = await publicClient.readContract({
    address: asset, abi: erc20Abi, functionName: 'allowance', args: [account.address, ADDRESS.drops],
  });
  if (allowance < amount) {
    await send('approve', {
      address: asset, abi: erc20Abi, functionName: 'approve', args: [ADDRESS.drops, amount],
    });
  }

  await send('fund', {
    address: ADDRESS.drops, abi: fundAbi, functionName: 'fund', args: [asset, amount],
  });
}

const held = asset === zeroAddress
  ? await publicClient.getBalance({ address: ADDRESS.drops })
  : await publicClient.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [ADDRESS.drops] });
console.log(`\npool now holds ${held} (raw units) of ${asset === zeroAddress ? 'ETH' : asset}`);
