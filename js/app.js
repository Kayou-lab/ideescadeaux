// Interface de l'application Idées cadeaux (JavaScript sans framework).
import * as S from "./services.js";

const $app = document.getElementById("app");
const state = { user: null, profile: null, admin: false, users: [], alerts: 0, unsubs: [] };
const me = () => ({ uid: state.user.uid, name: state.profile.displayName });

// ======================= Utilitaires d'affichage =======================

// Crée un élément DOM. Le texte est toujours inséré comme texte (aucun risque d'injection HTML).
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

const render = (...nodes) => $app.replaceChildren(...nodes);

function safeUrl(u) {
  try {
    const url = new URL(u);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const domainOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const fmtPrice = (p) => (p == null ? "" : p.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }));

const ERRORS = {
  "auth/invalid-credential": "E-mail ou mot de passe incorrect.",
  "auth/wrong-password": "E-mail ou mot de passe incorrect.",
  "auth/user-not-found": "E-mail ou mot de passe incorrect.",
  "auth/email-already-in-use": "Un compte existe déjà avec cet e-mail.",
  "auth/weak-password": "Le mot de passe doit contenir au moins 6 caractères.",
  "auth/invalid-email": "Adresse e-mail invalide.",
  "auth/too-many-requests": "Trop de tentatives. Réessayez dans quelques minutes.",
  "auth/network-request-failed": "Problème de connexion réseau.",
  "permission-denied": "Action non autorisée.",
  "already-bought": "Quelqu'un vient juste de l'acheter !",
  "not-enough": "Il n'en reste plus assez : quelqu'un vient d'en acheter.",
  "group-in-progress": "Un cadeau groupé est en cours sur cet article : vous pouvez y participer.",
  "group-needs-single": "Le cadeau groupé n'est possible que pour un article demandé en un seul exemplaire.",
  "already-funded": "Le montant est déjà entièrement réuni.",
  "too-much": "Ce montant dépasse ce qu'il reste à réunir.",
  "no-price": "Un cadeau groupé nécessite un prix.",
  "invalid-amount": "Montant invalide.",
  "invalid-quantity": "Quantité invalide.",
  "invalid-url": "Le lien doit commencer par http:// ou https://",
};
const errMsg = (e) => ERRORS[e?.code] || ERRORS[e?.message] || "Une erreur est survenue. Réessayez.";

function notify(message, type = "info") {
  const el = h("div", { class: `toast ${type}`, role: "status" }, message);
  document.body.append(el);
  setTimeout(() => el.remove(), 4000);
}

// Exécute une action en désactivant le bouton et en affichant les erreurs.
async function run(button, fn) {
  if (button) button.disabled = true;
  try {
    await fn();
  } catch (e) {
    console.error(e);
    notify(errMsg(e), "error");
  } finally {
    if (button && button.isConnected) button.disabled = false;
  }
}

const field = (label, input) => h("label", { class: "field" }, h("span", {}, label), input);

function stopListeners() {
  state.unsubs.forEach((unsubscribe) => unsubscribe());
  state.unsubs = [];
}

function updateAlertsBadge() {
  const navLink = document.querySelector('nav a[href="#/achats"]');
  if (navLink) navLink.textContent = state.alerts ? `Mes achats (${state.alerts} ⚠)` : "Mes achats";
}

const countAlerts = (entries) => entries.filter((e) => !e.item || S.isModifiedSince(e.item, e.purchase)).length;

// ======================= Écrans de connexion =======================

