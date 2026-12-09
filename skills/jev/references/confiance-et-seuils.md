# Confiance et seuils

Relevé le 04/11/2026. Sources : https://docs.typesafe.ai/confidence et https://openrouter.ai/docs/cookbook/evaluate-and-optimize/jev-classification.md

## Ce que disent les chiffres

- `confidence` (Choice et Score) résume la forme de la distribution. Elle vaut 1 si toute la probabilité est sur une option, 0 si elle est uniforme. Ce n'est pas une probabilité d'avoir raison.
- Une confiance faible signifie souvent qu'aucune option ne se détache ou que l'état manque d'information, pas forcément que le modèle se trompe.
- Noul : pas de `confidence`. Utiliser la valeur, ou |2p − 1| pour un score comparable.
- Score : la confiance tient compte de la distance entre niveaux. Une hésitation entre deux niveaux voisins la réduit peu.
- Les probabilités sont calibrées sur des groupes de prédictions, sans garantie sur un cas isolé.

## Quel chiffre seuiller

| Besoin | Chiffre |
|---|---|
| Choice, nombre d'options fixe | `probabilities[choice]`. Un seuil sur `confidence` n'apporte rien de plus, car elle dérive de cette probabilité |
| Décision entre deux candidats | rapport entre la première et la deuxième option |
| Score, action liée à une frontière | somme des probabilités des niveaux du bon côté (par exemple p3 + p4) |
| Score, tri général | `confidence`, puis `score` |
| Noul | `noul` |

La probabilité maximale dépend du nombre d'options : un 0,5 n'a pas le même sens à 3 ou à 30 options. Fixer un seuil par question.

## Méthode de réglage

1. Annoter 100 à 200 éléments représentatifs, séparés du lot de production.
2. Pour un Noul ou un tag : calculer précision et rappel sur une grille de seuils de 0,3 à 0,9. Si manquer un cas est acceptable, prendre le seuil le plus bas qui donne une précision satisfaisante. Sinon, le seuil le plus haut qui garde un rappel acceptable.
3. Pour un Choice : regrouper par bandes (<0,5, 0,5 à 0,8, ≥0,8) et envoyer en revue les bandes sous la précision visée.
4. Si une question reste mauvaise à tous les seuils, la reformuler plutôt que de déplacer le seuil.
5. Refaire le réglage à chaque changement de modèle ou de version.

Exemple mesuré par OpenRouter sur 150 éléments, catégorie : confiance ≥0,8 → 114 justes sur 122 ; 0,5 à 0,8 → 9 sur 18 ; <0,5 → 4 sur 10. Les bandes basses sont donc à revoir, pas à jeter : la réponse y reste parfois bonne, mais on ne peut pas s'y fier.

## Trois zones d'action

- Sûreté élevée : agir automatiquement.
- Sûreté moyenne : procéder avec prudence, demander confirmation, faire vérifier par Claude.
- Sûreté faible : ne pas agir, escalader ou demander des précisions.

Le niveau de risque de l'action fixe le seuil : une action destructive exige plus qu'une lecture seule.

## Pièges

- Confondre confiance et probabilité.
- Appliquer la formule du Choice à un Score.
- Réutiliser le même seuil partout.
- Ajuster finement un seuil sur quelques cas : les probabilités bougent d'environ 0,08 entre deux appels identiques.
- Traiter une confiance absente comme une réussite : la considérer comme 0 et envoyer en revue.
- Prendre une intention nette pour une approbation : une demande hésitante a obtenu 0,99 pour « approuver le virement » dans la doc. Une confirmation reste indispensable pour toute action sensible.
