// Bot Telegram de l'agent Robi (@robiagentai_bot), service robi-bot, compte robi du VPS.
// Ralph seul (ROBI_RALPH_ID). Un message = Claude qui travaille dans ROBI_WEB / ROBI_APP (même session tant qu'on ne fait pas /nouveau).
// Claude ouvre des PR ; seul ce code fusionne, sur le bouton « Mettre en ligne » de Ralph (deux appuis).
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
const DEPOTS = { web: 'DevKarma707/robi-seo-site', app: 'DevKarma707/ROBI_AI' };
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

// ——— PR : liste et mise en ligne ———
const prsOuvertes = async () => {
  const liste = [];
  for (const [cle, depot] of Object.entries(DEPOTS)) {
    const r = await cmd('gh', ['pr', 'list', '-R', depot, '--state', 'open', '--json', 'number,title,url,isDraft,mergeable']);
    if (r.err) throw new Error(`GitHub (${cle}) : ${r.out.slice(0, 200)}`);
    for (const p of JSON.parse(r.out || '[]')) liste.push({ cle, ...p });
  }
  return liste;
};
const boutonsPR = (prs) => prs.map((p) => [{ text: `🚀 Mettre en ligne : ${p.cle === 'app' ? 'app' : 'site'} #${p.number}`, callback_data: `mel:${p.cle}:${p.number}` }]);
const PR_RE = /https:\/\/github\.com\/DevKarma707\/(robi-seo-site|ROBI_AI)\/pull\/(\d+)/g;
const prsDansTexte = (t) => [...new Map([...String(t).matchAll(PR_RE)].map((m) => [m[0], { cle: m[1] === 'ROBI_AI' ? 'app' : 'web', number: m[2] }])).values()];

const mettreEnLigne = async (cle, n) => {
  const depot = DEPOTS[cle];
  const v = await cmd('gh', ['pr', 'view', n, '-R', depot, '--json', 'state,mergeable,title,statusCheckRollup']);
  if (v.err) return `Je n'arrive pas à lire la PR #${n} : ${v.out.slice(0, 200)}`;
  const pr = JSON.parse(v.out);
  if (pr.state !== 'OPEN') return `La PR #${n} n'est plus ouverte (${pr.state}).`;
  if (pr.mergeable === 'CONFLICTING') return `La PR #${n} est en conflit avec la version en ligne : demande-moi de la remettre à jour.`;
  const rouges = (pr.statusCheckRollup || []).filter((c) => ['FAILURE', 'ERROR', 'TIMED_OUT'].includes(c.conclusion || c.state));
  if (rouges.length) return `La PR #${n} a des vérifications en échec (${rouges.map((c) => c.name || c.context).join(', ')}) : je ne la mets pas en ligne.`;
  const m = await cmd('gh', ['pr', 'merge', n, '-R', depot, '--squash', '--delete-branch']);
  if (m.err) return `La mise en ligne de #${n} a échoué : ${m.out.slice(0, 300)}`;
  return `✅ « ${pr.title} » est fusionnée. ${cle === 'app' ? "L'app se remet en ligne d'elle-même (quelques minutes)." : 'Le site se remet en ligne en 1 à 2 minutes.'}`;
};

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
      const reponse = await parlerAClaude(file.shift());
      const prs = prsDansTexte(reponse);
      await envoyer(reponse, prs.length ? boutonsPR(prs) : null);
    }
  } finally { occupe = false; }
};

// ——— Commandes ———
const AIDE = [
  "Je suis l'agent Robi. Écris-moi ce que tu veux : je regarde l'app, le site, l'admin, je corrige et j'ouvre une PR.",
  '/sante : les erreurs de l\'onglet Santé, avec un bouton pour les faire corriger',
  '/prs : ce qui attend d\'être mis en ligne',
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
  if (c === '/prs') {
    const prs = await prsOuvertes();
    if (!prs.length) return envoyer('Rien n\'attend d\'être mis en ligne.');
    return envoyer(prs.map((p) => `• ${p.cle === 'app' ? 'App' : 'Site'} #${p.number} : ${p.title}\n  ${p.url}`).join('\n'), boutonsPR(prs));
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
  if (quoi === 'mel') {
    return envoyer(`Mettre en ligne la PR #${n} (${cle === 'app' ? 'app, pour tes clients' : 'site'}) ? Je vérifie qu'elle est prête avant.`,
      [[{ text: '✅ Oui, en ligne', callback_data: `ok:${cle}:${n}` }, { text: '❌ Non', callback_data: 'non' }]]);
  }
  if (quoi === 'ok' && DEPOTS[cle] && /^\d+$/.test(n)) return envoyer(await mettreEnLigne(cle, n));
  if (quoi === 'non') return envoyer('Ok, rien n\'est mis en ligne.');
  if (quoi === 'sante') {
    const r = await cmd('npx', ['tsx', 'scripts/sante.ts']);
    await envoyer(r.err ? `Le relevé a échoué : ${r.out.slice(-300)}` : 'Cartes créées dans le kanban. Je lance la correction.');
    if (!r.err) return commande('/agent');
  }
};

// ——— Boucle ———
await tg('setMyCommands', { commands: [
  { command: 'sante', description: 'Erreurs de l\'onglet Santé' },
  { command: 'prs', description: 'Ce qui attend d\'être mis en ligne' },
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
