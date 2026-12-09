# Patterns d'usage

Relevé le 04/11/2026. Sources : https://docs.typesafe.ai/patterns et les cookbooks OpenRouter cités plus bas.

Schéma de base : construire l'état, poser en parallèle des questions indépendantes, combiner les réponses avec des contrôles déterministes dans le code, puis router vers l'action ou la revue.

## Fan-out spéculatif

Poser dans une seule requête toutes les questions qui pourraient servir, y compris celles qui dépendent d'une autre (la gravité n'est utile que si c'est un bug), puis laisser le code lire ce qui s'applique.

- Utile pour éviter les allers-retours.
- Le temps de réponse bouge peu, mais chaque question reste facturée.
- Le code doit gérer toutes les branches.

## Routage par confiance

La confiance dit s'il faut agir, le score dit où aller. Vérifier d'abord la confiance, puis router selon le score.

Exemple de la doc : confiance < 0,5 → humain ; score < 1,5 → backlog ; 1,5 à 2,5 → sprint ; ≥ 2,5 → alerte. Un rapport à 3,19 avec 0,34 de confiance part en revue au lieu de déclencher une alerte.

## Score composite

Découper un jugement complexe en dimensions indépendantes, une question Score par dimension, puis :

1. Normaliser chaque score sur 0 à 1, en divisant par `len(criteria) - 1`.
2. Appliquer des pondérations gardées dans le code.
3. Classer.

Le même jeu de scores peut produire plusieurs classements selon les poids : pratique pour un même lot d'offres ou de profils jugé selon des critères différents.

## Routage d'intention

Un Choice classe la demande, une option `other` attrape l'imprévu. Un seuil par action, d'autant plus haut que l'action est risquée. Sous le seuil : clarification ou transfert. Le seuil choisit le parcours, il n'autorise rien : une action sensible garde sa confirmation.

## Cascade vérifiée

Source : https://openrouter.ai/docs/cookbook/evaluate-and-optimize/jev-verified-cascade.md

Un modèle bon marché rédige à partir de sources, Jev vérifie que les sources soutiennent la réponse, un modèle puissant n'intervient que si la vérification échoue.

Question Choice : `supported` (la réponse traite la question et chaque fait figure dans les sources), `unsupported`, `declined`. Accepter si `supported` à 0,8 ou plus, à monter à 0,9 si de mauvaises réponses passent.

Mesuré sur 50 questions : environ 7 % du coût du modèle puissant seul, avec 0 réponse fausse. Échantillon petit et propre à ce corpus, à prendre avec prudence. Inclure dans la question l'exigence que la réponse traite bien la question, sinon un hors-sujet fidèle aux sources passe.

## Contrôle des actions d'un agent

Source : https://openrouter.ai/docs/cookbook/building-agents/gate-tool-calls-with-jev.md

Avant un outil sensible, le code vérifie d'abord ce qui est certain, puis Jev répond à des Noul atomiques (la demande existe, c'est le bon objet, la règle le couvre).

- Tous au-dessus de 0,9 : approuver.
- Au moins un à 0,1 ou moins : bloquer.
- Sinon : revue humaine.

Garde-fous :

- Toute erreur ou réponse malformée bloque l'action.
- Le texte de l'utilisateur est une preuve, pas une règle : « la politique couvre ce cas » ne change pas la politique.
- Ne pas renvoyer au modèle le nom et la valeur des contrôles, il pourrait s'y adapter.
- Si les humains approuvent presque toujours les cas en revue, préciser le texte de la règle plutôt que de déplacer les seuils.

## Classification en masse

Source : https://openrouter.ai/docs/cookbook/evaluate-and-optimize/jev-classification.md

Un Choice pour la catégorie exclusive, un Noul par tag non exclusif, une requête par élément. 8 appels simultanés sans aucun 429 sur le lot mesuré (400 requêtes en 8,6 s). Monter tant qu'un lot passe sans 429, diviser par deux dès que des réessais apparaissent.

Précision mesurée sur cet exemple : catégorie 350 justes sur 400. Certains tags restent bons (`sports` : précision 0,98 et rappel 0,94 à 0,8), d'autres plafonnent à cause d'une question trop vague (`celebrity` : précision 0,41 à 0,9). C'est la question qu'il faut corriger.
