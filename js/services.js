// Couche d'accès à Firebase (authentification + données).
// L'interface (app.js) ne parle jamais directement à Firestore : tout passe par ici.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, sendPasswordResetEmail, sendEmailVerification, updateProfile,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp, onSnapshot, writeBatch,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
auth.languageCode = "fr";
const db = getFirestore(app);

const withId = (d) => ({ id: d.id, ...d.data() });
export const round2 = (n) => Math.round(n * 100) / 100;
const EPSILON = 0.001;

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
//   quantity  : nombre d'exemplaires souhaités (1 à 99)
//   groupGift : champ historique, non utilisé (le cadeau groupé est lancé par un acheteur)

const itemsCol = (ownerId) => collection(db, "users", ownerId, "items");

function clampInt(value, min, max) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

function cleanItem(data) {
  const price = data.price === "" || data.price == null ? null : Number(data.price);
  return {
    title: String(data.title || "").trim().slice(0, 200),
    url: String(data.url || "").trim().slice(0, 2000),
    price: Number.isFinite(price) && price >= 0 ? round2(price) : null,
    note: String(data.note || "").trim().slice(0, 1000),
    quantity: clampInt(data.quantity, 1, 99),
  };
}

export async function listItems(ownerId) {
  const snap = await getDocs(query(itemsCol(ownerId), orderBy("createdAt", "desc")));
  return snap.docs.map(withId);
}

export function subscribeItems(ownerId, onData, onError) {
  return onSnapshot(query(itemsCol(ownerId), orderBy("createdAt", "desc")),
    (snap) => onData(snap.docs.map(withId)), onError);
}

export async function getItem(ownerId, itemId) {
  const snap = await getDoc(doc(itemsCol(ownerId), itemId));
  return snap.exists() ? withId(snap) : null;
}

