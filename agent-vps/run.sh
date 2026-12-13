#!/bin/bash
# Agent Robi sur le VPS (service robi-agent, lancé chaque jour à 9h47 par robi-agent.timer) :
#  - volet blog : un article par jour, langue en roulement ES / FR (Maroc) / EN (saute si le dernier a moins de 20 h) ;
#  - volet kanban : une carte « auto » à chaque passage.
# Garde-fous : consignes (prompt*.md), outils interdits ci-dessous, 45 min max par volet.
set -u
D=/home/robi/agent; LOG=$D/log.txt; WEB=/home/robi/ROBI_WEB
set -a; . /etc/robi.env; set +a
export PATH=/usr/local/bin:/usr/bin:/bin HOME=/home/robi
exec 9>"$D/lock"; flock -n 9 || exit 0
DEBUT=$(date '+%F %H:%M:%S'); echo "=== $DEBUT DÉBUT ===" >> "$LOG"
cd "$WEB" || exit 1
git pull -q --ff-only origin main >> "$LOG" 2>&1 && npm ci --no-audit --no-fund -s >> "$LOG" 2>&1
# Les consignes suivent le dépôt : une PR sur agent-vps/ suffit, sans recopier à la main.
cp agent-vps/prompt*.md "$D/" 2>>"$LOG"
NOGO=("Bash(git push origin main*)" "Bash(git push -f*)" "Bash(git push --force*)" "Bash(git push origin HEAD:main*)"
      "Bash(gh pr merge*)" "Bash(vercel*)" "Bash(npx vercel*)" "Bash(firebase deploy*)" "Bash(npx firebase*)"
      "Bash(git stash*)" "Bash(rm -rf*)" "Bash(curl*)" "Bash(wget*)")
lancer() { env -u ROBI_BOT_TOKEN timeout 45m claude -p "$(cat "$1")" --permission-mode acceptEdits \
  --allowedTools Bash Read Write Edit Skill Glob Grep --disallowedTools "${NOGO[@]}"; }

if [[ ! -f $D/last ]] || (( $(date +%s) - $(stat -c %Y "$D/last") >= 20*3600 )); then
  OUT=$(mktemp); echo "=== $(date '+%F %H:%M') BLOG ===" >> "$LOG"
  lancer "$D/prompt.md" > "$OUT" 2>&1; cat "$OUT" >> "$LOG"
  if grep -q 'robi-app.com/fr/blog/' "$OUT"; then touch "$D/last"; echo "BLOG OK" >> "$LOG"; else echo "BLOG ÉCHEC (pas d'URL)" >> "$LOG"; fi
  rm -f "$OUT"
fi

cd "$WEB"; git checkout -q main 2>/dev/null
# Santé : une carte « auto » par erreur nouvelle de l'onglet Santé (sans Claude), prise en priorité ci-dessous.
echo "=== $(date '+%F %H:%M') SANTÉ ===" >> "$LOG"
npx tsx scripts/sante.ts >> "$LOG" 2>&1
# L'app doit pouvoir se construire et se tester avant une PR de correction.
( cd /home/robi/ROBI_APP && git checkout -q main && git pull -q --ff-only origin main && npm ci --no-audit --no-fund -s \
  && npm ci --prefix functions --no-audit --no-fund -s ) >> "$LOG" 2>&1
cd "$WEB"
echo "=== $(date '+%F %H:%M') KANBAN ===" >> "$LOG"
lancer "$D/prompt-kanban.md" >> "$LOG" 2>&1
cd "$WEB" && git checkout -q main 2>/dev/null; cd /home/robi/ROBI_APP && git checkout -q main 2>/dev/null
# run.sh lui-même : remplacé ici, avant toute sortie (nouveau fichier, celui en cours reste lu jusqu'au bout).
cp "$WEB/agent-vps/run.sh" "$D/run.sh.new" && chmod 755 "$D/run.sh.new" && mv "$D/run.sh.new" "$D/run.sh"
# Point de la semaine : le lundi seulement (Ralph ne veut pas de message Telegram chaque matin).
[[ $(date +%u) == 1 ]] || { echo "=== $(date '+%F %H:%M') FIN (pas de point, ce n'est pas lundi) ===" >> "$LOG"; exit 0; }
POINT=$(cd "$WEB" && lancer "$D/prompt-resultats.md" 2>>"$LOG" | tail -c 3000)
echo "=== $(date '+%F %H:%M') POINT ===" >> "$LOG"; echo "$POINT" >> "$LOG"
# Compte rendu sur Telegram (bot @robiagentai_bot), tiré du journal des 7 derniers jours.
if [[ -n "${ROBI_BOT_TOKEN:-}" && -n "${ROBI_RALPH_ID:-}" ]]; then
  DEPUIS=$(date -d '6 days ago' +%F)
  R=$(awk -v d="$DEPUIS" '/^=== [0-9]{4}-/{ok=($2>=d)} ok' "$LOG" | grep -E "^(BLOG OK|BLOG ÉCHEC|Santé :|\+ Santé|CARTE :)" | sed 's/ \[s:[0-9a-f]*\]//')
  curl -s -m 20 "https://api.telegram.org/bot$ROBI_BOT_TOKEN/sendMessage" --data-urlencode "chat_id=$ROBI_RALPH_ID" \
    --data-urlencode "text=☀️ Point de la semaine
${POINT:-point indisponible}

Passages de l'agent (7 jours) : ${R:-rien à signaler}" >/dev/null
fi
exit 0
