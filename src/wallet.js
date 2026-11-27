// Wallet connection.
//
// Elysium is EVM, so a browser wallet is asked for an address the standard way, then asked to be
// on the right chain: a signature sent to the wrong network is simply lost. A wallet is the only
// way in - the floor is a list of holders, so there is nothing to show an address-less visitor.
import { elysium } from './chain.js';

const KEY = 'nine2five.wallet';
const CHAIN_HEX = `0x${elysium.id.toString(16)}`;   // 0x1863d

export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');

const provider = () => (typeof window !== 'undefined' ? window.ethereum : null);
export const hasWallet = () => Boolean(provider());

const remember = (session) => {
  try { localStorage.setItem(KEY, JSON.stringify(session)); } catch { /* private mode */ }
  return session;
};

export const remembered = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
};

export function forget() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}

/// Move the wallet onto Elysium, adding it first if the wallet has never seen it. Most wallets
/// have not: the chain opened in November 2026, so the 4902 path below is the common one, not the
/// edge case.
export async function ensureChain() {
  const eth = provider();
  if (!eth) throw new Error('no-wallet');
  if (await eth.request({ method: 'eth_chainId' }) === CHAIN_HEX) return;
  try {
    await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_HEX }] });
  } catch (e) {
    // 4902 is "unrecognised chain"; anything else is a refusal and should surface as one.
    if (e?.code !== 4902) throw new Error('wrong-chain');
    await eth.request({
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: CHAIN_HEX,
        chainName: elysium.name,
        nativeCurrency: elysium.nativeCurrency,
        rpcUrls: elysium.rpcUrls.default.http,
        blockExplorerUrls: [elysium.blockExplorers.default.url],
      }],
    });
  }
}

export async function connect() {
  const eth = provider();
  if (!eth) throw new Error('no-wallet');
  const accounts = await eth.request({ method: 'eth_requestAccounts' });
  const address = accounts?.[0];
  if (!address) throw new Error('no-account');
  await ensureChain();
  return remember({ address, kind: 'wallet' });
}

// If the person switches accounts in their wallet, the page should not keep showing the old one.
export function onAccountChange(fn) {
  provider()?.on?.('accountsChanged', (accounts) => fn(accounts?.[0] ?? null));
}

export function onChainChange(fn) {
  provider()?.on?.('chainChanged', (id) => fn(id === CHAIN_HEX));
}
