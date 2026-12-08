#!/usr/bin/env node
/**
 * Robi task runner — ouvre une fenêtre Terminal par tâche du kanban.
 *
 * Le navigateur ne peut pas lancer un programme sur la machine : c'est une
 * barrière volontaire, pas un manque. Ce petit serveur est le seul passage,
 * et il est donc traité comme tel — il exécute des prompts, ce qui revient à
 * donner un clavier à qui l'atteint.
 *
 *   node scripts/robi-task-runner.mjs
 *
 * Choix de sécurité, dans l'ordre d'importance :
 *
 * 1. Écoute sur 127.0.0.1 uniquement. Rien du réseau local n'atteint le port.
 * 2. Jeton partagé, généré au premier lancement et gardé hors du dépôt. Il
 *    n'est PAS dans le bundle de l'admin : le site est public, un secret
 *    compilé dedans serait lisible par n'importe qui. Tu le colles une fois
 *    dans l'admin, il reste dans le localStorage du navigateur.
 * 3. Le client n'envoie jamais de chemin, seulement une clé de dépôt
 *    ("app" ou "site"). La correspondance vit ici. Aucune traversée de
 *    répertoire n'est possible, même avec le jeton.
 * 4. Le prompt ne touche jamais une ligne de commande. Il est écrit dans un
 *    fichier, que le script relit à l'exécution. Un brief contenant des
 *    guillemets ou un `;` ne peut donc rien exécuter.
 * 5. CORS restreint aux origines de l'admin.
 */
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync, readdirSync, statSync, createReadStream } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, resolve, sep, extname, basename } from "node:path";
import { randomBytes } from "node:crypto";

const PORT = 4599;
const HOST = "127.0.0.1";

/** Seuls dépôts ouvrables. Le client choisit une clé, jamais un chemin. */
const REPOS = {
  app: join(homedir(), "Desktop", "ROBI", "ROBI_APP"),
  site: join(homedir(), "Desktop", "ROBI", "ROBI_WEB"),
};

/** Origines autorisées à parler au runner. */
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://robi-app.com",
  "https://www.robi-app.com",
  "https://go.robi-app.com",
]);

// ─── Jeton ────────────────────────────────────────────────────────────
const TOKEN_FILE = join(homedir(), ".robi-task-runner-token");
const token = existsSync(TOKEN_FILE)
  ? readFileSync(TOKEN_FILE, "utf8").trim()
  : (() => {
      const t = randomBytes(24).toString("hex");
      writeFileSync(TOKEN_FILE, t, { mode: 0o600 });
      return t;
    })();

// ─── Binaire claude ───────────────────────────────────────────────────
// Terminal démarre un shell de login dont le PATH ne contient pas forcément
// ~/.local/bin. On résout le chemin absolu une fois, ici.
const claudeBin = await new Promise((resolve) => {
  execFile("/bin/zsh", ["-lc", "command -v claude"], (err, stdout) => {
    resolve(err ? null : stdout.trim());
  });
});

if (!claudeBin) {
  console.error("✗ `claude` introuvable dans le PATH d'un shell de login.");
  process.exit(1);
}

// ─── Lancement dans VS Code ───────────────────────────────────────────
//
// L'extension Claude Code enregistre un handler d'URI à l'exécution
// (window.registerUriHandler dans extension.js) : la déclaration dans
// package.json est facultative, d'où son absence trompeuse. Le handler accepte
//   vscode://anthropic.claude-code/open?prompt=…&session=…
// et exécute claude-vscode.primaryEditor.open — le panneau Claude, pas un
// terminal.
//
// Il manque un paramètre de dossier : le panneau s'ouvre dans la fenêtre VS
// Code active. On ouvre donc d'abord le bon dépôt, puis on envoie l'URI.
const VSCODE_BIN = "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const run = (bin, args) =>
  new Promise((resolve, reject) =>
    execFile(bin, args, (err) => (err ? reject(err) : resolve()))
  );

const launchVSCode = async (repoKey, prompt) => {
  const cwd = REPOS[repoKey];
  // -n : une fenêtre par tâche, ce qui donne les « petites fenêtres »
  // séparées plutôt qu'un panneau qui écrase le précédent.
  await run(VSCODE_BIN, ["-n", cwd]);
  // Laisse la fenêtre s'initialiser : l'extension s'active sur
  // onStartupFinished, et une URI envoyée trop tôt part dans le vide.
  await sleep(3000);
  const uri = `vscode://anthropic.claude-code/open?prompt=${encodeURIComponent(prompt)}`;
  // execFile, donc pas de shell : le prompt reste un argument, jamais du code.
  await run("/usr/bin/open", [uri]);
};

