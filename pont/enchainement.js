/* ============================================================
   Contrathèque — règles du document « Enchaînement de la Contrathèque »
   que la maquette ne réalisait pas encore :

   Étape 0  le compte détermine le rôle et le domaine ; un utilisateur ne voit
            que les types de contrat des familles (juridique, assurance)
            ouvertes par l'Administration.
   Étape 1  « Enregistrer dans le référentiel » garde un BROUILLON dans
            Mes demandes, avec « Reprendre » ; l'envoi le transforme en demande.
   Étape 2  Mr.SOUSSI lit le contrat complet et le valide en une fois.
   Étape 5  le dépôt du fichier signé fait passer le contrat à l'état
            « Signé et cacheté » (version officielle).
   Étape 6  « Reconduire » ou « Renégocier » une échéance crée une nouvelle
            demande préremplie chez le responsable (retour à l'étape 1) ;
            les alertes d'échéance partent aussi par e-mail.

   Ce code fait partie de la page : il s'exécute à l'identique au rejeu,
   seuls les envois d'e-mails n'ont lieu qu'en direct.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT;
  if(!P) return;
  var $ = function(id){ return document.getElementById(id); };
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var txt = function(el){ return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
  var toast = function(m){ if(window.__toast) window.__toast(m); };
  var horo = function(){ return window.__horodate ? window.__horodate(new Date()) : ''; };
  var jur = function(){ return !document.body.classList.contains('r-ferme'); };
  var moi = function(){ return window.__userCourant ? window.__userCourant() : 'H. Ouazzani'; };
  var CT = function(){ return window.__CT || []; };
  var surContexte = function(f){ if(P.surContexte) P.surContexte.push(f); };
  var apres = function(f){ if(P.apresRejeu) P.apresRejeu.push(f); };

  /* ----------------------------------------------------------------
     Étape 0 — accès par famille : juridique / assurance
     ---------------------------------------------------------------- */
  function famille(c){ return c && (/assurance/i.test(c.fam || '') || /^assurance/i.test(c.nom || '')) ? 'ass' : 'jur'; }
  P.famille = famille;
  function autorise(i){
    if(jur()) return true;
    var a = (window.__ACCES || {})[moi()];
    if(!a) return true;
    return !!a[famille(CT()[i])];
  }
  var appliquant = false;
  function appliquerFamilles(){
    if(appliquant) return; appliquant = true;
    try {
      document.querySelectorAll('#a1 .srcopt[data-i]').forEach(function(o){ o.classList.toggle('pont-fam', !autorise(+o.dataset.i)); });
      document.querySelectorAll('#repBody tr[data-rt]').forEach(function(tr){
        var ok = autorise(+tr.dataset.rt); tr.classList.toggle('pont-fam', !ok);
        var det = tr.nextElementSibling; if(det && !det.hasAttribute('data-rt') && !det.classList.contains('rgrp')) det.classList.toggle('pont-fam', !ok);
      });
      ['refSel', 'inedSel'].forEach(function(id){
        var s = $(id); if(!s) return;
        [].forEach.call(s.options, function(o){ o.classList.toggle('pont-fam', o.value !== '' && !autorise(+o.value)); });
      });
      /* les en-têtes de pôle sans type visible disparaissent aussi */
      document.querySelectorAll('#srcCol .srcgrp').forEach(function(g){
        var el = g.nextElementSibling, vis = 0;
        while(el && !el.classList.contains('srcgrp')){ if(!el.classList.contains('pont-fam') && el.style.display !== 'none') vis++; el = el.nextElementSibling; }
        g.classList.toggle('pont-fam', !vis);
      });
    } finally { appliquant = false; }
  }
  surContexte(appliquerFamilles);
  apres(appliquerFamilles);
  ['srcCol', 'repBody', 'refSel', 'inedSel'].forEach(function(id){
    var z = $(id); if(z) new MutationObserver(function(){ if(!appliquant) appliquerFamilles(); }).observe(z, {childList: true});
  });
  /* « Enregistrer les accès » s'applique immédiatement */
  document.addEventListener('click', function(e){ if(e.target.closest && e.target.closest('#admSave')) setTimeout(appliquerFamilles, 0); });
  document.addEventListener('change', function(e){ if(e.target.closest && e.target.closest('#admBody')) setTimeout(appliquerFamilles, 0); });

  /* un juriste ou un administrateur autre que ceux de la maquette voit son propre nom */
  function nommer(){
    var c = P.compte && P.compte(); if(!c) return;
    var w = $('whoName');
    if(c.role === 'ferme'){
      if(!w || w.textContent === c.nom) return;
      w.textContent = c.nom;
      var lib = $('whoRole'); if(lib) lib.textContent = 'Utilisateur — ' + (c.dom || '—');
      document.querySelectorAll('.av').forEach(function(a){ a.textContent = c.ini; });
      return;
    }
    if(document.body.classList.contains('r-ferme')) return;
    if(!w || w.textContent === c.nom) return;
    if((c.role === 'jur' && c.nom !== 'Mr.SOUSSI') || (c.role === 'adm' && c.nom !== 'R. Sbai')){
      w.textContent = c.nom;
      document.querySelectorAll('.av').forEach(function(a){ a.textContent = c.ini; });
    }
  }
  apres(nommer);

  /* ----------------------------------------------------------------
     Étape 1 — Brouillon : « Enregistrer dans le référentiel » sans envoyer
     ---------------------------------------------------------------- */
  var BROUILLONS = {};   // réf → informations du formulaire
  window.__brouillons = BROUILLONS;
  function formulaire(){
    var E = P.etatsLocaux.creation ? P.etatsLocaux.creation.lire() : {};
    var v = function(id){ var el = $(id); return el ? el.value.trim() : ''; };
    return {i: E.idx, nom: v('nomCtr'), fam: v('famVal'), tiers: v('tiersVal'), site: v('siteVal'), duree: v('dureeVal'), montant: v('montantVal'),
            spec: window.__spec ? window.__spec.valeurs() : [], besoin: window.__spec ? window.__spec.besoin() : ''};
  }
  function ligneBrouillon(ref, d, origine){
    if(!window.__ajoutGerant) return;
    var c = CT()[d.i] || {};
    window.__ajoutGerant(ref, d.nom || c.nom || ref, d.fam || c.fam || '', (d.tiers || c.tiers || '—') + ' · ' + (origine || 'brouillon enregistré le ' + horo()));
    var r = document.querySelector('#s9 .mrow[data-mref="' + ref + '"]'); if(!r) return;
    r.dataset.pontBrouillon = '1';
    var st = r.querySelector('.mst'); if(st) st.className = 'mst';
    var dr = r.lastElementChild;
    dr.innerHTML = '<div data-metat style="font-size:13px;font-weight:600;color:var(--muted)">Brouillon</div>'
      + '<div style="margin-top:6px"><button class="btn sm p" data-pont-reprendre="' + esc(ref) + '"><svg class="i" viewBox="0 0 16 16"><use href="#i-pen"/></svg>Reprendre</button></div>';
  }
  var refsJur = {};  /* refs envoyées par un juriste pour son propre compte */
  var saisieBrouillon = null;
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('#btnSave');
    if(!b || b.classList.contains('off') || jur()) return;
    saisieBrouillon = {d: formulaire(), qui: moi()};
  }, true);
  var _ajout = window.__ajoutContrat;
  window.__ajoutContrat = function(i, c){
    var r = _ajout ? _ajout.apply(this, arguments) : undefined;
    if(saisieBrouillon && c && c[0]){
      var s = saisieBrouillon; saisieBrouillon = null;
      c[5] = 'p-att'; c[6] = 'Brouillon';
      if(window.__setStatut) window.__setStatut(c[0], 'p-att', 'Brouillon');
      if(window.__setOwner) window.__setOwner(c[0], s.qui);
      BROUILLONS[c[0]] = s.d;
      ligneBrouillon(c[0], s.d);
      var refB = c[0];
      setTimeout(function(){ var h = $('saveHint'); if(h) h.innerHTML = '<b style="color:var(--ok-text)">' + esc(refB) + ' gardé en brouillon.</b> Vous le reprenez dans <span class="lk" data-go="s9">Mes contrats → Mes demandes</span>.'; }, 0);
    }
    return r;
  };
  /* Reprendre : Créer contrat rouvert avec le formulaire du brouillon */
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('[data-pont-reprendre]'); if(!b) return;
    var ref = b.dataset.pontReprendre, d = BROUILLONS[ref]; if(!d) return;
    var nv = document.querySelector('.nv[data-go="s2"].vis'); if(nv) nv.click();
    var pg = document.querySelector('#s2 [data-pane-go="s2,a1"]'); if(pg) pg.click();
    var o = document.querySelector('#a1 .srcopt[data-i="' + d.i + '"]'); if(o) o.click();
    var poser = function(id, v){ var el = $(id); if(el && v) el.value = v; };
    poser('nomCtr', d.nom); poser('famVal', d.fam); poser('tiersVal', d.tiers); poser('siteVal', d.site); poser('dureeVal', d.duree); poser('montantVal', d.montant);
    (d.spec || []).forEach(function(p){ var el = document.querySelector('#specVal [data-lab="' + CSS.escape(p[0]) + '"]'); if(el) el.value = p[1]; });
    if(d.besoin){ var bs = $('specBesoin'); if(bs) bs.value = d.besoin; }
    var nc = $('nomCtr'); if(nc) nc.dispatchEvent(new Event('input', {bubbles: true}));
    var a1 = $('a1'); if(a1) a1.setAttribute('data-pont-reprise', ref);
    var rg = $('btnRegen'); if(rg && !rg.classList.contains('off')) rg.click();
    toast('<b>' + esc(ref) + '</b> repris : relisez le contrat régénéré, puis <b>Envoyer à la Direction Juridique</b>.');
  });
  /* l'envoi d'un brouillon repris le remplace par la demande envoyée */
  function retirerBrouillon(ref){
    var r = document.querySelector('#s9 .mrow[data-mref="' + ref + '"]'); if(r) r.remove();
    CT().forEach(function(c, i){
      var l = window.__contratsDuType ? window.__contratsDuType(i) : [];
      for(var k = l.length - 1; k >= 0; k--) if(l[k][0] === ref) l.splice(k, 1);
    });
    delete BROUILLONS[ref];
    if(window.__majCarto) window.__majCarto();
  }
  var _env = window.__envoyerAValider;
  if(_env) window.__envoyerAValider = function(o){
    var ref = _env.apply(this, arguments);
    var a1 = $('a1'), rep = a1 && a1.getAttribute('data-pont-reprise');
    if(rep && o && o.mode === 'gen'){ a1.removeAttribute('data-pont-reprise'); retirerBrouillon(rep); }
    if(jur() && ref){ refsJur[ref] = true; if(window.__setOwner) window.__setOwner(ref, 'jur'); }
    return ref;
  };

  /* auto-enregistrement quand un contrat du juriste est validé (il n'a pas accès à s9) */
  var _majGJur = window.__majGerant;
  if(_majGJur) window.__majGerant = function(ref, cle, detail){
    var r = _majGJur.apply(this, arguments);
    if(cle === 'valide' && jur() && refsJur[ref]){
      var q = horo();
      if(window.__setStatut) window.__setStatut(ref, 'p-vig', 'Enregistré');
      if(window.__majTraite) window.__majTraite(ref);
      if(window.__ligneEnreg && !document.querySelector('#ceBody tr[data-ce="' + ref + '"]'))
        window.__ligneEnreg(ref, q);
    }
    return r;
  };

  /* ----------------------------------------------------------------
     Étape 5 — le fichier signé et cacheté devient la version officielle
     ---------------------------------------------------------------- */
  function signer(ref){
    var s = window.__statutDe ? window.__statutDe(ref) : null;
    if(!s || s[1] === 'Signé et cacheté') return;
    if(window.__setStatut) window.__setStatut(ref, 'p-vig', 'Signé et cacheté');
    if(window.__majTraite) window.__majTraite(ref);
  }
  var _notif = window.__notifier;
  if(_notif) window.__notifier = function(role, o){
    var r = _notif.apply(this, arguments);
    if(o && o.ref && /^Contrat signé et cacheté déposé/.test(o.t || '')) signer(o.ref);
    return r;
  };
  /* les contrats déjà signés de la démonstration */
  function signesExistants(){
    if(!window.__signeDe) return;
    CT().forEach(function(c, i){ (window.__contratsDuType ? window.__contratsDuType(i) : []).forEach(function(k){ if(window.__signeDe(k[0]) && /Enregistré/.test(k[6])) signer(k[0]); }); });
  }
  signesExistants();

  /* le dépôt du fichier signé est enregistré comme un événement explicite : chaque poste
     l'applique à sa liste « Contrats signés », même si la ligne n'y est pas affichée.
     Deux chemins : « Déposer le contrat signé » sur une ligne, ou le formulaire « Ajouter »
     (contrat existant ou nouvelle référence) ; le contrat déposé est celui dont la fiche a changé. */
  document.addEventListener('click', function(e){
    var ok = e.target.closest && e.target.closest('[data-sgok], #sgEnr');
    if(!ok || P.rejeu || !P.enSession() || !(e.isTrusted || e.__pontTest) || !P.signesRefs) return;
    var inp = document.getElementById('sgFile'), pf = inp && inp.__pontFichiers, meta = pf && pf.meta && pf.meta[0];
    if(!meta) return;
    var avant = {}; P.signesRefs().forEach(function(r){ var s = window.__signeDe(r); avant[r] = s ? s.t + '|' + s.nom : ''; });
    var ctx = P.contexte();
    P.vraiSetTimeout(function(){   /* après le geste de la maquette */
      P.signesRefs().forEach(function(ref){
        var s = window.__signeDe(ref); if(!s || avant[ref] === s.t + '|' + s.nom) return;
        (pf.pret || Promise.resolve()).then(function(){
          P.enregistrerIA('signe', {ref: ref, fichier: meta.id, nom: s.nom, taille: s.taille, ftype: s.type, quand: s.quand, par: s.par,
                                    titre: s.titre, tiers: s.tiers, enreg: s.enreg, proprio: s.proprio}, ctx);
        });
      });
    }, 50);
  }, true);
  /* ----------------------------------------------------------------
     Contrats validés / Contrats signés :
     - colonnes « Validé le » et « Signé le » (date et heure)
     - « Supprimer » (Mr.SOUSSI) : le contrat quitte les deux listes sur
       tous les postes, passe à l'état « Supprimé » et l'utilisateur est prévenu
     ---------------------------------------------------------------- */
  var RETIRES = {};   // réf → {liste, par, quand}
  var vueJur = function(){ return !document.body.classList.contains('r-ferme'); };
  function valideLe(ref){
    var t = document.querySelector('#ctBody tr[data-ct="' + ref + '"]');
    var v = t && t.children[6] ? t.children[6].textContent.replace(/\s+/g, ' ').trim() : '';
    if(v && v !== '—') return v;
    var d = (window.__DEMO || []).filter(function(x){ return x.ref === ref; })[0];
    return (d && (d.val || d.le)) || '—';
  }
  function colonne(corps, titre, attr){
    var tr = corps && corps.closest('table') && corps.closest('table').querySelector('thead tr');
    if(!tr || tr.querySelector('[' + attr + ']')) return;
    var th = document.createElement('th'); th.setAttribute(attr, ''); th.setAttribute('data-pont', ''); th.style.width = '150px'; th.textContent = titre;
    tr.insertBefore(th, tr.lastElementChild);
  }
  function cellule(row, attr, texte){
    var td = row.querySelector('td[' + attr + ']');
    if(!td){ td = document.createElement('td'); td.className = 'num'; td.setAttribute(attr, ''); td.setAttribute('data-pont', ''); row.insertBefore(td, row.lastElementChild); }
    if(td.textContent !== texte) td.textContent = texte;
  }
  function etatRetrait(row, ref){
    if(RETIRES[ref]){ if(!row.hasAttribute('data-pont-retire')) row.setAttribute('data-pont-retire', ''); }
    else if(row.hasAttribute('data-pont-retire')) row.removeAttribute('data-pont-retire');
  }
  function boutonSupprimer(row, ref, liste){
    var b = row.querySelector('[data-pont-supct]');
    if(!vueJur()){ if(b) b.remove(); return; }
    if(b) return;
    var zone = row.lastElementChild && (row.lastElementChild.querySelector('.row') || row.lastElementChild); if(!zone) return;
    b = document.createElement('button'); b.className = 'btn sm g pont-mc-suppr'; b.setAttribute('data-pont', '');
    b.setAttribute('data-pont-supct', ref); b.setAttribute('data-pont-liste', liste);
    b.title = 'Supprimer ce contrat des contrats validés et signés'; b.textContent = 'Supprimer';
    zone.appendChild(b);
  }
  /* l'utilisateur dépose le contrat signé et cacheté directement depuis « Contrats validés » */
  function boutonDeposer(row, ref){
    var b = row.querySelector('[data-pont-deposer]'), signe = window.__signeDe && window.__signeDe(ref);
    if(vueJur() || signe || /-ancien$/.test(ref)){ if(b) b.remove(); return; }
    if(b) return;
    var zone = row.lastElementChild && (row.lastElementChild.querySelector('.row') || row.lastElementChild); if(!zone) return;
    b = document.createElement('button'); b.className = 'btn sm p'; b.setAttribute('data-pont', ''); b.setAttribute('data-pont-deposer', ref);
    b.title = 'Déposer le fichier du contrat signé et cacheté (PDF, Word, JPG ou PNG) : il rejoint « Contrats signés »';
    b.innerHTML = '<svg class="i" viewBox="0 0 16 16"><use href="#i-up"/></svg>Déposer le contrat signé';
    zone.insertBefore(b, zone.firstChild);
  }
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('[data-pont-deposer]'); if(!b || !P.enSession()) return;
    var ref = b.getAttribute('data-pont-deposer');
    var onglet = document.querySelector('#s13 [data-mct="s15"]') || document.querySelector('[data-mct="s15"]');
    if(onglet) onglet.click();
    var dep = document.querySelector('#s15 tr[data-sg="' + ref + '"] [data-sgdep]');
    if(!dep){ if(window.__toast) window.__toast('Ouvrez « Contrats signés » et cliquez sur « Ajouter le fichier signé » en face de ' + ref + '.'); return; }
    dep.scrollIntoView({block: 'center'});
    var ev = new MouseEvent('click', {bubbles: true, cancelable: true}); ev.__pontTest = true; dep.dispatchEvent(ev);
  });
  function majListes(){
    var ce = $('ceBody'), sg = $('sgBody');
    if(ce){
      colonne(ce, 'Validé le', 'data-pont-valle');
      ce.querySelectorAll('tr[data-ce]').forEach(function(tr){ var r = tr.dataset.ce; cellule(tr, 'data-pont-valle', valideLe(r)); etatRetrait(tr, r); boutonSupprimer(tr, r, 'valides'); boutonDeposer(tr, r); });
    }
    if(sg){
      colonne(sg, 'Signé le', 'data-pont-sigle');
      sg.querySelectorAll('tr[data-sg]').forEach(function(tr){
        var r = tr.dataset.sg, s = window.__signeDe ? window.__signeDe(r) : null;
        cellule(tr, 'data-pont-sigle', s && s.quand ? s.quand : '—'); etatRetrait(tr, r); boutonSupprimer(tr, r, 'signes');
      });
    }
  }
  ['ceBody', 'sgBody'].forEach(function(id){ var z = $(id); if(z) new MutationObserver(majListes).observe(z, {childList: true}); });
  if(P.surContexte) P.surContexte.push(majListes);
  P.vraiSetInterval(majListes, 2000);
  majListes();

  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('[data-pont-supct]');
    if(!b || !P.enSession() || !vueJur()) return;
    if(!b.classList.contains('pont-mc-confirme')){
      b.classList.add('pont-mc-confirme'); b.textContent = 'Confirmer la suppression ?';
      P.vraiSetTimeout(function(){ if(b.isConnected){ b.classList.remove('pont-mc-confirme'); b.textContent = 'Supprimer'; } }, 6000);
      return;
    }
    var ref = b.getAttribute('data-pont-supct'), row = b.closest('tr');
    var cell = row && row.children[1], titre = cell ? ((cell.innerText || cell.textContent).split(/\n/)[0] || '').trim() || ref : ref;
    P.enregistrerIA('contratRetire', {ref: ref, liste: b.getAttribute('data-pont-liste'), titre: titre}, P.contexte());
  });
  P.IA.contratRetire = function(ev){
    if(RETIRES[ev.ref]) return;
    var d = new Date(ev.t || Date.now()), z = function(n){ return (n < 10 ? '0' : '') + n; };
    RETIRES[ev.ref] = {liste: ev.liste, par: ev.qui || 'Mr.SOUSSI', quand: z(d.getDate()) + '/' + z(d.getMonth() + 1) + '/' + d.getFullYear() + ' à ' + z(d.getHours()) + ':' + z(d.getMinutes())};
    if(P.retirerSigne) P.retirerSigne(ev.ref);
    if(window.__setStatut) window.__setStatut(ev.ref, 'p-res', 'Supprimé');
    if(window.__notifier) window.__notifier('gerant', {k: 'wa', t: 'Contrat supprimé par Mr.SOUSSI — ' + (ev.titre || ev.ref),
      d: ev.ref + ' · retiré des ' + (ev.liste === 'signes' ? 'contrats signés' : 'contrats validés') + ' le ' + RETIRES[ev.ref].quand, go: 's9', ref: ev.ref});
    majListes();
  };

  /* Vider les contrats (pour refaire les tests depuis le début) : tous les contrats existants, en cours ou
     traités, sont retirés de toutes les pages et de tous les postes ; modèles, clauses, comptes et réglages
     sont gardés. Les contrats créés ensuite s'affichent normalement (les références ne sont pas réutilisées). */
  P.surPurge = P.surPurge || [];
  P.IA.viderContrats = function(){
    var nb = window.__nbTypesT ? window.__nbTypesT() : 60;
    for(var i = 0; i < nb; i++){ var l = window.__contratsDuType ? window.__contratsDuType(i) : null; if(l && l.length) l.length = 0; }
    ['#s10 .card[data-ref]', '#s9 .mrow', '#ctBody tr', '#ceBody tr', '#s4 [data-viewpane="lst"] tbody:not(#encBody) tr'].forEach(function(sel){
      document.querySelectorAll(sel).forEach(function(n){ n.remove(); });
    });
    var ev = window.__evEch ? window.__evEch() : null; if(ev) ev.length = 0;
    if(window.__DEMO) window.__DEMO.length = 0;
    /* compteurs et pages vides de « Contrats traités » et « Contrats validés » */
    ['ctNb', 'ctNb2', 'ctNb3', 'ctRed', 'ctVal', 'ceNb', 'ceNb2', 'ceNb3'].forEach(function(id){ var x = $(id); if(x) x.textContent = '0'; });
    var x4 = $('ctNb4'); if(x4) x4.textContent = 'contrat';
    var bg = $('ctNb'); if(bg) bg.style.display = 'none';
    [['ctVide', ''], ['ctCard', 'none'], ['ceVide', ''], ['ceCard', 'none']].forEach(function(p){ var x = $(p[0]); if(x) x.style.display = p[1]; });
    (P.signesRefs ? P.signesRefs() : []).forEach(function(r){ if(P.retirerSigne) P.retirerSigne(r); });
    Object.keys(RETIRES).forEach(function(k){ delete RETIRES[k]; });
    if(P.viderTransferts) P.viderTransferts();
    if(P.viderEspaces) P.viderEspaces();
    P.surPurge.forEach(function(f){ try { f(); } catch(e){} });
    if(window.__horizonCourant) window.__horizonCourant();
    if(window.__majEnCours) window.__majEnCours(true);
    majListes();
  };

  /* retrait de contrats signés (par exemple des contrats de test), sur tous les postes */
  P.IA.signeRetire = function(ev){
    (ev.refs || []).forEach(function(r){ if(P.retirerSigne) P.retirerSigne(r); });
  };

  P.IA.signe = function(ev){
    var s = window.__signeDe ? window.__signeDe(ev.ref) : null;
    if(!(s && s.nom === ev.nom) && P.deposerSigne)
      P.deposerSigne({ref: ev.ref, nom: ev.nom, taille: ev.taille, type: ev.ftype, url: '/api/fichiers/' + encodeURIComponent(ev.fichier),
                      quand: ev.quand, par: ev.par, titre: ev.titre, tiers: ev.tiers, enreg: ev.enreg, proprio: ev.proprio});
    signer(ev.ref);
  };

  /* ----------------------------------------------------------------
     Étape 6 — « Décider » sur chaque échéance (le panneau de décision de la
     maquette : reconduire, résilier, renégocier) ; les boutons « Décider »
     du Pilotage y mènent
     ---------------------------------------------------------------- */
  function boutonsDecider(){
    document.querySelectorAll('#s4 [data-viewpane="lst"] tbody tr').forEach(function(tr){
      var ouvrir = tr.querySelector('[data-ouvrir]'); if(!ouvrir || tr.querySelector('[data-decider]')) return;
      if(/décidé le/.test(tr.lastElementChild.textContent)) return;
      var b = document.createElement('button'); b.className = 'btn sm p'; b.setAttribute('data-decider', ''); b.textContent = 'Décider';
      b.style.marginRight = '6px';
      ouvrir.parentNode.insertBefore(b, ouvrir);
    });
  }
  (function(){
    var l = document.querySelector('#s4 [data-viewpane="lst"]'); if(!l) return;
    boutonsDecider();
    new MutationObserver(function(){ boutonsDecider(); }).observe(l, {childList: true, subtree: true});
  })();
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('button'); if(!b || b.hasAttribute('data-decider') || b.textContent.trim() !== 'Décider') return;
    var al = b.closest('.alert'); if(!al) return;
    var m = al.textContent.match(/[A-Z]{3}-\d{4}-\d{3}/); if(!m) return;
    var nv = document.querySelector('.nv[data-go="s4"].vis'); if(nv) nv.click();
    var lst = document.querySelector('#s4 .seg [data-view="lst"]'); if(lst) lst.click();
    var tr = [].filter.call(document.querySelectorAll('#s4 [data-viewpane="lst"] tbody tr'), function(t){ return t.textContent.indexOf(m[0]) >= 0 && t.querySelector('[data-decider]'); })[0];
    if(tr) tr.querySelector('[data-decider]').click();
    else toast('<b>' + esc(m[0]) + '</b> n’a pas d’échéance dans l’horizon affiché de l’Échéancier.');
  });

  /* ----------------------------------------------------------------
     Étape 6 — à l'échéance : reconduire ou renégocier ouvre une nouvelle
     demande préremplie chez le responsable (retour à l'étape 1)
     ---------------------------------------------------------------- */
  document.addEventListener('click', function(e){
    var cf = e.target.closest && e.target.closest('#s4 tr.evdet [data-confirmer]'); if(!cf) return;
    var d = cf.closest('tr.evdet'), tr = d && d.previousElementSibling;
    var sel = d && d.querySelector('[data-dec].sel'), dec = sel ? sel.dataset.dec : '';
    var m = tr && tr.textContent.match(/[A-Z]{3}-\d{4}-\d{3}/);
    if(!m || (dec !== 'rec' && dec !== 'neg')) return;
    var ref = m[0], motif = (d.querySelector('textarea') || {}).value || '';
    setTimeout(function(){ nouvelleDemande(ref, dec, motif); }, 0);
  }, true);
  function nouvelleDemande(ref, dec, motif){
    var ti = window.__typeDeContrat ? window.__typeDeContrat(ref) : -1; if(ti < 0) return;
    var l = window.__contratsDuType(ti), k = l.filter(function(x){ return x[0] === ref; })[0]; if(!k) return;
    var annee = new Date().getFullYear(), pre = ref.slice(0, 3), n = 1, nouv;
    var pris = {}; CT().forEach(function(c, i){ window.__contratsDuType(i).forEach(function(x){ pris[x[0]] = 1; }); });
    do { nouv = pre + '-' + annee + '-' + ('00' + n).slice(-3); n++; } while(pris[nouv]);
    var resp = window.__ownerDe ? window.__ownerDe(ref) : moi();
    var c = CT()[ti] || {};
    var nom = (dec === 'rec' ? 'Reconduction — ' : 'Renégociation — ') + k[1];
    var d = {i: ti, nom: nom, fam: c.fam, tiers: k[2] && k[2] !== '—' ? k[2] : '', site: k[3] && k[3] !== '—' ? k[3] : '', duree: '', montant: '', spec: [],
             besoin: (dec === 'rec' ? 'Reconduction' : 'Renégociation') + ' du contrat ' + ref + ' (« ' + k[1] + ' ») arrivant à échéance.' + (motif ? ' Consigne : ' + motif : '')};
    if(window.__ajoutContrat) _ajout.call(window, ti, [nouv, nom, k[2], k[3], nom.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40) + '.docx', 'p-att', 'Brouillon']);
    if(window.__setOwner) window.__setOwner(nouv, resp);
    BROUILLONS[nouv] = d;
    ligneBrouillon(nouv, d, (dec === 'rec' ? 'reconduction' : 'renégociation') + ' de ' + ref + ' · préparée le ' + horo());
    if(window.__ajoutMsg && motif) window.__ajoutMsg(nouv, 'jur', motif);
    if(window.__notifier) window.__notifier('gerant', {k: 'doc', user: resp, t: 'Nouvelle demande préremplie — ' + nom, d: nouv + ' · à reprendre dans Mes demandes', go: 's9', ref: nouv});
    if(window.__appliquerUtilisateur) window.__appliquerUtilisateur();
    toast('<b>' + esc(nouv) + '</b> créé : demande préremplie à partir de ' + esc(ref) + ', chez ' + esc(resp) + ' (Mes demandes → Reprendre).');
  }

  /* ----------------------------------------------------------------
     Étape 6 — les alertes d'échéance partent aussi par e-mail
     (une fois par alerte et par personne ; seulement en direct)
     ---------------------------------------------------------------- */
  function envoyerAlertes(){
    var c = P.compte && P.compte(); if(!c || !P.enSession || !P.enSession() || c.role === 'adm') return;
    var role = c.role === 'jur' ? 'jur' : 'gerant';
    var l = (window.__notifsDe ? window.__notifsDe(role) : []) || [];
    var miennes = l.filter(function(n){ return /^Alerte d’échéance/.test(n.t || '') && (role === 'jur' || !window.__notifPourMoi || window.__notifPourMoi(n)); });
    if(!miennes.length) return;
    var fiche = (window.__ANNUAIRE || {})[c.nom] || {};
    fetch('/api/courriel/alertes', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      a: fiche.mail || '', nom: c.nom, alertes: miennes.map(function(n){ return {ref: n.ref || '', t: n.t, d: n.d || ''}; })})})
      .then(function(r){ return r.json(); })
      .then(function(d){ if(d && d.envoyes && window.console) console.info('[pont] ' + d.envoyes + ' alerte(s) envoyée(s) par e-mail à ' + fiche.mail); })
      .catch(function(){});
  }
  var dejaEnvoye = false;
  apres(function(){ if(!dejaEnvoye && P.compte && P.compte()){ dejaEnvoye = true; setTimeout(envoyerAlertes, 2500); } });
  document.addEventListener('click', function(e){ if(e.target.closest && e.target.closest('#rapuSave, #rapuTest') && P.enSession && P.enSession()) P.vraiSetTimeout(envoyerAlertes, 800); });
})();

