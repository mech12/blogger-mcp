import { OAuth2Client } from "google-auth-library";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { URL } from "node:url";

const SCOPES = ["https://www.googleapis.com/auth/blogger"];

export interface ClientSecret {
  installed?: {
    client_id: string;
    client_secret: string;
    redirect_uris?: string[];
  };
  web?: {
    client_id: string;
    client_secret: string;
    redirect_uris?: string[];
  };
}

function getCredDir(): string {
  return (
    process.env.BLOGGER_MCP_CRED_DIR ||
    path.join(os.homedir(), ".config", "blogger-mcp")
  );
}

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

async function loadClientSecret(): Promise<{
  client_id: string;
  client_secret: string;
}> {
  const p =
    process.env.BLOGGER_MCP_CLIENT_SECRET ||
    path.join(getCredDir(), "client_secret.json");
  const raw = await fs.readFile(p, "utf-8");
  const json = JSON.parse(raw) as ClientSecret;
  const section = json.installed ?? json.web;
  if (!section) {
    throw new Error(
      `Invalid client_secret.json at ${p}: missing "installed" or "web"`,
    );
  }
  return {
    client_id: section.client_id,
    client_secret: section.client_secret,
  };
}

async function loadToken(): Promise<Record<string, unknown> | null> {
  const p = path.join(getCredDir(), "token.json");
  try {
    const raw = await fs.readFile(p, "utf-8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function saveToken(token: Record<string, unknown>): Promise<void> {
  const dir = getCredDir();
  await ensureDir(dir);
  await fs.writeFile(
    path.join(dir, "token.json"),
    JSON.stringify(token, null, 2),
    "utf-8",
  );
}

export async function getAuthenticatedClient(): Promise<OAuth2Client> {
  const { client_id, client_secret } = await loadClientSecret();
  const client = new OAuth2Client({
    clientId: client_id,
    clientSecret: client_secret,
  });

  const existing = await loadToken();
  if (existing) {
    client.setCredentials(existing);
    client.on("tokens", async (tokens) => {
      const merged = { ...existing, ...tokens };
      await saveToken(merged);
    });
    return client;
  }
  throw new Error(
    "No stored token. Run `npm run auth` first to complete OAuth flow.",
  );
}

export async function runInteractiveAuth(port = 3737): Promise<void> {
  const { client_id, client_secret } = await loadClientSecret();
  const redirectUri = `http://localhost:${port}/oauth2callback`;
  const client = new OAuth2Client({
    clientId: client_id,
    clientSecret: client_secret,
    redirectUri,
  });

  const authUrl = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: SCOPES,
  });

  const code: string = await new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        if (!req.url) return;
        const u = new URL(req.url, `http://localhost:${port}`);
        if (u.pathname !== "/oauth2callback") {
          res.writeHead(404).end();
          return;
        }
        const c = u.searchParams.get("code");
        if (!c) {
          res.writeHead(400).end("Missing code");
          reject(new Error("Missing code"));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          "<h2>Authentication complete.</h2><p>You can close this tab.</p>",
        );
        server.close();
        resolve(c);
      } catch (e) {
        reject(e);
      }
    });
    server.listen(port, () => {
      console.error(`\n1) Open this URL in your browser:\n\n${authUrl}\n`);
      console.error(
        `2) Complete consent — browser will redirect to ${redirectUri}\n`,
      );
    });
  });

  const { tokens } = await client.getToken(code);
  await saveToken(tokens as Record<string, unknown>);
  console.error(`\nToken saved to ${path.join(getCredDir(), "token.json")}`);
}
