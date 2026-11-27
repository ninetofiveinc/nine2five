// Is the RPC actually Elysium, and does TOKEN_925 have bytecode on it?
//
//   node tools/token-has-code.mjs      # reads TOKEN_925 and ELYSIUM_RPC from the environment
//
// Called by tools/deploy.ps1 before it signs anything. Nine2Five takes the token address in its
// constructor and has no way to change it, so an address with nothing behind it costs a redeploy.
//
// This is cast's job, but cast.exe is blocked by Application Control on this machine while forge
// is not. viem is already a dependency and does the same eth_getCode, so there is nothing to
// install and nothing to unblock.
import { createPublicClient, http, isAddress } from 'viem';

/// Elysium mainnet. Checked rather than assumed because this project moved chains once already:
/// an .env.deploy left pointing at the old RPC would deploy a working office onto the wrong
/// network, and the first sign of it would be a floor nobody can reach.
const CHAIN_ID = 99901;

const address = process.env.TOKEN_925;
const rpc = process.env.ELYSIUM_RPC;

if (!isAddress(address ?? '')) {
  console.error(`TOKEN_925 is not an address: ${address}`);
  process.exit(1);
}

const client = createPublicClient({ transport: http(rpc) });

const id = await client.getChainId().catch((error) => {
  console.error(`Could not reach ${rpc}: ${error.shortMessage ?? error.message}`);
  process.exit(1);
});
if (id !== CHAIN_ID) {
  console.error(`${rpc} is chain ${id}, not Elysium (${CHAIN_ID}). Nothing was signed.`);
  process.exit(1);
}

const code = await client.getCode({ address }).catch((error) => {
  console.error(`Could not reach ${rpc}: ${error.shortMessage ?? error.message}`);
  process.exit(1);
});

if (!code || code === '0x') {
  console.error(`No bytecode at ${address} - wrong address, or the token is on a different chain.`);
  process.exit(1);
}

console.log(`chain ${id}, token has code, ${(code.length - 2) / 2} bytes`);
