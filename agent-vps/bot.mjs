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
const ATTENTE = process.env.ROBI_ATTENTE || `${HOME}/agent/attente`;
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

// ——— Ce qui attend le oui de Ralph (mails, posts) : préparé par Claude, exécuté ici sur ✅ ———
const veillerAttente = async () => {
  const montres = lire('attente-montree.json', []);
  let fichiers = [];
  try { fichiers = fs.readdirSync(ATTENTE).filter((f) => /^[0-9a-f]{8}\.json$/.test(f)); } catch { return; }
  for (const f of fichiers) {
    const id = f.slice(0, 8);
    if (montres.includes(id)) continue;
    let a; try { a = JSON.parse(fs.readFileSync(`${ATTENTE}/${f}`, 'utf8')); } catch { continue; }
    const apercu = a.type === 'mail' ? `✉️ Mail prêt\n${a.resume}\n\n${a.texte}` : `📣 Post à programmer\n${a.resume}`;
    await envoyer(apercu, [[{ text: a.type === 'mail' ? '✅ Envoyer' : '✅ Programmer', callback_data: `go:${id}` }, { text: '❌ Annuler', callback_data: `stop:${id}` }]]);
    montres.push(id);
    ecrire('attente-montree.json', montres.slice(-300));
  }
};
const executerAttente = async (id) => {
  const r = await new Promise((ok) => execFile('npx', ['tsx', 'scripts/agent.ts', 'executer', id], { cwd: WEB, env: { ...envOutils(), ROBI_EXECUTANT: 'bot' }, timeout: 180_000 },
    (err, out, errout) => ok(err ? `❌ ${(errout || err.message).replace(/^✖ /, '').slice(0, 400)}` : `✅ ${out.trim()}`)));
  return envoyer(r);
};

// ——— Commandes ———
const AIDE = [
  "Je suis l'agent Robi. Demande-moi tes résultats, des prospects, des mails ou des relances, programmer les posts, ou un bug à corriger. Rien ne part chez quelqu'un sans ton ✅.",
  '/resultats : Google, pubs, inscrits, santé de l\'app',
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
  if (c === '/resultats') return traiter('Fais-moi le point des résultats de Robi sur 7 jours (npx tsx scripts/agent.ts resultats 7) : Google, pubs Meta, inscrits et usage de l\'app, santé. Court, les chiffres qui comptent, ce qui monte ou baisse, et une action à faire.');
  if (c === '/agent') {
    spawn('/bin/bash', [`${AGENT}/run.sh`], { cwd: HOME, env: envOutils(), detached: true, stdio: 'ignore' }).unref();
    return envoyer('C\'est parti. Je t\'écris quand le passage est fini (souvent 10 à 30 min).');
  }
  return envoyer(AIDE);
};

const bouton = async (q) => {
  await tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  const [quoi, cle, n] = String(q.data || '').split(':');
  if (quoi === 'go' && /^[0-9a-f]{8}$/.test(cle)) return executerAttente(cle);
  if (quoi === 'stop' && /^[0-9a-f]{8}$/.test(cle)) { fs.rmSync(`${ATTENTE}/${cle}.json`, { force: true }); return envoyer('Annulé, rien n\'est parti.'); }
  if (quoi === 'sante') {
    const r = await cmd('npx', ['tsx', 'scripts/sante.ts']);
    await envoyer(r.err ? `Le relevé a échoué : ${r.out.slice(-300)}` : 'Cartes créées dans le kanban. Je lance la correction.');
    if (!r.err) return commande('/agent');
  }
};

// ——— Boucle ———
await tg('setMyCommands', { commands: [
  { command: 'resultats', description: 'Google, pubs, inscrits, santé' },
  { command: 'sante', description: 'Erreurs de l\'onglet Santé' },
  { command: 'agent', description: 'Lancer le passage du matin' },
  { command: 'nouveau', description: 'Nouvelle conversation' },
  { command: 'aide', description: 'Ce que je sais faire' },
] }).catch((e) => console.error(e.message));

setInterval(() => veillerAttente().catch((e) => console.error('attente', e.message)), 10_000);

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
