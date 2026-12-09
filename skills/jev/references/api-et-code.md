# API, OpenRouter et code

Relevé le 04/11/2026. Le produit évolue vite : en cas de doute, relire https://docs.typesafe.ai/llms.txt et https://openrouter.ai/docs/guides/community/jev.md

## Accès

| Route | Base | Modèle | Clé |
|---|---|---|---|
| **OpenRouter** (par défaut) | `https://openrouter.ai/api` | `typesafe/jev-1.14`, alias `~typesafe/jev-latest`, ou nu : `jev-1.13`, `jev-latest` | clé OpenRouter, sans compte TypeSafe ni liste d'attente |
| TypeSafe direct | `https://api.typesafe.ai` | `jev-latest` | clé de la console TypeSafe. Les inscriptions auraient été suspendues le 22/09/2026 (selon un article de blog tiers, statut actuel non confirmé) |

Les deux routes acceptent le même corps sur `POST /v1/systemone`, avec `Authorization: Bearer <clé>`. OpenRouter propose aussi `POST https://openrouter.ai/api/alpha/decisions` (format proche, base différente : erreur 404 si on se trompe d'URL de base).

Figer une version dans tout ce qui tourne durablement, car les seuils sont à refaire à chaque changement de modèle.

## Requête

```json
{
  "model": "typesafe/jev-1.14",
  "state": { "label": "SUPERMARCHE EXEMPLE" },
  "questions": {
    "category": {
      "type": "choice",
      "instructions": "Which spending category does this bank statement label belong to?",
      "criteria": { "groceries": "Supermarkets and food shops", "other": "None of the listed categories" }
    }
  }
}
```

Réponse : `model` (nom réellement utilisé, peut différer de l'alias), `answers` (clés = identifiants des questions), `usage` (`input_tokens`, `output_tokens`, et `cost` en USD via OpenRouter).

## Python

```python
import os
from typesafe_sdk import TypeSafeClient

client = TypeSafeClient(
    api_key=os.environ["OPENROUTER_API_KEY"],
    base_url="https://openrouter.ai/api",
)
result = client.system_one(
    model="typesafe/jev-1.14",
    state="Mon abonnement a été débité deux fois.",
    questions={
        "refund": {"type": "noul", "instructions": "The customer asks for a refund."},
    },
)
print(result.answers["refund"])
```

Installation : `pip install typesafe-sdk`, Python 3.10 ou plus. Sans changer le code : variables `TYPESAFE_API_KEY` et `TYPESAFE_BASE_URL`.

Le SDK réessaie 2 fois par défaut sur 408, 429 et 5xx, avec un délai de 0,5 à 5 s, et un délai d'attente de 10 s. Monter ces valeurs pour un gros lot. Pour un lot : des workers en nombre fixe, 8 pour commencer.

## JavaScript / TypeScript

```ts
import { TypeSafeClient } from "@typesafe-ai/sdk";

const client = new TypeSafeClient({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: "https://openrouter.ai/api",
});
const result = await client.systemOne({
  model: "typesafe/jev-1.14",
  state: "Mon abonnement a été débité deux fois.",
  questions: { refund: { type: "noul", instructions: "The customer asks for a refund." } },
});
```

- Le SDK refuse de tourner dans un navigateur, sauf option `dangerouslyAllowBrowser`, qui exposerait la clé : ne pas l'utiliser.
- `client.models.list()` ne fonctionne pas via OpenRouter.

## Skill officielle pour Claude Code

```bash
claude plugin marketplace add typesafe-ai/skills
claude plugin install typesafe@typesafe-ai
```

Un fichier de méthode, sans accès à l'API. Utile en complément quand Claude Code écrit une app autour de Jev. Si l'agent invente des champs, c'est qu'elle est périmée : la mettre à jour.

## Limites

| Point | Valeur |
|---|---|
| Corps de requête | 32 Mio maximum |
| Imbrication | 64 niveaux |
| Choice | 255 options |
| Score | 2 à 10 niveaux |
| Contexte | 64 000 tokens par requête selon IT-Connect et NoCode MBA (dont 32 000 pour l'état et la question la plus longue), 262 144 sur la page OpenRouter |
| Contexte long | au-delà d'environ 32 000 octets de texte : plus lent et moins précis. En direct, en-tête `TypeSafe-Danger-Zone-Long-Context: true` |
| Débit annoncé au lancement | 250 000 tokens/s et 1 200 requêtes/min sur l'API TypeSafe, chiffres de NoCode MBA, susceptibles de changer. Non vérifiés pour OpenRouter |
| Nombres | finis uniquement. Envoyer identifiants et grandes valeurs exactes en chaînes |

Garder chaque état court : une ligne par appel plutôt que tout un fichier dans un seul état.

## Erreurs

| Code | Sens | Réaction |
|---|---|---|
| 400, 422 | requête invalide (`detail` indique le champ) | corriger, ne pas réessayer |
| 401, 403 | clé refusée, accès refusé | arrêter |
| 402 | crédit épuisé (OpenRouter peut aussi le renvoyer sur un budget en vol) | arrêter ou recharger |
| 413, 415 | corps trop gros, compression non supportée | corriger |
| 408, 429, 5xx, 529 | temporaire | réessayer avec attente croissante, respecter `Retry-After` |

## Prix

- 0,042 $ par million de tokens d'entrée pour Jev 1.13, sortie gratuite. Vérifier le tarif de la 1.14 sur la page du modèle.
- Mesure OpenRouter : 610 tokens par élément avec une catégorie et plusieurs tags, soit 0,0256 $ pour 1 000 éléments.
- Le coût dépend de la longueur du texte et du nombre d'options : mesurer sur l'échantillon. `jev_run_file` renvoie le coût réel et le coût pour 1 000 appels.

## Latence

70 à 500 ms de bout en bout selon TypeSafe. 8,6 s pour 400 requêtes à 8 appels simultanés dans le test d'OpenRouter.

## Langues

L'anglais est la langue principale d'entraînement. Les autres langues sont acceptées avec une précision moindre.

## Données

Pas de routage en UE via OpenRouter à ce jour. Conservation et usage pour l'entraînement : non précisés sur les pages consultées. Voir https://docs.typesafe.ai/legal.md et les conditions d'OpenRouter avant d'envoyer des données sensibles à grande échelle.
