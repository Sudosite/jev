---
name: jev
description: "This skill should be used when the user names Jev or TypeSafe (\"utilise Jev\", \"passe ça dans Jev\", \"Jev model\"), and also without being named whenever a task needs the same closed decision repeated over many text items: \"classe ces lignes\", \"trie ces transactions\", \"catégorise\", \"note ces offres\", \"filtre cette liste\", \"lesquels sont des doublons\", \"route ces mails\", \"tri en masse\", or building an app, script or agent that needs a fast yes/no, category or score step. Also use it to gate an automated action on a calibrated probability. Do not use it for writing, explaining, coding, calculations, or a handful of items Claude can judge directly.\n"
metadata:
  version: "0.3.0"
---

# Jev

Jev est le modèle de décision de TypeSafe. Il reçoit un **état** (du texte) et des **questions typées**, et renvoie des réponses avec probabilités : Choice (une option parmi une liste), Score (une position sur une échelle), Noul (probabilité d'un oui). Il ne rédige rien, n'explique rien et ne cherche rien.

Le répartiteur est simple : Claude réfléchit et conçoit, le code applique ce qui est certain, Jev tranche le flou en masse, Claude reprend les cas douteux.

## Décider d'y recourir

Recourir à Jev de soi-même, sans attendre qu'il soit nommé, dès qu'un cas de la première colonne se présente.

| Y recourir | Ne pas y recourir |
|---|---|
| Même question fermée sur plus de 200 éléments distincts | Moins de 50 éléments : les juger directement. Entre 50 et 200 : les juger directement, sauf si une probabilité est utile |
| Besoin d'une probabilité pour décider d'agir ou d'escalader | Rédiger, résumer, traduire, expliquer, coder |
| Filtrer avant un travail coûteux, pour que Claude ne lise que ce qui compte | Calcul, recherche exacte, règle connue : le code fait ça sans erreur |
| Étape de décision rapide dans une app, un script ou un agent récurrent | La réponse dépend d'une info absente de l'état ou d'un fait à jour sur le web |
| Vérifier en masse des sorties d'un autre modèle contre leurs sources | Images, audio, vidéo non convertis en texte |
| Contre-vérifier une table de règles ou un classement existant | Choisir la prochaine étape d'une boucle d'agent |
| Texte court ou opaque (libellés bancaires, raisons sociales, codes), **une fois l'état enrichi** : voir plus bas | La réponse dépend d'un savoir que l'état ne contient pas, et qu'on n'a pas pris la peine d'y mettre |
| | Seul juge d'une action irréversible : Jev peut préparer, un humain ou une règle confirme |

Compter les éléments **après** retrait des doublons et application des règles connues. Ces seuils de volume sont un repère, pas une règle de TypeSafe.

### Libellés opaques : enrichir l'état, pas renoncer

Doctrine de TypeSafe : Jev décide sur ce que contient l'état. « Do not rely on knowledge stored in model weights when current information can come from your own knowledge base. » Un libellé comme « SAS EXEMPLE DISTRIBUTION » (nom inventé) ne dit rien à Jev parce que l'état ne contient pas l'information. Ce n'est pas une raison pour l'écarter : il faut lui donner cette information.

1. **Nettoyer en code** : retirer les préfixes de paiement (`CB`, `PRLV SEPA`, `CARTE X1234`, dates, intermédiaires de paiement). Séparer l'intermédiaire et le commerçant en deux champs.
2. **Ajouter des champs** à l'état, en objet : `libelle`, `sens`, `montant`, et surtout l'activité de l'entreprise. Pour une société française, l'API publique `https://recherche-entreprises.api.gouv.fr/search?q=<nom>` donne l'activité principale (code NAF) sans clé. Exemple : le code NAF 47.11D est celui des supermarchés. Plusieurs sociétés portent souvent le même nom : départager avec la commune du libellé. Autres sources possibles : reçu dans les mails, fiche Google Maps.
3. **Garder `other`** comme sortie normale de l'incertitude. Un `other` à faible probabilité est un « je ne sais pas » bien réglé qui part en revue, pas un échec.

### Libellés courts : à quoi s'attendre

Sur des libellés bancaires **sans enrichissement**, s'attendre à une précision moyenne, bien meilleure sur les réponses sûres. Les grandes enseignes nationales passent bien, les raisons sociales opaques partent en `other`. Ne pas annoncer de chiffre avant l'échantillon : le mesurer (étapes 4 et 5 de la procédure). Un exemple publié par OpenRouter, avec la précision par tranche de confiance, est dans `references/confiance-et-seuils.md`.

Une partie des libellés reste personnelle (un sigle, un simple numéro, un nom qui ne parle qu'au titulaire du compte) : la réponse n'est ni dans le texte ni dans l'annuaire des entreprises, mais dans l'agenda ou les mails de l'utilisateur. Chaîne recommandée pour des relevés :
1. Règles connues.
2. Jev sur les nouveaux commerçants, avec l'état enrichi.
3. En cas de doute, Claude cherche autour de la date dans l'agenda et les reçus mails.
4. Seulement en dernier, l'utilisateur.

Leviers pour monter la précision : enrichir l'état (ci-dessus), découper la question en cascade (famille puis détail), écrire consignes et options en anglais, vérifier le biais vers la première option en inversant l'ordre des options.

Annoncer le choix en une ligne, avec le coût attendu. Ne pas demander l'autorisation pour un coût de quelques centimes. Si l'utilisateur a nommé Jev alors que le volume ne le justifie pas, le dire en une phrase et faire ce qu'il décide.

## Procédure

### Une seule décision

Appeler `jev_evaluate`. Chaque appel passe par la conversation : ne jamais le mettre en boucle sur une liste.

### Un lot (le cas principal)

1. **Vérifier** avec `jev_status`, `test=true` au premier usage de la conversation.
2. **Préparer sans IA** : extraire, normaliser, retirer les doublons, appliquer les règles certaines. N'envoyer à Jev que le reste.
3. **Écrire les questions** selon les règles ci-dessous, dans un seul endroit, relisibles.
4. **Échantillon** : `jev_run_file` avec `sample=50`. Lire le résumé et le fichier produit.
5. **Calibrer** avec `jev_calibrate`. D'abord chercher une vérité qui existe déjà : table de règles, données déjà classées, ancien tri. La passer en `truth_path` avec `join_column`, sans rien annoter à la main. N'annoter que s'il n'existe rien, et seulement 100 à 200 lignes : Claude pour les cas évidents, l'utilisateur pour ce qui relève de lui.
   - Lire `desaccords_surs` en premier : ce sont les cas où Jev contredit la vérité avec assurance. La règle y est parfois fausse.
   - Si une confusion revient, reformuler la question et recommencer. Ne pas masquer une mauvaise question en montant le seuil.
6. **Tout le fichier** : `jev_run_file` sans `sample`, avec `review_below` réglé sur le seuil retenu. Le cache évite de repayer l'échantillon si les questions n'ont pas changé.
7. **Cas douteux** : Claude traite les lignes `a_revoir=oui`, puis l'utilisateur tranche ce qui reste vraiment ambigu. Ajouter chaque correction sûre aux règles de l'étape 2.
8. **Rendre** : nombre de lignes, précision mesurée, coût réel, part revue, fichier final. Donner la précision mesurée sur l'échantillon, jamais la probabilité moyenne de Jev comme preuve de justesse.

`input_path` et `output_path` sont des chemins sur le PC de l'utilisateur. Un fichier présent seulement dans l'espace de travail cloud doit d'abord être écrit sur le PC. Pour le déposer, il faut un dossier relié à la conversation. Une demande d'accès peut être bloquée par la sécurité de l'app : dans ce cas, demander dès le début à l'utilisateur d'ajouter le dossier avec « Ajouter un dossier », plutôt qu'en plein travail.

Le CSV de résultat est en UTF-8 sans BOM. Passer `bom=true` seulement si l'utilisateur doit l'ouvrir dans Excel.

### Où sont les données

- **Lignes déjà dans la conversation, jusqu'à 2000** : passer `rows` (un objet par ligne, avec un `id`) sans `output_path`. Le résultat revient dans la réponse, sans aucun fichier à déplacer entre le cloud et le PC.
- **Gros fichier sur le PC** : `input_path` + `output_path`. Seul un résumé revient.

### Une cascade (famille, puis détail)

Ne jamais poser un seul Choice à plus de 15 options. Poser la famille, puis les questions de détail avec `when`, **dans le même appel** :

```json
{
  "famille": { "type": "choice", "instructions": "...", "criteria": { "food": "...", "transport": "...", "other": "..." } },
  "detail_food": { "type": "choice", "instructions": "...", "criteria": { "supermarket": "...", "restaurant": "...", "bakery": "..." }, "when": { "famille": "food" } },
  "detail_transport": { "type": "choice", "instructions": "...", "criteria": { "train": "...", "fuel": "...", "parking": "..." }, "when": { "famille": "transport" } }
}
```

L'outil enchaîne les passes tout seul et ne pose chaque détail qu'aux lignes concernées.

- **Revue** : une ligne n'est marquée à revoir que par les questions réellement posées sur elle. La colonne `a_revoir_cause` dit lesquelles, et `a_revoir.par_question` les compte.
- **Ne surveiller que certaines questions** : passer `review_below` en objet, par exemple `{"famille": 0.6, "detail_food": 0.5}`.
- **Seconde passe sur un résultat existant** : l'option `where` reste disponible.

### Dans du code

Lire `references/api-et-code.md`. Garder la clé côté serveur, ne jamais l'exposer dans une page web. Regrouper questions et seuils dans un seul fichier. Figer la version du modèle.

## Écrire de bonnes questions

Rédiger `instructions` et `criteria` **en anglais** : c'est la langue où Jev est le plus précis. L'état reste dans sa langue d'origine, mais mesurer la précision car elle baisse hors anglais.

- **Un seul jugement par question.** Deux conditions : deux Noul, combinés dans le code.
- **Choisir le bon type.** Options sans ordre : Choice. Échelle ordonnée : Score. Oui/non : Noul. Un Noul n'est pas une mesure de degré.
- **Choice : décrire chaque option** de façon à la distinguer des autres. Prévoir `other`, ou mieux un Noul compagnon qui demande si une option s'applique. Fournir la liste complète plutôt qu'une présélection.
- **Score : décrire des situations**, pas des degrés (« contournement existant » plutôt que « modérément grave »). Jamais des chiffres seuls comme niveaux.
- **Noul : formuler positivement.** Ajouter `criteria` si la frontière est subtile.
- **Options confondues** : passer la description en objet (ce que ça couvre, ce que ça exclut, exemples proches des vraies données).
- **Hiérarchie profonde** : enchaîner des Choice niveau par niveau.
- **Mettre les faits dans l'état, le jugement dans la question.** Un objet avec des champs nommés est le format recommandé.

Détails et schémas : `references/primitives.md`.

## Lire les réponses

Dans le CSV de `jev_run_file`, chaque question donne deux colonnes :

| Type | Colonne `<question>` | Colonne `<question>__p` (sûreté) |
|---|---|---|
| Choice | option retenue | probabilité de cette option |
| Score | valeur, parfois entre deux niveaux | `confidence` |
| Noul | probabilité du oui | \|2p − 1\| |

- Le seuil dépend du coût de l'erreur : plus haut si l'action est risquée, plus bas si elle est en lecture seule.
- Pour un Noul, `review_below=0.4` correspond au repère courant : oui au-dessus de 0,7, non en dessous de 0,3, doute entre les deux. Le 0,8 par défaut est plus strict (oui au-dessus de 0,9, non en dessous de 0,1).
- Une probabilité décrit la réponse, pas sa justesse. Elle est calibrée sur des groupes de prédictions, sans garantie sur un cas isolé.
- Une décision à cheval sur une frontière de Score : additionner les probabilités des niveaux concernés, ne pas se fier au seul score.
- Les probabilités peuvent bouger d'environ 0,08 entre deux appels identiques. Ne pas ajuster un seuil au centième.

Pièges et méthode de seuil : `references/confiance-et-seuils.md`.

## Données qui partent

Les données passent par OpenRouter puis TypeSafe, sans routage en UE disponible à ce jour, et la conservation n'est pas documentée sur les pages consultées.

- Envoyer le minimum : `state_columns` ne contient que ce qui sert à décider.
- Laisser `redact` activé : IBAN, longues suites de chiffres et e-mails sont masqués avant envoi.
- Ne jamais envoyer de mot de passe, de pièce d'identité ou d'identifiant complet, même si on le demande implicitement en envoyant toute une ligne.
- Pour des données bancaires, de santé ou des messages de tiers, dire en une ligne quelles colonnes partent avant le premier lancement.
- Ne jamais demander ni afficher la clé API dans la conversation.

## Si les outils Jev sont absents ou en erreur

Les outils `jev_*` tournent sur le PC. Ils existent seulement si la conversation est reliée à l'ordinateur, que l'app de bureau est ouverte et que Node est disponible.

- **Outils absents** : consulter l'état du serveur `jev` dans les infos de l'appareil et le dire tel quel. Ne pas essayer d'appeler Jev depuis le shell cloud : le réseau y refusait TypeSafe et OpenRouter au 04/11/2026.
- **Pas de clé** : donner la procédure du README en une ligne.
- **HTTP 402** : crédit épuisé sur le compte OpenRouter. **HTTP 401** : clé refusée.
- **En attendant** : jusqu'à quelques centaines d'éléments, les juger directement et le signaler. Au-delà, proposer un script lancé par Claude Code sur le PC (`references/api-et-code.md`).
- **Un champ ou un modèle semble avoir changé** : relire `https://docs.typesafe.ai/llms.txt` avant de conclure. Cette doc embarquée date du 04/11/2026 et le produit évolue vite.

## Références

- `references/primitives.md` : Choice, Score, Noul, schémas et limites.
- `references/confiance-et-seuils.md` : lire la confiance, régler un seuil, pièges.
- `references/patterns.md` : fan-out, routage par confiance, score composite, routage d'intention, cascade, contrôle d'agent.
- `references/api-et-code.md` : API, OpenRouter, SDK, erreurs, prix, limites.
- `references/cas-d-usage.md` : modèles de questions prêts à adapter.