function viewAuth(mode = "login") {
  const switchTo = (m) => (e) => { e.preventDefault(); viewAuth(m); };

  if (mode === "signup") {
    const form = h("form", { class: "card auth" },
      h("h1", {}, "Créer un compte"),
      h("p", { class: "hint" }, "Seules les adresses autorisées par l'administrateur peuvent accéder aux listes."),
      field("Prénom (affiché aux autres)", h("input", { name: "name", required: true, maxlength: 60, autocomplete: "given-name" })),
      field("E-mail", h("input", { name: "email", type: "email", required: true, autocomplete: "email" })),
      field("Mot de passe (6 caractères min.)", h("input", { name: "password", type: "password", required: true, minlength: 6, autocomplete: "new-password" })),
      field("Confirmer le mot de passe", h("input", { name: "confirm", type: "password", required: true, minlength: 6, autocomplete: "new-password" })),
      h("button", { type: "submit", class: "primary" }, "Créer mon compte"),
      h("p", { class: "links" }, h("a", { href: "#", onclick: switchTo("login") }, "J'ai déjà un compte")),
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      if (d.password !== d.confirm) return notify("Les mots de passe ne correspondent pas.", "error");
      run(form.querySelector("button"), () => S.signUp(d.name, d.email, d.password));
    });
    return render(form);
  }

  if (mode === "forgot") {
    const form = h("form", { class: "card auth" },
      h("h1", {}, "Mot de passe oublié"),
      field("E-mail", h("input", { name: "email", type: "email", required: true, autocomplete: "email" })),
      h("button", { type: "submit", class: "primary" }, "Recevoir un lien de réinitialisation"),
      h("p", { class: "links" }, h("a", { href: "#", onclick: switchTo("login") }, "Retour à la connexion")),
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const { email } = Object.fromEntries(new FormData(form));
      run(form.querySelector("button"), async () => {
        await S.resetPassword(email);
        notify("Si un compte existe pour cet e-mail, un lien vient d'être envoyé.");
        viewAuth("login");
      });
    });
    return render(form);
  }

  const form = h("form", { class: "card auth" },
    h("h1", {}, "🎁 Idées cadeaux"),
    field("E-mail", h("input", { name: "email", type: "email", required: true, autocomplete: "email" })),
    field("Mot de passe", h("input", { name: "password", type: "password", required: true, autocomplete: "current-password" })),
    h("button", { type: "submit", class: "primary" }, "Se connecter"),
    h("p", { class: "links" },
      h("a", { href: "#", onclick: switchTo("signup") }, "Créer un compte"), " · ",
      h("a", { href: "#", onclick: switchTo("forgot") }, "Mot de passe oublié ?")),
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    run(form.querySelector("button"), () => S.signIn(d.email, d.password));
  });
  render(form);
}

function viewVerify(user) {
  const refresh = h("button", { class: "primary" }, "J'ai cliqué sur le lien");
  refresh.addEventListener("click", () => run(refresh, async () => {
    const u = await S.refreshUser();
    if (u.emailVerified) boot(u);
    else notify("L'adresse n'est pas encore vérifiée.", "error");
  }));
  const resend = h("button", {}, "Renvoyer l'e-mail");
  resend.addEventListener("click", () => run(resend, async () => {
    await S.resendVerification();
    notify("E-mail renvoyé.");
  }));
  render(h("div", { class: "card auth" },
    h("h1", {}, "Vérifiez votre e-mail"),
    h("p", {}, "Un lien de vérification a été envoyé à ", h("strong", {}, user.email),
      ". Cliquez dessus (pensez à regarder dans les indésirables), puis revenez ici."),
    h("div", { class: "actions" }, refresh, resend,
      h("button", { class: "link", onclick: () => S.logOut() }, "Se déconnecter")),
  ));
}

function viewNotAllowed(user) {
  render(h("div", { class: "card auth" },
    h("h1", {}, "Accès en attente"),
    h("p", {}, "Votre compte (", h("strong", {}, user.email), ") n'est pas encore autorisé. ",
      "Demandez à l'administrateur d'ajouter votre adresse, puis réessayez."),
    h("div", { class: "actions" },
      h("button", { class: "primary", onclick: () => boot(user) }, "Réessayer"),
      h("button", { class: "link", onclick: () => S.logOut() }, "Se déconnecter")),
  ));
}

// ======================= Structure principale =======================

function shell(active) {
  const link = (href, label, key) => h("a", { href, class: active === key ? "active" : null }, label);
  const main = h("main", { class: "content" }, h("p", { class: "loading" }, "Chargement…"));
  render(
    h("header", { class: "topbar" },
      h("a", { href: "#/ma-liste", class: "brand" }, "🎁 Idées cadeaux"),
      h("nav", {},
        link("#/ma-liste", "Ma liste", "mine"),
        link("#/listes", "Les listes", "lists"),
        link("#/achats", state.alerts ? `Mes achats (${state.alerts} ⚠)` : "Mes achats", "purchases"),
        state.admin && link("#/admin", "Admin", "admin")),
      h("div", { class: "who" }, h("span", {}, state.profile.displayName),
        h("button", { class: "link", onclick: () => S.logOut() }, "Déconnexion")),
    ),
    main,
  );
  return main;
}

