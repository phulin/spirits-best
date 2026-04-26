import { rootCertificates } from "node:tls";
import { Agent, setGlobalDispatcher } from "undici";

// ttbonline.gov serves only the leaf cert; clients are expected to fetch the
// Entrust intermediate via AIA. Node/undici doesn't do AIA chasing, so we ship
// the intermediate inline and trust it explicitly. (Issuer: "Sectigo Public
// Server Authentication Root R46", which is in Mozilla's CA bundle.) Cert
// valid 2024-12 → 2027-12; refresh from
// http://crt.sectigo.com/EntrustOVTLSIssuingRSACA2.crt when it rotates.
const TTB_INTERMEDIATE_CA = `-----BEGIN CERTIFICATE-----
MIIGNjCCBB6gAwIBAgIRAIIHau9WPYiNkOddhKBQHE0wDQYJKoZIhvcNAQEMBQAw
XzELMAkGA1UEBhMCR0IxGDAWBgNVBAoTD1NlY3RpZ28gTGltaXRlZDE2MDQGA1UE
AxMtU2VjdGlnbyBQdWJsaWMgU2VydmVyIEF1dGhlbnRpY2F0aW9uIFJvb3QgUjQ2
MB4XDTI0MTIxMTAwMDAwMFoXDTI3MTIxMDIzNTk1OVowUTELMAkGA1UEBhMCQ0Ex
GDAWBgNVBAoTD0VudHJ1c3QgTGltaXRlZDEoMCYGA1UEAxMfRW50cnVzdCBPViBU
TFMgSXNzdWluZyBSU0EgQ0EgMjCCAaIwDQYJKoZIhvcNAQEBBQADggGPADCCAYoC
ggGBAKo4ANoGIiqBGhTl3Wb2KYyxA/2xdrUR6VP+yFWqlm6BKHKib/XHiiE8UmZO
iUQzSWNXKWNRwuVrzq1gzFKLfU8FiV9rCRd+uW5JpzxLVO7Ojzpxj6/9P3oYpiO6
3T51mxqiEv9c2wKrO8aY3d4v/FnzTcbytQI2W4a2vKq+ZV/61Ph3+a26Y16KJMWg
LKKeRNEsOxoa/qr7ro8T0/6CzQhxKnVeuJMsOiVV45WqhFmUUx0FOFbH9wbPG7Fj
ddpkHGUxtdy433BVKvnwbemXDCHy+L1PhidcX3k+vYYD4xbuC3xApQcNBahpn6pG
9AGbbs5vjvs7LAFkewYG+NYH3JcF4f5sPhOFwlEoivxro57coEWzvIheq3dp8U3r
/8GyeK6cWK0fp+0w0JhckdKzMUo0Fxi2dlXsmcRch/Borkh9PXv3NGzs5/gmOYcO
Pa+46gyrlSHr4t7miFahk0Fpii8kBIZ1fBS/J0O4s85e9zgfMhZv0W5A2reGQQjB
9JFO/QIDAQABo4IBeTCCAXUwHwYDVR0jBBgwFoAUVnNYZJX5khqwEioEYnmhQBWI
IUkwHQYDVR0OBBYEFBfRrwB0+VX7UjfYhHYLWxKKUFrFMA4GA1UdDwEB/wQEAwIB
hjASBgNVHRMBAf8ECDAGAQH/AgEAMB0GA1UdJQQWMBQGCCsGAQUFBwMBBggrBgEF
BQcDAjATBgNVHSAEDDAKMAgGBmeBDAECAjBUBgNVHR8ETTBLMEmgR6BFhkNodHRw
Oi8vY3JsLnNlY3RpZ28uY29tL1NlY3RpZ29QdWJsaWNTZXJ2ZXJBdXRoZW50aWNh
dGlvblJvb3RSNDYuY3JsMIGEBggrBgEFBQcBAQR4MHYwTwYIKwYBBQUHMAKGQ2h0
dHA6Ly9jcnQuc2VjdGlnby5jb20vU2VjdGlnb1B1YmxpY1NlcnZlckF1dGhlbnRp
Y2F0aW9uUm9vdFI0Ni5wN2MwIwYIKwYBBQUHMAGGF2h0dHA6Ly9vY3NwLnNlY3Rp
Z28uY29tMA0GCSqGSIb3DQEBDAUAA4ICAQBP/UQxKHBFQTfLCE6B7MkHDnFHqMlk
3boabJl0VxzIyLvMcgY6MVUwG0tOw/0aOPxKMwGTUQ+Mbj06XFQ9zwHP1rWpiGW3
SiJRhsGRY8BXTrU4l34Ysb30q77mTdjLXJfClBXRnVB0Gj/3eQmIIUSG16yjRKm4
g4MMXBK66Egq1VFHDvlSRRwZtiYzgXyv6umJMmtDtWqeyYXK5N1XGQ7UdlPUEpf5
/TI7zsFIR2PpgFmfedXReAtkwfiuwu2lVP5FcUMl9ZJyqSacV0Jd4PXkWKkcIWCb
a5KhD7TCCSyiLQWAbZLBG7TX+HBAaIAuCWPG5CaSK2H5qtIUlkrsw7keWBxW1Q6L
/j8N7vqb5KRAEDeBWIx9u5OqGORvRSo6FqZ7rq4opmXCMgLhJx4Cojccoj0i+p8o
Rfz32Yag1NPGBII2YNvgSbGKcDlpdxtvoKDPXnYn/2KBrJfCssWVadI83XbNc+n+
fdSupnjRzPY0KHx+V0glh3Qx14hYaGFJ0v4Of+kbrUyoHA1Ex5Lb0pZUU6vawIST
2X2bIDtDwJwObKgRRYPwUg+bo1Tp3/JL8uoYfb4ibbQHkMjYgGaartCpFeEZZbHa
ZIT+D2OnrLUsZuM4N5slfyi42i3NVnhmmduazaexMoWDATwL/8v2FH2t5Zrz7l++
qBfllYs4GyW26A==
-----END CERTIFICATE-----`;

