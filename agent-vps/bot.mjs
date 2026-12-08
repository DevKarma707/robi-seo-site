// Bot Telegram de l'agent Robi (@robiagentai_bot), service robi-bot, compte robi du VPS.
// Ralph seul (ROBI_RALPH_ID). Un message = Claude qui travaille dans ROBI_WEB / ROBI_APP (même session tant qu'on ne fait pas /nouveau).
// Pour le code : l'agent prépare une branche et un lien de PR ; la relecture et la mise en ligne se font avec Claude Code sur le Mac.
import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

const TOKEN = process.env.ROBI_BOT_TOKEN;
const RALPH = String(process.env.ROBI_RALPH_ID || '');
if (!TOKEN || !RALPH) { console.error('ROBI_BOT_TOKEN ou ROBI_RALPH_ID manquant'); process.exit(1); }
const API = `https://api.telegram.org/bot${TOKEN}`;
const HOME = '/home/robi';
const WEB = `${HOME}/ROBI_WEB`;
const ETAT = `${HOME}/bot-state`;
const AGENT = `${HOME}/agent`;
fs.mkdirSync(ETAT, { recursive: true });

const lire = (f, d) => { try { return JSON.parse(fs.readFileSync(`${ETAT}/${f}`, 'utf8')); } catch { return d; } };
const ecrire = (f, v) => fs.writeFileSync(`${ETAT}/${f}`, JSON.stringify(v));

// Délais : sans eux, une coupure réseau gèle le bot (leçon de Nox, 04/12).
const tg = async (method, body) => {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(method === 'getUpdates' ? 65_000 : 30_000),
  });
  const j = await res.json();
  if (!j.ok) throw new Error(`${method} : ${j.description}`);
  return j.result;
};
const envoyer = async (texte, boutons) => {
  const morceaux = String(texte || '…').match(/[\s\S]{1,3900}/g) || ['…'];
  for (const [i, m] of morceaux.entries()) {
    await tg('sendMessage', { chat_id: RALPH, text: m, disable_web_page_preview: true,
      ...(boutons && i === morceaux.length - 1 ? { reply_markup: { inline_keyboard: boutons } } : {}) });
  }
};

// Env de Claude et des outils : sans le jeton du bot.
const envOutils = () => { const e = { ...process.env, HOME, KANBAN_AGENT: 'agent-robi' }; delete e.ROBI_BOT_TOKEN; return e; };
const cmd = (bin, args, cwd = WEB, ms = 300_000) => new Promise((ok) => {
  execFile(bin, args, { cwd, env: envOutils(), timeout: ms, maxBuffer: 16 << 20 }, (err, out, errout) => ok({ err, out: `${out || ''}${err ? `\n${errout || err.message}` : ''}`.trim() }));
});

