# Modèles de questions

Point de départ à adapter et à tester sur un échantillon, jamais à appliquer sans calibrage. Les noms d'options restent courts, la description porte la distinction.

## Catégoriser des lignes de relevé bancaire

Envoyer le libellé normalisé, éventuellement le sens du montant. Jamais l'IBAN, le nom ou le numéro de carte.

```json
{
  "state_columns": ["libelle_normalise", "sens"],
  "questions": {
    "category": {
      "type": "choice",
      "instructions": "Which spending category does this French bank statement label belong to?",
      "criteria": {
        "groceries": "Supermarkets and food shops",
        "restaurants": "Restaurants, cafes, delivery",
        "transport": "Trains, metro, fuel, parking, tolls",
        "housing": "Rent, energy, insurance for the home",
        "subscriptions": "Recurring software, media or phone plans",
        "transfer": "Money moved between the holder's own accounts or to a person",
        "other": "None of the above or the label is too unclear to tell"
      }
    }
  }
}
```

Avant Jev, le code règle les libellés déjà connus et retire les doublons. Après Jev, chaque correction sûre rejoint la table de règles.

Sans enrichissement, les raisons sociales opaques (une société connue seulement par un sigle, par exemple) partent en `other` faute d'information dans l'état. Ajouter le code NAF de l'activité (`recherche-entreprises.api.gouv.fr`) dans l'état : voir « Libellés opaques » dans SKILL.md.

Usage complémentaire : la **contre-vérification**. Faire passer aussi les lignes couvertes par les règles, puis `jev_calibrate` avec la table de règles en `truth_path`. Les `desaccords_surs` désignent les règles à revoir.

## Repérer les doublons entre deux listes

Le code réduit d'abord les paires candidates (même date et même montant, par exemple). Jev tranche ensuite :

```json
{
  "same": {
    "type": "noul",
    "instructions": "Record A and record B describe the same real-world transaction.",
    "criteria": { "true": "Same event, even if worded differently", "false": "Two distinct events" }
  }
}
```

État : `{ "record_a": {...}, "record_b": {...} }`.

## Trier des résumés d'articles

Jev ne lit pas l'article entier : lui donner le titre et le résumé. Les filtres certains (année, langue, doublons) restent dans le code.

```json
{
  "relevance": {
    "type": "score",
    "instructions": "How relevant is this abstract to the effect of sleep on memory in adults?",
    "criteria": [
      "Unrelated topic",
      "Related topic, but another population or outcome",
      "Directly studies sleep and memory in adults"
    ]
  },
  "trial": {
    "type": "noul",
    "instructions": "The abstract reports a randomized controlled trial."
  }
}
```

## Classer des offres d'emploi

Score composite : une question par dimension, pondération dans le code. Voir `patterns.md`.

```json
{
  "domain_fit": {
    "type": "score",
    "instructions": "How close is this job to data analysis?",
    "criteria": ["Unrelated field", "Adjacent field, some transferable skills", "Core of the field"]
  },
  "remote_ok": {
    "type": "noul",
    "instructions": "This offer allows working fully remotely."
  }
}
```

## Trier des mails

Fan-out : catégorie et urgence dans la même requête. L'envoi d'une réponse reste à Claude et à l'utilisateur.

```json
{
  "kind": {
    "type": "choice",
    "instructions": "What kind of email is this?",
    "criteria": {
      "action_needed": "A person expects a reply or an action from the recipient",
      "information": "Useful to know, nothing to do",
      "newsletter": "Bulk marketing or mailing list",
      "other": "None of the above"
    }
  },
  "deadline": { "type": "noul", "instructions": "The email mentions a deadline for the recipient." }
}
```

## Vérifier des réponses contre leurs sources

Après un traitement par un autre modèle, envoyer `{ "question": ..., "sources": ..., "answer": ... }`.

```json
{
  "verdict": {
    "type": "choice",
    "instructions": "Is the answer supported by the sources?",
    "criteria": {
      "supported": "The answer addresses the question and every fact, number or rule appears in the sources",
      "unsupported": "The answer states something absent from or contradicted by the sources, or answers another question",
      "declined": "The answer says the sources do not cover the question and adds no facts"
    }
  }
}
```

## Contrôler une action automatique

Noul atomiques, seuils éloignés : voir « Contrôle des actions d'un agent » dans `patterns.md`.