async function route() {
  stopListeners();
  if (!state.user) return;
  const [, page, param] = (location.hash || "#/ma-liste").split("/");
  const key = { "ma-liste": "mine", listes: "lists", achats: "purchases", admin: "admin" }[page] || "mine";
  const main = shell(key);
  try {
    if (key === "lists" && param) viewUserList(main, decodeURIComponent(param));
    else if (key === "lists") viewLists(main);
    else if (key === "purchases") await viewMyPurchases(main);
    else if (key === "admin" && state.admin) await viewAdmin(main);
    else await viewMyList(main);
  } catch (e) {
    console.error(e);
    main.replaceChildren(h("p", { class: "error" }, errMsg(e)));
  }
}

// ======================= Affichage d'un article =======================

function itemCard(item) {
  const url = safeUrl(item.url);
  const qty = item.quantity || 1;
  return h("div", { class: "item-body" },
    h("div", { class: "item-title" },
      h("span", {},
        url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, item.title) : item.title,
        qty > 1 && h("span", { class: "qty" }, ` × ${qty}`)),
      item.price != null && h("span", { class: "price" }, fmtPrice(item.price), qty > 1 && " /pièce")),
    url && h("div", { class: "domain" }, domainOf(url)),
    item.note && h("p", { class: "note" }, item.note),
  );
}

function itemForm(item, onSave, onCancel) {
  const form = h("form", { class: "item-form" },
    field("Article *", h("input", { name: "title", required: true, maxlength: 200, value: item?.title || "", placeholder: "Ex. : Tasse à café" })),
    field("Lien (URL)", h("input", { name: "url", type: "url", maxlength: 2000, value: item?.url || "", placeholder: "https://…" })),
    h("div", { class: "row2" },
      field("Prix indicatif (€, à l'unité)", h("input", { name: "price", type: "number", min: 0, step: "0.01", value: item?.price ?? "" })),
      field("Quantité souhaitée", h("input", { name: "quantity", type: "number", min: 1, max: 99, step: 1, required: true, value: item?.quantity ?? 1 }))),
    field("Précisions (taille, couleur, modèle…)", h("textarea", { name: "note", maxlength: 1000, rows: 2 }, item?.note || "")),
    h("div", { class: "actions" },
      h("button", { type: "submit", class: "primary" }, item ? "Enregistrer" : "Ajouter à ma liste"),
      onCancel && h("button", { type: "button", onclick: onCancel }, "Annuler")),
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (data.url && !safeUrl(data.url)) return notify("Le lien doit commencer par http:// ou https://", "error");
    run(form.querySelector("button[type=submit]"), () => onSave(data));
  });
  return form;
}

// ======================= Ma liste =======================

async function viewMyList(main) {
  const uid = state.user.uid;
  const items = await S.listItems(uid);

  const row = (item) => {
    const li = h("li", { class: "item" });
    const show = () => li.replaceChildren(
      itemCard(item),
      h("div", { class: "item-actions" },
        h("button", { onclick: () => li.replaceChildren(itemForm(item, async (d) => {
          await S.updateItem(uid, item.id, d);
          notify("Article modifié.");
          route();
        }, show)) }, "Modifier"),
        h("button", { class: "danger", onclick: (e) => {
          if (!confirm(`Supprimer « ${item.title} » de votre liste ?\nSi quelqu'un l'avait déjà acheté, il en sera informé.`)) return;
          run(e.currentTarget, async () => { await S.deleteItem(uid, item.id); notify("Article supprimé."); route(); });
        } }, "Supprimer")),
    );
    show();
    return li;
  };

  main.replaceChildren(
    h("h2", {}, "Ma liste"),
    h("p", { class: "hint" }, "Les autres membres voient cette liste. Vous ne verrez jamais ce qui a été acheté : la surprise est préservée."),
    h("details", { class: "card", open: items.length === 0 },
      h("summary", {}, "➕ Ajouter un article"),
      itemForm(null, async (d) => { await S.addItem(uid, d); notify("Article ajouté."); route(); })),
    items.length
      ? h("ul", { class: "items" }, items.map(row))
      : h("p", { class: "empty" }, "Votre liste est vide pour l'instant."),
  );
}

// ======================= Listes des autres =======================