/* ======================================================================
   CONTRÔLE DE CONFORMITÉ — contrat signé et cacheté ↔ version validée
   - au dépôt du fichier signé, le serveur fait comparer par l'IA (OCR si
     scan) le fichier à la version validée par Mr.SOUSSI ; le résultat
     revient comme événement 'ia' « conformite » (enregistré côté serveur)
   - conforme : badge vert ; modifié : badge rouge + alerte à Mr.SOUSSI ;
     illisible : « Vérification impossible — contrôle manuel nécessaire »
   - Mr.SOUSSI compare les deux versions côte à côte et décide :
     accepter, demander une correction (commentaire), refuser
   - historique : dépôt, analyse, changements, décision (avec dates)
   Tout l'état vient des événements du journal : il est rejoué à l'identique.
   ====================================================================== */
(function(){
  var P = window.__PONT; if(!P || !P.IA) return;
  var CONF = {};                         /* ref → état du contrôle */
  var SIGCHECK = {};                     /* id du fichier déposé → résultat du contrôle signature/cachet */
  window.__conformiteDe = function(ref){ return CONF[ref] || null; };
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var txt = function(el){ return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
  var jur = function(){ return !document.body.classList.contains('r-ferme'); };
  var horo = function(){ return window.__horodate ? window.__horodate(new Date()) : new Date().toLocaleString('fr-FR'); };
  var CAT = {montant: 'Montant', duree: 'Durée', date: 'Date', delai: 'Délai', taux: 'Taux', penalite: 'Pénalité', responsabilite: 'Responsabilité',
             parties: 'Parties', tribunal: 'Tribunal compétent', clause: 'Clause', annexe: 'Annexe', autre: 'Autre'};
  var RANG = {montant: 0, duree: 1, responsabilite: 2, penalite: 3, taux: 4, delai: 5, date: 6, parties: 7, tribunal: 8, clause: 9, annexe: 10, autre: 11};
  var NAT = {modifie: 'Modifiée', ajoute: 'Ajoutée', supprime: 'Supprimée'};
  /* montants, durées et responsabilités d'abord, puis par importance */
  function cleTri(x){ var r = RANG.hasOwnProperty(x.categorie) ? RANG[x.categorie] : 11; return (r <= 2 ? 0 : 1000) + (x.importance || 2) * 100 + r; }

  /* ---------- la version validée : le contrat tel que l'application l'affiche ---------- */
  function trouver(ref){
    var CT = window.__CT || [];
    for(var i = 0; i < CT.length; i++){
      var l = (window.__contratsDuType && window.__contratsDuType(i)) || [];
      for(var k = 0; k < l.length; k++) if(l[k][0] === ref) return {ti: i, kk: k, row: l[k]};
    }
    return null;
  }
  function versionValidee(ref){
    var f = trouver(ref); if(!f || !window.__panneauContrat) return [];
    var pan = window.__panneauContrat(f.ti, f.kk); if(!pan) return [];
    return [].map.call(pan.querySelectorAll('.art'), function(ar){
      return {t: txt(ar.querySelector('h4')), x: [].map.call(ar.querySelectorAll('p.legal'), txt).join('\n')};
    });
  }
  function valideLe(ref){
    var td = document.querySelector('#ceBody tr[data-ce="' + ref + '"] td[data-pont-valle]');
    var v = td ? txt(td) : '';
    return v && v !== '—' ? v : '';
  }

  /* ---------- au dépôt du fichier signé : lancement de l'analyse ---------- */
  var enregistrer = P.enregistrerIA;
  P.enregistrerIA = function(type, donnees, ctx){
    var ev = enregistrer.apply(this, arguments);
    if(type === 'signe' && ev && donnees && donnees.ref && donnees.fichier) lancer(donnees, ctx);
    return ev;
  };
  function lancer(d, ctx){
    var ref = d.ref, s = window.__signeDe ? window.__signeDe(ref) : null;
    var f0 = trouver(ref), titre = (f0 && f0.row[1]) || d.titre || (s && s.titre) || ref, depotLe = d.quand || horo(), vLe = valideLe(ref);
    var sg = SIGCHECK[d.fichier] || {};
    P.enregistrerIA('conformiteDebut', {ref: ref, nom: d.nom, titre: titre, depotLe: depotLe, valideLe: vLe, proprio: d.proprio || d.par || '',
                                        signature: sg.statut || '', signatureDetail: sg.detail || ''}, ctx);
    var resultat = {uid: 'conf' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10), c: ctx, qui: (P.compte() || {}).nom || '', ref: ref, nom: d.nom};
    fetch('/api/ia/conformite', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      fichier: d.fichier, ref: ref, titre: titre, valide: versionValidee(ref), resultat: resultat})})
      .then(function(r){ return r.json(); })
      .then(function(r){ if(!r.enregistre) P.enregistrerIA('conformite', {ref: ref, nom: d.nom, statut: 'illisible', raison: r.raison || r.erreur || 'Analyse impossible.', changements: []}, ctx); })
      .catch(function(){ /* connexion coupée : le serveur enregistre lui-même le résultat */ });
  }

  /* ---------- les événements (rejoués à l'identique sur tous les postes) ---------- */
  function hist(c, quoi){ c.historique.push({quand: horo(), quoi: quoi}); }
  P.IA.conformiteDebut = function(ev){
    var av = CONF[ev.ref];
    var c = CONF[ev.ref] = {ref: ev.ref, etat: 'analyse', nom: ev.nom, titre: ev.titre || ev.ref, depotLe: ev.depotLe, valideLe: ev.valideLe || (av && av.valideLe) || '',
                            proprio: ev.proprio || (av && av.proprio) || '', changements: [], historique: av ? av.historique : []};
    hist(c, 'Dépôt du fichier signé « ' + (ev.nom || '') + ' » — analyse lancée');
    c.signature = ev.signature || ''; c.signatureDetail = ev.signatureDetail || '';
    if(c.signature === 'present') hist(c, 'Signature et cachet présents sur le document déposé');
    if(c.signature === 'indetermine'){
      hist(c, 'Signature et cachet à vérifier manuellement' + (c.signatureDetail ? ' — ' + c.signatureDetail : ''));
      if(window.__notifier) window.__notifier('jur', {k: 'wa', t: 'Signature et cachet à vérifier manuellement : ' + c.titre,
        d: c.ref + ' · ' + (c.signatureDetail || 'la présence de la signature et du cachet n’a pas pu être déterminée'), go: 's15', ref: c.ref, conf: 1});
    }
    rafraichir();
  };
  P.IA.conformite = function(ev){
    var c = CONF[ev.ref]; if(!c){ c = CONF[ev.ref] = {ref: ev.ref, titre: ev.ref, historique: [], changements: []}; }
    c.etat = ev.statut === 'conforme' || ev.statut === 'modifie' ? ev.statut : 'illisible';
    c.changements = (ev.changements || []).slice().sort(function(a, b){ return cleTri(a) - cleTri(b); });
    c.resume = ev.resume || ''; c.raison = ev.raison || ''; c.analyseLe = horo(); c.couverture = ev.couverture;
    c.transcription = ev.transcription || ''; c.vu = false; c.vuLe = ''; c.aVerifier = ev.a_verifier || [];
    c.decision = null; c.commentaire = ''; c.decisionLe = '';
    var n = c.changements.length;
    hist(c, c.etat === 'conforme' ? 'Analyse : conforme à la version validée'
          : c.etat === 'modifie' ? 'Analyse : modifié après validation — ' + n + ' changement(s) : ' + c.changements.map(function(x){ return x.article; }).join(' ; ')
          : 'Analyse : vérification impossible — ' + c.raison);
    if(c.etat === 'modifie' && window.__notifier)
      window.__notifier('jur', {k: 'wa', t: 'Attention : le contrat ' + c.titre + ' signé et cacheté n\'est pas identique à la version que vous avez validée le ' + (c.valideLe || '—') + '. ' + n + ' changement(s) détecté(s).',
                                d: c.ref + ' · cliquez pour comparer les deux versions', go: 's15', ref: c.ref, conf: 1});
    if(c.etat === 'illisible' && window.__notifier)
      window.__notifier('jur', {k: 'wa', t: 'Vérification impossible — contrôle manuel nécessaire : ' + c.titre,
                                d: c.ref + ' · ' + (c.raison || 'le fichier signé n’a pas pu être lu'), go: 's15', ref: c.ref, conf: 1});
    rafraichir();
  };
  /* Mr.SOUSSI a ouvert la comparaison : l'alerte du bandeau est traitée (il n'a pas de décision à prendre) */
  P.IA.conformiteVue = function(ev){
    var c = CONF[ev.ref]; if(!c || c.vu) return;
    c.vu = true; c.vuLe = horo();
    hist(c, 'Comparaison consultée par Mr.SOUSSI');
    rafraichir();
  };
  var LIB_DEC = {accepte: 'Changements acceptés', correction: 'Correction demandée', refuse: 'Contrat signé refusé'};
  P.IA.conformiteDecision = function(ev){
    var c = CONF[ev.ref];
    if(!c) c = CONF[ev.ref] = {ref: ev.ref, etat: 'illisible', titre: ev.titre || ev.ref, raison: ev.raison || 'Aucune analyse de conformité pour ce dépôt.',
                               valideLe: ev.valideLe || '', nom: ev.nom || '', depotLe: ev.depotLe || '', proprio: ev.proprio || '', changements: [], historique: []};
    c.decision = ev.decision; c.commentaire = ev.commentaire || ''; c.decisionLe = horo(); c.decisionPar = 'Mr.SOUSSI';
    hist(c, 'Décision de Mr.SOUSSI : ' + (LIB_DEC[ev.decision] || ev.decision) + (c.commentaire ? ' — « ' + c.commentaire + ' »' : ''));
    if(window.__notifier)
      window.__notifier('gerant', {k: ev.decision === 'accepte' ? 'ok' : 'wa', user: c.proprio || undefined,
        t: (ev.decision === 'accepte' ? 'Contrat signé accepté par Mr.SOUSSI — ' : ev.decision === 'correction' ? 'Correction demandée par Mr.SOUSSI — ' : 'Contrat signé refusé par Mr.SOUSSI — ') + c.titre,
        d: c.ref + (c.commentaire ? ' · « ' + c.commentaire + ' »' : ''), go: 's15', ref: c.ref});
    rafraichir();
  };

  /* ---------- dépôt sans analyse (fichier non reçu, analyse interrompue) : contrôle manuel ---------- */
  var DEPUIS = 1794329500000;                       /* mise en service du contrôle de conformité */
  var PRESENT = {}, VU = {};                                 /* url du fichier → true / false (vérifié auprès du serveur) */
  /* adresse affichable du fichier signé : l'aperçu du serveur (jamais le .docx brut, que le navigateur téléchargerait) */
  window.__apercuSigne = function(ref, x){
    var id = idDe(x) || idDe(window.__signeDe && window.__signeDe(ref));
    if(id) return /^image\//.test(x.type || '') || /\.(jpe?g|png)$/i.test(x.nom || '') ? '/api/fichiers/' + encodeURIComponent(id) : '/api/fichiers/' + encodeURIComponent(id) + '/apercu';
    return /\.pdf$/i.test(x.nom || '') || /^image\//.test(x.type || '') ? x.url : 'about:blank';
  };
  function idDe(s){ if(s && s.__id) return s.__id; var m = /^\/api\/fichiers\/([^?#]+)/.exec((s && s.url) || ''); return m ? decodeURIComponent(m[1]) : ''; }
  /* le fichier signé est rattaché au contrat par son identifiant serveur (événement « signé ») */
  var _signe = P.IA.signe;
  P.IA.signe = function(ev){ var r = _signe.apply(this, arguments); var s = window.__signeDe && window.__signeDe(ev.ref); if(s && ev.fichier) s.__id = ev.fichier; return r; };
  function verifierPresence(s){
    var id = idDe(s); if(!id || P.rejeu) return;
    if(PRESENT.hasOwnProperty(id) && !(PRESENT[id] === false && Date.now() - (VU[id] || 0) > 20000)) return;   /* absent : on revérifie toutes les 20 s */
    VU[id] = Date.now(); if(PRESENT[id] !== false) PRESENT[id] = null;
    fetch('/api/fichiers/' + encodeURIComponent(id), {cache: 'no-store'}).then(function(r){ PRESENT[id] = r.ok; decorer(); }, function(){ delete PRESENT[id]; });
  }
  function sansAnalyse(ref){
    var s = window.__signeDe && window.__signeDe(ref);
    if(!s || CONF[ref] || !(s.t >= DEPUIS)) return null;
    verifierPresence(s);
    var id = idDe(s), present = id ? PRESENT[id] : null;
    var f0 = trouver(ref);
    return {ref: ref, etat: 'illisible', sansAnalyse: true, titre: (f0 && f0.row[1]) || s.titre || ref, nom: s.nom, depotLe: s.quand, valideLe: valideLe(ref),
            proprio: s.proprio || s.par || '', fichier: present ? id : '', changements: [], historique: [{quand: s.quand, quoi: 'Dépôt du fichier signé « ' + (s.nom || '') + ' » — aucune analyse de conformité'}],
            raison: present === false ? 'Le fichier signé n’est pas arrivé sur le serveur au moment du dépôt (serveur arrêté ou connexion coupée) : demandez à l’utilisateur de le déposer à nouveau avec « Remplacer ».'
                  : 'Aucune analyse de conformité n’a été faite pour ce dépôt.' + (present ? ' Vous pouvez la lancer maintenant.' : '')};
  }
  function etatDe(ref){ return CONF[ref] || sansAnalyse(ref); }

  /* ---------- état affiché ---------- */
  function etiquettes(c){
    var b = function(cl, t){ return '<span class="pont-cf ' + cl + '">' + esc(t) + '</span>'; };
    if(c.etat === 'analyse') return b('cf-gris', 'Vérification de conformité en cours…');
    var sgv = c.signature === 'indetermine' ? b('cf-orange', 'Signature et cachet à vérifier manuellement') : '';
    if(c.etat === 'conforme') return (sgv || b('cf-vert', 'Conforme à la version validée')) + (sgv && c.vu ? b('cf-gris', 'Consulté par Mr.SOUSSI') : '');
    var h = c.etat === 'modifie' ? b('cf-rouge', 'Modifié après validation') : b('cf-orange', 'Vérification impossible — contrôle manuel nécessaire');
    return h + sgv + (c.vu ? b('cf-gris', 'Consulté par Mr.SOUSSI') : '');
  }
  function enAttente(c){ return c && (c.etat === 'modifie' || c.etat === 'illisible' || (c.signature === 'indetermine' && c.etat !== 'analyse')) && !c.vu; }
  function decorer(){
    var corps = document.getElementById('sgBody'); if(!corps) return;
    corps.querySelectorAll('tr[data-sg]').forEach(function(tr){
      var ref = tr.dataset.sg, c = etatDe(ref), s = window.__signeDe && window.__signeDe(ref);
      var td = tr.children[6], act = tr.lastElementChild && (tr.lastElementChild.querySelector('.row') || tr.lastElementChild);
      var z = td && td.querySelector('[data-pont-cfz]');
      var cle = c && s ? c.etat + '|' + (c.vu ? 'vu' : '') + '|' + c.historique.length + '|' + (c.signature || '') + '|' + (c.sansAnalyse ? 'sa' + c.fichier : '') : '';
      if(!cle){ if(z) z.remove(); tr.removeAttribute('data-pont-cfet'); var bb = act && act.querySelector('[data-pont-cfvoir]'); if(bb) bb.remove(); return; }
      var et = c.etat === 'conforme' && c.signature !== 'indetermine' ? 'ok' : c.etat === 'analyse' ? 'analyse' : 'alerte';
      if(tr.getAttribute('data-pont-cfet') !== et) tr.setAttribute('data-pont-cfet', et);
      if(!z){ z = document.createElement('div'); z.setAttribute('data-pont', ''); z.setAttribute('data-pont-cfz', ''); z.className = 'pont-cfz'; td.appendChild(z); }
      if(z.getAttribute('data-k') !== cle){
        z.setAttribute('data-k', cle);
        z.innerHTML = etiquettes(c);
      }
      var bt = act && act.querySelector('[data-pont-cfvoir]'), lib = c.etat === 'conforme' && c.signature !== 'indetermine' ? 'Contrôle de conformité' : 'Voir les deux versions';
      if(act && c.etat !== 'analyse' && !bt){
        bt = document.createElement('button'); bt.setAttribute('data-pont', ''); bt.setAttribute('data-pont-cfvoir', ref);
        act.insertBefore(bt, act.firstChild);
      }
      if(bt){ var cl = 'btn sm' + (jur() && enAttente(c) ? ' p' : ''); if(bt.className !== cl) bt.className = cl; if(bt.textContent !== lib) bt.textContent = lib; }
    });
    banniere();
  }
  /* bandeau d'alerte chez Mr.SOUSSI : « Contrats signés » et « À traiter » */
  function banniere(){
    var refs = Object.keys(CONF); if(P.signesRefs) P.signesRefs().forEach(function(r){ if(refs.indexOf(r) < 0) refs.push(r); });
    var l = jur() ? refs.map(etatDe).filter(function(c){ return c && enAttente(c) && window.__signeDe && window.__signeDe(c.ref); }) : [];
    var html = l.map(function(c){
      var n = c.changements.length;
      return '<div class="pont-cfb-l"><span class="pont-cfb-i">!</span><span class="pont-cfb-t">' + (c.etat === 'conforme' && c.signature === 'indetermine'
        ? '<b>Signature et cachet à vérifier manuellement :</b> ' + esc(c.titre) + ' (' + esc(c.signatureDetail || 'présence non déterminée') + ')'
        : c.etat === 'modifie'
        ? '<b>Attention :</b> le contrat <b>' + esc(c.titre) + '</b> signé et cacheté n\'est pas identique à la version que vous avez validée le ' + esc(c.valideLe || '—') + '. ' + n + ' changement(s) détecté(s).'
        : '<b>Vérification impossible — contrôle manuel nécessaire :</b> ' + esc(c.titre) + ' (' + esc(c.raison || 'fichier illisible') + ')')
        + '</span><button class="btn sm p" data-pont-cfvoir="' + esc(c.ref) + '">Voir les deux versions</button></div>';
    }).join('');
    [['s15', '#sgCard'], ['s10', null]].forEach(function(x){
      var sec = document.getElementById(x[0]); if(!sec) return;
      var b = sec.querySelector(':scope > [data-pont-cfb]');
      if(!html){ if(b) b.remove(); return; }
      if(!b){
        b = document.createElement('div'); b.setAttribute('data-pont', ''); b.setAttribute('data-pont-cfb', ''); b.className = 'pont-cfb';
        var avant = x[1] ? sec.querySelector(':scope > ' + x[1]) : (sec.querySelector(':scope > .ph') || {}).nextElementSibling;
        if(avant) sec.insertBefore(b, avant); else sec.appendChild(b);
      }
      if(b.__html !== html){ b.innerHTML = html; b.__html = html; }
    });
  }
  function rafraichir(){ if(!P.rejeu) decorer(); }
  setInterval(function(){ if(!P.rejeu) decorer(); }, 1000);

  /* ---------- différences mot à mot ---------- */
  function mots(t){ return String(t || '').split(/(\s+)/).filter(function(x){ return x !== ''; }); }
  function norm(w){ return w.toLowerCase().replace(/[.,;:!?«»"'’()]/g, ''); }
  function diff(a, b){
    var A = mots(a), B = mots(b), wa = [], wb = [];
    A.forEach(function(w, i){ if(/\S/.test(w)) wa.push(i); });
    B.forEach(function(w, i){ if(/\S/.test(w)) wb.push(i); });
    var n = wa.length, m = wb.length;
    var ka = {}, kb = {};
    if(n * m <= 1500000){
      var L = []; for(var i = 0; i <= n; i++){ L.push(new Uint16Array(m + 1)); }
      for(i = n - 1; i >= 0; i--) for(var j = m - 1; j >= 0; j--)
        L[i][j] = norm(A[wa[i]]) === norm(B[wb[j]]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      i = 0; j = 0;
      while(i < n && j < m){
        if(norm(A[wa[i]]) === norm(B[wb[j]])){ ka[wa[i]] = kb[wb[j]] = 1; i++; j++; }
        else if(L[i + 1][j] >= L[i][j + 1]) i++; else j++;
      }
    }
    var rendre = function(T, k, cl){ return T.map(function(w, i){ return /\S/.test(w) && !k[i] ? '<mark class="' + cl + '">' + esc(w) + '</mark>' : esc(w); }).join(''); };
    return {a: rendre(A, ka, 'cf-sup'), b: rendre(B, kb, 'cf-aj')};
  }

  /* ---------- vue côte à côte et décision ---------- */
  function ouvrir(ref){
    var c = etatDe(ref); if(!c) return;
    var old = document.getElementById('pontConf'); if(old) old.remove();
    var n = c.changements.length;
    var alerte = c.etat === 'modifie'
      ? '<div class="pont-cf-al rouge"><b>Attention :</b> le contrat ' + esc(c.titre) + ' signé et cacheté n\'est pas identique à la version que vous avez validée le ' + esc(c.valideLe || '—') + '. ' + n + ' changement(s) détecté(s).</div>'
      : c.etat === 'illisible' ? '<div class="pont-cf-al orange"><b>Vérification impossible — contrôle manuel nécessaire.</b> ' + esc(c.raison || '') + '</div>'
      : c.etat === 'conforme' && c.signature === 'indetermine' ? '<div class="pont-cf-al orange"><b>Signature et cachet à vérifier manuellement.</b> ' + esc(c.signatureDetail || '') + ' Le contenu ne présente aucun changement réel par rapport à la version validée.</div>'
      : c.etat === 'conforme' ? '<div class="pont-cf-al vert"><b>Conforme à la version validée.</b> Aucun changement réel des clauses ou des conditions entre la version validée et le contrat signé.</div>'
      : '<div class="pont-cf-al">Vérification en cours…</div>';
    var resume = n ? '<div class="pont-cf-h">Résumé des changements (du plus important au moins important)</div><ol class="pont-cf-res">' + c.changements.map(function(x, k){
        return '<li><a href="#" data-cfaller="' + k + '"><b>' + esc(x.article) + '</b></a> <span class="pont-cf-tag i' + x.importance + '">' + esc(CAT[x.categorie] || x.categorie) + '</span> <span class="pont-cf-tag">' + esc(NAT[x.nature] || x.nature) + '</span> — ' + esc(x.explication) + '</li>';
      }).join('') + '</ol>' : '';
    var details = c.changements.map(function(x, k){
      var d = diff(x.texte_valide, x.texte_signe);
      return '<div class="pont-cf-ch" id="pontCfCh' + k + '"><div class="pont-cf-cht"><b>' + esc(x.article) + '</b> <span class="pont-cf-tag i' + x.importance + '">' + esc(CAT[x.categorie] || x.categorie) + '</span> <span class="pont-cf-tag">' + esc(NAT[x.nature] || x.nature) + '</span></div>'
        + '<div class="pont-cf-2"><div><div class="pont-cf-lab">Version validée</div><div class="pont-cf-tx">' + (x.texte_valide ? d.a : '<i class="mut">— clause absente de la version validée —</i>') + '</div></div>'
        + '<div><div class="pont-cf-lab">Version signée</div><div class="pont-cf-tx">' + (x.texte_signe ? d.b : '<i class="mut">— clause absente du contrat signé —</i>') + '</div></div></div>'
        + '<div class="pont-cf-ex">' + esc(x.explication) + '</div></div>';
    }).join('');
    var dec = '';
    if(c.signature === 'indetermine' && c.etat !== 'conforme') dec += '<div class="pont-cf-al orange" style="margin-top:12px"><b>Signature et cachet à vérifier manuellement.</b> ' + esc(c.signatureDetail || '') + '</div>';
    var av = c.aVerifier || [];
    if(av.length) dec += '<div class="pont-cf-h">À vérifier — différences douteuses, sans alerte (' + av.length + ')</div>' + av.map(function(x){
        var dd = diff(x.texte_valide, x.texte_signe);
        return '<div class="pont-cf-ch pont-cf-av"><div class="pont-cf-cht"><b>' + esc(x.article) + '</b> <span class="pont-cf-tag">À vérifier</span></div>'
          + (x.texte_valide || x.texte_signe ? '<div class="pont-cf-2"><div><div class="pont-cf-lab">Version validée</div><div class="pont-cf-tx">' + (x.texte_valide ? dd.a : '<i class="mut">—</i>') + '</div></div>'
          + '<div><div class="pont-cf-lab">Version signée</div><div class="pont-cf-tx">' + (x.texte_signe ? dd.b : '<i class="mut">—</i>') + '</div></div></div>' : '')
          + '<div class="pont-cf-ex">' + esc(x.explication) + '</div></div>';
      }).join('');
    if(c.sansAnalyse && c.fichier && jur())
      dec = '<div class="row" style="margin-top:12px"><button class="btn sm p" data-cflancer>Lancer la vérification maintenant</button></div>' + dec;
    var m = document.createElement('div'); m.id = 'pontConf'; m.setAttribute('data-pont', ''); m.setAttribute('data-ref', ref);
    m.innerHTML = '<div class="pont-cf-box" role="dialog" aria-modal="true"><div class="pont-cf-top"><div><div class="tk">CONTRÔLE DE CONFORMITÉ — ' + esc(c.ref) + '</div><b style="font-size:15px">' + esc(c.titre) + '</b>'
      + '<div class="mut" style="font-size:12px;margin-top:3px">Validé le ' + esc(c.valideLe || '—') + ' · fichier signé « ' + esc(c.nom || '') + ' » déposé le ' + esc(c.depotLe || '—') + (c.analyseLe ? ' · analysé le ' + esc(c.analyseLe) : '') + '</div></div>'
      + '<button class="btn sm" data-cffermer>Fermer</button></div><div class="pont-cf-corps">' + alerte + (c.resume && c.etat !== 'conforme' ? '<p class="mut" style="margin:8px 0 0;font-size:12.5px">' + esc(c.resume) + '</p>' : '')
      + resume + (n ? '<div class="pont-cf-h">Les changements, côte à côte — version validée à gauche, version signée à droite</div>' + details : '') + dec
      + '<div class="pont-cf-h">Les deux contrats complets — validé à gauche, signé et cacheté à droite</div>'
      + '<div class="pont-cf-2 pont-cf-complet"><div><div class="pont-cf-lab">Contrat validé par Mr.SOUSSI' + (c.valideLe ? ' le ' + esc(c.valideLe) : '') + '</div><div class="pont-cf-doc" data-cf-gauche></div></div>'
      + '<div><div class="pont-cf-lab">Contrat signé et cacheté déposé' + (c.proprio ? ' par ' + esc(c.proprio) : '') + '</div>'
      + '<div class="pont-cf-outils" data-cf-outils></div><div class="pont-cf-doc" data-cf-droite><i class="mut">Lecture du fichier signé…</i></div></div></div>'
      + '<div class="pont-cf-h">Historique</div><ul class="pont-cf-hist">' + c.historique.map(function(h){ return '<li><span class="mut">' + esc(h.quand) + '</span> — ' + esc(h.quoi) + '</li>'; }).join('') + '</ul></div></div>';
    document.body.appendChild(m);
    complets(m, c);
    /* Mr.SOUSSI a vu l'alerte : elle quitte le bandeau (rien à décider) */
    if(jur() && CONF[ref] && enAttente(CONF[ref]) && P.enSession()) P.enregistrerIA('conformiteVue', {ref: ref}, P.contexte());
  }
  /* les deux contrats complets, passages modifiés surlignés */
  function surligner(html, extraits, cl){
    extraits.forEach(function(t){
      String(t || '').split(/\[\s*(?:\.\.\.|…)\s*\]/).forEach(function(bout){
        bout = bout.trim(); if(bout.length < 12) return;
        var e = esc(bout); if(html.indexOf(e) >= 0) html = html.split(e).join('<mark class="' + cl + '">' + e + '</mark>');
      });
    });
    return html;
  }
  function complets(m, c){
    var g = m.querySelector('[data-cf-gauche]'), d = m.querySelector('[data-cf-droite]'); if(!g || !d) return;
    var val = versionValidee(c.ref);
    g.innerHTML = val.length ? surligner(val.map(function(a){ return '<p class="pont-cf-art"><b>' + esc(a.t) + '</b></p>' + a.x.split('\n').map(function(x){ return '<p>' + esc(x) + '</p>'; }).join(''); }).join(''),
                                         c.changements.map(function(x){ return x.texte_valide; }), 'cf-sup')
                             : '<i class="mut">La version validée de ce contrat est introuvable.</i>';
    var s = window.__signeDe && window.__signeDe(c.ref), id = idDe(s);
    var montrer = function(t){
      d.innerHTML = surligner(t.split(/\n+/).filter(function(x){ return x.trim(); }).map(function(x){ return '<p>' + esc(x) + '</p>'; }).join(''),
                              c.changements.map(function(x){ return x.texte_signe; }), 'cf-aj');
    };
    var outils = m.querySelector('[data-cf-outils]'), nomF = (s && s.nom) || c.nom || 'contrat-signe', quand = (s && s.quand) || c.depotLe || '';
    var lienDl = id ? '/api/fichiers/' + encodeURIComponent(id) : (s && s.url) || '';
    var info = function(raison){
      d.innerHTML = '<div class="pont-cf-al orange"><b>Aperçu impossible</b> — ' + esc(raison) + '</div>'
        + '<p style="margin:10px 0 4px"><b>' + esc(nomF) + '</b></p><p class="mut" style="margin:0 0 10px">Déposé le ' + esc(quand || '—') + '</p>'
        + (lienDl ? '<a class="btn sm p" href="' + esc(lienDl) + '" download="' + esc(nomF) + '">Télécharger le fichier signé</a>' : '');
    };
    if(outils) outils.innerHTML = (id ? '<button class="btn sm" data-cf-vue="apercu">Aperçu du fichier</button><button class="btn sm" data-cf-vue="texte">Texte avec les changements surlignés</button>' : '')
      + (lienDl ? '<a class="btn sm p" href="' + esc(lienDl) + '" download="' + esc(nomF) + '">Télécharger le fichier signé</a>' : '');
    var apercu = function(){
      if(!id){ info('le fichier n’est pas rattaché à un fichier enregistré sur le serveur.'); return; }
      d.classList.add('pont-cf-ifr');
      d.innerHTML = '<iframe title="Aperçu du contrat signé" src="/api/fichiers/' + encodeURIComponent(id) + '/apercu"></iframe>';
    };
    m.__cfVue = function(v){ d.classList.remove('pont-cf-ifr'); if(v === 'apercu') apercu(); else texteSigne(); };
    var texteSigne = function(){
      if(c.transcription){ montrer(c.transcription); return; }
      if(!id){ info('le fichier n’est pas rattaché à un fichier enregistré sur le serveur.'); return; }
      fetch('/api/fichiers/' + encodeURIComponent(id) + '/texte', {cache: 'no-store'}).then(function(r){ return r.json().then(function(j){ return {ok: r.ok, j: j}; }); })
        .then(function(x){
          if(!x.ok){ info('fichier introuvable sur le serveur.'); return; }
          if(x.j.texte && x.j.texte.trim()){ montrer(x.j.texte); return; }
          if(x.j.scan){ apercu(); return; }
          info(x.j.erreur || 'format non prévisualisable.');
        }, function(){ info('le serveur ne répond pas.'); });
    };
    if(!id){ info('le fichier n’est pas rattaché à un fichier enregistré sur le serveur.'); return; }
    fetch('/api/fichiers/' + encodeURIComponent(id) + '/texte', {cache: 'no-store'}).then(function(r){
      if(r.status === 404){ info('fichier introuvable sur le serveur (il n’est pas arrivé au moment du dépôt).'); if(outils) outils.innerHTML = ''; return; }
      apercu();
    }, function(){ info('le serveur ne répond pas.'); });
    return;
    fetch('/api/fichiers/' + encodeURIComponent(id) + '/texte', {cache: 'no-store'}).then(function(r){ return r.json().then(function(j){ return {ok: r.ok, j: j}; }); })
      .then(function(x){
        if(!x.ok){ d.innerHTML = '<i class="mut">Le fichier signé n’est pas arrivé sur le serveur.</i>'; return; }
        if(x.j.texte && x.j.texte.trim()){ montrer(x.j.texte); return; }
        d.innerHTML = '<i class="mut">' + (x.j.scan ? 'Document scanné : son texte n’est pas lisible directement ici.' : esc(x.j.erreur || 'Texte non lisible.'))
          + '</i><div style="margin-top:8px"><button class="btn sm" data-cf-voirsigne>Ouvrir le fichier signé</button></div>';
      }, function(){ d.innerHTML = '<i class="mut">Lecture du fichier signé impossible.</i>'; });
  }
  document.addEventListener('click', function(e){
    if(!e.target.closest) return;
    var v = e.target.closest('[data-pont-cfvoir]');
    if(v){ e.preventDefault(); ouvrir(v.getAttribute('data-pont-cfvoir')); return; }
    var box = e.target.closest('#pontConf'); if(!box) return;
    if(e.target.closest('[data-cffermer]') || e.target === box){ box.remove(); return; }
    if(e.target.closest('[data-cf-voirsigne]')){
      var rv = box.getAttribute('data-ref'), bv = document.querySelector('#sgBody tr[data-sg="' + rv + '"] [data-sgvoir]');
      if(bv){ box.remove(); bv.click(); }
      return;
    }
    var vb = e.target.closest('[data-cf-vue]'); if(vb){ if(box.__cfVue) box.__cfVue(vb.getAttribute('data-cf-vue')); return; }
    var al = e.target.closest('[data-cfaller]');
    if(al){ e.preventDefault(); var cible = document.getElementById('pontCfCh' + al.dataset.cfaller); if(cible) cible.scrollIntoView({behavior: 'smooth', block: 'start'}); return; }
    if(e.target.closest('[data-cflancer]') && P.enSession()){
      var rl = box.getAttribute('data-ref'), cl = etatDe(rl), sl = window.__signeDe && window.__signeDe(rl);
      if(cl && cl.fichier && sl){ lancer({ref: rl, fichier: cl.fichier, nom: sl.nom, quand: sl.quand, titre: cl.titre, proprio: cl.proprio}, P.contexte()); box.remove();
        if(window.__toast) window.__toast('<b>' + esc(rl) + '</b> — vérification de conformité lancée.'); }
      return;
    }
    var d = e.target.closest('[data-cfdec]');
    if(d && P.enSession() && jur()){
      var ref = box.getAttribute('data-ref'), com = (document.getElementById('pontCfCom') || {}).value || '';
      com = com.trim();
      if(d.dataset.cfdec === 'correction' && !com){ if(window.__toast) window.__toast('Écrivez un commentaire pour expliquer la correction demandée.'); document.getElementById('pontCfCom').focus(); return; }
      var cd = etatDe(ref) || {};
      P.enregistrerIA('conformiteDecision', {ref: ref, decision: d.dataset.cfdec, commentaire: com, titre: cd.titre, raison: cd.sansAnalyse ? cd.raison : undefined, valideLe: cd.valideLe, nom: cd.nom, depotLe: cd.depotLe, proprio: cd.proprio}, P.contexte());
      if(window.__toast) window.__toast('<b>' + esc(ref) + '</b> — ' + esc(LIB_DEC[d.dataset.cfdec]) + '.');
      ouvrir(ref);
    }
  });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape'){ var b = document.getElementById('pontConf'); if(b) b.remove(); } });
  /* ---------- dépôt : la signature et le cachet sont vérifiés avant de classer le contrat ----------
     Le bouton d'origine (« Enregistrer le contrat signé ») est remplacé par un bouton de vérification ;
     si le document porte signature et cachet (ou si l'IA ne peut pas trancher), le bouton d'origine
     est cliqué comme un geste ordinaire et tout le circuit continue ; sinon le dépôt est refusé. */
  var MSG_SANS = 'Ce document ne porte pas de signature et/ou de cachet. Déposez le contrat signé et cacheté par les deux parties.';
  function boutonsVerif(){
    var pan = document.querySelector('#sgBody tr.sgdep'), orig = pan && pan.querySelector('[data-sgok]');
    if(orig && !pan.querySelector('[data-pont-sgverif]')){
      var b = document.createElement('button'); b.className = orig.className; b.setAttribute('data-pont', ''); b.setAttribute('data-pont-sgverif', 'ligne');
      b.innerHTML = orig.innerHTML; orig.parentNode.insertBefore(b, orig);
    }
    var enr = document.getElementById('sgEnr');
    if(enr && !document.querySelector('[data-pont-sgverif="form"]')){
      var b2 = document.createElement('button'); b2.className = enr.className; b2.setAttribute('data-pont', ''); b2.setAttribute('data-pont-sgverif', 'form');
      b2.innerHTML = enr.innerHTML; enr.parentNode.insertBefore(b2, enr);
    }
  }
  setInterval(function(){ if(!P.rejeu) boutonsVerif(); }, 400);
  document.addEventListener('change', function(e){ if(e.target && e.target.id === 'sgFile') P.vraiSetTimeout(boutonsVerif, 60); }, true);
  function messageDepot(zone, html, cl){
    var m = zone.querySelector('[data-pont-sgmsg]');
    if(!m){ m = document.createElement('div'); m.setAttribute('data-pont', ''); m.setAttribute('data-pont-sgmsg', ''); zone.appendChild(m); }
    m.className = 'pont-cf-al ' + (cl || ''); m.style.marginTop = '10px'; m.style.width = '100%'; m.innerHTML = html;
  }
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('[data-pont-sgverif]'); if(!b || P.rejeu || !P.enSession()) return;
    e.preventDefault();
    var form = b.getAttribute('data-pont-sgverif') === 'form';
    var orig = form ? document.getElementById('sgEnr') : (b.closest('tr.sgdep') || document).querySelector('[data-sgok]');
    var zone = form ? (document.getElementById('sgForm') || b.parentNode) : (b.closest('td') || b.parentNode);
    var inp = document.getElementById('sgFile'), pf = inp && inp.__pontFichiers, meta = pf && pf.meta && pf.meta[0];
    if(!orig) return;
    if(!meta){ orig.click(); return; }          /* pas de fichier choisi : la maquette dit quoi faire */
    if(b.disabled) return;
    b.disabled = true; var lib = b.innerHTML; b.innerHTML = 'Vérification de la signature et du cachet…';
    messageDepot(zone, 'L’assistant vérifie que le document porte bien la signature et le cachet…', '');
    var fin = function(){ b.disabled = false; b.innerHTML = lib; };
    (pf.pret || Promise.resolve()).then(function(){
      return fetch('/api/ia/signature', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fichier: meta.id})}).then(function(r){ return r.json(); });
    }).then(function(r){
      fin();
      if(r.statut === 'absent'){
        messageDepot(zone, '<b>' + esc(MSG_SANS) + '</b>' + (r.detail ? '<br>' + esc(r.detail) : ''), 'rouge');
        if(window.__toast) window.__toast('<b>Dépôt refusé</b> — ' + esc(MSG_SANS));
        return;
      }
      SIGCHECK[meta.id] = {statut: r.statut === 'present' ? 'present' : 'indetermine', detail: r.detail || ''};
      var m = zone.querySelector('[data-pont-sgmsg]'); if(m) m.remove();
      if(r.statut !== 'present' && window.__toast) window.__toast('Signature et cachet à vérifier manuellement : Mr.SOUSSI est prévenu.');
      var ev = new MouseEvent('click', {bubbles: true, cancelable: true, view: window}); ev.__pontTest = true; orig.dispatchEvent(ev);
    }, function(){
      fin();
      messageDepot(zone, 'La vérification de la signature et du cachet n’a pas pu se faire (serveur injoignable). Réessayez dans un instant.', 'orange');
    });
  }, true);

  document.addEventListener('click', function(e){
    var v = e.target.closest && e.target.closest('#sgBody [data-sgvoir]'); if(!v || P.rejeu) return;
    var ref = v.closest('tr[data-sg]').dataset.sg, s = window.__signeDe && window.__signeDe(ref), id = idDe(s); if(!id) return;
    fetch('/api/fichiers/' + encodeURIComponent(id), {cache: 'no-store'}).then(function(r){
      if(r.ok){
        var vb0 = document.querySelector('#sgVue .sgvb'); if(!vb0) return;
        var img = /^image\//.test(s.type || '') || /\.(jpe?g|png)$/i.test(s.nom || '');
        vb0.innerHTML = img ? '<img src="/api/fichiers/' + encodeURIComponent(id) + '" alt="' + esc(s.nom) + '">'
                            : '<iframe src="/api/fichiers/' + encodeURIComponent(id) + '/apercu" title="' + esc(s.nom) + '"></iframe>';
        var dl0 = document.querySelector('#sgVue [data-vdl]');
        if(dl0 && !document.querySelector('#sgVue [data-pont-vdl]')){
          var a0 = document.createElement('a'); a0.className = dl0.className; a0.setAttribute('data-pont', ''); a0.setAttribute('data-pont-vdl', '');
          a0.href = '/api/fichiers/' + encodeURIComponent(id); a0.download = s.nom || 'contrat-signe'; a0.textContent = 'Télécharger le fichier signé';
          dl0.parentNode.insertBefore(a0, dl0); dl0.style.display = 'none';
        }
        var on0 = document.querySelector('#sgVue a[target="_blank"]'); if(on0) on0.href = '/api/fichiers/' + encodeURIComponent(id) + (img ? '' : '/apercu');
        return;
      }
      var vb = document.querySelector('#sgVue .sgvb'); if(!vb) return;
      vb.innerHTML = '<div class="pont-cf-al orange" style="margin:24px">Le fichier « ' + esc(s.nom) + ' » n’est pas arrivé sur le serveur au moment du dépôt '
        + '(serveur arrêté ou connexion coupée). Il ne peut pas être affiché : '
        + (jur() ? 'demandez à l’utilisateur de le déposer à nouveau avec « Remplacer ».' : 'déposez-le à nouveau avec « Remplacer ».')
        + '<br>Déposé le ' + esc(s.quand || '—') + '.</div>';
      var dl = document.querySelector('#sgVue [data-vdl]'); if(dl) dl.style.display = 'none';
      var on = document.querySelector('#sgVue a[target="_blank"]'); if(on) on.style.display = 'none';
    });
  });
  /* l'alerte de la cloche ouvre directement la comparaison */
  document.addEventListener('click', function(e){
    var it = e.target.closest && e.target.closest('#bellBox [data-nt]'); if(!it || !window.__notifsDe || P.rejeu) return;   /* un ancien clic rejoué n'ouvre rien */
    var n = (window.__notifsDe() || []).filter(function(x){ return String(x.id) === it.dataset.nt; })[0];
    if(n && n.conf && n.ref){ var ref = n.ref; P.vraiSetTimeout(function(){ ouvrir(ref); }, 250); }
  }, true);
})();
