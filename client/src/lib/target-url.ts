/** Turns what the user typed into a scannable http(s) URL, or null if it is not one. */
export function normalizeTargetUrl(input: string): string | null {
  const value = input.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    const isHost = /\.|^localhost$|^\[/.test(url.hostname);
    return /^https?:$/.test(url.protocol) && isHost ? url.href : null;
  } catch {
    return null;
  }
}
