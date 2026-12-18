// Interface de l'application Idées cadeaux (JavaScript sans framework).
import * as S from "./services.js";

const $app = document.getElementById("app");
const state = { user: null, profile: null, admin: false, users: [], alerts: 0 };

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
  if (!state.user) return;
  const [, page, param] = (location.hash || "#/ma-liste").split("/");
  const key = { "ma-liste": "mine", listes: "lists", achats: "purchases", admin: "admin" }[page] || "mine";
  const main = shell(key);
  try {
    if (key === "lists" && param) await viewUserList(main, decodeURIComponent(param));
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
  return h("div", { class: "item-body" },
    h("div", { class: "item-title" },
      url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, item.title) : item.title,
      item.price != null && h("span", { class: "price" }, fmtPrice(item.price))),
    url && h("div", { class: "domain" }, domainOf(url)),
    item.note && h("p", { class: "note" }, item.note),
  );
}

function itemForm(item, onSave, onCancel) {
  const form = h("form", { class: "item-form" },
    field("Article *", h("input", { name: "title", required: true, maxlength: 200, value: item?.title || "", placeholder: "Ex. : Casque audio sans fil" })),
    field("Lien (URL)", h("input", { name: "url", type: "url", maxlength: 2000, value: item?.url || "", placeholder: "https://…" })),
    field("Prix indicatif (€)", h("input", { name: "price", type: "number", min: 0, step: "0.01", value: item?.price ?? "" })),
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
  const me = state.user.uid;
  const items = await S.listItems(me);

  const row = (item) => {
    const li = h("li", { class: "item" });
    const show = () => li.replaceChildren(
      itemCard(item),
      h("div", { class: "item-actions" },
        h("button", { onclick: () => li.replaceChildren(itemForm(item, async (d) => {
          await S.updateItem(me, item.id, d);
          notify("Article modifié.");
          route();
        }, show)) }, "Modifier"),
        h("button", { class: "danger", onclick: (e) => {
          if (!confirm(`Supprimer « ${item.title} » de votre liste ?\nSi quelqu'un l'avait déjà acheté, il en sera informé.`)) return;
          run(e.currentTarget, async () => { await S.deleteItem(me, item.id); notify("Article supprimé."); route(); });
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
      itemForm(null, async (d) => { await S.addItem(me, d); notify("Article ajouté."); route(); })),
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

async function viewUserList(main, ownerId) {
  if (ownerId === state.user.uid) { location.hash = "#/ma-liste"; return; }
  const owner = state.users.find((u) => u.id === ownerId);
  if (!owner) { main.replaceChildren(h("p", { class: "error" }, "Liste introuvable.")); return; }

  const [items, purchases] = await Promise.all([S.listItems(ownerId), S.listPurchases(ownerId)]);
  const me = state.user.uid;

  const row = (item) => {
    const st = S.itemStatus(item, purchases);
    const mine = st.purchases.find((p) => p.buyerId === me);
    const others = st.purchases.filter((p) => p.buyerId !== me).map((p) => p.buyerName || "Quelqu'un");
    const actions = [];

    if (mine) {
      actions.push(h("span", { class: "badge mine" }, "✔ Vous l'achetez"));
      if (S.isModifiedSince(item, mine)) {
        actions.push(h("span", { class: "badge warn" }, "Modifié depuis votre achat"),
          h("button", { onclick: (e) => run(e.currentTarget, async () => { await S.acknowledgeChange(ownerId, mine.id, item); route(); }) }, "J'ai vu"));
      }
      actions.push(h("button", { onclick: (e) => {
        if (!confirm("Annuler votre achat ? L'article redeviendra disponible pour les autres.")) return;
        run(e.currentTarget, async () => { await S.cancelPurchase(ownerId, mine.id); route(); });
      } }, "Annuler mon achat"));
    }
    if (others.length) actions.push(h("span", { class: "badge taken" }, `Acheté par ${others.join(", ")}`));
    if (!mine && !st.fulfilled) {
      actions.push(h("button", { class: "primary", onclick: (e) => run(e.currentTarget, async () => {
        await S.buyItem(ownerId, item, me, state.profile.displayName);
        notify(`Noté ! ${owner.displayName} ne le verra pas.`);
        route();
      }) }, "Je l'achète"));
    }
    return h("li", { class: `item ${st.fulfilled && !mine ? "done" : ""}` }, itemCard(item), h("div", { class: "item-actions" }, actions));
  };

  main.replaceChildren(
    h("p", {}, h("a", { href: "#/listes" }, "← Toutes les listes")),
    h("h2", {}, `Liste de ${owner.displayName}`),
    h("p", { class: "hint" }, `${owner.displayName} ne voit pas les articles cochés.`),
    items.length
      ? h("ul", { class: "items" }, items.map(row))
      : h("p", { class: "empty" }, "Cette liste est vide pour l'instant."),
  );
}

// ======================= Mes achats =======================

async function viewMyPurchases(main) {
  const entries = await S.listMyPurchases(state.user.uid, state.users);
  state.alerts = entries.filter((e) => !e.item || S.isModifiedSince(e.item, e.purchase)).length;

  const row = ({ owner, purchase, item }) => {
    const shown = item || { ...purchase.itemSnapshot, id: purchase.itemId };
    const actions = [];
    if (!item) {
      actions.push(h("span", { class: "badge warn" }, `${owner.displayName} a retiré cet article de sa liste`),
        h("button", { onclick: (e) => run(e.currentTarget, async () => { await S.cancelPurchase(owner.id, purchase.id); route(); }) }, "Retirer de mes achats"));
    } else {
      if (S.isModifiedSince(item, purchase)) {
        actions.push(h("span", { class: "badge warn" }, "Modifié depuis votre achat"),
          h("button", { onclick: (e) => run(e.currentTarget, async () => { await S.acknowledgeChange(owner.id, purchase.id, item); route(); }) }, "J'ai vu"));
      }
      actions.push(h("button", { onclick: (e) => {
        if (!confirm("Annuler cet achat ? L'article redeviendra disponible pour les autres.")) return;
        run(e.currentTarget, async () => { await S.cancelPurchase(owner.id, purchase.id); route(); });
      } }, "Annuler l'achat"));
    }
    return h("li", { class: "item" },
      h("div", { class: "for" }, "Pour ", h("a", { href: `#/listes/${encodeURIComponent(owner.id)}` }, owner.displayName)),
      itemCard(shown),
      h("div", { class: "item-actions" }, actions));
  };

  const total = entries.reduce((s, e) => s + ((e.item || e.purchase.itemSnapshot).price || 0), 0);
  main.replaceChildren(
    h("h2", {}, "Mes achats"),
    entries.length > 0 && h("p", { class: "hint" }, `${entries.length} article(s) · total indicatif ${fmtPrice(total)}`),
    entries.length
      ? h("ul", { class: "items" }, entries.map(row))
      : h("p", { class: "empty" }, "Vous n'avez encore rien coché."),
  );
  // Met à jour le compteur d'alertes dans le menu.
  const navLink = document.querySelector('nav a[href="#/achats"]');
  if (navLink) navLink.textContent = state.alerts ? `Mes achats (${state.alerts} ⚠)` : "Mes achats";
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
      state.alerts = entries.filter((e) => !e.item || S.isModifiedSince(e.item, e.purchase)).length;
      const navLink = document.querySelector('nav a[href="#/achats"]');
      if (navLink && state.alerts) navLink.textContent = `Mes achats (${state.alerts} ⚠)`;
    }).catch(console.error);
  } catch (e) {
    console.error(e);
    render(h("div", { class: "card auth" }, h("p", { class: "error" }, errMsg(e)),
      h("button", { onclick: () => S.logOut() }, "Se déconnecter")));
  }
}

window.addEventListener("hashchange", route);
S.onUser(boot);
