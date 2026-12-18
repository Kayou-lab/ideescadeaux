# 🎁 Idées cadeaux

Application web de listes de souhaits partagées, pour la famille et les amis.

- Chaque membre tient sa liste (article, lien, prix indicatif, précisions).
- Les autres membres cochent « Je l'achète » pour éviter les cadeaux en double.
- **Le propriétaire d'une liste ne voit jamais ce qui a été acheté.** C'est garanti par les règles de sécurité Firestore, pas seulement par l'affichage.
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
2. Ouvrir le site et créer votre compte.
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
| Nouveau membre | L'administrateur ajoute son e-mail (menu **Admin**), puis le membre crée son compte avec cette adresse. |
| Tout membre | Ajouter, modifier et supprimer les articles de **Ma liste**. Consulter **Les listes** des autres et cocher « Je l'achète ». Retrouver ses achats dans **Mes achats**. |
| Acheteur | Seul l'acheteur peut annuler son propre achat. Il est alerté si l'article est modifié ou supprimé. |
| Administrateur | Autoriser ou retirer des adresses e-mail. |

Mot de passe oublié : le lien sur l'écran de connexion envoie un e-mail de réinitialisation (fonction gratuite de Firebase).

---

## Modèle de données (Firestore)

```
allowlist/{email}                    e-mails autorisés (géré par l'administrateur)
admins/{uid}                         administrateurs (créés à la main dans la console)
users/{uid}                          { displayName, createdAt }
users/{uid}/items/{itemId}           { title, url, price, note, quantity, groupGift, createdAt, updatedAt }
users/{uid}/purchases/{itemId_buyer} { itemId, buyerId, buyerName, kind, quantity, amount,
                                       itemSnapshot, itemUpdatedAtSeen, createdAt }
```

Les achats sont rangés **sous la liste du propriétaire**, et la règle `allow read: if ... && !isSelf(uid)` empêche ce propriétaire de les lire.

## Évolutions prévues

Le modèle de données les prend déjà en charge ; il restera surtout l'interface à faire.

- **Quantités** : `items.quantity` existe déjà (1 par défaut) et la fonction `itemStatus()` cumule déjà les `purchases.quantity`. Il restera à ajouter le champ dans le formulaire et un sélecteur au moment de l'achat.
- **Cadeaux communs** : `items.groupGift` existe déjà (false par défaut), et les achats acceptent `kind: "contribution"` avec un `amount`. Il restera l'interface de participation et la règle de clôture (qui achète réellement).

## Limites connues
- La vérification de l'adresse e-mail n'est pas exigée, car certains fournisseurs (Proton Mail) ne reçoivent pas les e-mails de Firebase. Conséquence : une personne qui connaît une adresse autorisée pourrait créer le compte avant son vrai propriétaire. Pour limiter ce risque, n'autorisez une adresse qu'au moment où la personne s'inscrit, et vérifiez la liste dans **Authentication > Users**.
- Si deux personnes cochent le même article exactement au même moment, les deux achats sont enregistrés. Les deux noms s'affichent alors (« Acheté par A, B »), ce qui leur permet de s'arranger entre eux.
- Pas de lecture automatique des informations depuis l'URL : elle nécessiterait un serveur, ce qui n'est pas possible avec le plan gratuit.