function viewLists(main) {
  const others = state.users.filter((u) => u.id !== state.user.uid);
  main.replaceChildren(
    h("h2", {}, "Les listes"),
    others.length
      ? h("ul", { class: "people" }, others.map((u) =>
          h("li", {}, h("a", { href: `#/listes/${encodeURIComponent(u.id)}`, class: "card person" }, "🎁 ", u.displayName))))
      : h("p", { class: "empty" }, "Personne d'autre n'a encore rejoint l'application."),
  );
}

function parseQuantity(value, max) {
  const q = Number(value);
  if (!Number.isInteger(q) || q < 1 || q > max) throw new Error("invalid-quantity");
  return q;
}

function parseAmount(value, max) {
  const a = S.round2(Number(String(value).replace(",", ".")));
  if (!(a > 0)) throw new Error("invalid-amount");
  if (a > max + 0.001) throw new Error("too-much");
  return a;
}

// Liste d'un autre membre, mise à jour en temps réel.
function viewUserList(main, ownerId) {
  if (ownerId === state.user.uid) { location.hash = "#/ma-liste"; return; }
  const owner = state.users.find((u) => u.id === ownerId);
  if (!owner) { main.replaceChildren(h("p", { class: "error" }, "Liste introuvable.")); return; }

  const uid = state.user.uid;
  const who = (p) => (p.buyerId === uid ? "vous" : p.buyerName || "Quelqu'un");
  let items = null;
  let purchases = null;
  // Pendant qu'un formulaire est ouvert, on ne redessine pas (sinon la saisie serait perdue) :
  // les données reçues entre-temps sont affichées à la fermeture du formulaire.
  const ui = { editing: null };
  const body = h("div", {}, h("p", { class: "loading" }, "Chargement…"));

  main.replaceChildren(
    h("p", {}, h("a", { href: "#/listes" }, "← Toutes les listes")),
    h("h2", {}, `Liste de ${owner.displayName}`),
    h("p", { class: "hint" }, `${owner.displayName} ne voit ni les achats ni les participations. Cette page se met à jour en temps réel.`),
    body,
  );

  const draw = () => {
    if (!items || !purchases || ui.editing) return;
    body.replaceChildren(items.length
      ? h("ul", { class: "items" }, items.map(row))
      : h("p", { class: "empty" }, "Cette liste est vide pour l'instant."));
  };
  const closeForm = () => { ui.editing = null; draw(); };

  function openForm(container, key, { label, input, submitLabel, extra, onSubmit }) {
    ui.editing = key;
    const submit = h("button", { type: "submit", class: "primary" }, submitLabel);
    const form = h("form", { class: "inline-form" },
      field(label, input), extra,
      h("div", { class: "actions" }, submit, h("button", { type: "button", onclick: closeForm }, "Annuler")));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      run(submit, async () => { await onSubmit(input.value); closeForm(); });
    });
    container.replaceChildren(form);
    input.focus();
  }

  const qtyInput = (max, value) => h("input", { type: "number", min: 1, max, step: 1, required: true, value });
  const amountInput = (max, value) => h("input", { type: "number", min: "0.01", max: String(max), step: "0.01", required: true, value: value ?? "" });
  const thanks = () => notify(`Noté ! ${owner.displayName} ne le verra pas.`);

  function groupBlock(item, st) {
    const organizerId = st.group?.organizerId || null;
    const pct = st.target ? Math.min(100, Math.round((st.collected / st.target) * 100)) : 0;
    const potUrl = safeUrl(st.group?.potUrl || "");
    const potArea = h("div", {});

    if (organizerId === uid) {
      potArea.append(h("button", { class: "small", onclick: () => openForm(potArea, `pot-${item.id}`, {
        label: "Lien de la cagnotte (facultatif)",
        input: h("input", { type: "url", maxlength: 2000, value: st.group.potUrl || "", placeholder: "https://…" }),
        submitLabel: "Enregistrer",
        extra: h("p", { class: "hint" }, "Pas encore de cagnotte ? Créez-en une, par exemple sur ",
          h("a", { href: "https://www.leetchi.com", target: "_blank", rel: "noopener noreferrer" }, "Leetchi"),
          ", puis collez son lien ici. Laissez vide pour retirer le lien."),
        onSubmit: (v) => {
          if (v.trim() && !safeUrl(v.trim())) throw new Error("invalid-url");
          return S.setPotUrl(ownerId, item.id, v);
        },
      }) }, st.group.potUrl ? "Modifier le lien de cagnotte" : "Ajouter un lien de cagnotte"));
    }

    return h("div", { class: "group" },
      h("div", {}, "🤝 Cadeau groupé : ", h("strong", {}, fmtPrice(st.collected)),
        st.target != null
          ? [` réunis sur ${fmtPrice(st.target)}`, st.remainingAmount > 0 ? ` · reste ${fmtPrice(st.remainingAmount)}` : " · complet ✔"]
          : " réunis (le prix a été retiré de l'article)"),
      st.target != null && h("div", { class: "progress" }, h("div", { class: "bar", style: `width:${pct}%` })),
      h("p", { class: "small" }, "Participants : ",
        st.contributions.map((p) => `${who(p)} (${fmtPrice(p.amount)})`).join(", ")),
      h("p", { class: "small" }, "Organisateur (achète le cadeau) : ",
        organizerId
          ? (organizerId === uid ? h("strong", {}, "vous") : st.group.organizerName || "?")
          : h("em", {}, "personne pour l'instant")),
      potUrl && h("p", { class: "small" },
        h("a", { href: potUrl, target: "_blank", rel: "noopener noreferrer" }, "💰 Accéder à la cagnotte")),
      potArea,
    );
  }

  function row(item) {
    const st = S.itemStatus(item, purchases);
    const myGift = st.gifts.find((p) => p.buyerId === uid);
    const myContrib = st.contributions.find((p) => p.buyerId === uid);
    const mine = myGift || myContrib;
    const li = h("li", { class: `item${st.fulfilled && !mine ? " done" : ""}` }, itemCard(item));
    const actions = h("div", { class: "item-actions" });

    // ----- État de l'article -----
    if (st.wanted > 1 && st.covered > 0 && !st.fulfilled) {
      li.append(h("p", { class: "status" }, `Encore ${st.remainingQty} souhaité(s) sur ${st.wanted}`));
    }
    if (st.gifts.length) {
      li.append(h("p", { class: "status" }, "Acheté par ",
        st.gifts.map((p) => `${who(p)}${st.wanted > 1 ? ` ×${p.quantity || 1}` : ""}`).join(", ")));
    }
    if (st.isGroup) li.append(groupBlock(item, st));
    if (mine && S.isModifiedSince(item, mine)) {
      li.append(h("p", { class: "status warn" }, `⚠ ${owner.displayName} a modifié cet article depuis votre engagement. `,
        h("button", { class: "small", onclick: (e) => run(e.currentTarget, () => S.acknowledgeChange(ownerId, mine.id, item)) }, "J'ai vu")));
    }

    // ----- Actions -----
    if (st.fulfilled) actions.append(h("span", { class: "badge taken" }, "✔ Acheté"));

    if (myGift) {
      const max = st.remainingQty + (myGift.quantity || 1);
      actions.append(h("span", { class: "badge mine" }, st.wanted > 1 ? `Vous en achetez ${myGift.quantity}` : "Vous l'achetez"));
      if (st.wanted > 1) {
        actions.append(h("button", { onclick: () => openForm(actions, item.id, {
          label: `Quantité (max. ${max})`,
          input: qtyInput(max, myGift.quantity),
          submitLabel: "Enregistrer",
          onSubmit: (v) => S.setGift(ownerId, item, me(), parseQuantity(v, max)),
        }) }, "Modifier la quantité"));
      }
      actions.append(h("button", { onclick: (e) => {
        if (!confirm("Annuler votre achat ? Il redeviendra disponible pour les autres.")) return;
        run(e.currentTarget, () => S.cancelPurchase(ownerId, myGift));
      } }, "Annuler mon achat"));
    } else if (myContrib) {
      actions.append(h("span", { class: "badge mine" }, `Votre participation : ${fmtPrice(myContrib.amount)}`));
      if (st.target != null) {
        const max = S.round2(st.remainingAmount + myContrib.amount);
        actions.append(h("button", { onclick: () => openForm(actions, item.id, {
          label: `Montant de votre participation (€, max. ${fmtPrice(max)})`,
          input: amountInput(max, myContrib.amount),
          submitLabel: "Enregistrer",
          onSubmit: (v) => S.setContribution(ownerId, item, me(), parseAmount(v, max)),
        }) }, "Modifier ma participation"));
      }
      actions.append(h("button", { onclick: (e) => {
        if (!confirm("Annuler votre participation ?")) return;
        run(e.currentTarget, () => S.cancelPurchase(ownerId, myContrib));
      } }, "Annuler ma participation"));
      if (st.group && st.group.organizerId !== uid) {
        actions.append(h("button", { onclick: (e) => {
          const current = st.group.organizerId ? `${st.group.organizerName} ne sera plus l'organisateur. ` : "";
          if (!confirm(`${current}Vous vous engagez à acheter le cadeau. Continuer ?`)) return;
          run(e.currentTarget, () => S.takeOrganizer(ownerId, item.id, me()));
        } }, "Je m'occupe de l'achat"));
      }
    } else {
      if (st.canBuy) {
        if (st.remainingQty > 1) {
          actions.append(h("button", { class: "primary", onclick: () => openForm(actions, item.id, {
            label: `Combien en achetez-vous ? (max. ${st.remainingQty})`,
            input: qtyInput(st.remainingQty, 1),
            submitLabel: "Valider",
            onSubmit: async (v) => { await S.setGift(ownerId, item, me(), parseQuantity(v, st.remainingQty)); thanks(); },
          }) }, "J'en achète"));
        } else {
          actions.append(h("button", { class: "primary", onclick: (e) => run(e.currentTarget, async () => {
            await S.setGift(ownerId, item, me(), 1);
            thanks();
          }) }, "Je l'achète"));
        }
      }
      if (st.canContribute) {
        actions.append(h("button", { onclick: () => openForm(actions, item.id, {
          label: `Montant de votre participation (€, max. ${fmtPrice(st.remainingAmount)})`,
          input: amountInput(st.remainingAmount),
          submitLabel: "Participer",
          extra: !st.isGroup && h("p", { class: "hint" },
            "Vous lancez un cadeau groupé et en devenez l'organisateur : c'est vous qui achèterez le cadeau. ",
            "Un autre participant pourra reprendre ce rôle."),
          onSubmit: async (v) => { await S.setContribution(ownerId, item, me(), parseAmount(v, st.remainingAmount)); thanks(); },
        }) }, st.isGroup ? "Participer" : "Lancer un cadeau groupé"));
      }
    }

    li.append(actions);
    return li;
  }

  const fail = (e) => { console.error(e); body.replaceChildren(h("p", { class: "error" }, errMsg(e))); };
  state.unsubs.push(
    S.subscribeItems(ownerId, (data) => { items = data; draw(); }, fail),
    S.subscribePurchases(ownerId, (data) => { purchases = data; draw(); }, fail),
  );
}

