# Réveil de la base (n8n)

`reveil-base.json` est le workflow n8n « RoomSignal, réveil de la base ». **Un seul workflow pour tous les
hôtels** : la liste des hôtels est dans une table n8n (Data Table), ajouter un hôtel = ajouter une ligne.

## Pourquoi

Sur l'offre gratuite de Supabase, un projet sans activité pendant 7 jours est mis en pause. Un hôtel
saisonnier fermé plusieurs semaines retrouverait son application hors service à la réouverture.

Chaque lundi à 5 h 17 (heure de Zurich), le workflow appelle, pour chaque hôtel actif de la table, la fonction
`personnes` de son projet avec `{"action":"etat"}`. Cette action, ouverte sans connexion et en lecture seule,
compte les personnes dans la base : une vraie requête sur la base, qui répond `200`.

(Une lecture de `reglages` avec la clé publique ne convient pas aussi bien : sans session, l'application ne donne
rien à la clé publique, la requête répond `401 permission denied`. Elle atteint la base, mais une réussite
`200` se surveille plus simplement qu'une erreur attendue.)

## Comment il est fait

```
Chaque lundi à 5 h 17 → Lire les hôtels actifs → Réveiller la base de l'hôtel ─┬─ (200) fin
                          (table « RoomSignal hôtels »)   (une requête par ligne) └─ (erreur) Faire échouer l'exécution
```

- « Réveiller la base de l'hôtel » s'exécute une fois **par ligne** de la table. Il réessaie 3 fois (5 s d'écart).
- Un hôtel qui ne répond pas `200` part sur la **sortie d'erreur** du nœud, sans empêcher les autres d'être appelés.
- « Faire échouer l'exécution » (une seule fois, quel que soit le nombre d'hôtels en échec) arrête le workflow en
  erreur avec leurs noms : « RoomSignal : pas de réponse 200 de : Hôtel A, Hôtel B… ». Le **workflow d'erreur**
  de votre instance (réglage du workflow) vous prévient alors.

## La clé publique n'est pas un secret

La table contient, pour chaque hôtel, sa clé **anon** (publique). Cette clé est déjà, par construction, dans le
JavaScript du site de l'hôtel : n'importe quel visiteur peut la lire. Elle ne donne accès à rien sans connexion
(règles d'accès de la base). C'est pourquoi elle peut vivre dans une table, sans credential.
**Ne mettez jamais la clé `service_role`, ni `CODE_SECRET`, dans cette table.**

## Installer

1. **Créer la table** : n8n → **Overview → Data tables → Create data table**, nom **`RoomSignal hôtels`**
   (exactement ce nom : le workflow la retrouve par son nom), avec ces colonnes :

   | Colonne | Type | Contenu |
   |---|---|---|
   | `nom` | String | nom de l'hôtel, tel qu'il apparaîtra dans l'alerte |
   | `url_base` | String | adresse du projet Supabase, sans `/` final : `https://<ref>.supabase.co` |
   | `cle_publique` | String | clé **anon** publique (Supabase → Project Settings → API Keys → *Legacy API keys*, ligne `anon`) |
   | `actif` | Boolean | `true` pour réveiller cet hôtel, `false` pour le mettre de côté sans supprimer la ligne |

2. **Importer le workflow** : **Create workflow → ⋯ → Import from File…**, choisir `reveil-base.json`.
   Ouvrir ensuite le nœud « Lire les hôtels actifs » : le fichier désigne la table **par son nom**, et cet import
   par nom **n'a pas été essayé**. Si la table apparaît comme introuvable ou non résolue, la **choisir à nouveau**
   dans la liste (`RoomSignal hôtels`), puis enregistrer.
3. **Settings** du workflow → **Error Workflow** : choisir votre workflow d'erreur (celui qui vous envoie un message).
   Sans lui, un échec ne se voit que dans la liste des exécutions.
4. **Ajouter une ligne par hôtel** dans la table (ci-dessous), **tester**, puis **Publish** (activer).

## Ajouter, retirer un hôtel

- Ajouter : une ligne dans `RoomSignal hôtels` (`nom`, `url_base`, `cle_publique`, `actif` = true). Rien à changer dans le workflow.
- Mettre en pause (hôtel arrêté, base supprimée) : `actif` = false. Retirer : supprimer la ligne.

## Tester

- **Execute workflow** : « Réveiller la base de l'hôtel » doit montrer, pour chaque hôtel, `{"premier_compte_possible": false}`
  (ou `true` si le compte direction n'existe pas encore) sur sa sortie normale, et rien sur la sortie d'erreur.
- Pour voir l'alerte : ajouter une ligne d'essai avec une fausse adresse (`https://adresse-inexistante.invalid`,
  clé `essai`, actif), lancer : l'exécution échoue avec « RoomSignal : pas de réponse 200 de : <nom> ». Supprimer
  ensuite la ligne. (Le workflow d'erreur ne se déclenche que sur les exécutions automatiques, pas sur un test manuel.)
- `401 Missing authorization header` ou `Invalid JWT` : la clé de la ligne est fausse (ou ce n'est pas la clé *legacy anon*).
  `404` : adresse fausse, ou fonctions pas encore déployées.
