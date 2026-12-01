/* ============================================================
   Contrathèque — export de l'état de l'application vers la base SQL Server
   Une fois le journal rejoué, la page connaît l'état complet (types,
   contrats, articles, messages…). P.exporterEtat() le rassemble sans rien
   modifier ; P.envoyerEtatALaBase() l'envoie au serveur qui le range dans
   la base « Contratheque » (serveur/base_sql.py → importer).
   Lecture seule : aucun geste n'est enregistré, rien n'est rejoué.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT;
  if(!P) return;
  var ROLE_BASE = {util: 'util', jur: 'jur', adm: 'adm'};

  /* (les résultats de l'IA sont lus par le serveur directement dans le journal : ils y sont tous) */
  /* écran « Référentiels » : tiers, sites et entités, centres de coût, familles */
  var LISTES = {r1: 'tiers', r2: 'site', r3: 'centre_cout', r4: 'famille'};
  function referentiels(){
    var l = [];
    Object.keys(LISTES).forEach(function(id){
      var p = document.getElementById(id); if(!p) return;
      var th = [].map.call(p.querySelectorAll('thead th'), function(x){ return x.textContent.replace(/\s+/g, ' ').trim(); });
      [].forEach.call(p.querySelectorAll('tbody tr'), function(tr){
        var cel = [].map.call(tr.cells, function(td){ return td.textContent.replace(/\s+/g, ' ').trim(); });
        if(!cel[0] || cel.length < 2) return;
        var det = {}; cel.forEach(function(v, i){ if(i && th[i]) det[th[i]] = v; });
        l.push({categorie: LISTES[id], nom: cel[0], detail: det});
      });
    });
    return l;
  }

  /* articles du contrat, avec qui les a écrits (même correspondance que l'affichage chez Mr.SOUSSI) */
  function articlesAvecOrigine(ref, c){
    var liste = window.__articlesContrat ? window.__articlesContrat(ref, c.arts || []) : [];
    var g = (P.origineArticles && P.origineArticles(ref)) || {mod: {}, add: []}, gardes = [];
    (c.arts || []).forEach(function(a, n){ if(!(window.__corrSupprime && window.__corrSupprime(ref, n))) gardes.push(n); });
    return liste.map(function(a, k){
      var i = k < gardes.length ? (g.mod || {})[gardes[k]] : (g.add || [])[k - gardes.length];
      var origine = a.par === 'jur' ? 'juriste' : i ? (i.par === 'util' ? 'utilisateur' : 'ia') : (a.etat ? 'utilisateur' : 'modele');
      return {t: a.t, x: a.x, etat: a.etat || '', par: a.par || '', origine: origine, avant: (i && i.avant) || null, de: (i && i.de) || null};
    });
  }

  function exporterEtat(){
    var CT = window.__CT || [];
    var acces = window.__ACCES || {};
    var utilisateurs = Object.keys(acces).map(function(nom){
      var a = acces[nom];
      return {nom: nom, role: ROLE_BASE[a.role] || 'util', dom: a.dom || '', jur: !!a.jur, ass: !!a.ass};
    });
    var poles = {};
    var types = CT.map(function(c, i){
      if(c.pole && !poles[c.pole]) poles[c.pole] = window.__nomPole ? window.__nomPole(c.pole) : c.pole;
      return {numero: i, nom: c.nom, fam: c.fam, pole: c.pole || null, role: c.role, tiers: c.tiers, tiersLong: c.tiersLong, site: c.site,
              duree: c.duree, montant: c.montant, annexes: c.annexes, opts: c.opts || [],
              arts: (c.arts || []).map(function(a){ return {t: a.t, x: a.x, s: a.s || ''}; }),
              modele: c.__modele ? {fichier: c.__modele.fichier, nom: c.__modele.nom, methode: c.__modele.methode, qui: c.__modele.qui} : null};
    });
    var contrats = [];
    CT.forEach(function(c, i){
      (window.__contratsDuType ? window.__contratsDuType(i) : []).forEach(function(l){
        var ref = l[0], st = window.__statutDe ? window.__statutDe(ref) : null, sg = window.__signeDe ? window.__signeDe(ref) : null;
        var tr = window.__transfertDe ? window.__transfertDe(ref) : null;
        contrats.push({ref: ref, titre: l[1], type: i, tiers: l[2], site: l[3], fichier: l[4],
          etatCls: (st && st[0]) || l[5], etat: (st && st[1]) || l[6],
          proprietaire: window.__ownerDe ? window.__ownerDe(ref) : null,
          articles: articlesAvecOrigine(ref, c),
          supprimes: ((P.origineArticles && P.origineArticles(ref)) || {}).sup || [],
          signe: sg ? {nom: sg.nom, type: sg.type, taille: sg.taille, quand: sg.quand, par: sg.par} : null,
          transfert: tr ? {orig: tr.orig, de: tr.de, par: tr.par, h: tr.h} : null});
      });
    });
    var messages = [];
    (window.__filRefs ? window.__filRefs() : []).forEach(function(fil){
      (window.__filDe(fil) || []).forEach(function(m){ messages.push({fil: fil, q: m.q, t: m.t || '', h: m.h || '', vocal: !!m.audio || !!m.v}); });
    });
    var notifications = [];
    ['gerant', 'jur'].forEach(function(role){
      ((window.__notifsDe && window.__notifsDe(role)) || []).forEach(function(n){
        notifications.push({role: role, k: n.k, t: n.t, d: n.d || '', ref: n.ref || null, h: n.h || '', lu: !!n.lu});
      });
    });
    var echeances = ((window.__evEch && window.__evEch()) || []).map(function(e){ return {ref: e.ref, date: e.date, nature: e.nature, titre: e.titre}; });
    return {exporteLe: new Date(P.vraiMaintenant()).toISOString(), utilisateurs: utilisateurs,
            poles: Object.keys(poles).map(function(k){ return {code: k, nom: poles[k]}; }),
            types: types, contrats: contrats, messages: messages, notifications: notifications, echeances: echeances,
            referentiels: referentiels(), brouillons: brouillons(), rappel: rappel()};
  }
  /* brouillons gardés avant l'envoi, et délai de rappel de la personne connectée */
  function brouillons(){
    var B = window.__brouillons || {};
    return Object.keys(B).map(function(ref){ return {ref: ref, qui: window.__ownerDe ? window.__ownerDe(ref) : null, donnees: B[ref]}; });
  }
  function rappel(){
    var inp = document.querySelector('#rapu .rapu[data-k="ech"] input'); if(!inp) return null;
    var jur = !document.body.classList.contains('r-ferme');
    return {qui: jur ? 'Mr.SOUSSI' : (window.__userCourant ? window.__userCourant() : null), jours: inp.value};
  }
  P.exporterEtat = exporterEtat;
  P.envoyerEtatALaBase = function(){
    return fetch('/api/base/importer', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(exporterEtat())})
      .then(function(r){ return r.json(); });
  };

  /* la base reste à jour toute seule : quand le journal a avancé (geste de quelqu'un, résultat de l'IA),
     un onglet ouvert et affiché à l'écran y range l'état, au plus toutes les 20 secondes */
  var dernierRange = -1, enCours = false;
  function suivre(){
    P.vraiSetTimeout(suivre, 20000);
    if(enCours || !P.enSession || !P.enSession() || document.visibilityState !== 'visible') return;
    var n = P.test && P.test.dernierN ? P.test.dernierN() : 0;
    if(n === dernierRange) return;
    enCours = true;
    P.envoyerEtatALaBase()
      .then(function(r){ if(r && r.ok) dernierRange = n; })
      .catch(function(){})
      .then(function(){ enCours = false; });
  }
  P.vraiSetTimeout(suivre, 20000);

  /* ----------------------------------------------------------------
     Mise à jour automatique : quand une nouvelle version de l'application
     est installée sur le serveur (numéros ?v= des scripts changés), l'onglet
     se recharge de lui-même dès que personne n'y saisit rien — sinon il
     garderait l'ancienne version jusqu'à un Ctrl+F5.
     ---------------------------------------------------------------- */
  function versions(html){ return (String(html).match(/pont\/[a-z]+\.(?:js|css)\?v=\d+/g) || []).sort().join(' '); }
  var chargee = versions([].map.call(document.querySelectorAll('script[src*="pont/"], link[href*="pont/"]'), function(e){
    return e.getAttribute('src') || e.getAttribute('href') || '';
  }).join(' '));
  function inactif(){
    var a = document.activeElement;
    if(a && a !== document.body && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return false;
    if(document.querySelector('.pont-reflexion, .cfm, [data-txt][contenteditable="true"]')) return false;   /* article en cours de modification */
    if([].some.call(document.querySelectorAll('.pc-edit, .pf-edit'), function(x){ return x.style.display !== 'none'; })) return false;
    if(P.rejeu || (P.test && P.test.envoyes && !P.test.envoyes())) return false;
    return true;
  }
  var miseAJour = false;
  function verifierVersion(){
    P.vraiSetTimeout(verifierVersion, miseAJour ? 5000 : 30000);
    fetch('/', {cache: 'no-store'}).then(function(r){ return r.ok ? r.text() : ''; }).then(function(html){
      var v = versions(html);
      if(!v || v === chargee) return;
      miseAJour = true;
      if(!inactif()) return;   /* quelqu'un saisit : on réessaie dans quelques secondes */
      try { var e = document.querySelector('.scr.on'); if(e) sessionStorage.setItem('contratheque.ecran', e.id); } catch(err){}
      location.reload();
    }).catch(function(){});
  }
  P.vraiSetTimeout(verifierVersion, 30000);
  P.versionChargee = function(){ return chargee; };
})();
