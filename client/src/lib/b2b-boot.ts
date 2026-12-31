type BootWindow = Window & { __b2bBoot?: { at: number; requests: Record<string, Promise<Response> | undefined> } };

/**
 * index.html starts the first requests while the program is still downloading, so
 * pages do not wait for one distant round trip after another. Each early answer is
 * used once and only right after opening; every later call goes to the server.
 */
export function bootFetch(path: string, init: RequestInit = { credentials: "include" }): Promise<Response> {
  const boot = typeof window === "undefined" ? undefined : (window as BootWindow).__b2bBoot;
  const early = boot?.requests[path];
  if (!boot || !early) return fetch(path, init);
  delete boot.requests[path];
  return Date.now() - boot.at < 10_000 ? early.catch(() => fetch(path, init)) : fetch(path, init);
}