// ======================= Mes achats =======================

async function viewMyPurchases(main) {
  const entries = await S.listMyPurchases(state.user.uid, state.users);
  state.alerts = countAlerts(entries);
  updateAlertsBadge();

  const row = ({ owner, purchase, item, status }) => {
    const shown = item || { ...purchase.itemSnapshot, id: purchase.itemId };
    const isContribution = purchase.kind === "contribution";
    const details = [];
    const actions = [];

    if (isContribution) {
      details.push(h("p", { class: "status" }, `Votre participation : ${fmtPrice(purchase.amount)}`,
        status && status.target != null && ` · ${fmtPrice(status.collected)} réunis sur ${fmtPrice(status.target)}`));
      if (status) {
        const organizerId = status.group?.organizerId;
        details.push(h("p", { class: "small" }, "Organisateur : ",
          organizerId ? (organizerId === state.user.uid ? h("strong", {}, "vous") : status.group.organizerName)
            : h("em", {}, "personne pour l'instant")));
        const potUrl = safeUrl(status.group?.potUrl || "");
        if (potUrl) details.push(h("p", { class: "small" }, h("a", { href: potUrl, target: "_blank", rel: "noopener noreferrer" }, "💰 Accéder à la cagnotte")));
      }
    } else if ((purchase.quantity || 1) > 1 || (item?.quantity || 1) > 1) {
      details.push(h("p", { class: "status" }, `Vous en achetez ${purchase.quantity || 1}`,
        item && ` (sur ${item.quantity} souhaité(s))`));
    }
    if (status?.fulfilled) details.push(h("span", { class: "badge taken" }, "✔ Acheté"));

    if (!item) {
      actions.push(h("span", { class: "badge warn" }, `${owner.displayName} a retiré cet article de sa liste`),
        h("button", { onclick: (e) => run(e.currentTarget, async () => { await S.cancelPurchase(owner.id, purchase); route(); }) }, "Retirer de mes achats"));
    } else {
      if (S.isModifiedSince(item, purchase)) {
        actions.push(h("span", { class: "badge warn" }, "Modifié depuis votre engagement"),
          h("button", { onclick: (e) => run(e.currentTarget, async () => { await S.acknowledgeChange(owner.id, purchase.id, item); route(); }) }, "J'ai vu"));
      }
      actions.push(h("a", { href: `#/listes/${encodeURIComponent(owner.id)}`, class: "button" }, "Voir / modifier"),
        h("button", { onclick: (e) => {
          if (!confirm(isContribution ? "Annuler votre participation ?" : "Annuler cet achat ? L'article redeviendra disponible pour les autres.")) return;
          run(e.currentTarget, async () => { await S.cancelPurchase(owner.id, purchase); route(); });
        } }, isContribution ? "Annuler ma participation" : "Annuler l'achat"));
    }

    return h("li", { class: "item" },
      h("div", { class: "for" }, "Pour ", h("a", { href: `#/listes/${encodeURIComponent(owner.id)}` }, owner.displayName)),
      itemCard(shown),
      details,
      h("div", { class: "item-actions" }, actions));
  };

  const spent = (e) => (e.purchase.kind === "contribution"
    ? e.purchase.amount || 0
    : ((e.item || e.purchase.itemSnapshot).price || 0) * (e.purchase.quantity || 1));
  const total = entries.reduce((s, e) => s + spent(e), 0);

  main.replaceChildren(
    h("h2", {}, "Mes achats"),
    entries.length > 0 && h("p", { class: "hint" }, `${entries.length} engagement(s) · total indicatif ${fmtPrice(S.round2(total))}`),
    entries.length
      ? h("ul", { class: "items" }, entries.map(row))
      : h("p", { class: "empty" }, "Vous n'avez encore rien coché."),
  );
}