// ——— Claude ———
let occupe = false;
const file = [];
const parlerAClaude = async (texte) => {
  const session = lire('session.json', null);
  const nouvelle = !session;
  const id = session?.id || randomUUID();
  const args = ['-p', texte, '--output-format', 'json', '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Skill',
    '--disallowedTools', 'WebFetch', 'WebSearch',
    '--append-system-prompt', fs.readFileSync(`${AGENT}/prompt-bot.md`, 'utf8'),
    ...(nouvelle ? ['--session-id', id] : ['--resume', id])];
  const frappe = setInterval(() => tg('sendChatAction', { chat_id: RALPH, action: 'typing' }).catch(() => {}), 5000);
  try {
    const sortie = await new Promise((ok) => {
      const child = spawn('claude', args, { cwd: HOME, env: envOutils(), stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      const fin = setTimeout(() => child.kill('SIGTERM'), 45 * 60_000);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', () => { clearTimeout(fin); ok({ out, err }); });
    });
    let j = null;
    try { j = JSON.parse(sortie.out); } catch { /* sortie illisible */ }
    if (!j) {
      if (!nouvelle) { fs.rmSync(`${ETAT}/session.json`, { force: true }); }
      return `Je n'ai pas pu terminer (${(sortie.err || sortie.out).slice(-300) || 'arrêt au bout de 45 min'}). Renvoie ta demande.`;
    }
    ecrire('session.json', { id: j.session_id || id });
    return j.result || '(rien à dire)';
  } finally { clearInterval(frappe); }
};
const traiter = async (texte) => {
  file.push(texte);
  if (occupe) { await envoyer('Je finis la demande en cours, puis je prends celle-ci.'); return; }
  occupe = true;
  try {
    while (file.length) {
      await envoyer(await parlerAClaude(file.shift()));
    }
  } finally { occupe = false; }
};

// ——— Commandes ———
const AIDE = [
  "Je suis l'agent Robi. Écris-moi ce que tu veux : je regarde l'app, le site, l'admin ; pour un bug, je prépare la correction et Claude Code la relit avant la mise en ligne.",
  '/sante : les erreurs de l\'onglet Santé, avec un bouton pour les faire corriger',
  '/agent : lancer maintenant le passage du matin (blog, santé, une carte du kanban)',
  '/nouveau : repartir d\'une conversation vide',
].join('\n');

const commande = async (c) => {
  if (c === '/start' || c === '/aide') return envoyer(AIDE);
  if (c === '/nouveau') { fs.rmSync(`${ETAT}/session.json`, { force: true }); return envoyer('C\'est noté, on repart de zéro.'); }
  if (c === '/sante') {
    const r = await cmd('npx', ['tsx', 'scripts/sante.ts', '--dry']);
    const lignes = r.out.split('\n').filter((l) => l.startsWith('(essai)') || l.startsWith('Santé') || l.startsWith('✖'))
      .map((l) => l.replace('(essai) ', '• ').replace(/ \[s:\w+\]$/, ''));
    const rien = /: 0 erreur/.test(r.out);
    return envoyer(rien ? '✅ Santé : aucune erreur nouvelle sur 7 jours.' : lignes.join('\n'),
      rien || r.err ? null : [[{ text: '🛠 Les faire corriger maintenant', callback_data: 'sante:corriger' }]]);
  }
  if (c === '/agent') {
    spawn('/bin/bash', [`${AGENT}/run.sh`], { cwd: HOME, env: envOutils(), detached: true, stdio: 'ignore' }).unref();
    return envoyer('C\'est parti. Je t\'écris quand le passage est fini (souvent 10 à 30 min).');
  }
  return envoyer(AIDE);
};

const bouton = async (q) => {
  await tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  const [quoi, cle, n] = String(q.data || '').split(':');
  if (quoi === 'sante') {
    const r = await cmd('npx', ['tsx', 'scripts/sante.ts']);
    await envoyer(r.err ? `Le relevé a échoué : ${r.out.slice(-300)}` : 'Cartes créées dans le kanban. Je lance la correction.');
    if (!r.err) return commande('/agent');
  }
};

// ——— Boucle ———
await tg('setMyCommands', { commands: [
  { command: 'sante', description: 'Erreurs de l\'onglet Santé' },
  { command: 'agent', description: 'Lancer le passage du matin' },
  { command: 'nouveau', description: 'Nouvelle conversation' },
  { command: 'aide', description: 'Ce que je sais faire' },
] }).catch((e) => console.error(e.message));

let offset = lire('offset.json', 0);
for (;;) {
  try {
    const updates = await tg('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] });
    for (const u of updates) {
      offset = u.update_id + 1; ecrire('offset.json', offset);
      const de = String(u.message?.from?.id || u.callback_query?.from?.id || '');
      if (de !== RALPH) continue;
      const tache = u.callback_query ? bouton(u.callback_query)
        : (u.message?.text || '').startsWith('/') ? commande(u.message.text.split(/[\s@]/)[0])
        : u.message?.text ? traiter(u.message.text) : envoyer('Je ne lis que le texte pour l\'instant.');
      tache.catch((e) => { console.error(e); envoyer(`Souci : ${e.message}`).catch(() => {}); });
    }
  } catch (e) {
    console.error('getUpdates', e.message);
    await new Promise((r) => setTimeout(r, 5000));
  }
}
