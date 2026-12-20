import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { createPublicKey, createSign, generateKeyPairSync } from "node:crypto";
import { NextRequest } from "next/server";
import { GET as callback } from "@/app/api/auth/oidc/callback/route";
import { verifySession } from "@/lib/auth/session";

const previous = { ...process.env };
const keys = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const jwk = { ...createPublicKey(keys.publicKey).export({ format: "jwk" }), kid: "local-key", alg: "RS256", use: "sig" };
const state = "route-state";
const verifier = "route-verifier";
const nonce = "route-nonce";
let server: Server | null = null;
let issuer = "";
let tokenRequestValid = false;

beforeEach(async () => {
  tokenRequestValid = false;
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", issuer || "http://127.0.0.1");
    if (url.pathname === "/.well-known/openid-configuration") return json(response, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, userinfo_endpoint: `${issuer}/userinfo`, jwks_uri: `${issuer}/jwks`, end_session_endpoint: `${issuer}/logout` });
    if (url.pathname === "/jwks") return json(response, { keys: [jwk] });
    if (url.pathname === "/token") {
      const body = new URLSearchParams(await read(request));
      tokenRequestValid = body.get("grant_type") === "authorization_code" && body.get("code") === "route-code" && body.get("code_verifier") === verifier && body.get("client_secret") === "client-secret";
      return json(response, { access_token: "access", id_token: idToken() });
    }
    if (url.pathname === "/userinfo") {
      if (request.headers.authorization !== "Bearer access") { response.writeHead(401); response.end(); return; }
      return json(response, { sub: "route-user", email: "user@example.com", groups: ["repocausal-admins"], tenant: "acme" });
    }
    response.writeHead(404); response.end();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Mock issuer did not bind");
  issuer = `http://127.0.0.1:${address.port}`;
  Object.assign(process.env, {
    REPOCAUSAL_OIDC_ISSUER: issuer,
    REPOCAUSAL_OIDC_CLIENT_ID: "client",
    REPOCAUSAL_OIDC_CLIENT_SECRET: "client-secret",
    REPOCAUSAL_OIDC_REDIRECT_URI: "http://localhost/api/auth/oidc/callback",
    REPOCAUSAL_OIDC_ADMIN_GROUP: "repocausal-admins",
    REPOCAUSAL_SESSION_SECRET: "route-test-session-secret-at-least-24",
    REPOCAUSAL_TEAM_MAP: "{}"
  });
});

afterEach(async () => {
  process.env = { ...previous };
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = null;
});

describe("OIDC callback route with a local mock issuer", () => {
  it("validates the code exchange and creates a signed tenant session", async () => {
    const request = new NextRequest(`http://localhost/api/auth/oidc/callback?code=route-code&state=${state}`, {
      headers: { cookie: `repocausal_oidc_state=${state}; repocausal_oidc_verifier=${verifier}; repocausal_oidc_nonce=${nonce}; repocausal_oidc_next=%2Finbox` }
    });
    const response = await callback(request);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/inbox");
    expect(tokenRequestValid).toBe(true);
    const cookie = /repocausal_session=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1];
    expect(cookie).toBeTruthy();
    expect(verifySession(cookie)).toMatchObject({ sub: "route-user", role: "admin", tenant: "acme" });
  });

  it("rejects a state mismatch before contacting the issuer", async () => {
    const request = new NextRequest(`http://localhost/api/auth/oidc/callback?code=route-code&state=wrong`, {
      headers: { cookie: `repocausal_oidc_state=${state}; repocausal_oidc_verifier=${verifier}; repocausal_oidc_nonce=${nonce}` }
    });
    const response = await callback(request);
    expect(response.status).toBe(400);
    expect(tokenRequestValid).toBe(false);
  });
});

function idToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "local-key", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: issuer, aud: "client", sub: "route-user", exp: now + 300, iat: now, nonce })).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  return `${header}.${payload}.${signer.sign(keys.privateKey).toString("base64url")}`;
}

function json(response: import("node:http").ServerResponse, value: unknown): void {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

async function read(request: import("node:http").IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}