// ─── Lancement dans un Terminal (repli) ───────────────────────────────
const launch = (repoKey, prompt) => {
  const cwd = REPOS[repoKey];
  const dir = mkdtempSync(join(tmpdir(), "robi-task-"));
  const promptFile = join(dir, "prompt.txt");
  const script = join(dir, "tache.command");

  writeFileSync(promptFile, prompt, { mode: 0o600 });

  // Le prompt est relu depuis le fichier au moment de l'exécution : il
  // n'apparaît jamais dans la ligne de commande, donc rien à échapper.
  writeFileSync(
    script,
    [
      "#!/bin/zsh",
      `cd ${JSON.stringify(cwd)} || exit 1`,
      `exec ${JSON.stringify(claudeBin)} "$(cat ${JSON.stringify(promptFile)})"`,
      "",
    ].join("\n"),
    { mode: 0o700 }
  );
  chmodSync(script, 0o700);

  // `open` confie le .command à Terminal, qui ouvre une nouvelle fenêtre.
  return new Promise((resolve, reject) => {
    execFile("/usr/bin/open", [script], (err) => (err ? reject(err) : resolve()));
  });
};

// ─── Synchronisation du dossier partagé ───────────────────────────────
//
// L'admin envoie une liste {nom, url}. Les URL de téléchargement Firebase
// portent un jeton et valent donc capacité de lecture : elles ne quittent
// jamais le navigateur de Ralph et sa propre machine.
//
// Le nom de fichier vient d'Internet : il est réduit à son basename et
// débarrassé de tout séparateur, sinon un nom du type "../../.zshrc"
// écrirait hors du dossier.
const SHARED_DIR = join(homedir(), "Desktop", "ROBI_PARTAGE");
const STORAGE_HOST = "firebasestorage.googleapis.com";
const MAX_FILES = 200;

const safeBasename = (raw) => {
  const base = String(raw).split(/[/\\]/).pop() || "";
  const clean = base.replace(/^\.+/, "").replace(/[\x00-\x1f]/g, "").trim();
  return clean || `fichier-${Date.now()}`;
};

/** Un dossier = des segments sûrs joints par "/" ; vide ou "divers" = racine. */
const safeFolder = (raw) => {
  const f = String(raw || "")
    .split(/[/\\]/)
    .map((seg) => seg.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^[.-]+|-+$/g, "").slice(0, 40))
    .filter(Boolean)
    .slice(0, 5)
    .join("/");
  return f && f !== "divers" ? f : "";
};

