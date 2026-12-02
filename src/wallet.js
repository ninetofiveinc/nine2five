// Wallet connection.
//
// Elysium is EVM, so a browser wallet is asked for an address the standard way, then asked to be
// on the right chain: a signature sent to the wrong network is simply lost. A wallet is the only
// way in - the floor is a list of holders, so there is nothing to show an address-less visitor.
//
// `window.ethereum` is one slot that every installed extension writes to, and the last one to load
// wins. On a machine with both Phantom and MetaMask the page reaches whichever got there first and
// the person clicking has no say - which is the bug this module exists to not have. EIP-6963 is the
// fix and it is two events: the page asks, wallets announce themselves, the page lists them. No
// library; wagmi and the modal kits solve this, but they solve a hundred other things too.
import { elysium, setReady, setSigner } from './chain.js';

const KEY = 'nine2five.wallet';
const CHAIN_HEX = `0x${elysium.id.toString(16)}`;   // 0x1863d

export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');

// --- discovery --------------------------------------------------------------

const found = new Map();            // rdns -> { info, provider }
const watchers = new Set();
let chosen = null;                  // the provider the person picked, once they have

const pick = (rdns) => {
  chosen = found.get(rdns)?.provider ?? null;
  setSigner(chosen);                // so chain.js signs with the same wallet, not window.ethereum
  return chosen;
};

/// Ask again. Harmless to repeat: announcements are de-duplicated by rdns.
export const rescan = () => window.dispatchEvent(new Event('eip6963:requestProvider'));

/// Call `fn` whenever a new wallet announces itself. Returns an unsubscribe.
export function onWallets(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/// Everything installed, for the picker.
///
/// `name` and `icon` come from an extension, so they are untrusted: the caller escapes the name,
/// and the icon is dropped unless it is a data: URI, which is what EIP-6963 requires anyway. An
/// extension too old to announce has no name at all and appears as one generic entry.
export function wallets() {
  const list = [...found.values()].map(({ info }) => ({
    rdns: info.rdns,
    name: info.name || 'Wallet',
    icon: /^data:image\//.test(info.icon ?? '') ? info.icon : '',
  }));
  if (!list.length && typeof window !== 'undefined' && window.ethereum) {
    list.push({ rdns: '', name: 'Browser wallet', icon: '' });
  }
  return list;
}

// --- the session ------------------------------------------------------------

const provider = () => chosen ?? (typeof window !== 'undefined' ? window.ethereum : null);

const remember = (session) => {
  try { localStorage.setItem(KEY, JSON.stringify(session)); } catch { /* private mode */ }
  return session;
};

export const remembered = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
};

export function forget() {
  chosen = null;
  setSigner(null);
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

/// Before anything is signed: the wallet this desk belongs to, on that account, on Elysium.
///
/// Asked every time rather than assumed from the connect. A reload forgets which extension was
/// picked - the session is remembered, the provider is not - and nothing stops someone changing
/// account or network between two clicks. A desk moves for its owner's wallet and no other, so a
/// wallet that is on a different account is refused here, by name, before it is asked to sign.
async function resume(account) {
  const eth = chosen ?? pick(remembered()?.rdns) ?? provider();
  if (!eth) throw new Error('no-wallet');
  chosen = eth;
  setSigner(eth);
  const accounts = await eth.request({ method: 'eth_requestAccounts' });
  if (!accounts?.some((a) => String(a).toLowerCase() === String(account).toLowerCase())) throw new Error('wrong-account');
  await ensureChain();
}
setReady(resume);

/// `rdns` names which installed wallet to use, from `wallets()`. Empty means the lone injected
/// provider, for an extension that does not announce.
export async function connect(rdns) {
  const eth = (rdns && pick(rdns)) || provider();
  if (!eth) throw new Error('no-wallet');
  chosen = eth;
  setSigner(eth);
  const accounts = await eth.request({ method: 'eth_requestAccounts' });
  const address = accounts?.[0];
  if (!address) throw new Error('no-account');
  await ensureChain();
  return remember({ address, kind: 'wallet', rdns: rdns || null });
}

// --- wiring -----------------------------------------------------------------
// Last, not beside the Map it fills. The initial request below is answered synchronously by every
// wallet already loaded, so the handler runs during this module's own evaluation - and anything it
// touches that is declared further down the file is still in its temporal dead zone. That is not a
// hypothetical: `remembered` was below, and it threw on the first announcement of every page load.

if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (e) => {
    const { info, provider } = e.detail ?? {};
    if (!info?.rdns || !provider || found.has(info.rdns)) return;
    found.set(info.rdns, { info, provider });
    // A wallet can announce after the page has already restored a session. Re-attach, or the next
    // signature goes to whatever owns window.ethereum - the whole bug again, one reload later.
    if (!chosen && remembered()?.rdns === info.rdns) pick(info.rdns);
    for (const fn of watchers) fn();
  });
  rescan();
}