// ======================= Administration =======================

async function viewAdmin(main) {
  const emails = await S.listAllowlist();
  const myEmail = state.user.email.toLowerCase();

  const form = h("form", { class: "card inline" },
    field("Autoriser un e-mail", h("input", { name: "email", type: "email", required: true, placeholder: "prenom@exemple.fr" })),
    h("button", { type: "submit", class: "primary" }, "Autoriser"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const email = new FormData(form).get("email").trim().toLowerCase();
    if (emails.includes(email)) return notify("Cet e-mail est déjà autorisé.");
    run(form.querySelector("button"), async () => {
      await S.allowEmail(email);
      notify(`${email} est autorisé. Cette personne peut maintenant créer son compte.`);
      route();
    });
  });

  main.replaceChildren(
    h("h2", {}, "Administration"),
    h("p", { class: "hint" }, "Seules les adresses de cette liste peuvent accéder à l'application. Retirer une adresse bloque immédiatement l'accès aux listes."),
    form,
    h("ul", { class: "items" }, emails.map((email) => h("li", { class: "item row" },
      h("span", {}, email),
      email === myEmail
        ? h("span", { class: "badge" }, "vous")
        : h("button", { class: "danger", onclick: (e) => {
            if (!confirm(`Retirer l'accès de ${email} ?`)) return;
            run(e.currentTarget, async () => { await S.revokeEmail(email); route(); });
          } }, "Retirer")))),
  );
}

// ======================= Démarrage =======================

async function boot(user) {
  stopListeners();
  state.user = null;
  if (!user) return viewAuth("login");
  if (!user.emailVerified) return viewVerify(user);
  render(h("p", { class: "loading" }, "Chargement…"));
  try {
    if (!(await S.isAllowlisted(user))) return viewNotAllowed(user);
    state.profile = await S.ensureProfile(user);
    [state.admin, state.users] = await Promise.all([S.isAdmin(user), S.listUsers()]);
    state.user = user;
    route();
    // Calcule les alertes (articles supprimés ou modifiés) en arrière-plan.
    S.listMyPurchases(user.uid, state.users).then((entries) => {
      state.alerts = countAlerts(entries);
      updateAlertsBadge();
    }).catch(console.error);
  } catch (e) {
    console.error(e);
    render(h("div", { class: "card auth" }, h("p", { class: "error" }, errMsg(e)),
      h("button", { onclick: () => S.logOut() }, "Se déconnecter")));
  }
}

window.addEventListener("hashchange", route);
S.onUser(boot);
