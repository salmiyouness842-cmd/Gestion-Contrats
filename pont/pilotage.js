/* ============================================================
   Contrathèque — tableau de bord dynamique (Pilotage)

   Tous les chiffres sont calculés à partir des contrats réels de
   l'application : référentiel des contrats, demandes reçues par
   Mr.SOUSSI (auteur, montant, date de réception, texte du contrat),
   « Mes contrats » de l'utilisateur et échéancier.

   - Mr.SOUSSI et l'administrateur : tous les contrats, dans l'onglet
     « Analyses » de la page « Pilotage ».
   - Un utilisateur n'a pas de tableau de bord.

   Le tableau est marqué data-pont : ni ses filtres ni ses clics ne
   sont enregistrés dans le journal ; il est recalculé à chaque
   changement des données.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT;
  if(!P) return;
  var $ = function(id){ return document.getElementById(id); };
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var fmt = function(n){ return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  var dmy = function(t){ var m = /(\d\d)\/(\d\d)\/(\d{4})/.exec(t || ''); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  var RE_BLANC = /\[[^\[\]\n]{1,60}\]/;

  /* les états, regroupés dans l'ordre du circuit d'un contrat */
  var ETAPES = [
    {cle: 'brouillon', lab: 'Brouillon', test: /^Brouillon/, coul: 'var(--muted, #8a8a8a)'},
    {cle: 'attente', lab: 'En attente de validation', test: /^En cours/, coul: 'var(--warn, #c9a227)'},
    {cle: 'corriger', lab: 'À corriger', test: /^À corriger/, coul: 'var(--warn, #c9a227)'},
    {cle: 'valide', lab: 'Validé', test: /^Validé/, coul: 'var(--ok, #3c8d5a)'},
    {cle: 'enregistre', lab: 'Enregistré', test: /^Enregistré/, coul: 'var(--ok, #3c8d5a)'},
    {cle: 'signe', lab: 'Signé et cacheté', test: /^(Signé|Reconduit)/, coul: 'var(--ok, #3c8d5a)'},
    {cle: 'refuse', lab: 'Refusé', test: /^Refusé/, coul: '#A62F22'},
    {cle: 'clos', lab: 'Clos (terminé, résilié, remplacé)', test: /^(Terminé|Arrêté|Résilié|Renégocié|Remplacé|Supprimé)/, coul: 'var(--border-strong, #9a9a9a)'}
  ];
  function etape(st){ for(var i = 0; i < ETAPES.length; i++) if(ETAPES[i].test.test(st || '')) return ETAPES[i]; return {cle: 'autre', lab: 'Autres', coul: 'var(--border-strong, #9a9a9a)'}; }

  /* ----------------------------------------------------------------
     Qui regarde : Mr.SOUSSI et l'administrateur voient tout,
     un utilisateur seulement ses demandes
     ---------------------------------------------------------------- */
  function compte(){ var c = P.compte && P.compte(); return c ? c.nom : ''; }
  function global(){ var a = (window.__ACCES || {})[compte()]; return !!a && (a.role === 'jur' || a.role === 'adm'); }

  /* ----------------------------------------------------------------
     Les contrats réels
     ---------------------------------------------------------------- */
  function contrats(){
    var CT = window.__CT || [], m = {};
    CT.forEach(function(c, i){
      (window.__contratsDuType ? window.__contratsDuType(i) : []).forEach(function(k){
        m[k[0]] = {ref: k[0], titre: k[1] || '', tiers: k[2] || '', type: c.nom, pole: c.pole || 'non', statut: k[6] || ''};
      });
    });
    /* demandes reçues par Mr.SOUSSI : auteur, montant, date, texte complet */
    document.querySelectorAll('#s10 .card[data-ref]').forEach(function(card){
      var r = card.dataset.ref, c = CT[+card.dataset.ct] || {};
      var o = m[r] || (m[r] = {ref: r, titre: card.dataset.titre || '', type: c.nom || '—', pole: c.pole || 'non', statut: ''});
      if(card.dataset.titre) o.titre = card.dataset.titre;
      o.auteur = card.dataset.commq || o.auteur;
      var t = card.textContent;
      var mt = /MONTANT\s*(\d[\d\s  .]*)\s*MAD/i.exec(t); if(mt) o.montant = +mt[1].replace(/[^\d]/g, '');
      var dt = /reçu le (\d\d\/\d\d\/\d{4})/.exec(t); if(dt) o.date = dmy(dt[1]);
      var i = t.indexOf('CONTRAT COMPLET'), corps = i >= 0 ? t.slice(i) : '';
      o.incomplet = RE_BLANC.test(corps);
    });
    (window.__DEMO || []).forEach(function(d){
      var o = m[d.ref]; if(!o) return;
      o.auteur = o.auteur || d.u;
      if(!o.date) o.date = dmy(d.depot);
    });
    /* « Mes contrats » de l'utilisateur connecté (brouillons compris) */
    var miens = {};
    if(!global()){
      document.querySelectorAll('#s9 .mrow[data-mref]:not([data-uhide="1"])').forEach(function(row){
        var r = row.dataset.mref; miens[r] = 1;
        var o = m[r] || (m[r] = {ref: r, titre: '', type: '—', pole: 'non', statut: ''});
        var et = row.querySelector('[data-metat]'); if(et && !o.statut) o.statut = et.textContent.trim();
        var b = row.querySelector('.grow b'); if(b && !o.titre) o.titre = b.textContent.trim();
        o.auteur = o.auteur || compte();
      });
    }
    Object.keys(m).forEach(function(r){ var st = window.__statutDe ? window.__statutDe(r) : null; if(st && st[1]) m[r].statut = st[1]; });
    /* contrats signés et cachetés déposés sans être au référentiel (nouvelle référence) */
    (P.signesRefs ? P.signesRefs() : []).forEach(function(r){
      var s = window.__signeDe(r); if(!s) return;
      var o = m[r] || (m[r] = {ref: r, titre: s.titre || r, tiers: s.tiers || '', type: 'Hors référentiel', pole: 'non', date: null});
      o.statut = 'Signé et cacheté'; o.auteur = o.auteur || s.proprio || s.par;
      if(!global() && (s.proprio === compte() || s.par === compte())) miens[r] = 1;
    });
    var liste = Object.keys(m).map(function(r){ return m[r]; });
    return global() ? liste : liste.filter(function(o){ return miens[o.ref]; });
  }
  function echeances(refs){
    var ev = window.__evEch ? window.__evEch() : [];
    return ev.filter(function(e){ return e.tr && e.tr.dataset.fhide !== '1' && !e.decide && (!refs || refs[e.ref]); });
  }

  /* ----------------------------------------------------------------
     Filtres (période, type, pôle, état) : propres à chaque navigateur
     ---------------------------------------------------------------- */
  var F = {du: '', au: '', type: '', pole: '', etape: ''};
  function filtrer(L){
    var du = F.du ? new Date(F.du) : null, au = F.au ? new Date(F.au) : null;
    if(au) au.setHours(23, 59, 59);
    return L.filter(function(o){
      if(F.type && o.type !== F.type) return false;
      if(F.pole && o.pole !== F.pole) return false;
      if(F.etape && etape(o.statut).cle !== F.etape) return false;
      if((du || au) && !o.date) return false;
      if(du && o.date < du) return false;
      if(au && o.date > au) return false;
      return true;
    });
  }

  /* ----------------------------------------------------------------
     Affichage
     ---------------------------------------------------------------- */
  function tuile(titre, valeur, detail, coul){
    return '<div class="card" style="padding:12px 14px;min-width:0"><div class="tk" style="font-size:11px;letter-spacing:.04em;color:var(--muted,#777)">' + esc(titre) + '</div>'
      + '<div class="tv" style="font-size:22px;line-height:28px;font-weight:700' + (coul ? ';color:' + coul : '') + '">' + valeur + '</div>'
      + (detail ? '<div class="td" style="font-size:12px;color:var(--muted,#777)">' + detail + '</div>' : '') + '</div>';
  }
  function barres(lignes, total){
    if(!lignes.length) return '<div class="mut" style="font-size:12.5px;padding:6px 0">Aucun contrat pour ces filtres.</div>';
    var max = Math.max.apply(null, lignes.map(function(l){ return l.n; })) || 1;
    return lignes.map(function(l){
      return '<div style="display:grid;grid-template-columns:minmax(120px,38%) 1fr 64px;gap:10px;align-items:center;margin:5px 0;font-size:12.5px">'
        + '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(l.lab) + '">' + esc(l.lab) + '</span>'
        + '<span style="background:var(--sunken,#f1ece4);border-radius:4px;height:10px;overflow:hidden"><i style="display:block;height:100%;width:' + Math.round(100 * l.n / max) + '%;background:' + (l.coul || 'var(--accent,#57253A)') + '"></i></span>'
        + '<span class="num" style="text-align:right">' + l.n + (total ? ' · ' + Math.round(100 * l.n / total) + ' %' : '') + '</span></div>';
    }).join('');
  }
  function bloc(titre, corps){
    return '<div class="card" style="overflow:hidden;min-width:0"><div class="chd"><h3 class="cti" style="font-size:14px">' + esc(titre) + '</h3></div><div class="cbd" style="padding:12px 16px">' + corps + '</div></div>';
  }
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  function options(liste, choisi, tous){
    return '<option value="">' + esc(tous) + '</option>' + liste.map(function(o){ return '<option value="' + esc(o[0]) + '"' + (o[0] === choisi ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }

  /* Pilotage : les blocs de démonstration (primes par domaine, par couverture,
     évolution, activité récente, graphiques de l'onglet « Analyses ») sont
     masqués ; le tableau de bord calculé prend place dans « Analyses ». Masqués et non supprimés : la page
     garde sa structure pour le rejeu du journal. */
  var FIGES = ['Primes par domaine', 'Primes par type de couverture', 'Évolution des primes sur 3 ans', 'Activité récente'];
  function nettoyerPilotage(){
    var p1 = $('p1'); if(!p1) return;
    p1.querySelectorAll('.cti').forEach(function(h){
      if(FIGES.indexOf(h.textContent.trim()) < 0) return;
      var card = h.closest('.card'); if(!card || card.hasAttribute('data-pont-cache')) return;
      card.setAttribute('data-pont-cache', '');
      var parent = card.parentElement;
      if(parent && parent !== p1 && [].every.call(parent.children, function(c){ return c.hasAttribute('data-pont-cache'); })) parent.setAttribute('data-pont-cache', '');
    });
    /* « Dossier de renouvellement » : retiré (données de primes de démonstration) ; un ancien passage rejoué ramène au tableau de bord */
    var t4 = document.querySelector('#s5 .tb[data-pane="p4"]'), p4 = $('p4');
    if(t4 && !t4.hasAttribute('data-pont-cache')) t4.setAttribute('data-pont-cache', '');
    if(p4 && !p4.hasAttribute('data-pont-cache')) p4.setAttribute('data-pont-cache', '');
    if(p4 && p4.classList.contains('on')){ var t1 = document.querySelector('#s5 .tb[data-pane="p1"]'); if(t1) t1.click(); }
    /* « Analyses » : ses graphiques de démonstration sont masqués, le tableau de bord calculé y prend place */
    var p2 = $('p2');
    if(p2) [].forEach.call(p2.children, function(c){ if(c.id !== 'pontPilotage' && !c.hasAttribute('data-pont-cache')) c.setAttribute('data-pont-cache', ''); });
  }

  /* Actions urgentes (Tableau de bord) : les deux prochaines échéances non encore décidées,
     recalculées à chaque changement (la maquette ne les remplissait qu'au chargement) */
  function majUrgentes(){
    var urg = [].filter.call(document.querySelectorAll('#s5 .card'), function(c){ return /Actions urgentes/.test(c.textContent); })[0];
    if(!urg) return;
    var al = urg.querySelectorAll(':scope > .alert');
    var jours = function(tr){ return +((tr.children[1].textContent.match(/\d+/) || [0])[0]); };
    var lig = [].filter.call(document.querySelectorAll('#s4 [data-viewpane="lst"] tbody:not(#encBody) tr'), function(tr){
      return tr.children.length > 8 && !/décidé le/.test(tr.lastElementChild ? tr.lastElementChild.textContent : '');
    }).sort(function(a, b){ return jours(a) - jours(b); });
    var demo = window.__DEMO || [];
    [0, 1].forEach(function(k){
      var a = al[k]; if(!a) return;
      var tr = lig[k];
      if(!tr){ if(!a.hasAttribute('data-pont-cache')) a.setAttribute('data-pont-cache', ''); return; }
      if(a.hasAttribute('data-pont-cache')) a.removeAttribute('data-pont-cache');
      var tx = function(n){ return tr.children[n].textContent.replace(/\s+/g, ' ').trim(); };
      var n = tr.children.length, montant = tx(n === 11 ? 8 : 7), j = (tx(1).match(/\d+/) || [''])[0];
      var d = demo.filter(function(x){ return x.ref === tx(3); })[0];
      var bloc = a.firstElementChild; if(!bloc || bloc.children.length < 2) return;
      var h0 = '<span class="mono">' + esc(tx(3)) + '</span> · ' + esc(tx(4));
      var h1 = 'Fin du contrat le <span class="num">' + esc(tx(0)) + '</span> · reconduction tacite à <span class="num">' + esc(montant) + ' MAD</span> · ' + esc(tx(5)) + (d ? ' · ' + esc(d.u) : '');
      if(bloc.children[0].innerHTML !== h0) bloc.children[0].innerHTML = h0;
      if(bloc.children[1].innerHTML !== h1) bloc.children[1].innerHTML = h1;
      var cd = a.querySelector('.cd'), hc = 'J-' + j + '<small>ÉCHÉANCE</small>'; if(cd && cd.innerHTML !== hc) cd.innerHTML = hc;
    });
    var vide = urg.querySelector('[data-pont-urgvide]');
    if(!lig.length && !vide){ vide = document.createElement('div'); vide.setAttribute('data-pont', ''); vide.setAttribute('data-pont-urgvide', ''); vide.className = 'mut'; vide.style.cssText = 'font-size:13px;padding:10px 16px'; vide.textContent = 'Aucune échéance à décider pour le moment.'; urg.appendChild(vide); }
    if(lig.length && vide) vide.remove();
  }

  function rendre(){
    if(global()) majUrgentes();
    if(global()) nettoyerPilotage();
    /* le tableau de bord n'existe que pour Mr.SOUSSI et l'administrateur (onglet « Analyses ») */
    var hote = global() ? $('p2') : null;
    var vieux = $('pontPilotage'); if(vieux && vieux.parentNode !== hote) vieux.remove();
    if(!hote || !compte()) return;
    var box = $('pontPilotage');
    if(!box){
      box = document.createElement('div'); box.id = 'pontPilotage'; box.setAttribute('data-pont', '');
      box.style.cssText = 'margin-top:18px';
      hote.appendChild(box);
    } else if(box.parentNode !== hote) hote.appendChild(box);

    var tous = contrats(), L = filtrer(tous);
    var refs = {}; L.forEach(function(o){ refs[o.ref] = 1; });
    var ech = echeances(global() && !F.type && !F.pole && !F.etape && !F.du && !F.au ? null : refs);
    var e30 = ech.filter(function(e){ return e.jr <= 30; });

    var n = L.length, par = {};
    L.forEach(function(o){ var e = etape(o.statut); par[e.cle] = (par[e.cle] || 0) + 1; });
    var nb = function(k){ return par[k] || 0; };
    var actifs = nb('enregistre') + nb('signe') + nb('valide');
    var attente = nb('brouillon') + nb('attente') + nb('corriger');
    var incomplets = L.filter(function(o){ return o.incomplet; });
    var avecMontant = L.filter(function(o){ return o.montant > 0; });
    var somme = avecMontant.reduce(function(a, o){ return a + o.montant; }, 0);

    /* filtres */
    var types = {}, poles = {};
    tous.forEach(function(o){ types[o.type] = 1; poles[o.pole] = 1; });
    var nomPole = function(p){ return window.__nomPole ? window.__nomPole(p) : p; };
    var filtres = '<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;font-size:12.5px">'
      + '<label class="row" style="gap:4px;align-items:center">Du <input type="date" data-pf="du" value="' + esc(F.du) + '" class="inp" style="padding:4px 6px"></label>'
      + '<label class="row" style="gap:4px;align-items:center">au <input type="date" data-pf="au" value="' + esc(F.au) + '" class="inp" style="padding:4px 6px"></label>'
      + '<select data-pf="type" class="fsel">' + options(Object.keys(types).sort().map(function(t){ return [t, t]; }), F.type, 'Tous les types') + '</select>'
      + '<select data-pf="pole" class="fsel">' + options(Object.keys(poles).map(function(p){ return [p, nomPole(p)]; }), F.pole, 'Tous les pôles') + '</select>'
      + '<select data-pf="etape" class="fsel">' + options(ETAPES.map(function(e){ return [e.cle, e.lab]; }), F.etape, 'Tous les états') + '</select>'
      + ((F.du || F.au || F.type || F.pole || F.etape) ? '<button class="btn sm g" data-pf-raz>Effacer les filtres</button>' : '')
      + '</div>';

    /* tuiles */
    var tuiles = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin:12px 0">'
      + tuile('CONTRATS', n, global() ? 'dans toute l’organisation' : 'vos demandes')
      + tuile('EN ATTENTE', attente, 'brouillon, en validation ou à corriger', 'var(--warn-text,#8a6a00)')
      /* tout contrat validé par Mr.SOUSSI reste compté, même enregistré ou signé ensuite */
      + tuile('VALIDÉS', actifs, 'validés par Mr.SOUSSI (signés compris)', 'var(--ok-text,#2f6b45)')
      + tuile('ACTIFS', actifs, 'validés, enregistrés ou signés', 'var(--ok-text,#2f6b45)')
      + tuile('SIGNÉS ET CACHETÉS', nb('signe'), '')
      + tuile('INCOMPLETS', incomplets.length, 'mentions [ … ] non remplies', incomplets.length ? '#A62F22' : '')
      + tuile('MONTANT TOTAL', fmt(somme) + ' <span style="font-size:13px">MAD</span>', avecMontant.length + ' contrat' + (avecMontant.length > 1 ? 's' : '') + ' avec montant')
      + tuile('MONTANT MOYEN', avecMontant.length ? fmt(somme / avecMontant.length) + ' <span style="font-size:13px">MAD</span>' : '—', '')
      + tuile('ÉCHÉANCES ≤ 30 J', e30.length, ech.length + ' échéance' + (ech.length > 1 ? 's' : '') + ' suivie' + (ech.length > 1 ? 's' : ''), e30.length ? '#A62F22' : '')
      + '</div>';

    /* circuit des états */
    var circuit = ETAPES.map(function(e){ return {lab: e.lab, n: nb(e.cle), coul: e.coul}; }).filter(function(l){ return l.n; });
    if(nb('autre')) circuit.push({lab: 'Autres', n: nb('autre')});

    /* répartition par type */
    var parType = {}; L.forEach(function(o){ parType[o.type] = (parType[o.type] || 0) + 1; });
    var typesL = Object.keys(parType).map(function(t){ return {lab: t, n: parType[t]}; }).sort(function(a, b){ return b.n - a.n; });

    /* évolution : contrats reçus par mois (12 derniers mois) */
    var auj = new Date(), mois = [];
    for(var k = 11; k >= 0; k--){ var d = new Date(auj.getFullYear(), auj.getMonth() - k, 1); mois.push({y: d.getFullYear(), m: d.getMonth(), n: 0}); }
    L.forEach(function(o){ if(!o.date) return; mois.forEach(function(x){ if(o.date.getFullYear() === x.y && o.date.getMonth() === x.m) x.n++; }); });
    var maxM = Math.max.apply(null, mois.map(function(x){ return x.n; })) || 1;
    var evolution = '<div style="display:grid;grid-template-columns:repeat(12,1fr);gap:6px;align-items:end;height:120px">'
      + mois.map(function(x){ return '<div style="display:flex;flex-direction:column;align-items:center;gap:3px;height:100%;justify-content:flex-end">'
          + '<span class="num" style="font-size:11px">' + (x.n || '') + '</span>'
          + '<i style="display:block;width:70%;max-width:26px;height:' + Math.max(x.n ? 6 : 2, Math.round(80 * x.n / maxM)) + 'px;background:' + (x.n ? 'var(--accent,#57253A)' : 'var(--border,#ddd)') + ';border-radius:3px 3px 0 0"></i>'
          + '<span style="font-size:10.5px;color:var(--muted,#777)">' + MOIS[x.m] + '</span></div>'; }).join('')
      + '</div><div class="mut" style="font-size:11.5px;margin-top:6px">Date de réception de la demande ; les contrats sans date (anciens contrats du référentiel) n’y figurent pas.</div>';

    /* à surveiller */
    var alertes = incomplets.map(function(o){ return {t: o.ref, d: 'Contrat incomplet : mentions [ … ] non remplies', c: '#A62F22'}; })
      .concat(e30.map(function(e){ return {t: e.ref, d: 'Échéance dans ' + e.jr + ' jour' + (e.jr > 1 ? 's' : '') + (e.titre ? ' — ' + e.titre : ''), c: 'var(--warn-text,#8a6a00)'}; }));
    var surveiller = alertes.length
      ? alertes.slice(0, 12).map(function(a){ return '<div style="display:flex;gap:10px;font-size:12.5px;padding:5px 0;border-bottom:1px solid var(--border,#eee)"><b class="mono" style="min-width:110px">' + esc(a.t) + '</b><span style="color:' + a.c + '">' + esc(a.d) + '</span></div>'; }).join('')
        + (alertes.length > 12 ? '<div class="mut" style="font-size:12px;margin-top:6px">… et ' + (alertes.length - 12) + ' autre(s).</div>' : '')
      : '<div class="mut" style="font-size:12.5px">Rien à signaler pour ces filtres.</div>';

    var html = '<div class="card" style="padding:14px 16px;margin-bottom:12px">'
      + '<div class="row" style="justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:10px">'
      + '<h2 class="cti" style="font-size:17px;margin:0">' + (global() ? 'Analyses — tous les contrats' : 'Mon tableau de bord — mes contrats') + '</h2>'
      + '<span class="mut" style="font-size:12px">calculé en direct à partir des contrats de l’application</span></div>'
      + filtres + tuiles + '</div>'
      + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px">'
      + bloc('Circuit des contrats (par état)', barres(circuit, n))
      + bloc('Répartition par type de contrat', barres(typesL, n))
      + bloc('Demandes reçues par mois', evolution)
      + bloc('À surveiller', surveiller)
      + '</div>';
    if(box.dataset.html !== html){ box.dataset.html = html; box.innerHTML = html; }
  }

  /* ----------------------------------------------------------------
     Recalcul : à chaque changement des données, sans boucle sur le
     tableau lui-même
     ---------------------------------------------------------------- */
  var minuterie = null;
  function planifier(){
    if(P.rejeu) return;
    if(minuterie) P.vraiClearTimeout(minuterie);
    minuterie = P.vraiSetTimeout(function(){ minuterie = null; try { rendre(); } catch(e){ if(window.console) console.warn('[pilotage]', e); } }, 400);
  }
  var obs = new MutationObserver(function(recs){
    for(var i = 0; i < recs.length; i++){
      var t = recs[i].target;
      if(!(t.closest && t.closest('#pontPilotage')) && !(t.id === 'pontPilotage')) { planifier(); return; }
    }
  });
  ['s10', 's9', 's1', 's4'].forEach(function(id){ var z = $(id); if(z) obs.observe(z, {childList: true, subtree: true, characterData: true}); });
  if(P.surContexte) P.surContexte.push(planifier);
  /* chaque changement d'état d'un contrat (validation, signature, refus, renvoi, enregistrement,
     nouvel envoi), qu'il vienne de ce poste ou d'un autre, recalcule le tableau */
  ['__setStatut', '__ajoutContrat', '__ajoutTraite', '__majTraite', '__ligneEnreg', '__notifier', '__envoyerAValider'].forEach(function(f){
    var o = window[f]; if(typeof o !== 'function') return;
    window[f] = function(){ var r = o.apply(this, arguments); planifier(); return r; };
  });
  /* Délai moyen de validation : contrats de démonstration déjà traités + chaque contrat reçu dans
     « À traiter » auquel Mr.SOUSSI a répondu (validé, refusé, à corriger), de sa réception à la réponse.
     L'heure de la réponse est celle de l'horloge du journal : identique sur tous les postes et au rejeu. */
  var REPONSE = {};   // réf → heure de la première réponse de Mr.SOUSSI
  var _stD = window.__setStatut;
  if(typeof _stD === 'function') window.__setStatut = function(ref, cls, lab){
    var avant = window.__statutDe ? window.__statutDe(ref) : null;
    var r = _stD.apply(this, arguments);
    if(!REPONSE[ref] && /^(Validé|Refusé|À corriger)/.test(lab || '') && !(avant && /^(Validé|Refusé|À corriger|Enregistré|Signé)/.test(avant[1] || ''))) REPONSE[ref] = Date.now();
    return r;
  };
  function delais(){
    var demo = (window.__DEMO || []).filter(function(d){ return d.depot && d.le; });
    var vus = {}, l = demo.map(function(d){ vus[d.ref] = 1; var a = dmy(d.depot), b = dmy(d.le); return a && b ? Math.max(0, (b - a) / 864e5) : null; }).filter(function(x){ return x !== null; });
    Object.keys(REPONSE).forEach(function(ref){
      if(vus[ref]) return;
      var card = document.querySelector('#s10 .card[data-ref="' + ref + '"]'); if(!card) return;
      var m = /reçu le (\d\d\/\d\d\/\d{4})/.exec(card.textContent), recu = m && dmy(m[1]); if(!recu) return;
      l.push(Math.max(0, (REPONSE[ref] - recu.getTime()) / 864e5));
    });
    return l;
  }
  window.__delaiMoyen = function(){
    var l = delais(); if(!l.length) return '—';
    var m = l.reduce(function(a, b){ return a + b; }, 0) / l.length;
    return (Math.round(m * 10) / 10).toLocaleString('fr-FR') + ' jour' + (m >= 2 ? 's' : '');
  };
  window.__delaiNb = function(){ return delais().length; };
  /* « Vider les contrats » : les réponses mémorisées des anciens contrats sont oubliées */
  if(P.surPurge) P.surPurge.push(function(){ Object.keys(REPONSE).forEach(function(k){ delete REPONSE[k]; }); planifier(); });

  /* menu « Échéancier et alertes » : le nombre d'échéances encore à décider (la maquette affichait un « 7 » fixe) */
  function majBadgeEcheances(){
    var b = document.querySelector('.nv[data-go="s4"] .num-b'); if(!b) return;
    var n = (window.__evEch ? window.__evEch() : []).filter(function(e){ return e.tr && !e.decide && !/décidé le/.test(e.tr.lastElementChild ? e.tr.lastElementChild.textContent : ''); }).length;
    if(b.textContent !== String(n)) b.textContent = String(n);
    var d = n ? '' : 'none'; if(b.style.display !== d) b.style.display = d;
  }
  P.vraiSetInterval(majBadgeEcheances, 2000);
  if(P.surPurge) P.surPurge.push(majBadgeEcheances);

  /* et, tant que le tableau est affiché, un contrôle toutes les 3 secondes (sans réécrire la page si rien n'a changé) */
  P.vraiSetInterval(function(){
    var s5 = $('s5'), s9 = $('s9');
    if((s5 && s5.offsetParent) || (s9 && s9.offsetParent)) planifier();
  }, 3000);
  document.addEventListener('click', function(e){ if(e.target.closest && e.target.closest('.nv[data-go="s5"], .nv[data-go="s9"]')) planifier(); });

  /* Échéancier : un contrat validé s'ouvre là où sont rangés les contrats validés :
     « Contrats traités » chez Mr.SOUSSI, « Contrats validés » ou « Mes demandes » chez l'utilisateur */
  document.addEventListener('click', function(ev){
    var el = ev.target.closest && ev.target.closest('#s4 .ev, #s4 .ecs, #s4 [data-ecgo], #echProch .ech');
    if(!el) return;
    var ref = el.dataset.ecgo || ((el.textContent || '').match(/[A-Z]{3}-\d{4}-\d{3}/) || [])[0]; if(!ref) return;
    var st = window.__statutDe ? window.__statutDe(ref) : null;
    /* un contrat rangé dans « Contrats validés » (validé puis enregistré, ou signé) s'y ouvre toujours :
       étiquette « Validé » du calendrier comme date d'échéance du calendrier ou des prochaines échéances */
    var ligneCe = document.querySelector('#s13 tr[data-ce="' + ref + '"]');
    var enregistre = !!ligneCe && (global() || ligneCe.dataset.uhide !== '1')
      && (!st || /^(Validé|Enregistré|Signé)/.test(st[1] || ''));   /* même réf. qu'un ancien contrat : pas encore enregistré */
    if(!enregistre && (!st || !/^Validé/.test(st[1] || ''))) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    var tip = $('calTip'); if(tip) tip.style.display = 'none';
    if(enregistre){ if(window.__allerA) window.__allerA('s13', ref, null, true); return; }
    /* validé mais pas encore enregistré : il n'est pas encore dans « Contrats validés » */
    if(global()){
      /* Mr.SOUSSI : « Contrats traités → Contrats validés » s'il y est, sinon « Contrats traités » */
      if(window.__allerA) window.__allerA(enregistre ? 's13' : 's14', ref, null, true);
      return;
    }
    /* utilisateur : toujours « Mes contrats → Mes demandes », sur la ligne du contrat (tous les contrats y sont) */
    if(window.__allerA) window.__allerA('s9', ref, null, true);
  }, true);

  /* filtres */
  document.addEventListener('change', function(e){
    var f = e.target.closest && e.target.closest('#pontPilotage [data-pf]'); if(!f) return;
    F[f.dataset.pf] = f.value; rendre();
  });
  document.addEventListener('click', function(e){
    if(!(e.target.closest && e.target.closest('#pontPilotage [data-pf-raz]'))) return;
    F = {du: '', au: '', type: '', pole: '', etape: ''}; rendre();
  });
  P.vraiSetTimeout(planifier, 1500);
})();


/* ================================================================
   Créer contrat : bulle d'aide au survol / focus / toucher de chaque carte.
   Rien n'est ajouté DANS les cartes (#s2 est photographié par personne) :
   une seule bulle [data-pont] posée sur <body>, le « ? » est dessiné en CSS.
   ================================================================ */
(function(){
  var P = window.__PONT || {};
  var AIDES = {
    's2,a2': [
      ['Choisissez ceci si :', 'le partenaire vous a déjà donné son contrat.'],
      ['Ce que vous faites :', 'vous déposez son fichier.'],
      ['Ce que vous recevez :', 'le même contrat, vérifié et corrigé selon nos règles.']],
    's2,a1': [
      ['Choisissez ceci si :', 'vous n\'avez pas de contrat et votre besoin est dans la liste (bail, transport, vente, achat…).'],
      ['Ce que vous faites :', 'vous choisissez le type et vous remplissez les cases (nom du partenaire, montant, durée…).'],
      ['Ce que vous recevez :', 'un contrat complet, prêt à envoyer à Mr.SOUSSI.']],
    's2,a3': [
      ['Choisissez ceci si :', 'vous n\'avez pas de contrat et votre besoin n\'est pas dans la liste.'],
      ['Ce que vous faites :', 'vous écrivez votre besoin en quelques phrases, comme si vous l\'expliquiez à un collègue.'],
      ['Ce que vous recevez :', 'un projet de contrat rédigé pour vous par l\'assistant.']]
  };
  var bulle = null, courante = null;
  var toucher = window.matchMedia ? window.matchMedia('(hover: none)') : {matches: false};
  function esc(t){ return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function carteDe(el){
    var c = el && el.closest && el.closest('#s2 > .g3 > .card');
    if(!c) return null;
    var b = c.querySelector('[data-pane-go]');
    return b && AIDES[b.dataset.paneGo] ? c : null;
  }
  function cle(c){ return c.querySelector('[data-pane-go]').dataset.paneGo; }
  function creer(){
    if(bulle) return bulle;
    bulle = document.createElement('div');
    bulle.id = 'pontAideCarte'; bulle.setAttribute('data-pont', ''); bulle.setAttribute('role', 'tooltip');
    document.body.appendChild(bulle);
    return bulle;
  }
  function placer(c){
    var r = c.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight, m = 10;
    var b = bulle; b.style.left = '0px'; b.style.top = '0px';
    var w = b.offsetWidth, h = b.offsetHeight, top, left;
    if(r.bottom + m + h <= vh - m){ top = r.bottom + m; left = r.left; }                 /* sous la carte */
    else if(r.top - m - h >= m){ top = r.top - m - h; left = r.left; }                   /* au-dessus */
    else { top = r.top + m; left = r.left + m; }                                          /* sur la photo de la carte, loin de son bouton */
    left = Math.max(m, Math.min(left, vw - w - m));
    top = Math.max(m, Math.min(top, vh - h - m));
    b.style.left = Math.round(left) + 'px'; b.style.top = Math.round(top) + 'px';
  }
  function montrer(c){
    if(!c || (P.rejeu)) return;
    creer();
    if(courante !== c){
      bulle.innerHTML = AIDES[cle(c)].map(function(l){ return '<p><b>' + esc(l[0]) + '</b> ' + esc(l[1]) + '</p>'; }).join('');
    }
    courante = c;
    bulle.classList.add('on');
    placer(c);
  }
  function cacher(){ courante = null; if(bulle) bulle.classList.remove('on'); }

  /* souris */
  document.addEventListener('mouseover', function(e){
    if(toucher.matches) return;
    var c = carteDe(e.target); if(c && c !== courante) montrer(c);
  });
  document.addEventListener('mouseout', function(e){
    if(toucher.matches || !courante) return;
    var vers = e.relatedTarget;
    if(vers && courante.contains(vers)) return;
    if(carteDe(e.target) === courante) cacher();
  });
  /* clavier */
  document.addEventListener('focusin', function(e){ var c = carteDe(e.target); if(c) montrer(c); });
  document.addEventListener('focusout', function(e){
    if(courante && carteDe(e.target) === courante && !(e.relatedTarget && courante.contains(e.relatedTarget))) cacher();
  });
  /* toucher (mobile, tablette) : toucher la carte ou son « ? » ouvre/ferme la bulle ; « Commencer » garde son rôle */
  document.addEventListener('click', function(e){
    if(P.rejeu) return;
    var c = carteDe(e.target);
    if(!toucher.matches){ if(!c || e.target.closest('[data-pane-go]')) cacher(); return; }
    if(!c){ if(!(e.target.closest && e.target.closest('#pontAideCarte'))) cacher(); return; }
    if(!e.target.closest('.pont-aide-q')){ cacher(); return; }      /* tactile : seule la pastille « ? » ouvre l'aide */
    if(courante === c) cacher(); else montrer(c);
  });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape') cacher(); });
  window.addEventListener('scroll', function(){ if(courante) placer(courante); }, true);
  window.addEventListener('resize', function(){ if(courante) placer(courante); });
  /* la carte quitte l'écran (mode ouvert, autre page) : la bulle s'en va */
  setInterval(function(){ if(courante && !courante.getClientRects().length) cacher(); }, 500);
})();


/* ================================================================
   Fichier Word (.docx) fabriqué dans la page : window.__telechargerDocx(nom, lignes)
   lignes = [{t: texte, k: 'h' (titre) | 's' (sous-titre) | 'b' (gras) | 'p'}]
   ================================================================ */
(function(){
  var P = window.__PONT || {};
  var CRC = null;
  function crc32(b){
    if(!CRC){ CRC = []; for(var n = 0; n < 256; n++){ var c = n; for(var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); CRC[n] = c >>> 0; } }
    var r = 0xFFFFFFFF; for(var i = 0; i < b.length; i++) r = CRC[(r ^ b[i]) & 0xFF] ^ (r >>> 8);
    return (r ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files){
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    files.forEach(function(f){
      var name = enc.encode(f.n), data = enc.encode(f.s), crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var taille = central.reduce(function(s, a){ return s + a.length; }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, taille, true); e.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), {type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }
  function xml(t){ return String(t == null ? '' : t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function docx(lignes){
    var corps = lignes.map(function(l){
      var rpr = l.k === 'h' ? '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>'
              : l.k === 's' ? '<w:rPr><w:color w:val="57253A"/><w:sz w:val="22"/></w:rPr>'
              : l.k === 'b' ? '<w:rPr><w:b/></w:rPr>' : '';
      var ppr = l.k === 'h' ? '<w:pPr><w:jc w:val="center"/><w:spacing w:after="240"/></w:pPr>'
              : l.k === 'b' ? '<w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr>'
              : '<w:pPr><w:jc w:val="both"/><w:spacing w:after="120"/></w:pPr>';
      return '<w:p>' + ppr + '<w:r>' + rpr + '<w:t xml:space="preserve">' + xml(l.t) + '</w:t></w:r></w:p>';
    }).join('');
    var doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + corps
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
    var types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
    return zip([{n: '[Content_Types].xml', s: types}, {n: '_rels/.rels', s: rels}, {n: 'word/document.xml', s: doc}]);
  }
  window.__telechargerDocx = function(nom, lignes){
    if(P.rejeu) return false;            /* rien ne se télécharge pendant le rejeu du journal */
    nom = String(nom || 'contrat').replace(/\.(docx?|pdf|odt|rtf|txt)$/i, '').replace(/[\\/:*?"<>|]+/g, '_') + '.docx';
    var a = document.createElement('a');
    a.href = URL.createObjectURL(docx(lignes));
    a.download = nom;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    return nom;
  };
})();

/* Créer contrat : toute la carte est cliquable, comme son bouton « Commencer ».
   Le clic sur la carte est un geste enregistré ; il est rejoué à l'identique (ce code tourne aussi au rejeu),
   mais seulement pour les clics postérieurs à la mise en service (les anciens clics sur une carte ne faisaient rien). */
(function(){
  var DEPUIS = 1794424555377;
  document.addEventListener('click', function(e){
    var c = e.target.closest && e.target.closest('#s2 > .g3 > .card'); if(!c || Date.now() < DEPUIS) return;
    if(e.target.closest('button, a, input, select, textarea, [data-pane-go], [data-pont]')) return;
    var b = c.querySelector('[data-pane-go]'); if(b) b.click();
  });
})();
