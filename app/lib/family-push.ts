/**
 * bus 183 U3: screen notifications in the browser — what this device can do, and the subscribe / unsubscribe steps.
 * The page never sees a key other than the PUBLIC VAPID key (FAMILY_OS_PUSH_PUBLIC_KEY); the subscription goes to the
 * cabinet's own API, which signs it to Family OS as the viewer (the service stores it sealed, per person).
 */
export type PushEnv = "unsupported" | "ios-browser" | "ok";

/** iPhone/iPad (iPadOS reports itself as a Mac with touch). */
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
/** Opened from the home screen / as an installed app. */
export const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** On iOS a web page may show notifications only once it is on the home screen (iOS 16.4+). */
export function pushEnv(): PushEnv {
  const api = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (isIos() && !isStandalone()) return "ios-browser";
  return api ? "ok" : "unsupported";
}

const keyBytes = (b64u: string) => { const s = atob(b64u.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
/** SHA-256 of the endpoint (hex): how the service recognises this browser without the page sending the endpoint. */
export async function endpointHash(endpoint: string) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The worker the site registers at /sw.js (app/lib/theme.mjs), once active. Reading waits up to 4 s; subscribing (a tap)
 * up to 15 s — on a first visit the worker is still installing (it pre-caches the home page) and subscribe() needs it active.
 */
async function registration(waitMs = 4000) {
  const reg = await navigator.serviceWorker.getRegistration("/");
  if (reg?.active) return reg;
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), waitMs))]);
}
export async function currentSubscription() {
  try { return (await (await registration())?.pushManager.getSubscription()) ?? null; } catch { return null; }
}

const post = (path: string, body: unknown) => fetch(`/api/family-os/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", cache: "no-store" }).catch(() => null);

/**
 * Ask permission (must run from a tap), subscribe this browser and hand it to the cabinet.
 * @returns "ok" | "denied" | "error"
 */
export async function enablePush(publicKey: string): Promise<"ok" | "denied" | "error"> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "error";
  const reg = await registration(15_000);
  if (!reg) return "error";
  let sub = await reg.pushManager.getSubscription();
  // a subscription made with another key cannot be used — replace it
  const same = sub?.options?.applicationServerKey && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey;
  if (sub && !same) { await sub.unsubscribe().catch(() => false); sub = null; }
  try { sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }); } catch { return "error"; }
  const r = await post("push/subscribe", { subscription: sub.toJSON(), key: publicKey, ua: navigator.userAgent });
  return r?.ok ? "ok" : "error";
}

/** Switch notifications off on THIS browser: the service forgets it, then the browser drops it. Never throws. */
export async function disablePushHere(): Promise<boolean> {
  // not allowed here → nothing was subscribed from this browser (and WebKit stalls on getSubscription() before a grant)
  if (!("Notification" in window) || Notification.permission !== "granted") return true;
  const sub = await currentSubscription();
  if (!sub) return true;
  const r = await post("push/unsubscribe", { endpoint: sub.endpoint });
  await sub.unsubscribe().catch(() => false);
  return Boolean(r?.ok);
}
