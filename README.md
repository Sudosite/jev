# Jev pour Claude

Ce plugin branche **Jev**, le modèle de décision de TypeSafe (via OpenRouter), dans Claude pour trier, classer et noter de longues listes de texte : transactions, mails, offres, résumés d'articles, doublons. Jev ne rédige rien. Il répond à des questions fermées (une option parmi une liste, une note sur une échelle, un oui ou non) avec une probabilité, ce qui permet de ne relire que les cas douteux.

## Contenu

- **La skill `jev`** dit à Claude quand recourir à Jev, c'est-à-dire quand la même décision se répète sur des centaines d'éléments. Elle explique aussi comment écrire de bonnes questions, régler un seuil et relire les cas douteux.
- **Quatre outils locaux**, servis par un petit serveur Node sans dépendance :
  - `jev_status` vérifie que la clé est trouvée et fait un essai si on le demande.
  - `jev_evaluate` prend une décision sur un seul élément.
  - `jev_run_file` traite tout un fichier CSV, JSON ou JSONL, ou jusqu'à 2000 lignes passées directement. Avec un fichier, les données ne passent pas par la conversation. Les doublons ne sont payés qu'une fois, une reprise ne repaie rien, un plafond limite le coût, et les IBAN, longs numéros et e-mails sont masqués avant l'envoi.
  - `jev_calibrate` mesure la précision par seuil à partir de réponses connues. Il n'appelle pas Jev et ne coûte rien.

## Prérequis

- **Une clé OpenRouter** (https://openrouter.ai/keys) avec un peu de crédit. Quelques dollars suffisent : un lot de quelques centaines de lignes coûte quelques centimes. Aucun compte TypeSafe n'est nécessaire.
- **Node 18 ou plus**, accessible par la commande `node`.
- **Claude Code**, ou **l'app Claude de bureau** dans une session Cowork sur votre ordinateur. Les outils `jev_*` tournent sur votre machine : ils ne sont pas disponibles dans une simple conversation.

## Installation depuis GitHub

Dans **Claude Code** :

```
/plugin marketplace add Sudosite/jev
/plugin install jev@sudo-site
/reload-plugins
```

`/reload-plugins` charge le plugin sans quitter la session. Relancer Claude Code fait la même chose.

Dans **l'app Claude** : ouvrez **Customize › Plugins**, puis **Add › Add marketplace**, saisissez `Sudosite/jev` et installez `jev`. Les outils sont chargés à la session Cowork suivante.

## La clé

Ne collez jamais la clé dans une conversation. Le plugin la cherche dans cet ordre :

1. la variable d'environnement `OPENROUTER_API_KEY`, ou `TYPESAFE_API_KEY` pour une clé TypeSafe directe ;
2. sinon, le fichier `~/.config/jev/key`, qui contient la clé sur une seule ligne. Il est relu à chaque appel, donc inutile de redémarrer.

Windows (PowerShell), en remplaçant `COLLER_LA_CLE` :

```powershell
New-Item -Force -ItemType Directory "$HOME\.config\jev" | Out-Null; Set-Content -NoNewline "$HOME\.config\jev\key" "COLLER_LA_CLE"
```

macOS ou Linux :

```bash
mkdir -p ~/.config/jev && printf '%s' 'COLLER_LA_CLE' > ~/.config/jev/key && chmod 600 ~/.config/jev/key
```

Pour vérifier, demandez à Claude : « vérifie que Jev est prêt ». Il appelle `jev_status`.

## Exemple

> J'ai 800 transactions dans `releve.csv`, avec les colonnes `date`, `libelle` et `montant`. Classe-les par catégorie avec Jev et dis-moi lesquelles relire.

Claude vérifie la clé, retire les doublons et écrit les questions. Il lance ensuite un échantillon de 50 lignes et mesure la précision avant de traiter tout le fichier. Vous obtenez un CSV avec, pour chaque question, la réponse et sa probabilité, plus une colonne `a_revoir` qui signale les cas douteux.

## Réglages facultatifs

- `JEV_MODEL` remplace le modèle par défaut, `typesafe/jev-1.14` via OpenRouter.
- `JEV_KEY_FILE` donne un autre emplacement pour le fichier de clé.
- `JEV_BASE_URL` donne une autre adresse d'API.

## Données et limites

- Les lignes envoyées passent par OpenRouter, puis par TypeSafe. Il n'existe pas de routage en UE à ce jour. Pour un lot, seules les colonnes choisies partent (`state_columns`), et le masquage des IBAN, numéros et e-mails est actif par défaut.
- La doc embarquée a été relevée en novembre 2026 et le produit évolue vite. Si un champ ne correspond plus, relisez https://docs.typesafe.ai/llms.txt.
- Ce projet est indépendant. Il n'a aucun lien avec TypeSafe, OpenRouter ou Anthropic.

— sudo site
