// Wallet connection.
//
// Robinhood Chain is EVM, so a browser wallet is asked for an address the standard way. Nothing is
// signed and no contract is called yet: the address is an identity, and it decides which saved
// character belongs to whom. Without a wallet installed you can still look around as a guest.
const KEY = 'nine2five.wallet';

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

// A stable stand-in address so the guest tour still has an identity to hang a character on.
export const guestSession = () => ({ address: '0x9250000000000000000000000000000000000925', kind: 'guest' });

export async function connect() {
  const eth = provider();
  if (!eth) throw new Error('no-wallet');
  const accounts = await eth.request({ method: 'eth_requestAccounts' });
  const address = accounts?.[0];
  if (!address) throw new Error('no-account');
  return remember({ address, kind: 'wallet' });
}

export function enterAsGuest() { return remember(guestSession()); }

// If the person switches accounts in their wallet, the page should not keep showing the old one.
export function onAccountChange(fn) {
  provider()?.on?.('accountsChanged', (accounts) => fn(accounts?.[0] ?? null));
}
