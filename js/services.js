// Couche d'accès à Firebase (authentification + données).
// L'interface (app.js) ne parle jamais directement à Firestore : tout passe par ici.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, sendPasswordResetEmail, sendEmailVerification, updateProfile,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
auth.languageCode = "fr";
const db = getFirestore(app);

const withId = (d) => ({ id: d.id, ...d.data() });

// ======================= Authentification =======================

export const onUser = (cb) => onAuthStateChanged(auth, cb);
export const currentUser = () => auth.currentUser;

export async function signUp(displayName, email, password) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: displayName.trim() });
  await sendEmailVerification(cred.user);
  return cred.user;
}

export const signIn = (email, password) => signInWithEmailAndPassword(auth, email.trim(), password);
export const logOut = () => signOut(auth);
export const resetPassword = (email) => sendPasswordResetEmail(auth, email.trim());
export const resendVerification = () => sendEmailVerification(auth.currentUser);

// Recharge l'utilisateur et force un nouveau jeton (nécessaire après la vérification de l'e-mail).
export async function refreshUser() {
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

// ======================= Accès =======================

export async function isAllowlisted(user) {
  const snap = await getDoc(doc(db, "allowlist", user.email.toLowerCase()));
  return snap.exists();
}

export async function isAdmin(user) {
  try {
    return (await getDoc(doc(db, "admins", user.uid))).exists();
  } catch {
    return false;
  }
}

// ======================= Profils =======================

export async function ensureProfile(user) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return withId(snap);
  const profile = {
    displayName: (user.displayName || user.email.split("@")[0]).slice(0, 60),
    createdAt: serverTimestamp(),
  };
  await setDoc(ref, profile);
  return { id: user.uid, ...profile };
}

export async function listUsers() {
  const snap = await getDocs(query(collection(db, "users"), orderBy("displayName")));
  return snap.docs.map(withId);
}

// ======================= Articles =======================
// Modèle prévu pour les évolutions :
//   quantity  : nombre d'exemplaires souhaités (1 en V1)
//   groupGift : cadeau commun autorisé (false en V1)

const itemsCol = (ownerId) => collection(db, "users", ownerId, "items");

function cleanItem(data) {
  const price = data.price === "" || data.price == null ? null : Number(data.price);
  return {
    title: String(data.title || "").trim().slice(0, 200),
    url: String(data.url || "").trim().slice(0, 2000),
    price: Number.isFinite(price) ? Math.round(price * 100) / 100 : null,
    note: String(data.note || "").trim().slice(0, 1000),
  };
}

export async function listItems(ownerId) {
  const snap = await getDocs(query(itemsCol(ownerId), orderBy("createdAt", "desc")));
  return snap.docs.map(withId);
}

export async function getItem(ownerId, itemId) {
  const snap = await getDoc(doc(itemsCol(ownerId), itemId));
  return snap.exists() ? withId(snap) : null;
}

export function addItem(ownerId, data) {
  return addDoc(itemsCol(ownerId), {
    ...cleanItem(data),
    quantity: 1,
    groupGift: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function updateItem(ownerId, itemId, data) {
  return updateDoc(doc(itemsCol(ownerId), itemId), { ...cleanItem(data), updatedAt: serverTimestamp() });
}

// Suppression définitive. Les acheteurs gardent une copie (itemSnapshot) dans leur achat
// et sont prévenus dans « Mes achats » que l'article a été retiré.
export const deleteItem = (ownerId, itemId) => deleteDoc(doc(itemsCol(ownerId), itemId));

// ======================= Achats =======================
// Un document par (article, acheteur) : id = `${itemId}_${buyerId}`.
// Prévu pour les évolutions :
//   kind     : "gift" (achat) | "contribution" (participation à un cadeau commun)
//   quantity : nombre d'exemplaires pris en charge
//   amount   : montant de la participation (cadeau commun)

const purchasesCol = (ownerId) => collection(db, "users", ownerId, "purchases");

export async function listPurchases(ownerId) {
  const snap = await getDocs(purchasesCol(ownerId));
  return snap.docs.map(withId);
}

const snapshotOf = (item) => ({ title: item.title, url: item.url || "", price: item.price ?? null });

export async function buyItem(ownerId, item, buyerId, buyerName) {
  // Vérification juste avant l'écriture, pour limiter les achats en double simultanés.
  const existing = await getDocs(query(purchasesCol(ownerId), where("itemId", "==", item.id)));
  const status = itemStatus(item, existing.docs.map(withId));
  if (status.fulfilled) throw new Error("already-bought");

  await setDoc(doc(purchasesCol(ownerId), `${item.id}_${buyerId}`), {
    itemId: item.id,
    buyerId,
    buyerName: String(buyerName || "").slice(0, 60),
    kind: "gift",
    quantity: 1,
    amount: null,
    itemSnapshot: snapshotOf(item),
    itemUpdatedAtSeen: item.updatedAt ?? null,
    createdAt: serverTimestamp(),
  });
}

export const cancelPurchase = (ownerId, purchaseId) => deleteDoc(doc(purchasesCol(ownerId), purchaseId));

// L'acheteur a pris connaissance d'une modification de l'article.
export const acknowledgeChange = (ownerId, purchaseId, item) =>
  updateDoc(doc(purchasesCol(ownerId), purchaseId), {
    itemUpdatedAtSeen: item.updatedAt,
    itemSnapshot: snapshotOf(item),
  });

// Achats de l'utilisateur sur toutes les listes des autres, avec l'état actuel de l'article.
export async function listMyPurchases(myId, users) {
  const perUser = await Promise.all(
    users
      .filter((u) => u.id !== myId)
      .map(async (owner) => {
        const snap = await getDocs(query(purchasesCol(owner.id), where("buyerId", "==", myId)));
        return Promise.all(
          snap.docs.map(async (d) => {
            const purchase = withId(d);
            const item = await getItem(owner.id, purchase.itemId);
            return { owner, purchase, item };
          })
        );
      })
  );
  return perUser.flat();
}

// ======================= Règles métier =======================

// État d'un article à partir de ses achats. Gère déjà les quantités :
// en V1 quantity vaut toujours 1, donc un seul achat suffit à le marquer « acheté ».
export function itemStatus(item, purchases) {
  const mine = purchases.filter((p) => p.itemId === item.id);
  const wanted = item.quantity || 1;
  const covered = mine.filter((p) => p.kind !== "contribution").reduce((n, p) => n + (p.quantity || 1), 0);
  return {
    purchases: mine,
    wanted,
    covered,
    remaining: Math.max(0, wanted - covered),
    fulfilled: covered >= wanted,
  };
}

export function isModifiedSince(item, purchase) {
  if (!item?.updatedAt || !purchase?.itemUpdatedAtSeen) return false;
  return item.updatedAt.toMillis() > purchase.itemUpdatedAtSeen.toMillis();
}

// ======================= Administration =======================

export async function listAllowlist() {
  const snap = await getDocs(collection(db, "allowlist"));
  return snap.docs.map((d) => d.id).sort();
}

export const allowEmail = (email) =>
  setDoc(doc(db, "allowlist", email.trim().toLowerCase()), { addedAt: serverTimestamp() });

export const revokeEmail = (email) => deleteDoc(doc(db, "allowlist", email));