export function addItem(ownerId, data) {
  return addDoc(itemsCol(ownerId), {
    ...cleanItem(data),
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

// ======================= Achats et participations =======================
// Rangés sous la liste du propriétaire, qui ne peut pas les lire (voir firestore.rules).
//   kind "gift"         : achat de `quantity` exemplaires          id = `${itemId}_${buyerId}`
//   kind "contribution" : participation de `amount` € (quantity 1)  id = `${itemId}_${buyerId}`
//   kind "group"        : organisation du cadeau groupé            id = `${itemId}_group`
//                         { organizerId, organizerName, potUrl }

const purchasesCol = (ownerId) => collection(db, "users", ownerId, "purchases");
const purchaseRef = (ownerId, itemId, uid) => doc(purchasesCol(ownerId), `${itemId}_${uid}`);
const groupRef = (ownerId, itemId) => doc(purchasesCol(ownerId), `${itemId}_group`);

export async function listPurchases(ownerId) {
  const snap = await getDocs(purchasesCol(ownerId));
  return snap.docs.map(withId);
}

export function subscribePurchases(ownerId, onData, onError) {
  return onSnapshot(purchasesCol(ownerId), (snap) => onData(snap.docs.map(withId)), onError);
}

async function purchasesOfItem(ownerId, itemId) {
  const snap = await getDocs(query(purchasesCol(ownerId), where("itemId", "==", itemId)));
  return snap.docs.map(withId);
}

// Tous les documents de l'article sauf l'achat/la participation de `uid`.
const exceptMine = (all, uid) => all.filter((p) => p.kind === "group" || p.buyerId !== uid);

const snapshotOf = (item) => ({ title: item.title, url: item.url || "", price: item.price ?? null });

const newPurchase = (item, buyer, fields) => ({
  itemId: item.id,
  buyerId: buyer.uid,
  buyerName: String(buyer.name || "").slice(0, 60),
  ...fields,
  itemSnapshot: snapshotOf(item),
  itemUpdatedAtSeen: item.updatedAt ?? null,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
});

// Achète `quantity` exemplaires, ou modifie la quantité de son achat existant.
// buyer = { uid, name }
export async function setGift(ownerId, item, buyer, quantity) {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("invalid-quantity");
  const all = await purchasesOfItem(ownerId, item.id); // relecture juste avant l'écriture
  const others = itemStatus(item, exceptMine(all, buyer.uid));
  if (others.isGroup) throw new Error("group-in-progress");
  if (quantity > others.remainingQty) throw new Error("not-enough");

  const ref = purchaseRef(ownerId, item.id, buyer.uid);
  const mine = all.find((p) => p.kind === "gift" && p.buyerId === buyer.uid);
  if (mine) return updateDoc(ref, { quantity, updatedAt: serverTimestamp() });
  return setDoc(ref, newPurchase(item, buyer, { kind: "gift", quantity, amount: null }));
}

// Participe à un cadeau groupé (le lance s'il n'existe pas), ou modifie sa participation.
export async function setContribution(ownerId, item, buyer, amount) {
  amount = round2(Number(amount));
  if (!(amount > 0)) throw new Error("invalid-amount");
  const all = await purchasesOfItem(ownerId, item.id);
  const others = itemStatus(item, exceptMine(all, buyer.uid));
  if (others.gifts.length) throw new Error("already-bought");
  if (others.target == null) throw new Error("no-price");
  if (others.wanted > 1) throw new Error("group-needs-single");
  if (others.remainingAmount <= 0) throw new Error("already-funded");
  if (amount > others.remainingAmount + EPSILON) throw new Error("too-much");

  const batch = writeBatch(db);
  const ref = purchaseRef(ownerId, item.id, buyer.uid);
  const mine = all.find((p) => p.kind === "contribution" && p.buyerId === buyer.uid);
  if (mine) batch.update(ref, { amount, updatedAt: serverTimestamp() });
  else batch.set(ref, newPurchase(item, buyer, { kind: "contribution", quantity: 1, amount }));

  // Premier participant : il devient l'organisateur par défaut.
  if (!all.some((p) => p.kind === "group")) {
    batch.set(groupRef(ownerId, item.id), {
      itemId: item.id,
      kind: "group",
      organizerId: buyer.uid,
      organizerName: String(buyer.name || "").slice(0, 60),
      potUrl: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

// Annule un achat ou une participation. Pour une participation :
// - si c'était la dernière, le cadeau groupé est supprimé ;
// - si son auteur était l'organisateur, le rôle devient vacant.
export async function cancelPurchase(ownerId, purchase) {
  const batch = writeBatch(db);
  batch.delete(doc(purchasesCol(ownerId), purchase.id));
  if (purchase.kind === "contribution") {
    const all = await purchasesOfItem(ownerId, purchase.itemId);
    const group = all.find((p) => p.kind === "group");
    const remaining = all.filter((p) => p.kind === "contribution" && p.id !== purchase.id);
    if (group) {
      const ref = doc(purchasesCol(ownerId), group.id);
      if (!remaining.length) batch.delete(ref);
      else if (group.organizerId === purchase.buyerId) {
        batch.update(ref, { organizerId: null, organizerName: "", updatedAt: serverTimestamp() });
      }
    }
  }
  await batch.commit();
}

export const takeOrganizer = (ownerId, itemId, buyer) =>
  updateDoc(groupRef(ownerId, itemId), {
    organizerId: buyer.uid,
    organizerName: String(buyer.name || "").slice(0, 60),
    updatedAt: serverTimestamp(),
  });

export const setPotUrl = (ownerId, itemId, potUrl) =>
  updateDoc(groupRef(ownerId, itemId), { potUrl: String(potUrl || "").trim(), updatedAt: serverTimestamp() });

// L'acheteur a pris connaissance d'une modification de l'article.
export const acknowledgeChange = (ownerId, purchaseId, item) =>
  updateDoc(doc(purchasesCol(ownerId), purchaseId), {
    itemUpdatedAtSeen: item.updatedAt,
    itemSnapshot: snapshotOf(item),
    updatedAt: serverTimestamp(),
  });

// Achats et participations de l'utilisateur sur les listes des autres,
// avec l'état actuel de l'article (null s'il a été supprimé) et son statut global.
export async function listMyPurchases(myId, users) {
  const perUser = await Promise.all(
    users
      .filter((u) => u.id !== myId)
      .map(async (owner) => {
        const all = await listPurchases(owner.id);
        const mine = all.filter((p) => p.kind !== "group" && p.buyerId === myId);
        return Promise.all(
          mine.map(async (purchase) => {
            const item = await getItem(owner.id, purchase.itemId);
            return { owner, purchase, item, status: item ? itemStatus(item, all) : null };
          })
        );
      })
  );
  return perUser.flat();
}

// ======================= Règles métier =======================

// État d'un article à partir des documents d'achat.
// Un article est soit acheté à l'unité (gifts, avec quantités), soit financé en commun (contributions) :
// les deux ne se mélangent pas.
export function itemStatus(item, purchases) {
  const forItem = purchases.filter((p) => p.itemId === item.id);
  const group = forItem.find((p) => p.kind === "group") || null;
  const gifts = forItem.filter((p) => p.kind === "gift");
  const contributions = forItem.filter((p) => p.kind === "contribution");

  const wanted = item.quantity || 1;
  const covered = gifts.reduce((n, p) => n + (p.quantity || 1), 0);
  const target = typeof item.price === "number" ? item.price : null;
  const collected = round2(contributions.reduce((s, p) => s + (p.amount || 0), 0));
  const isGroup = contributions.length > 0;
  const funded = isGroup && target != null && collected >= target - EPSILON;
  const fulfilled = covered >= wanted || funded;

  return {
    group, gifts, contributions, wanted, covered, target, collected, isGroup, fulfilled,
    remainingQty: Math.max(0, wanted - covered),
    remainingAmount: target == null ? null : Math.max(0, round2(target - collected)),
    canBuy: !isGroup && covered < wanted,
    canContribute: !fulfilled && covered === 0 && wanted === 1 && target != null && target > 0,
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
