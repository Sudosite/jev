# Les questions Jev

Relevé le 04/11/2026. Source : https://docs.typesafe.ai/primitives

Une requête contient `model`, `state` et `questions`. Chaque question porte un identifiant choisi librement : il sert de clé dans la réponse et **n'est pas vu par le modèle**. Les noms d'options et les descriptions, eux, sont vus. Toutes les questions d'une requête voient le même état et sont évaluées en parallèle et indépendamment.

## L'état (`state`)

- Chaîne : un message ou un passage unique.
- Objet JSON : champs nommés, enregistrements liés. Format recommandé dans la plupart des cas.
- Tableau : suite de messages ou d'enregistrements.
- Regrouper dans le même état ce qui doit être comparé. Les faits vont dans l'état, le jugement attendu dans la question.
- Texte uniquement en standard. Images et `box` existent en phase précoce, derrière un en-tête spécial, avec un format susceptible de changer.

## Choice

Une option parmi un ensemble fixe.

```json
{
  "type": "choice",
  "instructions": "Which team should handle this?",
  "criteria": {
    "returns": "Exchanges, wrong or damaged items",
    "shipping": "Delivery tracking, delays, lost parcels",
    "billing": "Invoices, payment problems"
  }
}
```

Réponse :

```json
{ "type": "choice", "choice": "returns", "confidence": 0.81,
  "probabilities": { "returns": 0.86, "shipping": 0.09, "billing": 0.05 } }
```

- Jusqu'à 255 options. Chaque option coûte quelques tokens.
- `confidence` vaut (p_max − 1/n) / (1 − 1/n) : elle dérive de la meilleure probabilité.
- Options souvent confondues : remplacer la description par un objet (ce que ça couvre, ce que ça exclut, exemples). Les noms de champs sont libres.
- Cas non couverts : ajouter `other`, ou un Noul compagnon, souvent plus fiable comme filet.
- Hiérarchie profonde : enchaîner les Choice niveau par niveau, en gardant les K meilleurs chemins si besoin.

## Score

Une position sur une échelle ordonnée.

```json
{
  "type": "score",
  "instructions": "How severe is the reported problem?",
  "criteria": [
    "Cosmetic; no functional impact",
    "Broken or degraded, but a workaround exists",
    "Blocking; no workaround"
  ]
}
```

Réponse :

```json
{ "type": "score", "score": 1.43, "confidence": 0.35,
  "legend": { "0": "Cosmetic...", "1": "Broken...", "2": "Blocking..." },
  "probabilities": { "0": 0.0, "1": 0.57, "2": 0.43 } }
```

- De 2 à 10 niveaux, du plus bas au plus haut. La position donne la valeur, à partir de 0.
- `score` est une moyenne pondérée : il peut tomber entre deux niveaux, et deux distributions différentes peuvent donner le même score. Lire aussi `probabilities`.
- Le modèle évalue chaque niveau isolément, sans voir son numéro ni ses voisins. Des niveaux `["0","1","2"]` font chuter la confiance : décrire des situations.
- Une seule dimension par question. Si une description mêle plusieurs critères, découper.
- Une faible confiance vient souvent de niveaux qui se chevauchent, d'une question qui mesure plusieurs choses ou d'un état insuffisant.
- Des exemples dans les niveaux aident s'ils ressemblent aux vraies entrées.

## Noul

La probabilité qu'une affirmation soit vraie.

```json
{
  "type": "noul",
  "instructions": "The customer is asking to speak to a human.",
  "criteria": { "true": "Explicit request for a person", "false": "Anything else, including frustration alone" }
}
```

Réponse :

```json
{ "type": "noul", "noul": 0.84 }
```

- `criteria` est facultatif. L'ajouter quand la frontière est subtile, et comparer avec et sans.
- Pas de champ `confidence` : la valeur suffit. Autour de 0,5, le modèle hésite.
- Une condition par question. Poser plusieurs Noul coûte peu en temps de réponse.
- Formuler positivement. Une formulation inversée se relit mal plus tard.
- Ce n'est pas une mesure de degré : pour un niveau d'expérience, utiliser un Score.
- Comparaison de deux enregistrements : un Noul par candidat, même formulation, enregistrements structurés dans la question ou l'état. Doc : 0,74 pour un vrai doublon au nom mal orthographié, 0,09 et 0,08 pour des enregistrements différents.

## Regrouper plusieurs questions

Mettre toutes les questions utiles dans une seule requête, en mélangeant les types. Le code ignore ce qui ne sert pas. Les questions supplémentaires restent facturées : ne pas en ajouter sans raison.