let dispatcherInstalled = false;
export function installTtbDispatcher(): void {
  if (dispatcherInstalled) return;
  setGlobalDispatcher(
    new Agent({ connect: { ca: [...rootCertificates, TTB_INTERMEDIATE_CA] } }),
  );
  dispatcherInstalled = true;
}

export const TTB_BASE = "https://ttbonline.gov/colasonline";
export const SEARCH_PAGE = `${TTB_BASE}/publicPageBasicCola.do`;
export const SEARCH_PROCESS = `${TTB_BASE}/publicSearchColasBasicProcess.do?action=search`;
export const NEXT_PAGE = `${TTB_BASE}/publicPageBasicCola.do?action=page&pgfcn=nextset`;
export const DETAIL_URL = (ttbId: string) =>
  `${TTB_BASE}/viewColaDetails.do?action=publicDisplaySearchBasic&ttbid=${ttbId}`;
export const PRINT_URL = (ttbId: string) =>
  `${TTB_BASE}/viewColaDetails.do?action=publicFormDisplay&ttbid=${ttbId}`;

const USER_AGENT = "spirits-best/0.1 (patrick.hulin@gmail.com)";
const MAX_RETRIES = 4;

export class CookieJar {
  private cookies = new Map<string, string>();

  ingest(res: Response): void {
    const raw =
      (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
    for (const sc of raw) {
      const eq = sc.indexOf("=");
      if (eq < 0) continue;
      const name = sc.slice(0, eq).trim();
      const semi = sc.indexOf(";", eq);
      this.cookies.set(name, sc.slice(eq + 1, semi < 0 ? sc.length : semi));
    }
  }

  header(): string | undefined {
    if (this.cookies.size === 0) return undefined;
    return Array.from(this.cookies, ([k, v]) => `${k}=${v}`).join("; ");
  }
}

export type FetchAttempt = {
  url: string;
  attempt: number;
  delayMs: number;
  message: string;
};

export type FetchOpts = RequestInit & {
  jar: CookieJar;
  onAttempt?: (a: FetchAttempt) => void;
};

export async function ttbFetch(url: string, opts: FetchOpts): Promise<string> {
  installTtbDispatcher();
  const { jar, onAttempt, ...init } = opts;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const headers: Record<string, string> = {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        ...((init.headers as Record<string, string>) ?? {}),
      };
      const cookie = jar.header();
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(url, { ...init, headers, redirect: "follow" });
      jar.ingest(res);
      const body = await res.text();
      if (res.ok) return body;
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw new Error(`${res.status} ${res.statusText}`);
      }
      lastErr = new Error(`${res.status} ${res.statusText}`);
    } catch (e) {
      lastErr = e;
    }
    if (attempt === MAX_RETRIES) break;
    const delayMs = Math.min(15000, 500 * 2 ** (attempt - 1));
    onAttempt?.({ url, attempt, delayMs, message: (lastErr as Error).message });
    await sleep(delayMs);
  }
  throw lastErr ?? new Error(`${url}: exhausted retries`);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Token-bucket-ish rate limiter: ensures a minimum gap between successive
// awaits of `gate()`. Shared across all jobs so we never exceed 10 req/s
// regardless of how many things are running.
export class RateLimiter {
  private nextAt = 0;
  constructor(private gapMs: number) {}
  async gate(): Promise<void> {
    const now = Date.now();
    const wait = this.nextAt - now;
    if (wait > 0) await sleep(wait);
    this.nextAt = Math.max(now, this.nextAt) + this.gapMs;
  }
  setRps(rps: number): void {
    this.gapMs = Math.ceil(1000 / Math.max(1, rps));
  }
}

export const rateLimiter = new RateLimiter(100); // 10 req/s
