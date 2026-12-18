# 🎁 Idées cadeaux

Application web de listes de souhaits partagées, pour la famille et les amis.

- Chaque membre tient sa liste (article, lien, prix indicatif, précisions).
- Les autres membres cochent « Je l'achète » pour éviter les cadeaux en double.
- **Quantités** : un article peut être demandé en plusieurs exemplaires (« 3 tasses »). Chacun indique combien il en achète, et l'affichage montre combien il en reste.
- **Cadeaux groupés** : sur un article qui a un prix et qui est demandé en un seul exemplaire, un acheteur peut lancer un cadeau groupé. Chacun indique sa participation en euros, et l'article passe à « Acheté » quand le prix est atteint. Un organisateur (celui qui achète) est désigné, et il peut ajouter un lien de cagnotte.
- Les listes des autres se mettent à jour **en temps réel**.
- **Le propriétaire d'une liste ne voit jamais ce qui a été acheté, ni les participations.** C'est garanti par les règles de sécurité Firestore, pas seulement par l'affichage.
- Si un article déjà acheté est supprimé ou modifié, l'acheteur est prévenu dans « Mes achats ».
- L'accès est réservé aux adresses e-mail autorisées par l'administrateur.

Technique : HTML, CSS et JavaScript sans compilation, avec Firebase Authentication et Cloud Firestore (plan gratuit Spark). Le site est hébergé sur GitHub Pages.

---

## Mise en place (une seule fois)

### 1. Créer le projet Firebase
1. Sur <https://console.firebase.google.com>, choisir **Ajouter un projet**, par exemple `idees-cadeaux`. Google Analytics n'est pas nécessaire.
2. Le projet reste sur le plan **Spark** (gratuit).

### 2. Activer l'authentification
1. Aller dans **Authentication > Commencer > Sign-in method**, activer **Adresse e-mail/Mot de passe**, puis Enregistrer.
2. Dans **Authentication > Templates**, cliquer sur l'icône ✏️ et régler la langue des modèles sur **Français**.
3. Dans **Authentication > Settings > Domaines autorisés**, ajouter `kayou-lab.github.io`.

### 3. Créer la base Firestore
1. Aller dans **Firestore Database > Créer une base de données**, en **mode production**, avec une région en Europe (par exemple `eur3` ou `europe-west1`).
2. Dans l'onglet **Règles**, remplacer tout le contenu par celui du fichier [`firestore.rules`](firestore.rules), puis cliquer sur **Publier**.

### 4. Brancher l'application
1. Aller dans **Paramètres du projet** (⚙️) > **Vos applications** > **Web** (`</>`), et enregistrer l'application sans activer Firebase Hosting.
2. Copier les valeurs de `firebaseConfig` dans [`js/firebase-config.js`](js/firebase-config.js).

### 5. Devenir administrateur
1. Dans **Firestore**, créer la collection `allowlist` avec un document dont l'**ID** est votre e-mail **en minuscules**, et un champ `addedAt` de type *timestamp*.
2. Ouvrir le site, créer votre compte, puis cliquer sur le lien de vérification reçu par e-mail.
3. Dans **Authentication > Users**, copier votre **UID** (identifiant utilisateur).
4. Dans **Firestore**, créer la collection `admins` avec un document dont l'**ID** est cet UID, et un champ quelconque, par exemple `role` = `admin`.
5. Recharger le site : le menu **Admin** apparaît. Vous pouvez désormais autoriser les autres membres depuis l'application.

> L'adresse e-mail de l'administrateur n'est écrite nulle part dans le code : le dépôt peut rester public.

### 6. Publier sur GitHub Pages
Dans le dépôt GitHub, aller dans **Settings > Pages > Build and deployment**, choisir *Deploy from a branch*, la branche `main` et le dossier `/ (root)`.
Le site sera disponible à l'adresse <https://kayou-lab.github.io/ideescadeaux/>.

### Tester en local
Les modules JavaScript ne fonctionnent pas en ouvrant directement le fichier `index.html` : il faut un petit serveur local.
```
python -m http.server 8000
```
Puis ouvrir <http://localhost:8000>. Le domaine `localhost` est autorisé par défaut dans Firebase.

---

## Utilisation

| Qui | Ce qu'il peut faire |
|---|---|
| Nouveau membre | L'administrateur ajoute son e-mail (menu **Admin**). Le membre crée son compte et vérifie son e-mail. |
| Tout membre | Ajouter, modifier et supprimer les articles de **Ma liste** (avec la quantité souhaitée). Consulter **Les listes** des autres, acheter un article ou participer à un cadeau groupé. Retrouver ses engagements dans **Mes achats**. |
| Acheteur | Seul l'acheteur peut modifier ou annuler son propre achat (quantité) ou sa participation (montant). Il est alerté si l'article est modifié ou supprimé. |
| Organisateur d'un cadeau groupé | Par défaut, le premier participant. Il achète le cadeau, peut ajouter un lien de cagnotte, et tout participant peut reprendre ce rôle (« Je m'occupe de l'achat »). Si l'organisateur annule sa participation, le rôle devient vacant. |
| Administrateur | Autoriser ou retirer des adresses e-mail. |

Mot de passe oublié : le lien sur l'écran de connexion envoie un e-mail de réinitialisation (fonction gratuite de Firebase).

---

## Modèle de données (Firestore)

```
allowlist/{email}                    e-mails autorisés (géré par l'administrateur)
admins/{uid}                         administrateurs (créés à la main dans la console)
users/{uid}                          { displayName, createdAt }
users/{uid}/items/{itemId}           { title, url, price, note, quantity, groupGift, createdAt, updatedAt }
users/{uid}/purchases/{itemId_buyer} achat        { kind: "gift", quantity, itemId, buyerId, buyerName,
                                                      itemSnapshot, itemUpdatedAtSeen, createdAt, updatedAt }
                                     participation { kind: "contribution", amount, quantity: 1, ...mêmes champs }
users/{uid}/purchases/{itemId_group} organisation  { kind: "group", organizerId, organizerName, potUrl, ... }
```

Les achats sont rangés **sous la liste du propriétaire**, et la règle `allow read: if ... && !isSelf(uid)` empêche ce propriétaire de les lire.

Règles métier (fonction `itemStatus()` dans `js/services.js`) :
- un article est soit acheté à l'unité, soit financé en commun, jamais les deux à la fois ;
- un cadeau groupé n'est possible que si l'article a un prix et est demandé en un seul exemplaire ;
- un article est « Acheté » quand la quantité souhaitée est atteinte, ou quand le total des participations atteint le prix.

## Limites connues
- Les contrôles de quantité et de montant sont faits par l'application juste avant l'écriture. Si deux personnes valident au même instant, on peut dépasser la quantité ou le montant. Les noms s'affichent alors, ce qui permet de s'arranger entre soi.
- Le prix est indicatif : le montant à réunir suit le prix saisi par le propriétaire. S'il le modifie, les participants en sont alertés.
- Pas de lecture automatique des informations depuis l'URL : elle nécessiterait un serveur, ce qui n'est pas possible avec le plan gratuit.
