/* ============================================================
   Contrathèque — pont (2/2), chargé APRÈS la maquette.

   - Connexion : chacun choisit son compte sur l'écran de la maquette ;
     son rôle et sa page sont fixés pour la session (onglet).
   - Enregistrement : chaque geste (clic, saisie, touche, fichier, message
     vocal) est envoyé au journal du serveur.
   - Rejeu : au chargement, le journal est rejoué dans la page, dans le
     contexte de son auteur (rôle, utilisateur, écran) ; ensuite, les gestes
     des autres postes arrivent toutes les 1,5 s et sont appliqués de même.
   La maquette n'est pas modifiée : l'application est la maquette.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT;
  if(!P) return;
  var micro = function(){ return Promise.resolve(); };
  var attendre = function(ms){ return new Promise(function(r){ P.vraiSetTimeout(r, ms); }); };
  /* rendre la main au navigateur (affichage) sans minuterie : non bridé quand l'onglet est caché */
  var canal = new MessageChannel(), suites = [];
  canal.port1.onmessage = function(){ var f = suites.shift(); if(f) f(); };
  var souffler = function(){ return new Promise(function(r){ suites.push(r); canal.port2.postMessage(0); }); };

  /* ---------------------------------------------------------------
     Comptes : ceux de l'Administration de la maquette (rôle, domaine,
     accès juridique / assurance) — un compte créé ou retiré par
     Mr.SOUSSI ou l'administrateur apparaît ou disparaît à la connexion
     --------------------------------------------------------------- */
  var ROLE_PONT = {util: 'ferme', jur: 'jur', adm: 'adm'};
  var COMPTES_INITIAUX = [
    {nom: 'H. Ouazzani', role: 'ferme', dom: 'Agadir Bio'},
    {nom: 'Y. Amrani', role: 'ferme', dom: 'Mnasra'},
    {nom: 'K. Bennani', role: 'ferme', dom: 'Agrimed Jorf 1'},
    {nom: 'Mr.SOUSSI', role: 'jur'},
    {nom: 'R. Sbai', role: 'adm'},
    {nom: 'A. El Fassi', role: 'adm'}
  ];
  function initiales(nom){
    var m = String(nom).replace(/^Mr\.?\s*/i, '').split(/[\s.]+/).filter(Boolean);
    return ((m[0] || '?').charAt(0) + (m[1] || '').charAt(0)).toUpperCase();
  }
  /* connexion Microsoft (Azure) : la personne est déjà connectée, son rôle vient du serveur */
  var MOI = {mode: 'demonstration'};
  P.moi = function(){ return MOI; };
  P.microsoft = function(){ return MOI.mode === 'microsoft'; };
  function comptes(){
    if(MOI.mode === 'microsoft'){
      if(!MOI.rolePont) return [];
      return [{nom: MOI.nom, role: MOI.rolePont, ini: initiales(MOI.nom), dom: MOI.dom || '',
               lib: MOI.rolePont === 'ferme' ? 'Utilisateur — ' + (MOI.dom || '—') : MOI.rolePont === 'jur' ? 'Juriste — Direction Juridique' : 'Administrateur'}];
    }
    var A = window.__ACCES || {}, l = [], vus = [];
    Object.keys(A).forEach(function(nom){
      var a = A[nom], r = ROLE_PONT[a.role]; if(!r) return;
      var cle = nom.replace(/[\s.]/g, '').toLowerCase();
      if(vus.indexOf(cle) >= 0) return;   /* autre graphie d'un compte déjà listé (ex. « A El Fassi ») */
      vus.push(cle);      l.push({nom: nom, role: r, ini: initiales(nom), dom: a.dom || '',
              lib: r === 'ferme' ? 'Utilisateur — ' + (a.dom || '—') : r === 'jur' ? 'Juriste — Direction Juridique' : 'Administrateur'});
    });
    /* pendant la synchronisation, les comptes créés depuis l'Administration ne sont pas encore rejoués :
       on reprend la dernière liste complète connue de ce navigateur (corrigée à la fin de la synchronisation) */
    if(!pret){
      var memo = []; try { memo = JSON.parse(lireStock(localStorage, CLE_COMPTES) || '[]'); } catch(e){}
      memo.forEach(function(c){
        var cle = String(c.nom).replace(/[\s.]/g, '').toLowerCase();
        if(!c.nom || !c.role || vus.indexOf(cle) >= 0) return;
        vus.push(cle);
        l.push({nom: c.nom, role: c.role, ini: initiales(c.nom), dom: c.dom || '', lib: c.lib || ''});
      });
    }
    if(!l.length) l = COMPTES_INITIAUX.map(function(c){
      return {nom: c.nom, role: c.role, ini: initiales(c.nom), dom: c.dom || '',
              lib: c.role === 'ferme' ? 'Utilisateur — ' + c.dom : c.role === 'jur' ? 'Juriste — Direction Juridique' : 'Administrateur'};
    });
    var rang = {ferme: 0, jur: 1, adm: 2};
    l.sort(function(a, b){ return rang[a.role] - rang[b.role] || (b.nom === 'Mr.SOUSSI') - (a.nom === 'Mr.SOUSSI'); });
    return l;
  }
  P.initiales = initiales;
  var CLE_SESSION = 'contratheque.compte';
  var CLE_DERNIER = 'contratheque.dernierCompte';
  var CLE_COMPTES = 'contratheque.comptes';
  var lireStock = function(s, k){ try { return s.getItem(k); } catch(e){ return null; } };
  var ecrireStock = function(s, k, v){ try { if(v == null) s.removeItem(k); else s.setItem(k, v); } catch(e){} };
  var compte = null;   // compte connecté dans cet onglet

  /* ---------------------------------------------------------------
     Contexte : rôle, utilisateur affiché, écran
     --------------------------------------------------------------- */
  var TITLES = {s16:"Modèles contrat", s1:"Référentiel des contrats",s2:"Créer contrat",s3:"Bibliothèque de clauses",s4:"Échéancier et alertes",s5:"Pilotage",s6:"Workflow",s7:"Référentiels",s8:"Administration",s9:"Mes contrats",s10:"À traiter",s11:"Cartographie des contrats",s12:"Modèles de contrat",s13:"Contrats validés",s14:"Contrats traités",s15:"Contrats signés"};
  function roleActuel(){ var b = document.querySelector('#roles button.on'); return b ? b.dataset.role : 'jur'; }
  function userActuel(){ return window.__userCourant ? window.__userCourant() : 'H. Ouazzani'; }
  function ecranActuel(){ var s = document.querySelector('.scr.on'); return s ? s.id : ''; }
  function contexte(){ return {r: roleActuel(), u: userActuel(), s: ecranActuel()}; }
  /* même effet que go() de la maquette (affichage d'un écran), sans autre geste */
  function allerEcran(id){
    if(P.go){ P.go(id); return; }
    var main = document.getElementById('main');
    document.querySelectorAll('.scr').forEach(function(s){ s.classList.toggle('on', s.id === id); });
    var mc = (id === 's13' || id === 's15') && document.body.classList.contains('r-ferme');
    document.querySelectorAll('.nv[data-go]').forEach(function(b){ b.classList.toggle('on', b.dataset.go === id || (mc && b.dataset.go === 's13')); });
    var cr = document.getElementById('crumbs');
    if(cr) cr.innerHTML = '<span class="cur">' + (mc ? 'Contrats validés · ' + (id === 's13' ? 'Contrats validés' : 'Contrats signés') : (TITLES[id] || '')) + '</span>';
    if(main) main.scrollTop = 0;
  }
  function choisirRole(r){
    var b = document.querySelector('#roles button[data-role="' + r + '"]');
    if(b && !b.classList.contains('on')) b.click();
  }
  /* ---------------------------------------------------------------
     Espace de travail propre à chaque personne
     La maquette n'a qu'un écran « Créer contrat » (formulaire, contrat
     généré, articles modifiés, brouillon de message…) et qu'une zone de
     recherche. Quand plusieurs personnes travaillent en même temps, chacune
     retrouve les siens : ils sont mis de côté et rendus à chaque changement
     de personne, au rejeu comme en direct.
     --------------------------------------------------------------- */
  var s2 = document.getElementById('s2');
  var s2Modifie = false;
  var obsS2 = s2 ? new MutationObserver(function(){ s2Modifie = true; }) : null;
  if(obsS2) obsS2.observe(s2, {subtree: true, childList: true, attributes: true, characterData: true});
  var ESPACES = {}, espaceInitial = null, cleEspace = null, htmlS2 = null;
  var BROUILLONS = ['brouillon:cmGen', 'brouillon:cmRap', 'brouillon:cmIned'];
  var RECHERCHES = ['gq', 'repQ', 'ceQ', 'sgQ', 'botQ', 'tcQ', 'srcQ'];
  function cleDe(c){ return c.r === 'ferme' ? (c.u || 'H. Ouazzani') : c.r; }
  function champsS2(){ return s2 ? s2.querySelectorAll('input, textarea, select') : []; }
  function valeurDe(el){ return (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value; }
  function poser(el, v){
    if(el.type === 'file') return;
    if(el.type === 'checkbox' || el.type === 'radio'){ if(el.checked !== v) el.checked = v; }
    else if(el.value !== v) el.value = v;
  }
  function photo(){
    if(obsS2) obsS2.takeRecords();
    var e = {html: s2 ? s2.innerHTML : '', valeurs: [].map.call(champsS2(), valeurDe), etats: {}, props: {}, brouillons: {}, recherche: {}};
    Object.keys(P.etatsLocaux).forEach(function(n){ e.etats[n] = P.etatsLocaux[n].lire(); });
    var tb = document.getElementById('trameBody'), ie = document.getElementById('inedEnv');
    e.props = {trame: tb ? tb.onclick : null, ined: ie ? ie.onclick : null};
    BROUILLONS.forEach(function(k){ var l = window.__filDe ? window.__filDe(k) : []; if(l.length) e.brouillons[k] = l.slice(); });
    RECHERCHES.forEach(function(id){ var el = document.getElementById(id); if(el && !s2.contains(el)) e.recherche[id] = el.value; });
    return e;
  }
  function sauverEspace(cle){
    if(!cle || !s2) return;
    var sale = obsS2.takeRecords().length > 0 || s2Modifie;
    var e = photo();
    s2Modifie = false;
    if(!sale && htmlS2 != null) e.html = htmlS2; else htmlS2 = e.html;
    ESPACES[cle] = e;
  }
  function copieInitiale(){
    var i = espaceInitial;
    return {html: i.html, valeurs: i.valeurs.slice(), etats: JSON.parse(JSON.stringify(i.etats)), props: {trame: i.props.trame, ined: i.props.ined}, brouillons: {}, recherche: JSON.parse(JSON.stringify(i.recherche))};
  }
  function restaurerEspace(cle){
    if(!s2 || !espaceInitial) return;
    var e = ESPACES[cle] || (ESPACES[cle] = copieInitiale());
    if(e.html !== htmlS2){ morphEnfants(s2, e.html); htmlS2 = e.html; }
    obsS2.takeRecords(); s2Modifie = false;
    var ch = champsS2();
    for(var i = 0; i < ch.length && i < e.valeurs.length; i++) poser(ch[i], e.valeurs[i]);
    Object.keys(e.etats).forEach(function(n){ if(P.etatsLocaux[n]) P.etatsLocaux[n].ecrire(e.etats[n]); });
    var tb = document.getElementById('trameBody'), ie = document.getElementById('inedEnv');
    if(tb) tb.onclick = e.props.trame; if(ie) ie.onclick = e.props.ined;
    if(window.__filDe) BROUILLONS.forEach(function(k){
      var l = window.__filDe(k), voulu = e.brouillons[k] || [];
      if(!voulu.length && !l.length) return;
      if(!l.length && window.__ajoutMsg){ window.__ajoutMsg(k, 'gerant', '.', '.'); l = window.__filDe(k); }
      l.splice.apply(l, [0, l.length].concat(voulu));
    });
    var rech = false;
    Object.keys(e.recherche).forEach(function(id){ var el = document.getElementById(id); if(el && el.value !== e.recherche[id]){ el.value = e.recherche[id]; rech = true; } });
    if(rech && window.__filtrerRecherches) window.__filtrerRecherches();
  }
  /* « Vider les contrats » : l'espace « Créer contrat » de chaque utilisateur repart vierge */
  P.viderEspaces = function(){
    if(!espaceInitial) return;
    Object.keys(ESPACES).forEach(function(k){ delete ESPACES[k]; });
    if(cleEspace) restaurerEspace(cleEspace);
  };
  function changerEspace(c){
    var cle = cleDe(c);
    if(cle === cleEspace) return;
    sauverEspace(cleEspace);
    restaurerEspace(cle);
    cleEspace = cle;
  }
  /* mise à jour d'un sous-arbre sans le recréer : les éléments gardent leurs écouteurs */
  function memeNoeud(a, b){
    if(a.nodeType !== b.nodeType) return false;
    if(a.nodeType !== 1) return true;
    return a.tagName === b.tagName && (a.id || '') === (b.id || '');
  }
  function morphAttributs(a, b){
    var i, n;
    for(i = a.attributes.length - 1; i >= 0; i--){ n = a.attributes[i].name; if(!b.hasAttribute(n) && n !== 'class') a.removeAttribute(n); }
    for(i = 0; i < b.attributes.length; i++){ n = b.attributes[i]; if(n.name !== 'class' && a.getAttribute(n.name) !== n.value) a.setAttribute(n.name, n.value); }
    /* la classe « vis » dépend du rôle affiché : elle reste celle du moment */
    var vis = a.classList.contains('vis');
    var cls = (b.getAttribute('class') || '').split(/\s+/).filter(function(x){ return x && x !== 'vis'; });
    if(vis) cls.push('vis');
    var v = cls.join(' ');
    if((a.getAttribute('class') || '') !== v){ if(v) a.setAttribute('class', v); else a.removeAttribute('class'); }
  }
  function morphNoeud(a, b){
    if(a.nodeType === 3 || a.nodeType === 8){ if(a.data !== b.data) a.data = b.data; return; }
    morphAttributs(a, b);
    morphListe(a, b);
  }
  function morphListe(a, b){
    var ac = [].slice.call(a.childNodes), bc = [].slice.call(b.childNodes), i;
    for(i = 0; i < bc.length; i++){
      var x = ac[i], y = bc[i];
      if(x && memeNoeud(x, y)) morphNoeud(x, y);
      else if(x) a.replaceChild(document.importNode(y, true), x);
      else a.appendChild(document.importNode(y, true));
    }
    for(i = bc.length; i < ac.length; i++) if(ac[i].parentNode === a) a.removeChild(ac[i]);
  }
  function morphEnfants(el, html){
    var t = document.createElement('template'); t.innerHTML = html;
    var d = document.createElement(el.tagName); d.appendChild(t.content);
    morphListe(el, d);
  }

  P.surContexte = [];   // appelées après chaque changement de personne ou d'écran
  /* Un geste est toujours rejoué dans le contexte de son auteur (rôle, utilisateur,
     écran), au chargement comme en direct : sinon il agit sur l'écran de la personne
     connectée. En direct, appliquerArrivees() remet ensuite la page de la personne
     connectée, sans que l'écran soit redessiné entre-temps (tout se fait en microtâches). */
  function appliquerContexte(c){
    if(!c) return;
    changerEspace(c);
    if(c.u && P.ajouterUtilisateur){ var a = (window.__ACCES || {})[c.u]; if(a && ROLE_PONT[a.role] === 'ferme') P.ajouterUtilisateur(c.u, initiales(c.u), a.dom); }
    if(c.u && window.__changerUtilisateur && userActuel() !== c.u) window.__changerUtilisateur(c.u);
    if(c.r && roleActuel() !== c.r) choisirRole(c.r);
    if(c.s && ecranActuel() !== c.s && document.getElementById(c.s)) allerEcran(c.s);
    P.surContexte.forEach(function(f){ try { f(); } catch(e){} });
  }

  /* ---------------------------------------------------------------
     Désigner un élément de la page de façon stable (sélecteur CSS)
     --------------------------------------------------------------- */
  var ATTR_VOLATILS = /^data-(uhide|qhide|mode|retard|enr|owner|pont-rejeu|etatc)$/;
  var CLASSES_ETAT = {on: 1, sel: 1, vis: 1, off: 1, pop: 1, ring: 1, lu: 1, open: 1, quiet: 1, msgs: 1, i: 1, lg: 1};
  function idUnique(id){ try { return document.querySelectorAll('#' + CSS.escape(id)).length === 1; } catch(e){ return false; } }
  function seul(parent, sel){ try { return parent.querySelectorAll(':scope > ' + sel).length === 1; } catch(e){ return false; } }
  function etape(el){
    var tag = el.tagName.toLowerCase(), p = el.parentElement;
    if(!p) return tag;
    for(var i = 0; i < el.attributes.length; i++){
      var a = el.attributes[i];
      if(a.name.indexOf('data-') !== 0 || ATTR_VOLATILS.test(a.name) || a.value.length > 120) continue;
      var s = tag + '[' + a.name + (a.value === '' ? '' : '="' + a.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ') + '"') + ']';
      if(seul(p, s)) return s;
    }
    for(var k = 0; k < el.classList.length; k++){
      var c = el.classList[k];
      if(CLASSES_ETAT[c]) continue;
      var s2 = tag + '.' + CSS.escape(c);
      if(seul(p, s2)) return s2;
    }
    var n = 1, x = el;
    while((x = x.previousElementSibling)) n++;
    return tag + ':nth-child(' + n + ')';
  }
  function chemin(el){
    if(!el || el.nodeType !== 1 || !document.documentElement.contains(el)) return null;
    var parts = [], cur = el;
    while(cur && cur !== document.documentElement){
      if(cur === document.body){ parts.unshift('body'); break; }
      if(cur.id && idUnique(cur.id)){ parts.unshift('#' + CSS.escape(cur.id)); break; }
      parts.unshift(etape(cur));
      cur = cur.parentElement;
    }
    var sel = parts.join('>');
    try { if(document.querySelector(sel) === el) return sel; } catch(e){}
    /* secours : chemin complet depuis <body>, par position */
    parts = []; cur = el;
    while(cur && cur !== document.body && cur !== document.documentElement){
      var n = 1, x = cur; while((x = x.previousElementSibling)) n++;
      parts.unshift(cur.tagName.toLowerCase() + ':nth-child(' + n + ')');
      cur = cur.parentElement;
    }
    return 'body>' + parts.join('>');
  }
  function trouver(sel){ try { return sel === 'document' ? document : document.querySelector(sel); } catch(e){ return null; } }

  /* ---------------------------------------------------------------
     Journal : envoi des gestes de cet onglet
     --------------------------------------------------------------- */
  var uidSeq = 0;
  /* identifiants tirés de crypto : le hasard de la page (Math.random) est reproductible et ne doit pas servir ici */
  function uid(){
    var a = new Uint8Array(9); crypto.getRandomValues(a);
    return 'e' + P.vraiMaintenant().toString(36) + '-' + Array.prototype.map.call(a, function(b){ return ('0' + b.toString(16)).slice(-2); }).join('') + '-' + (++uidSeq);
  }
  var MES_UIDS = new Map();   // uid de mes gestes → {vu: dernier numéro appliqué avant le geste, n: son numéro}
  var sortants = [];          // gestes à envoyer, dans l'ordre
  var envoiEnCours = false;
  var dernierN = 0;           // dernier numéro du journal déjà appliqué dans cette page
  var enregistrer = false;    // vrai une fois la session ouverte

  function nouveau(k, extra){
    var e = {uid: uid(), t: P.vraiMaintenant(), k: k, c: contexte(), qui: compte ? compte.nom : ''};
    for(var x in extra) if(extra.hasOwnProperty(x)) e[x] = extra[x];
    MES_UIDS.set(e.uid, {vu: dernierN});
    sortants.push(e);
    planifierEnvoi();
    return e;
  }
  var minuterieEnvoi = null;
  function planifierEnvoi(ms){
    if(minuterieEnvoi != null) return;
    minuterieEnvoi = P.vraiSetTimeout(function(){ minuterieEnvoi = null; envoyer(); }, ms == null ? 350 : ms);
  }
  function envoyer(){
    if(envoiEnCours || !sortants.length) return;
    /* on envoie les gestes prêts, dans l'ordre (un fichier en cours d'envoi bloque la suite) */
    var lot = [];
    for(var i = 0; i < sortants.length; i++){
      if(sortants[i].__attente) break;
      lot.push(sortants[i]);
    }
    if(!lot.length){ planifierEnvoi(300); return; }
    envoiEnCours = true;
    lot.forEach(function(e){ e.__envoye = true; });
    var corps = lot.map(function(e){
      var o = {}; for(var x in e) if(e.hasOwnProperty(x) && x.indexOf('__') !== 0) o[x] = e[x];
      return o;
    });
    fetch('/api/journal', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({evenements: corps})})
      .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function(d){
        /* une action refusée par le serveur (droits insuffisants) n'est pas enregistrée : on le dit */
        if(d && d.refuses && d.refuses.length && window.__toast) window.__toast(d.refuses[0].message);
        sortants.splice(0, lot.length);
        envoiEnCours = false;
        etatConnexion(true);
        if(sortants.length) planifierEnvoi(50);
      })
      .catch(function(){
        lot.forEach(function(e){ e.__envoye = false; });
        envoiEnCours = false;
        etatConnexion(false);
        planifierEnvoi(2000);
      });
  }
  window.addEventListener('beforeunload', function(e){
    if(sortants.length){
      try { navigator.sendBeacon('/api/journal', new Blob([JSON.stringify({evenements: sortants.filter(function(x){ return !x.__attente; })})], {type: 'application/json'})); } catch(err){}
    }
  });

  /* fichiers : envoyés au serveur sous un identifiant choisi ici, pour que le geste puisse le citer tout de suite */
  /* le fichier est renvoyé tant que le serveur ne l'a pas reçu (serveur arrêté, réseau coupé) :
     il n'est jamais perdu tant que la page reste ouverte ; seule une erreur définitive (fichier refusé) arrête */
  var fichiersEnCours = 0;
  function envoyerFichier(id, blob, nom){
    fichiersEnCours++;
    var essai = function(n){
      return fetch('/api/fichiers/' + id, {method: 'POST', body: blob, headers: {'Content-Type': blob.type || 'application/octet-stream', 'X-Nom': encodeURIComponent(nom || 'fichier')}})
        .then(function(r){
          if(r.status >= 400 && r.status < 500){ var e = new Error('HTTP ' + r.status); e.definitif = true; throw e; }
          if(!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function(d){ etatConnexion(true); return d; })
        .catch(function(err){
          if(err && err.definitif) throw err;
          etatConnexion(false);
          return attendre(Math.min(1500 * (n + 1), 10000)).then(function(){ return essai(n + 1); });
        });
    };
    var p = essai(0);
    p.then(function(){ fichiersEnCours--; }, function(){ fichiersEnCours--; });
    return p;
  }
  /* quitter la page pendant l'envoi d'un fichier : le navigateur demande confirmation */
  window.addEventListener('beforeunload', function(e){
    if(fichiersEnCours > 0){ e.preventDefault(); e.returnValue = 'Un fichier est encore en cours d’envoi au serveur.'; return e.returnValue; }
  });
  P.envoyerFichier = envoyerFichier;
  P.idFichier = function(){ return 'f' + uid().replace(/[^A-Za-z0-9_-]/g, ''); };

  /* indicateur discret si le serveur ne répond plus */
  var bandeau = null;
  function etatConnexion(ok){
    if(ok){ if(bandeau) bandeau.style.display = 'none'; return; }
    if(!bandeau){
      bandeau = document.createElement('div'); bandeau.id = 'pontHorsLigne';
      bandeau.textContent = 'Connexion au serveur perdue — vos actions seront envoyées dès son retour.';
      document.body.appendChild(bandeau);
    }
    bandeau.style.display = '';
  }

  /* ---------------------------------------------------------------
     Enregistrement des gestes de l'utilisateur
     --------------------------------------------------------------- */
  var derniereFrappe = 0, boutonEnfonce = false;
  var controleDeLabel = null;
  /* un geste de la personne (ou un geste de test, voir P.test) */
  function humain(e){ return e.isTrusted || e.__pontTest === true; }
  function horsMaquette(t){ return !!(t.closest && t.closest('#login, #pontHorsLigne, #pontCharge, [data-pont]')); }
  function verrouille(t){ return !!(t.closest && t.closest('#roles, #userBox')); }
  /* avant chaque geste : les minuteries courtes en attente partent (comme au rejeu), l'horloge est figée */
  function avantGeste(e){
    P.vider();
    P.figer(e.t);
    P.graine(e.uid);
    P.vraiSetTimeout(function(){ if(!P.rejeu) P.liberer(); }, 0);
  }
  function estTexte(el){
    if(!el || !el.tagName) return false;
    if(el.isContentEditable) return true;
    if(el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    if(el.tagName !== 'INPUT') return false;
    return !/^(checkbox|radio|file|button|submit|reset|image)$/i.test(el.type);
  }
  function racineEditable(el){
    while(el && el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
    return el;
  }

  window.addEventListener('click', function(e){
    if(!humain(e)) return;
    var t = e.target;
    if(t.nodeType !== 1) t = t.parentElement;
    if(t && t instanceof SVGElement){ var svg = t.closest('svg'); t = (svg && svg.parentElement) || t; }   /* une icône : son bouton */
    if(!t || horsMaquette(t)) return;
    if(verrouille(t)){ e.preventDefault(); e.stopImmediatePropagation(); return; }
    if(P.rejeu){ e.preventDefault(); e.stopImmediatePropagation(); return; }
    if(!enregistrer) return;
    if(controleDeLabel && t === controleDeLabel){ controleDeLabel = null; return; }   /* clic relayé par un <label> : déjà compté */
    var s = chemin(t);
    if(!s) return;
    var lab = t.closest('label');
    if(lab && lab.control && lab.control !== t){ controleDeLabel = lab.control; P.vraiSetTimeout(function(){ controleDeLabel = null; }, 0); }
    var ev = nouveau('clic', {s: s, x: (t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)});
    /* fin d'un message vocal : le fichier audio est rattaché à ce clic */
    var chat = t.closest('.chat');
    if((chat && chat.querySelector('.rec') && (t.closest('[data-rec-ok]') || t.closest('[data-chat-mic]'))) || t.closest('[data-shvstop]')){
      ev.__attente = true; vocalAttendu = ev;
      P.vraiSetTimeout(function(){ if(ev.__attente){ ev.__attente = false; if(vocalAttendu === ev) vocalAttendu = null; planifierEnvoi(0); } }, 5000);
    }
    avantGeste(ev);
  }, true);

  window.addEventListener('input', function(e){
    if(!humain(e) || !enregistrer || P.rejeu) return;
    var t = e.target;
    if(!estTexte(t) || horsMaquette(t)) return;
    if(t.isContentEditable) t = racineEditable(t);
    var s = chemin(t); if(!s) return;
    derniereFrappe = P.vraiMaintenant();
    var v = t.isContentEditable ? t.innerHTML : t.value;
    /* une suite de frappes dans le même champ ne fait qu'un geste */
    var der = sortants[sortants.length - 1];
    if(der && der.k === 'saisie' && der.s === s && !der.__envoye){
      der.v = v; der.t = P.vraiMaintenant();
      P.vider(); P.figer(der.t); P.graine(der.uid);
      P.vraiSetTimeout(function(){ if(!P.rejeu) P.liberer(); }, 0);
      return;
    }
    var ev = nouveau('saisie', {s: s, v: v, ce: t.isContentEditable ? 1 : 0});
    avantGeste(ev);
  }, true);

  window.addEventListener('change', function(e){
    if(!humain(e) || !enregistrer || P.rejeu) return;
    var t = e.target;
    if(!t || !t.tagName || horsMaquette(t)) return;
    if(t.tagName === 'INPUT' && t.type === 'file'){
      var s0 = chemin(t); if(!s0) return;
      var liste = [].slice.call(t.files || []);
      var meta = liste.map(function(f){ return {id: 'f' + uid().replace(/[^A-Za-z0-9_-]/g, ''), nom: f.name, type: f.type, taille: f.size, lm: f.lastModified}; });
      var evf = nouveau('fichiers', {s: s0, f: meta});
      if(meta.length){
        evf.__attente = true;
        var envoi = Promise.all(liste.map(function(f, i){ return envoyerFichier(meta[i].id, f, f.name); }));
        t.__pontFichiers = {meta: meta, pret: envoi};
        envoi
          .catch(function(){ if(window.__toast) window.__toast('Le fichier n’a pas pu être envoyé au serveur : les autres postes ne le verront pas.'); })
          .then(function(){ evf.__attente = false; planifierEnvoi(0); });
      }
      avantGeste(evf);
      return;
    }
    if(t.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(t.type)) return;   /* le clic suffit */
    if(!estTexte(t)) return;
    var s = chemin(t); if(!s) return;
    var ev = nouveau('change', {s: s, v: t.value});
    avantGeste(ev);
  }, true);

  var TOUCHES = {Enter: 1, Escape: 1, ArrowUp: 1, ArrowDown: 1};
  window.addEventListener('keydown', function(e){
    if(!humain(e)) return;
    if(P.rejeu){ e.preventDefault(); e.stopImmediatePropagation(); return; }
    if(!enregistrer || !TOUCHES[e.key]) return;
    var t = e.target;
    if(t && t.nodeType === 1 && horsMaquette(t)) return;
    var s = (!t || t === document || t === document.body) ? 'body' : chemin(t.isContentEditable ? racineEditable(t) : t);
    if(!s) return;
    var ev = nouveau('touche', {s: s, key: e.key, sh: e.shiftKey ? 1 : 0, ct: e.ctrlKey ? 1 : 0, al: e.altKey ? 1 : 0, me: e.metaKey ? 1 : 0});
    avantGeste(ev);
  }, true);

  window.addEventListener('focusin', function(e){
    if(!humain(e) || !enregistrer || P.rejeu) return;
    var t = e.target;
    if(!t || !t.closest || !t.closest('.chat[data-chat]')) return;   /* ouvrir une discussion, c'est la lire */
    var s = chemin(t); if(!s) return;
    var ev = nouveau('focus', {s: s});
    avantGeste(ev);
  }, true);

  ['pointerdown', 'mousedown'].forEach(function(n){ window.addEventListener(n, function(e){ if(e.isTrusted) boutonEnfonce = true; }, true); });
  ['pointerup', 'mouseup', 'blur'].forEach(function(n){ window.addEventListener(n, function(){ boutonEnfonce = false; }, true); });

  /* message vocal : le fichier audio créé par la maquette est envoyé au serveur */
  var vocalAttendu = null;
  P.surCreerURL = function(o){
    if(P.rejeu || !enregistrer || !o || o instanceof File || !(o instanceof Blob) || !/^audio\//.test(o.type || '')) return;
    var ev = vocalAttendu; vocalAttendu = null;
    if(!ev) return;
    var id = 'v' + uid().replace(/[^A-Za-z0-9_-]/g, '');
    ev.vocal = {id: id, type: o.type, taille: o.size};
    envoyerFichier(id, o, 'message-vocal.webm')
      .catch(function(){})
      .then(function(){ ev.__attente = false; planifierEnvoi(0); });
  };

  /* ---------------------------------------------------------------
     Rejeu d'un geste
     --------------------------------------------------------------- */
  var ECHECS = [];
  function poserValeur(el, ev){
    if(ev.ce) el.innerHTML = ev.v;
    else el.value = ev.v;
  }
  function rejouerGeste(ev){
    var el;
    switch(ev.k){
      case 'clic':
        el = trouver(ev.s);
        if(!el) return false;
        P.vocalAttendu = ev.vocal || null;
        el.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, view: window, button: 0, detail: 1}));
        P.vocalAttendu = null;
        return true;
      case 'saisie':
        el = trouver(ev.s);
        if(!el) return false;
        poserValeur(el, ev);
        el.dispatchEvent(new Event('input', {bubbles: true}));
        return true;
      case 'change':
        el = trouver(ev.s);
        if(!el) return false;
        poserValeur(el, ev);
        el.dispatchEvent(new Event('change', {bubbles: true}));
        return true;
      case 'touche':
        el = ev.s === 'body' ? document.body : trouver(ev.s);
        if(!el) return false;
        el.dispatchEvent(new KeyboardEvent('keydown', {key: ev.key, bubbles: true, cancelable: true, shiftKey: !!ev.sh, ctrlKey: !!ev.ct, altKey: !!ev.al, metaKey: !!ev.me}));
        return true;
      case 'focus':
        el = trouver(ev.s);
        if(!el) return false;
        el.dispatchEvent(new FocusEvent('focusin', {bubbles: true}));
        return true;
      case 'fichiers':
        el = trouver(ev.s);
        if(!el) return false;
        var fl = (ev.f || []).map(P.fichierServeur);
        var liste = {length: fl.length, item: function(i){ return fl[i] || null; }};
        fl.forEach(function(f, i){ liste[i] = f; });
        Object.defineProperty(el, 'files', {configurable: true, get: function(){ return liste; }});
        try { el.dispatchEvent(new Event('change', {bubbles: true})); }
        finally { delete el.files; }
        return true;
      case 'ia':
        return P.appliquerIA ? P.appliquerIA(ev) : true;
    }
    return true;
  }
  /* minuteries et observateurs de la maquette jusqu'au calme */
  async function calmer(){
    for(var i = 0; i < 60; i++){
      await micro();
      var n = P.vider(3);
      await micro();
      if(!n && !P.enAttente()) break;
    }
  }
  var PROFIL = P.profil = {contexte: 0, calme1: 0, geste: 0, calme2: 0, n: 0, parType: {}};
  async function rejouer(ev){
    try {
      var h0 = performance.now();
      P.nouveauCycle();
      P.figer(ev.t); P.regler(ev.t);
      appliquerContexte(ev.c);
      var h1 = performance.now();
      await calmer();
      var h2 = performance.now();
      /* Échéancier : ses rafraîchissements mis de côté passent avant un geste fait sur cet écran */
      if(ev.c && ev.c.s === 's4' && P.lancerDifferes()) await calmer();
      P.figer(ev.t); P.regler(ev.t); P.graine(ev.uid);
      var ok = rejouerGeste(ev);
      if(!ok && P.lancerDifferes(!(ev.c && ev.c.s === 's4'))){
        /* l'élément visé dépend peut-être d'un rafraîchissement mis de côté : on le fait passer */
        await calmer();
        P.figer(ev.t); P.graine(ev.uid);
        ok = rejouerGeste(ev);
      }
      if(!ok) ECHECS.push(ev);
      var h3 = performance.now();
      await calmer();
      var h4 = performance.now();
      PROFIL.contexte += h1 - h0; PROFIL.calme1 += h2 - h1; PROFIL.geste += h3 - h2; PROFIL.calme2 += h4 - h3; PROFIL.n++;
      var cle = ev.k + ':' + (ev.x || ev.s || '').slice(0, 30);
      PROFIL.parType[cle] = (PROFIL.parType[cle] || 0) + (h4 - h0);
    } catch(err){
      ECHECS.push(ev);
      if(window.console) console.warn('[pont] geste non rejoué', ev, err);
    }
  }

  /* ---------------------------------------------------------------
     Chargement : écran de connexion de la maquette + choix du compte
     --------------------------------------------------------------- */
  var login = document.getElementById('login');
  var go = document.getElementById('lgGo');
  var choix = null;

  function preparerConnexion(){
    if(!login || !go) return;
    var carte = go.closest('.card2');
    var bloc = document.createElement('div');
    bloc.setAttribute('data-pont', ''); bloc.id = 'pontComptes';
    carte.insertBefore(bloc, go);
    bloc.addEventListener('click', function(e){
      var b = e.target.closest('[data-compte]'); if(!b) return;
      choisirCompte(b.dataset.compte);
    });
    bloc.addEventListener('dblclick', function(e){ if(e.target.closest('[data-compte]') && !go.disabled) go.click(); });
    bloc.style.display = '';
    /* CORRECTIF : pre-rendre la liste des comptes immediatement
       pour un affichage instantane sans lag au clic */
    afficherComptes();
  }
  /* la liste des comptes, lue dans l'Administration une fois les données chargées */
  function normaliserNomCompte(nom){
    return String(nom || '').replace(/\s+/g, ' ').replace(/\s*\.\s*/g, '.').replace(/\.(?=[A-Z])/, '. ').trim();
  }
  function afficherComptes(){
    var bloc = document.getElementById('pontComptes'); if(!bloc || compte) return;
    if(MOI.mode === 'microsoft'){ afficherMoi(bloc); return; }
    var l = comptes();
    if(pret && l.length) ecrireStock(localStorage, CLE_COMPTES, JSON.stringify(l.map(function(c){ return {nom: c.nom, role: c.role, dom: c.dom, lib: c.lib}; })));
    if(!l.length){
      bloc.innerHTML = '<div class="lab2">Chargement des comptes…</div>';
      if(go) go.disabled = true;
      return;
    }
    var bouton = function(c){ return '<button type="button" data-compte="' + c.nom.replace(/"/g, '&quot;') + '"><b>' + c.nom.replace(/</g, '&lt;') + '</b><span>' + c.lib.replace(/</g, '&lt;') + '</span></button>'; };
    var parRole = function(r){ return l.filter(function(c){ return c.role === r; }); };
    var lignes = function(t){ var h = ''; for(var i = 0; i < t.length; i += 3) h += '<div class="who">' + t.slice(i, i + 3).map(bouton).join('') + '</div>'; return h; };
    /* une ligne par rôle : utilisateurs, juriste, administrateur */
    bloc.innerHTML = '<div class="lab2"></div>' + lignes(parRole('ferme')) + lignes(parRole('jur')) + lignes(parRole('adm'));
    var etat = bloc.querySelector('.lab2');
    if(etat) etat.textContent = pret
      ? 'Choisissez votre compte, puis cliquez sur le bouton pour continuer'
      : 'Synchronisation des données en cours — choisissez votre compte, le bouton sera activé à la fin';
    var nomCourant = choix ? choix.nom : (lireStock(localStorage, CLE_DERNIER) || l[0].nom);
    choisirCompte(nomCourant);
  }
  function afficherMoi(bloc){
    var e = function(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
    var l = comptes();
    bloc.innerHTML = '<div class="lab2"></div><div class="who"><button type="button" class="on" data-compte-moi><b>' + e(MOI.nom) + '</b><span>'
      + e(l.length ? l[0].lib : 'En attente de rôle') + '</span></button></div><div class="lab2" style="opacity:.75">' + e(MOI.email) + '</div>';
    var etat = bloc.querySelector('.lab2');
    if(!l.length){
      etat.textContent = 'Votre compte Microsoft est reconnu, mais l’administrateur ne vous a pas encore affecté de rôle. Réessayez quand il l’aura fait.';
      choix = null;
      if(go){ go.disabled = true; go.textContent = 'En attente de rôle'; }
      return;
    }
    etat.textContent = pret ? 'Connecté avec votre compte Microsoft' : 'Connecté avec votre compte Microsoft — chargement des contrats…';
    choix = l[0];
    if(go){ go.disabled = !pret; go.title = pret ? 'Ouvrir la session de ' + choix.nom : 'Synchronisation des données en cours'; }
  }
  function choisirCompte(nom){
    if(MOI.mode === 'microsoft'){ var b = document.getElementById('pontComptes'); if(b) afficherMoi(b); return; }
    var nomNorm = normaliserNomCompte(nom);
    choix = comptes().filter(function(c){ return normaliserNomCompte(c.nom) === nomNorm; })[0] || null;
    if(!choix && comptes().length){ choix = comptes()[0]; }
    var bloc = document.getElementById('pontComptes');
    if(bloc) bloc.querySelectorAll('[data-compte]').forEach(function(b){ b.classList.toggle('on', !!choix && normaliserNomCompte(b.dataset.compte) === normaliserNomCompte(choix.nom)); });
    if(go){
      go.disabled = !choix || !pret;
      go.title = !pret ? 'Synchronisation des données en cours' : choix ? 'Ouvrir la session de ' + choix.nom : 'Choisissez un compte';
    }
    var err = document.getElementById('lgErr'); if(err) err.textContent = '';
  }

  function cacherConnexion(){
    login.style.transition = 'opacity .28s';
    login.style.opacity = '0';
    P.vraiSetTimeout(function(){ login.style.display = 'none'; if(window.__sonArrivee) window.__sonArrivee(); }, 290);
  }

  /* barre de progression pendant le chargement des données */
  var charge = null;
  function progression(fait, total){
    if(!charge){
      charge = document.createElement('div'); charge.id = 'pontCharge';
      charge.innerHTML = '<div class="pc-t">Chargement des contrats…</div><div class="pc-b"><i></i></div>';
      var w = login && login.querySelector('.lgw');
      (w || document.body).appendChild(charge);
    }
    /* CORRECTIF : pas de barre de chargement visible sur la page de connexion
       (le rejeu du journal se fait en arriere-plan, l'utilisateur ne voit rien) */
    if(!demande){ charge.style.display = 'none'; return; }
    var pct = total ? Math.round(100 * fait / total) : 100;
    charge.querySelector('i').style.width = pct + '%';
    charge.querySelector('.pc-t').style.display = 'none';
    charge.style.display = fait >= total ? 'none' : '';
  }

  /* 1. dès l'ouverture de la page : le journal est rejoué derrière l'écran de connexion */
  var pret = false, demande = false;
  async function charger(){
    var journal = await chargerJournal();
    var debutRejeu = P.vraiMaintenant();
    if(lireStock(sessionStorage, 'contratheque.diag')) P.compteMinuteries = {};
    application = true;
    P.rejeu = true;
    var total = journal.length, t0 = P.vraiMaintenant();
    progression(0, total);
    for(var i = 0; i < journal.length; i++){
      await rejouer(journal[i]);
      dernierN = Math.max(dernierN, journal[i].n || 0);
      if(P.vraiMaintenant() - t0 > 400){ progression(i + 1, total); await souffler(); t0 = P.vraiMaintenant(); }
    }
    progression(total, total);
    P.nouveauCycle();
    P.lancerDifferes();
    await calmer();
    P.recalerIntervalles(P.tempsVirtuel());
    P.avancer(P.tempsVirtuel(), true);   /* un dernier passage des rafraîchissements périodiques */
    await calmer();
    P.rejeu = false;
    P.liberer();
    P.reel();
    application = false;
    pret = true;
    P.stats = {gestes: total, ms: Math.round(P.vraiMaintenant() - debutRejeu)};
    if(window.console) console.info('[pont] ' + total + ' geste(s) rejoué(s) en ' + P.stats.ms + ' ms');
    if(ECHECS.length && window.console) console.warn('[pont] ' + ECHECS.length + ' geste(s) n’ont pas pu être rejoués', ECHECS);
    suivre();
    afficherComptes();
    var enSession = lireStock(sessionStorage, CLE_SESSION);
    var deja = comptes().filter(function(c){ return c.nom === enSession; })[0];
    if(MOI.mode === 'microsoft' && comptes().length) deja = comptes()[0];   /* déjà connecté chez Microsoft : session ouverte d’office */
    if(deja) ouvrir(deja);
  }

  /* 2. le compte choisi : sa page, son rôle, son domaine */
  async function ouvrir(c){
    if(compte) return;
    demande = true;
    compte = c;
    ecrireStock(sessionStorage, CLE_SESSION, c.nom);
    ecrireStock(localStorage, CLE_DERNIER, c.nom);
    if(go){ go.disabled = true; go.innerHTML = 'Ouverture de la session Microsoft…'; }
    /* Le journal continue d'être rejoué en arrière-plan ; on ne bloque plus
       la connexion sur cette longue initialisation. */
    application = true;
    try {
      P.vider();
      P.rejeu = true;
      P.virtuel();
      P.figer(P.vraiMaintenant()); P.regler(P.vraiMaintenant());
      P.nouveauCycle();
      appliquerContexte({r: c.role, u: c.role === 'ferme' ? c.nom : userActuel()});
      await calmer();
      P.lancerDifferes();
      await calmer();
      if(roleActuel() !== c.role) choisirRole(c.role);
      /* après une resynchronisation : retour à l’écran sauvegardé, sinon à l’accueil du rôle */
      var ecran = lireStock(sessionStorage, 'contratheque.ecran');
      if(ecran){
        ecrireStock(sessionStorage, 'contratheque.ecran', null);
        if(document.getElementById(ecran)) allerEcran(ecran);
      }else{
        var accueil = c.role === 'ferme' ? 's9' : c.role === 'jur' ? 's10' : 's8';
        if(document.getElementById(accueil)) allerEcran(accueil);
      }
    } finally {
      P.rejeu = false;
      P.liberer();
      P.reel();
      application = false;
    }
    figerIdentite();
    enregistrer = true;
    (P.apresRejeu || []).forEach(function(f){ try { f(); } catch(e){} });
    cacherConnexion();
    if(arrivees.length) appliquerArrivees();
  }

  function chargerJournal(){
    return fetch('/api/journal?depuis=0', {cache: 'no-store'})
      .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function(d){ return d.evenements || []; })
      .catch(function(){
        var err = document.getElementById('lgErr');
        if(err) err.textContent = 'Le serveur ne répond pas : nouvelle tentative…';
        return attendre(2000).then(chargerJournal);
      });
  }

  /* ---------------------------------------------------------------
     Identité fixée pour la session
     --------------------------------------------------------------- */
  function figerIdentite(){
    document.body.setAttribute('data-pont-role', compte.role);
    var roles = document.getElementById('roles');
    if(roles) roles.title = 'Connecté en tant que ' + compte.nom;
    var ub = document.getElementById('userBox');
    if(ub){ ub.title = 'Connecté en tant que ' + compte.nom; var us = ub.querySelector('select'); if(us) us.disabled = true; }
    /* se déconnecter : dans le pied de la barre latérale */
    var pied = document.querySelector('.side .sfoot');
    if(pied && !pied.querySelector('[data-pont-sortie]')){
      var b = document.createElement('button');
      b.setAttribute('data-pont', ''); b.setAttribute('data-pont-sortie', '');
      b.className = 'pont-sortie'; b.title = 'Se déconnecter (changer de compte)';
      b.innerHTML = '<svg class="i" viewBox="0 0 16 16"><path d="M6 2.6H3.2v10.8H6M10.4 5l3 3-3 3M13.4 8H6.2"/></svg>';
      if(MOI.mode === 'microsoft') b.title = 'Se déconnecter (compte Microsoft ' + MOI.email + ')';
      b.addEventListener('click', function(){
        ecrireStock(sessionStorage, CLE_SESSION, null);
        ecrireStock(sessionStorage, 'contratheque.ecran', null);
        if(MOI.mode === 'microsoft'){ location.href = '/.auth/logout?post_logout_redirect_uri=/'; return; }
        location.reload();
      });
      pied.appendChild(b);
    }
  }

  /* ---------------------------------------------------------------
     Gestes des autres postes
     --------------------------------------------------------------- */
  var arrivees = [];
  var application = false;
  /* attente longue : le serveur répond dès qu'un geste arrive (pas de minuterie, rien n'est bridé onglet caché) */
  var aResynchroniser = false;
  function suivre(){
    var tour = function(){
      fetch('/api/journal?depuis=' + dernierN + '&attente=25', {cache: 'no-store'})
        .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function(d){
          etatConnexion(true);
          var distants = [];
          (d.evenements || []).forEach(function(e){
            if(e.n <= dernierN) return;
            dernierN = e.n;
            var mien = MES_UIDS.get(e.uid);
            if(mien){ mien.n = e.n; return; }
            arrivees.push(e); distants.push(e);
          });
          /* un geste d'un autre poste, numéroté avant l'un des miens que j'ai fait sans le connaître :
             cette page n'a pas suivi l'ordre du journal → on recharge dès que possible */
          distants.forEach(function(r){
            MES_UIDS.forEach(function(m){ if(m.n && m.n > r.n && m.vu < r.n) aResynchroniser = true; });
          });
          appliquerArrivees();
          tour();
        })
        .catch(function(){ etatConnexion(false); P.vraiSetTimeout(tour, 2000); });
    };
    tour();
  }
  function resynchroniser(){
    if(sortants.length || envoiEnCours){ P.vraiSetTimeout(resynchroniser, 300); return; }
    ecrireStock(sessionStorage, 'contratheque.ecran', ecranActuel());
    location.reload();
  }
  /* l'utilisateur est en plein geste : on attend un instant */
  function occupe(){
    if(boutonEnfonce) return true;
    if(P.vraiMaintenant() - derniereFrappe < 1500) return true;
    if(document.querySelector('.cfm')) return true;
    if(document.querySelector('.chat .rec')) return true;
    var boites = ['msgBox', 'bellBox', 'gqRes'];
    for(var i = 0; i < boites.length; i++){ var b = document.getElementById(boites[i]); if(b && b.style.display !== 'none') return true; }
    var d = document.getElementById('dlgNom'); if(d && d.style.display !== 'none' && d.style.display !== '') return true;
    var bp = document.getElementById('botPan'); if(bp && bp.classList.contains('on')) return true;
    return false;
  }
  function badges(){
    var n = 0;
    ['bellNb', 'msgNb'].forEach(function(id){ var b = document.getElementById(id); if(b && b.style.display !== 'none') n += (+b.textContent || 0); });
    return n;
  }
  /* menus et panneaux ouverts ou fermés par un clic : ceux de l'autre poste ne s'ouvrent pas ici */
  var VOLETS = ['bellBox', 'msgBox', 'gqRes', 'dlgNom'];
  function memoriserVue(){
    var a = document.activeElement, v = {c: contexte(), main: (document.getElementById('main') || {}).scrollTop, y: window.scrollY, volets: {}};
    VOLETS.forEach(function(id){ var el = document.getElementById(id); if(el) v.volets[id] = el.style.display; });
    var bp = document.getElementById('botPan'); if(bp) v.bot = bp.classList.contains('on');
    if(a && a !== document.body && estTexte(a)){
      v.focus = chemin(a.isContentEditable ? racineEditable(a) : a);
      try { v.deb = a.selectionStart; v.fin = a.selectionEnd; } catch(e){}
    }
    return v;
  }
  function restaurerVue(v){
    Object.keys(v.volets || {}).forEach(function(id){ var el = document.getElementById(id); if(el && el.style.display !== v.volets[id]) el.style.display = v.volets[id]; });
    var bp = document.getElementById('botPan'); if(bp && v.bot != null) bp.classList.toggle('on', v.bot);
    var main = document.getElementById('main');
    if(main && v.main != null) main.scrollTop = v.main;
    if(v.y) window.scrollTo(0, v.y);
    if(v.focus){
      var el = trouver(v.focus);
      if(el && el !== document.activeElement){
        try { el.focus({preventScroll: true}); if(v.deb != null && el.setSelectionRange) el.setSelectionRange(v.deb, v.fin); } catch(e){}
      }
    }
  }
  async function appliquerArrivees(){
    if(application || !arrivees.length) return;
    if(occupe()){ P.vraiSetTimeout(appliquerArrivees, 700); return; }
    application = true;
    try {
      P.vider();
      var avant = badges();
      var vue = memoriserVue();
      var lot = arrivees.splice(0, arrivees.length);
      P.rejeu = true;
      P.virtuel();
      for(var i = 0; i < lot.length; i++) await rejouer(lot[i]);
      /* retour sur la page de la personne connectée, à l'endroit où elle était */
      P.figer(P.vraiMaintenant()); P.regler(P.vraiMaintenant());
      P.nouveauCycle();
      appliquerContexte(vue.c);
      await calmer();
      P.lancerDifferes();
      await calmer();
      P.rejeu = false;
      P.liberer();
      P.reel();
      restaurerVue(vue);
      (P.apresRejeu || []).forEach(function(f){ try { f(); } catch(e){} });
      if(badges() > avant){
        if(window.__ding) window.__ding();
        ['bell', 'msgIco'].forEach(function(id){ var el = document.getElementById(id); if(el){ el.classList.remove('ring'); void el.offsetWidth; el.classList.add('ring'); P.vraiSetTimeout(function(){ el.classList.remove('ring'); }, 1300); } });
      }
    } catch(err){
      if(window.console) console.error('[pont] application des gestes reçus', err);
      P.rejeu = false; P.liberer(); P.reel();
    } finally {
      application = false;
      if(arrivees.length) P.vraiSetTimeout(appliquerArrivees, 50);
      else if(aResynchroniser) resynchroniser();
    }
  }

  /* ---------------------------------------------------------------
     Résultats de l'IA : enregistrés comme un geste (rejoués à l'identique,
     sans redemander à Gemini), puis appliqués tout de suite dans cette page
     --------------------------------------------------------------- */
  P.IA = {};   // type → function(ev) : applique le résultat dans la page
  P.apresRejeu = [];   // appelées quand la page est à jour (connexion, gestes reçus)
  P.appliquerIA = function(ev){
    var f = P.IA[ev.type];
    if(!f) return true;
    try { f(ev); } catch(err){ if(window.console) console.error('[pont] résultat IA', err); }
    return true;
  };
  P.enregistrerIA = function(type, donnees, ctx){
    if(!enregistrer || P.rejeu) return;
    var ev = nouveau('ia', {type: type});
    if(ctx) ev.c = ctx;
    for(var k in donnees) if(donnees.hasOwnProperty(k)) ev[k] = donnees[k];
    P.vider();
    P.figer(ev.t); P.graine(ev.uid);
    P.appliquerIA(ev);
    P.vraiSetTimeout(function(){ if(!P.rejeu) P.liberer(); }, 0);
    return ev;
  };
  P.contexte = contexte;
  P.compte = function(){ return compte; };
  P.enSession = function(){ return enregistrer && !P.rejeu; };

  /* ---------------------------------------------------------------
     Tests : gestes simulés, enregistrés comme ceux d'une personne
     (console : __PONT.test.clic('#s9 [data-sign]'), …)
     --------------------------------------------------------------- */
  function gesteTest(el, ev){ ev.__pontTest = true; el.dispatchEvent(ev); }
  P.test = {
    clic: function(sel){ var el = typeof sel === 'string' ? trouver(sel) : sel; if(!el) throw new Error('introuvable : ' + sel); gesteTest(el, new MouseEvent('click', {bubbles: true, cancelable: true, view: window, button: 0, detail: 1})); return el; },
    saisir: function(sel, v){
      var el = typeof sel === 'string' ? trouver(sel) : sel; if(!el) throw new Error('introuvable : ' + sel);
      if(el.isContentEditable) el.innerHTML = v; else el.value = v;
      gesteTest(el, new Event('input', {bubbles: true}));
      if(el.tagName === 'SELECT' || el.tagName === 'INPUT') gesteTest(el, new Event('change', {bubbles: true}));
      return el;
    },
    touche: function(sel, key){ var el = typeof sel === 'string' ? trouver(sel) : sel; gesteTest(el, new KeyboardEvent('keydown', {key: key, bubbles: true, cancelable: true})); return el; },
    attendre: attendre,
    /* dépôt de fichiers simulé (tests) : enregistré et envoyé comme un vrai choix de fichier */
    fichiers: function(sel, liste){
      var el = typeof sel === 'string' ? trouver(sel) : sel; if(!el) throw new Error('introuvable : ' + sel);
      var fl = {length: liste.length, item: function(i){ return liste[i] || null; }};
      liste.forEach(function(f, i){ fl[i] = f; });
      Object.defineProperty(el, 'files', {configurable: true, get: function(){ return fl; }});
      try { gesteTest(el, new Event('change', {bubbles: true})); }
      finally { delete el.files; }
      return el;
    },
    envoyes: function(){ return sortants.length === 0 && !envoiEnCours; },
    chemin: chemin,
    echecs: function(){ return ECHECS.slice(); },
    dernierN: function(){ return dernierN; }
  };

  /* ---------------------------------------------------------------
     Démarrage
     --------------------------------------------------------------- */
  /* la maquette finit de s'initialiser (minuteries de départ), à l'heure d'origine */
  P.rejeu = true;
  P.avancer(P.tempsVirtuel() + 4000, true);
  P.rejeu = false;
  if(s2){ espaceInitial = photo(); htmlS2 = espaceInitial.html; s2Modifie = false; }

  if(P.horsLigne){
    /* page ouverte sans serveur : la maquette seule, sans partage */
    P.liberer(); P.reel();
    return;
  }

  /* le bouton de la maquette ouvre la session du compte choisi */
  if(go){
    go.addEventListener('click', function(e){
      e.stopImmediatePropagation();
      var bloc = document.getElementById('pontComptes');
      if(bloc && bloc.style.display === 'none'){
        bloc.style.display = '';
        if(!bloc.querySelector('[data-compte]')) afficherComptes();
        if(!choix && comptes().length){ choisirCompte(comptes()[0].nom); }
        return;
      }
      if(!choix && comptes().length){ choisirCompte(comptes()[0].nom); }
      if(go.disabled || !choix) return;
      ouvrir(choix);
    }, true);
    document.addEventListener('keydown', function(e){
      if(e.key === 'Enter' && login && login.style.display !== 'none' && !compte && choix && !go.disabled){ e.stopImmediatePropagation(); ouvrir(choix); }
    }, true);
  }
  /* qui est connecté (compte Microsoft sur Azure, sinon démonstration), puis chargement */
  fetch('/api/moi', {cache: 'no-store'})
    .then(function(r){ return r.ok ? r.json() : {mode: 'demonstration'}; })
    .catch(function(){ return {mode: 'demonstration'}; })
    .then(function(m){
      MOI = m && m.mode ? m : {mode: 'demonstration'};
      if(MOI.mode === 'microsoft') document.body.setAttribute('data-pont-microsoft', '');
      preparerConnexion();
      P.apresRejeu.push(afficherComptes);   /* un compte créé ou retiré pendant que l'écran de connexion est affiché */
      if(MOI.mode === 'microsoft' && !MOI.rolePont){ afficherComptes(); return; }   /* en attente de rôle : aucune donnée */
      charger();
    });
})();
