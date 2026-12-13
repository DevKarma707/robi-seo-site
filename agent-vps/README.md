# Agent Robi sur le VPS

Source des fichiers posés sur le VPS Hostinger (compte `robi`). Depuis le 13/12/2026, `run.sh` recopie à chaque passage `prompt*.md` et lui-même depuis le dépôt : une PR fusionnée suffit. Installation initiale ou unités systemd :

    for f in run.sh prompt.md prompt-kanban.md; do scp -P 2222 agent-vps/$f root@193.203.191.30:/home/robi/agent/; done
    scp -P 2222 agent-vps/robi-agent.{service,timer} root@193.203.191.30:/etc/systemd/system/ && ssh -p 2222 root@193.203.191.30 'chown robi:robi /home/robi/agent/*; systemctl daemon-reload'

- Chaque jour à 9h47 (Paris) : blog (un article par jour, langue en roulement ES / FR Maroc / EN), relevé Santé (`scripts/sante.ts`, une carte « auto » par erreur nouvelle), puis une carte « auto » du kanban → branche + lien de PR, carte en « À valider ». Le point Telegram (résultats + compte rendu) part le lundi seulement. Bot Telegram @robiagentai_bot (service robi-bot) : /sante, /agent, /nouveau.
- Clés : `/etc/robi.env` (root:robi 640) : TZ, CLAUDE_CODE_OAUTH_TOKEN, FIREBASE_SERVICE_ACCOUNT, ADMIN_STATS_SECRET, ROBI_BOT_TOKEN, ROBI_RALPH_ID. Pas de jeton GitHub : l'agent pousse des branches et donne un lien de PR ; relecture et mise en ligne avec Claude Code sur le Mac.
- GitHub : deploy keys en écriture `~/.ssh/web` (robi-seo-site) et `~/.ssh/app` (ROBI_AI), hôtes `github-web` / `github-app`.
- Journal : `/home/robi/agent/log.txt`. L'agent ne fusionne rien et ne met rien en ligne.
