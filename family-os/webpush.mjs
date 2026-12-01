// bus 183 U3: Web Push on node:crypto only — no new dependency. Unit-tested in push.test.mjs (RFC 8291 Appendix A vector).
// - Message encryption: RFC 8291 (aes128gcm, RFC 8188), one record. The push service sees ciphertext only.
// - Sender identity: VAPID, RFC 8292 (an ES256 JWT for the endpoint's origin, 12 h).
// - The VAPID private key lives only on app-01 (a uid-1000 mode-400 file like the master key, read-only in the container); it never enters the image,
//   the database, a backup, a log or the site. The site holds the PUBLIC key only (FAMILY_OS_PUSH_PUBLIC_KEY).
// - Endpoints are capability URLs chosen by the browser: only the known push services are ever fetched (SSRF guard).
import { createECDH, createPrivateKey, createPublicKey, createHash, createCipheriv, hkdfSync, randomBytes, sign as ecSign } from "node:crypto";

export const b64u = (buf) => Buffer.from(buf).toString("base64url");
export const unb64u = (s) => Buffer.from(String(s), "base64url");

/** The push services the browsers use (Chrome/Edge/Android via FCM, Safari/iOS via Apple, Firefox, Windows). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^(web\.push|[a-z0-9-]+\.push)\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];
export function endpointOk(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 1024) return false;
  let u; try { u = new URL(endpoint); } catch { return false; }
  return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOSTS.some((re) => re.test(u.hostname));
}

/** A browser subscription → the three fields we keep, or null. p256dh: an uncompressed P-256 point; auth: 16 bytes. */
export function cleanSubscription(s) {
  if (!s || typeof s !== "object" || !endpointOk(s.endpoint) || !s.keys || typeof s.keys !== "object") return null;
  const p = typeof s.keys.p256dh === "string" && /^[A-Za-z0-9_-]{80,100}={0,2}$/.test(s.keys.p256dh) ? unb64u(s.keys.p256dh) : null;
  const a = typeof s.keys.auth === "string" && /^[A-Za-z0-9_-]{20,24}={0,2}$/.test(s.keys.auth) ? unb64u(s.keys.auth) : null;
  if (!p || p.length !== 65 || p[0] !== 4 || !a || a.length !== 16) return null;
  try { const e = createECDH("prime256v1"); e.generateKeys(); e.computeSecret(p); } catch { return null; } // not a point on the curve
  return { endpoint: s.endpoint, p256dh: b64u(p), auth: b64u(a) };
}

export const endpointHash = (endpoint) => createHash("sha256").update(String(endpoint)).digest("hex");

/** The VAPID key from its PEM (PKCS#8 or SEC1). Returns the private key object and the public key (65 bytes, base64url). */
export function vapidFrom(pem) {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("VAPID key must be EC P-256");
  const jwk = createPublicKey(key).export({ format: "jwk" });
  const pub = Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]);
  return { key, publicKey: b64u(pub), fingerprint: fingerprint(b64u(pub)) };
}
/** A short, non-secret id of a public key — what logs and the status route show, never the key itself. */
export const fingerprint = (publicKey) => createHash("sha256").update(String(publicKey)).digest("hex").slice(0, 12);

/** RFC 8292 Authorization header for one endpoint. */
export function vapidHeader(vapid, endpoint, subject, now = Date.now()) {
  const enc = (o) => b64u(Buffer.from(JSON.stringify(o)));
  const data = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = ecSign("sha256", Buffer.from(data), { key: vapid.key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${data}.${b64u(sig)}, k=${vapid.publicKey}`;
}

/**
 * RFC 8291 message encryption (aes128gcm, one record). `test` fixes the server key and the salt (Appendix A only).
 * @returns {Buffer} the request body
 */
export function encrypt(plaintext, sub, test = null) {
  const ua = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  const ecdh = createECDH("prime256v1");
  if (test?.asPrivate) ecdh.setPrivateKey(unb64u(test.asPrivate)); else ecdh.generateKeys();
  const as = ecdh.getPublicKey(), secret = ecdh.computeSecret(ua);
  const salt = test?.salt ? unb64u(test.salt) : randomBytes(16);
  const ikm = Buffer.from(hkdfSync("sha256", secret, auth, Buffer.concat([Buffer.from("WebPush: info\0"), ua, as]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const c = createCipheriv("aes-128-gcm", cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, ct]);
}

export const MAX_PAYLOAD = 3000; // well under the 4 KB the push services accept

/**
 * Send one message to one subscription. Never throws; never logs the endpoint.
 * @returns {Promise<"ok"|"gone"|"retry"|"error">} gone: the browser dropped it (404/410) — revoke; retry: 429/5xx/network.
 */
export async function sendPush(sub, message, { vapid, subject, fetchImpl = fetch, ttl = 3600, urgency = "normal", topic = null, now = Date.now() }) {
  const body = Buffer.from(JSON.stringify(message));
  if (body.length > MAX_PAYLOAD) return "error";
  let r;
  try {
    r = await fetchImpl(sub.endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), body: encrypt(body, sub),
      headers: { authorization: vapidHeader(vapid, sub.endpoint, subject, now), "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
        ttl: String(ttl), urgency, ...(topic ? { topic } : {}) } });
  } catch { return "retry"; }
  if (r.status >= 200 && r.status < 300) return "ok";
  if (r.status === 404 || r.status === 410) return "gone";
  if (r.status === 429 || r.status >= 500) return "retry";
  return "error";
}