const syncFiles = async (files) => {
  mkdirSync(SHARED_DIR, { recursive: true });
  const written = [];
  for (const f of files.slice(0, MAX_FILES)) {
    const url = new URL(String(f.url));
    // Seul l'hôte de Storage est accepté : sans ce contrôle, l'endpoint
    // deviendrait un téléchargeur universel pilotable depuis le navigateur.
    if (url.protocol !== "https:" || url.hostname !== STORAGE_HOST) {
      throw new Error(`hôte non autorisé : ${url.hostname}`);
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`téléchargement échoué (${res.status}) pour ${f.name}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const folder = safeFolder(f.folder);
    const dir = folder ? join(SHARED_DIR, folder) : SHARED_DIR;
    mkdirSync(dir, { recursive: true });
    const name = safeBasename(f.name);
    writeFileSync(join(dir, name), buf);
    written.push(folder ? `${folder}/${name}` : name);
  }
  return written;
};

// ─── Lecture du dossier partagé (sens montant) ────────────────────────
//
// Claude dépose ses productions dans ~/Desktop/ROBI_PARTAGE ; l'admin veut
// les monter dans la médiathèque sans passer par le Finder. Le runner ne
// fait que LIRE ce dossier : c'est le navigateur, avec les droits admin de
// Ralph, qui écrit dans Storage. Deux verrous : le chemin demandé est résolu
// puis vérifié comme descendant de SHARED_DIR (aucun `..` ne sort), et rien
// d'autre que ce dossier n'est jamais servi.
const MIME = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".avif": "image/avif",
  ".pdf": "application/pdf", ".mp4": "video/mp4", ".mov": "video/quicktime",
  ".json": "application/json", ".md": "text/markdown", ".txt": "text/plain",
  ".html": "text/html", ".csv": "text/csv", ".zip": "application/zip",
};
const mimeOf = (p) => MIME[extname(p).toLowerCase()] || "application/octet-stream";
const MAX_DEPTH = 4;
const MAX_LIST = 2000;
const MAX_FILE = 50 * 1024 * 1024;

const walkShared = (dir = SHARED_DIR, depth = 0, out = []) => {
  if (!existsSync(dir) || depth > MAX_DEPTH || out.length >= MAX_LIST) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { walkShared(full, depth + 1, out); continue; }
    if (!entry.isFile()) continue;
    const st = statSync(full);
    if (st.size > MAX_FILE) continue;
    const rel = full.slice(SHARED_DIR.length + 1).split(sep).join("/");
    out.push({
      path: rel,
      name: entry.name,
      folder: rel.includes("/") ? rel.split("/")[0] : "divers",
      size: st.size,
      mtime: st.mtime.toISOString(),
      contentType: mimeOf(entry.name),
    });
    if (out.length >= MAX_LIST) break;
  }
  return out;
};

/** Chemin absolu d'un fichier demandé, ou null s'il sort du dossier partagé. */
const insideShared = (rel) => {
  const abs = resolve(SHARED_DIR, String(rel || ""));
  if (abs !== SHARED_DIR && !abs.startsWith(SHARED_DIR + sep)) return null;
  if (basename(abs).startsWith(".")) return null;
  if (!existsSync(abs) || !statSync(abs).isFile()) return null;
  return abs;
};

// ─── Serveur ──────────────────────────────────────────────────────────
const cors = (req, res) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Headers", "content-type, x-runner-token");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  // Chrome exige cet en-tête pour qu'une page publique atteigne une adresse
  // privée (Private Network Access), sinon le préflight échoue.
  if (req.headers["access-control-request-private-network"]) {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
};

const json = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  cors(req, res);

  if (req.method === "OPTIONS") return res.writeHead(204).end();

  // Sonde d'existence : l'admin s'en sert pour n'afficher le bouton que si le
  // runner tourne. Volontairement sans jeton, elle ne révèle rien.
  if (req.method === "GET" && req.url === "/health") {
    return json(res, 200, { ok: true, repos: Object.keys(REPOS), sharedDir: SHARED_DIR });
  }

  const url = new URL(req.url, `http://${HOST}`);

  if (req.method === "GET" && url.pathname === "/shared") {
    if (req.headers["x-runner-token"] !== token) return json(res, 401, { error: "jeton invalide" });
    try {
      const files = walkShared().sort((a, b) => b.mtime.localeCompare(a.mtime));
      return json(res, 200, { ok: true, dir: SHARED_DIR, files });
    } catch (e) {
      return json(res, 500, { error: String(e.message || e) });
    }
  }

  if (req.method === "GET" && url.pathname === "/shared/file") {
    if (req.headers["x-runner-token"] !== token) return json(res, 401, { error: "jeton invalide" });
    const abs = insideShared(url.searchParams.get("path"));
    if (!abs) return json(res, 404, { error: "fichier introuvable" });
    res.writeHead(200, { "content-type": mimeOf(abs), "content-length": statSync(abs).size });
    return createReadStream(abs).pipe(res);
  }

  if (req.method === "POST" && req.url === "/sync") {
    if (req.headers["x-runner-token"] !== token) return json(res, 401, { error: "jeton invalide" });
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 500_000) req.destroy();   // une liste d'URL, pas des fichiers
    });
    req.on("end", async () => {
      try {
        const { files } = JSON.parse(raw);
        if (!Array.isArray(files)) return json(res, 400, { error: "liste de fichiers attendue" });
        const written = await syncFiles(files);
        console.log(`→ ${written.length} fichier(s) synchronisé(s) dans ${SHARED_DIR}`);
        json(res, 200, { ok: true, written, dir: SHARED_DIR });
      } catch (e) {
        json(res, 500, { error: String(e.message || e) });
      }
    });
    return;
  }

  if (req.method === "POST" && req.url === "/run") {
    if (req.headers["x-runner-token"] !== token) return json(res, 401, { error: "jeton invalide" });

    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 20_000) req.destroy();
    });
    req.on("end", async () => {
      try {
        const { repo, prompt, mode } = JSON.parse(raw);
        if (!REPOS[repo]) return json(res, 400, { error: "dépôt inconnu" });
        if (typeof prompt !== "string" || !prompt.trim()) return json(res, 400, { error: "prompt vide" });
        if (mode && mode !== "vscode" && mode !== "terminal") return json(res, 400, { error: "mode inconnu" });
        const target = mode === "terminal" ? "terminal" : "vscode";
        await (target === "terminal" ? launch(repo, prompt) : launchVSCode(repo, prompt));
        console.log(`→ ${target} ouvert sur ${repo} : ${prompt.split("\n")[0].slice(0, 70)}`);
        json(res, 200, { ok: true });
      } catch (e) {
        json(res, 500, { error: String(e.message || e) });
      }
    });
    return;
  }

  json(res, 404, { error: "route inconnue" });
}).listen(PORT, HOST, () => {
  console.log(`Robi task runner — http://${HOST}:${PORT}`);
  console.log(`claude : ${claudeBin}`);
  console.log(`\nJeton à coller une fois dans l'admin (onglet Tâches) :\n\n  ${token}\n`);
});
