# Outils d'administration (à exécuter sur votre PC)

## Valider manuellement l'e-mail d'un membre

À utiliser quand un membre ne reçoit pas l'e-mail de vérification de Firebase (Proton Mail, par exemple).

### Préparation (une seule fois)
1. Installer [Node.js](https://nodejs.org) si ce n'est pas déjà fait.
2. Dans ce dossier `admin-tools`, lancer :
   ```
   npm install
   ```
3. Récupérer la **clé de service** :
   Console Firebase > ⚙️ **Paramètres du projet** > **Comptes de service** > **Générer une nouvelle clé privée**.
   Enregistrer le fichier téléchargé sous le nom **`admin-tools/service-account.json`**.

> ⚠️ Cette clé donne un **accès total** au projet Firebase. Elle est exclue du dépôt par `.gitignore` : ne la commitez jamais, ne l'envoyez à personne.
> Pour plus de sécurité, supprimez-la après usage (supprimez le fichier, puis révoquez la clé dans Google Cloud > IAM > Comptes de service > Clés), et générez-en une nouvelle la prochaine fois.

### Utilisation
```
node verify-email.mjs                     # liste les comptes non vérifiés
node verify-email.mjs prenom@exemple.fr   # valide ce compte (une confirmation est demandée)
```

Avant de valider un compte, assurez-vous auprès de la personne que c'est bien elle qui l'a créé.

Ensuite, la personne clique sur **« J'ai cliqué sur le lien »** dans l'application, ou se reconnecte.
