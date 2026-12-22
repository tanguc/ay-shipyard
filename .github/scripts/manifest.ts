// manifest tooling for ay-shipyard
//
//   bun .github/scripts/manifest.ts sync                 copy manifest.txt into install.sh
//   bun .github/scripts/manifest.ts cascade [--write]    read each component's latest release
//       [--fixtures DIR] [--root DIR]                     and rewrite both manifest copies
//
// cascade reads GH_TOKEN for public repos (rate limits only) and AYSTACK_READ_TOKEN for
// private ones; a private component without that token is skipped with a warning.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const COMPONENTS = ["gateway", "bulkhead", "logbook", "aybar", "ay"] as const;
export const PLUGINS = ["bulkhead", "logbook"];

const EMBED_START = "<<'AY_SHIPYARD_MANIFEST'\n";
const EMBED_END = "\nAY_SHIPYARD_MANIFEST\n";

export function get(text: string, key: string): string {
  let v = "";
  for (const line of text.split("\n")) {
    if (/^\s*#/.test(line) || !line.includes("=")) continue;
    const i = line.indexOf("=");
    if (line.slice(0, i) === key) v = line.slice(i + 1);
  }
  return v;
}

// keys must already exist: the manifest lists every key of every component, so a
// rewrite never has to decide where a new line goes
export function set(text: string, key: string, value: string): string {
  let hit = 0;
  const out = text.split("\n").map((line) => {
    if (/^\s*#/.test(line)) return line;
    const i = line.indexOf("=");
    if (i > 0 && line.slice(0, i) === key) {
      hit++;
      return `${key}=${value}`;
    }
    return line;
  });
  if (hit !== 1) throw new Error(`manifest key ${key} found ${hit} times, expected once`);
  return out.join("\n");
}

export function embedded(script: string): string {
  const a = script.indexOf(EMBED_START);
  const b = script.indexOf(EMBED_END, a);
  if (a < 0 || b < 0) throw new Error("install.sh has no embedded manifest");
  return script.slice(a + EMBED_START.length, b) + "\n";
}

export function embed(script: string, manifest: string): string {
  const a = script.indexOf(EMBED_START);
  const b = script.indexOf(EMBED_END, a);
  if (a < 0 || b < 0) throw new Error("install.sh has no embedded manifest");
  const body = manifest.endsWith("\n") ? manifest.slice(0, -1) : manifest;
  return script.slice(0, a + EMBED_START.length) + body + script.slice(b);
}

export function archKeys(text: string, comp: string): string[] {
  const fixed = get(text, `${comp}.arch`);
  return fixed ? [fixed] : ["aarch64", "amd64"];
}

export function assetName(text: string, comp: string, version: string, arch: string): string {
  return get(text, `${comp}.asset`).replaceAll("{version}", version).replaceAll("{arch}", arch);
}

export function slug(text: string, comp: string): string {
  const repo = get(text, `${comp}.repo`);
  const m = repo.match(/github\.com\/([^/]+\/[^/]+?)(\.git)?$/);
  if (!m) throw new Error(`${comp}.repo is not a GitHub URL: ${repo}`);
  return m[1];
}

export function cmpVersion(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.replace(/^v/, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function parseChecksums(body: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of body.split("\n")) {
    const r = line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/);
    if (r) m.set(r[2], r[1]);
  }
  return m;
}

export function parseCompat(body: string): string {
  for (const line of body.split("\n")) {
    const r = line.trim().match(/^gateway=v?(.+)$/);
    if (r) return r[1];
  }
  return "";
}

export type Release = { tag: string; assets: string[] };

export interface Source {
  // null: the repo has no release yet. throws NoAccess for a private repo without a token
  latest(slug: string, priv: boolean): Promise<Release | null>;
  file(slug: string, tag: string, name: string, priv: boolean): Promise<string>;
}

export class NoAccess extends Error {}

export class GitHubSource implements Source {
  constructor(
    private token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? "",
    private privToken = process.env.AYSTACK_READ_TOKEN ?? "",
    private api = "https://api.github.com",
  ) {}

  private headers(priv: boolean, accept = "application/vnd.github+json"): Record<string, string> {
    const t = priv ? this.privToken : this.token;
    if (priv && !t) throw new NoAccess("AYSTACK_READ_TOKEN is not set");
    const h: Record<string, string> = { Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ay-shipyard-cascade" };
    if (t) h.Authorization = `Bearer ${t}`;
    return h;
  }

  private ids = new Map<string, number>();

  async latest(slug: string, priv: boolean): Promise<Release | null> {
    const r = await fetch(`${this.api}/repos/${slug}/releases/latest`, { headers: this.headers(priv) });
    if (r.status === 404) {
      if (priv) throw new NoAccess(`no release visible in ${slug}; the token may not reach it`);
      return null;
    }
    if (!r.ok) throw new Error(`${slug}: latest release: HTTP ${r.status}`);
    const j = (await r.json()) as { tag_name: string; assets: { id: number; name: string }[] };
    for (const a of j.assets) this.ids.set(`${slug}/${j.tag_name}/${a.name}`, a.id);
    return { tag: j.tag_name, assets: j.assets.map((a) => a.name) };
  }

  async file(slug: string, tag: string, name: string, priv: boolean): Promise<string> {
    const id = this.ids.get(`${slug}/${tag}/${name}`);
    if (id === undefined) throw new Error(`${slug} ${tag} has no asset ${name}`);
    // the API answers with a redirect to signed storage; follow it without the token
    let r = await fetch(`${this.api}/repos/${slug}/releases/assets/${id}`, {
      headers: this.headers(priv, "application/octet-stream"),
      redirect: "manual",
    });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) r = await fetch(loc, { headers: { "User-Agent": "ay-shipyard-cascade" } });
    if (!r.ok) throw new Error(`${slug} ${tag} ${name}: HTTP ${r.status}`);
    return await r.text();
  }
}

// DIR/<repo>/latest holds the tag, DIR/<repo>/<tag>/ the assets
export class FixtureSource implements Source {
  constructor(private dir: string, private privAccess = true) {}

  async latest(slug: string, priv: boolean): Promise<Release | null> {
    if (priv && !this.privAccess) throw new NoAccess("no token for private repos");
    const repo = slug.split("/")[1];
    const p = join(this.dir, repo, "latest");
    if (!existsSync(p)) return null;
    const tag = readFileSync(p, "utf8").trim();
    const d = join(this.dir, repo, tag);
    const assets = existsSync(d) ? (await Array.fromAsync(new Bun.Glob("*").scan({ cwd: d }))).sort() : [];
    return { tag, assets };
  }

  async file(slug: string, tag: string, name: string): Promise<string> {
    return readFileSync(join(this.dir, slug.split("/")[1], tag, name), "utf8");
  }
}

type Found = { comp: string; version: string; shas: Record<string, string>; gateway?: string };

export type CascadeResult = { text: string; changes: string[]; warnings: string[] };

// what one component's latest release would set, or a reason it can't be used
async function inspect(text: string, comp: string, src: Source): Promise<Found | string | null> {
  const s = slug(text, comp);
  const priv = get(text, `${comp}.private`) === "1";
  let rel: Release | null;
  try {
    rel = await src.latest(s, priv);
  } catch (e) {
    if (e instanceof NoAccess) return `${comp}: skipped, ${s} is private and ${e.message}`;
    throw e;
  }
  if (!rel) return null;
  const version = rel.tag.replace(/^v/, "");
  if (!rel.assets.includes("checksums.txt")) return `${comp}: ${s} ${rel.tag} has no checksums.txt, kept as is`;
  const sums = parseChecksums(await src.file(s, rel.tag, "checksums.txt", priv));
  const shas: Record<string, string> = {};
  for (const arch of archKeys(text, comp)) {
    const name = assetName(text, comp, version, arch);
    const sha = sums.get(name);
    if (!sha || !rel.assets.includes(name)) return `${comp}: ${s} ${rel.tag} lacks ${name} (or its checksum), kept as is`;
    shas[arch] = sha;
  }
  const found: Found = { comp, version, shas };
  if (PLUGINS.includes(comp)) {
    if (!rel.assets.includes("compat.txt")) return `${comp}: ${s} ${rel.tag} has no compat.txt, kept as is`;
    found.gateway = parseCompat(await src.file(s, rel.tag, "compat.txt", priv));
    if (!found.gateway) return `${comp}: ${s} ${rel.tag} compat.txt names no gateway version, kept as is`;
  }
  return found;
}

function apply(text: string, f: Found): string {
  text = set(text, `${f.comp}.release`, "github");
  text = set(text, `${f.comp}.version`, f.version);
  for (const [arch, sha] of Object.entries(f.shas)) text = set(text, `${f.comp}.sha256.${arch}`, sha);
  if (f.gateway !== undefined) text = set(text, `${f.comp}.gateway`, f.gateway);
  return text;
}

function same(text: string, f: Found): boolean {
  return apply(text, f) === text;
}

export async function cascade(text: string, src: Source): Promise<CascadeResult> {
  const warnings: string[] = [];
  const found = new Map<string, Found>();
  for (const comp of COMPONENTS) {
    const r = await inspect(text, comp, src);
    if (typeof r === "string") warnings.push(r);
    else if (r) found.set(comp, r);
  }

  // plugins only work in the gateway they were built against, so the gateway moves
  // only when every plugin with a release has caught up with it. Until then the
  // gateway stays and only plugins built for the current one are taken.
  const current = get(text, "gateway.version");
  const gw = found.get("gateway");
  let target = current;
  if (gw) {
    const lagging = PLUGINS.filter((p) => found.has(p) && found.get(p)!.gateway !== gw.version);
    if (lagging.length === 0) target = gw.version;
    else
      warnings.push(
        `gateway: ${gw.version} is out but ${lagging.map((p) => `${p} is built for ${found.get(p)!.gateway}`).join(", ")}; staying on ${current}`,
      );
  }
  if (gw && target !== gw.version) found.delete("gateway");
  for (const p of PLUGINS) {
    const f = found.get(p);
    if (f && f.gateway !== target) {
      warnings.push(`${p}: ${f.version} is built for gateway ${f.gateway}, the manifest gateway is ${target}; kept as is`);
      found.delete(p);
    }
  }

  const changes: string[] = [];
  for (const comp of COMPONENTS) {
    const f = found.get(comp);
    if (!f || same(text, f)) continue;
    const was = get(text, `${comp}.release`) === "none" ? "" : get(text, `${comp}.version`);
    changes.push(was && was !== f.version ? `${comp} ${f.version}` : was ? `${comp} ${f.version} (checksums)` : `${comp} ${f.version} (new)`);
    text = apply(text, f);
  }
  return { text, changes, warnings };
}

export function commitMessage(changes: string[]): string {
  return `fix(manifest): ${changes.join(", ")}`;
}

async function main(argv: string[]) {
  const r0 = argv.indexOf("--root");
  const root = r0 >= 0 ? resolve(argv[r0 + 1]) : resolve(import.meta.dir, "../..");
  const mfPath = join(root, "manifest.txt");
  const shPath = join(root, "install.sh");
  const cmd = argv[0];
  if (cmd === "sync") {
    writeFileSync(shPath, embed(readFileSync(shPath, "utf8"), readFileSync(mfPath, "utf8")));
    return;
  }
  if (cmd !== "cascade") {
    console.error("usage: manifest.ts sync | cascade [--write] [--fixtures DIR] [--root DIR]");
    process.exit(2);
  }
  const fx = argv.indexOf("--fixtures");
  // fixtures stand in for the API, private repos included only with the token set
  const src: Source = fx >= 0 ? new FixtureSource(argv[fx + 1], !!process.env.AYSTACK_READ_TOKEN) : new GitHubSource();
  const before = readFileSync(mfPath, "utf8");
  const r = await cascade(before, src);
  for (const w of r.warnings) console.log(process.env.GITHUB_ACTIONS ? `::warning::${w}` : `warning: ${w}`);
  const changed = r.text !== before;
  const msg = changed ? commitMessage(r.changes) : "";
  console.log(changed ? msg : "manifest is up to date");
  if (changed && argv.includes("--write")) {
    writeFileSync(mfPath, r.text);
    writeFileSync(shPath, embed(readFileSync(shPath, "utf8"), r.text));
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nmessage=${msg}\n`);
}

if (import.meta.main) await main(process.argv.slice(2));
