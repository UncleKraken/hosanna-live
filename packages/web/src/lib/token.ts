/** Device token storage. Browser storage can be missing (private mode), so guard every access. */
const KEY = 'hosanna.token';

export function readToken(): string | null {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('token');
  if (fromHash) {
    saveToken(fromHash);
    history.replaceState(null, '', location.pathname + location.search);
    return fromHash;
  }
  try {
    return localStorage.getItem(KEY);
  } catch {
    return memory;
  }
}

let memory: string | null = null;

export function saveToken(token: string | null) {
  memory = token;
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: keep in memory only */
  }
}
