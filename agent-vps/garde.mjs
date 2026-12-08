// Garde-fou de l'agent Robi (hook PreToolUse de Claude, compte robi du VPS), pour le bot comme pour le passage du matin.
// Regarde toute la commande Bash, pas seulement son début : `cd x && gh pr merge` est refusé aussi.
// Seul le code du bot met en ligne (bouton « Mettre en ligne » de Ralph) ; Claude ouvre des PR, rien de plus.
let raw = '';
for await (const chunk of process.stdin) raw += chunk;
const input = JSON.parse(raw || '{}');
const cmd = input.tool_name === 'Bash' ? String(input.tool_input?.command || '') : '';
const fichier = String(input.tool_input?.file_path || input.tool_input?.path || '');

const refuse = (why) => { console.error(why); process.exit(2); };

if (/\/etc\/robi\.env|bot-state\/|\.ssh\//.test(cmd + ' ' + fichier)) refuse('Interdit : clés et fichiers du bot.');
if (!cmd) process.exit(0);

const REGLES = [
  [/ROBI_EXECUTANT|agent\.ts['"]?\s+executer/, 'Un mail ou un post ne part que par le bouton ✅ de Ralph dans Telegram : prépare-le (mail-preparer, post-programmer).'],
  [/\bgh\s+pr\s+merge\b|\bgh\s+api\b|\bgh\s+auth\b|\bgh\s+repo\s+(delete|edit)\b|\bgh\s+secret\b|\bgh\s+workflow\s+run\b/, 'Fusionner ou réglages GitHub : jamais. Ouvre la PR, Ralph met en ligne par le bouton du bot.'],
  [/\bgit\s+push\b[^;&|\n]*(\s(-f|--force\S*)\b|\s\+|\s(origin\s+)?(\S+:)?(refs\/heads\/)?main\b|HEAD:main)/, 'Pousser sur main ou en force : jamais. Pousse une branche agent/… et ouvre une PR.'],
  [/\bgit\s+stash\b/, 'git stash interdit (un autre agent peut travailler dans le dossier).'],
  [/\b(firebase|vercel)\b[^;&|\n]*\b(deploy|--prod|env|login)\b|\bnpx\s+(firebase|vercel)\b/, 'Déployer : jamais depuis le VPS. La mise en ligne passe par la fusion de la PR.'],
  [/\b(curl|wget)\b/, 'curl et wget interdits.'],
  [/\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/, 'rm -rf interdit.'],
  [/\b(printenv|env)\s*($|[|;&>])|\bset\s*($|[|;&])|\/proc\/[^ ]*\/environ|\$\{?(GH_TOKEN|ROBI_BOT_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|ADMIN_STATS_SECRET|FIREBASE_SERVICE_ACCOUNT)\b/, 'Lire les clés : interdit.'],
  [/\bsudo\b|\bsystemctl\b|\bcrontab\b/, 'Réglages du serveur : interdit.'],
];
for (const [re, why] of REGLES) if (re.test(cmd)) refuse(why);
process.exit(0);
