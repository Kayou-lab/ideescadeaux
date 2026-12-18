// Script de secours : marque l'adresse e-mail d'un compte comme vérifiée,
// pour un membre qui ne reçoit pas l'e-mail de vérification de Firebase (ex. Proton Mail).
//
// Usage (depuis le dossier admin-tools) :
//   node verify-email.mjs                    -> liste les comptes non vérifiés
//   node verify-email.mjs prenom@exemple.fr  -> marque ce compte comme vérifié
//
// Nécessite la clé de service Firebase dans admin-tools/service-account.json (voir README.md).
// Cette clé donne un accès total au projet : ne jamais la commiter ni la partager.

import { readFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const KEY_PATH = new URL("./service-account.json", import.meta.url);

if (!existsSync(KEY_PATH)) {
  console.error("Clé de service introuvable : admin-tools/service-account.json (voir admin-tools/README.md).");
  process.exit(1);
}

initializeApp({ credential: cert(JSON.parse(readFileSync(KEY_PATH, "utf8"))) });
const auth = getAuth();
const db = getFirestore();

async function listUnverified() {
  const unverified = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    unverified.push(...page.users.filter((u) => !u.emailVerified));
    pageToken = page.pageToken;
  } while (pageToken);

  if (!unverified.length) return console.log("Tous les comptes ont une adresse vérifiée.");
  console.log("Comptes non vérifiés :");
  for (const u of unverified) {
    console.log(`  - ${u.email}  (créé le ${new Date(u.metadata.creationTime).toLocaleString("fr-FR")})`);
  }
}

async function verify(email) {
  const normalized = email.trim().toLowerCase();
  let user;
  try {
    user = await auth.getUserByEmail(normalized);
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      console.error(`Aucun compte avec l'adresse ${normalized}.`);
      process.exit(1);
    }
    throw e;
  }

  if (user.emailVerified) return console.log(`${normalized} est déjà vérifié. Rien à faire.`);

  const allowed = (await db.doc(`allowlist/${normalized}`).get()).exists;
  console.log(`Compte : ${normalized}`);
  console.log(`  Nom affiché : ${user.displayName || "(aucun)"}`);
  console.log(`  Créé le     : ${new Date(user.metadata.creationTime).toLocaleString("fr-FR")}`);
  console.log(`  Liste blanche : ${allowed ? "oui" : "NON (il faudra aussi l'autoriser dans Admin)"}`);
  console.log("");
  console.log("Assurez-vous que ce compte a bien été créé par la personne elle-même (demandez-lui).");

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Marquer cette adresse comme vérifiée ? (oui/non) ");
  rl.close();
  if (!/^o(ui)?$/i.test(answer.trim())) return console.log("Annulé.");

  await auth.updateUser(user.uid, { emailVerified: true });
  console.log(`✔ ${normalized} est maintenant vérifié.`);
  console.log("La personne doit cliquer sur « J'ai cliqué sur le lien » dans l'application, ou se reconnecter.");
}

const email = process.argv[2];
await (email ? verify(email) : listUnverified());
