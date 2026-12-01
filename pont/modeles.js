/* ============================================================
   Contrathèque — Modèles contrat (Mr.SOUSSI) : le fichier Word déposé
   devient le modèle du type pour tout le monde.

   - Déposer / Ajouter le type : le fichier est lu sur le serveur et découpé
     en articles ; ils remplacent les articles du type (window.__CT[i].arts).
     Les utilisateurs, dans « Créer contrat → Rédiger depuis un modèle »,
     partent donc du fichier déposé par Mr.SOUSSI.
   - Supprimer le fichier : le type n'a plus de modèle (0 article) tant
     qu'un autre fichier Word n'est pas déposé.
   - Télécharger modèle contrat (ligne sans fichier) : Mr.SOUSSI choisit le fichier
     Word sur son ordinateur ; il est gardé dans l'application et ne se télécharge pas.

   Le résultat de la lecture est enregistré comme un geste « ia » de type
   « modele » : il est rejoué à l'identique sur tous les postes.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT;
  if(!P) return;
  var $ = function(id){ return document.getElementById(id); };
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var toast = function(m){ if(window.__toast) window.__toast(m); };
  var CT = function(){ return window.__CT || []; };
  var deuxChiffres = function(n){ return (n < 10 ? '0' : '') + n; };
  var dateFr = function(t){ var d = new Date(t); return deuxChiffres(d.getDate()) + '/' + deuxChiffres(d.getMonth() + 1) + '/' + d.getFullYear() + ' à ' + deuxChiffres(d.getHours()) + ':' + deuxChiffres(d.getMinutes()); };

  /* ----------------------------------------------------------------
     Le fichier choisi : identifiant que le pont lui donne à l'envoi
     ---------------------------------------------------------------- */
  var choisis = {};   // id de l'input (mcFichier / mcNewFichier) → {id, nom, type, taille, pret}
  document.addEventListener('change', function(e){
    var t = e.target;
    if(!t || (t.id !== 'mcFichier' && t.id !== 'mcNewFichier')) return;
    var pf = t.__pontFichiers;
    if(pf && pf.meta && pf.meta[0]) choisis[t.id] = {id: pf.meta[0].id, nom: pf.meta[0].nom, type: pf.meta[0].type || '', taille: pf.meta[0].taille || 0, pret: pf.pret};
    else delete choisis[t.id];
  });

  /* ----------------------------------------------------------------
     Déposer / Ajouter le type : après le geste de la maquette,
     le fichier est lu sur le serveur
     ---------------------------------------------------------------- */
  var avant = null;
  document.addEventListener('click', function(e){
    if(!e.target.closest) return;
    var d = e.target.closest('[data-mcdepot]'), n = e.target.closest('[data-mcnewdepot]');
    if(d) avant = {k: 'depot', i: +(($('mcType') || {}).value), off: d.disabled || d.hasAttribute('disabled')};
    else if(n) avant = {k: 'nouveau', nom: (($('mcNewNom') || {}).value || '').trim(), nb: CT().length, off: n.disabled || n.hasAttribute('disabled')};
  }, true);
  document.addEventListener('click', function(e){
    var a = avant; avant = null;
    if(!a || a.off || !P.enSession()) return;
    if(a.k === 'depot'){
      var f = choisis.mcFichier;
      if(!f || isNaN(a.i) || !CT()[a.i]) return;
      delete choisis.mcFichier;
      lire(a.i, f);
    } else {
      var f2 = choisis.mcNewFichier, i = CT().length - 1;
      if(!f2 || CT().length !== a.nb + 1 || !CT()[i] || CT()[i].nom !== a.nom) return;
      delete choisis.mcNewFichier;
      lire(i, f2);
    }
  });

  function lire(i, f){
    var c = CT()[i]; if(!c) return;
    var ctx = P.contexte();
    var attente = P.reflexion ? P.reflexion($('mcBody'), 'Lecture du modèle « ' + f.nom + ' »', ['Envoi du fichier Word au serveur…', 'Lecture du document…', 'Découpage en articles…', 'Mise à jour du modèle « ' + c.nom + ' »…']) : {fin: function(){}};
    (f.pret || Promise.resolve())
      .then(function(){ return fetch('/api/modeles/lire', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fichier: f.id})}); })
      .then(function(r){ return r.json().then(function(d){ if(!r.ok) throw new Error(d.erreur || ('HTTP ' + r.status)); return d; }); })
      .then(function(d){
        attente.fin();
        if(!d.arts || !d.arts.length){ toast('Aucun article reconnu dans « ' + esc(f.nom) + ' » : les articles du type restent inchangés.'); return; }
        P.enregistrerIA('modele', {i: i, nom: c.nom, fichier: f.id, fnom: f.nom, ftype: f.type, ftaille: f.taille,
          arts: d.arts.map(function(x){ return {t: String(x.t || ''), x: String(x.x || '')}; }), methode: d.methode || 'titres', modele: d.modele || ''}, ctx);
        toast('<b>Modèle « ' + esc(c.nom) + ' » mis à jour</b> : ' + d.arts.length + ' article' + (d.arts.length > 1 ? 's' : '') + ' lu' + (d.arts.length > 1 ? 's' : '')
          + ' dans ' + esc(f.nom) + (d.methode === 'ia' ? ' (découpage par l’IA)' : '') + '. Les utilisateurs créent désormais leurs contrats à partir de ce fichier.');
      })
      .catch(function(err){ attente.fin(); toast('Fichier déposé, mais sa lecture a échoué : ' + esc(err.message) + ' — les articles du type restent inchangés.'); });
  }

  /* ----------------------------------------------------------------
     Application (en direct et au rejeu) : les articles du type
     ---------------------------------------------------------------- */
  P.IA.modele = function(ev){
    var c = CT()[ev.i];
    if(!c || (ev.nom && c.nom !== ev.nom)) return;
    window.__MCF = window.__MCF || {}; window.__MCB = window.__MCB || {};
    if(ev.supprime){
      /* le fichier Word disparaît ; le type revient aux clauses du Référentiel (celles d'avant le dépôt) */
      c.arts = c.__artsAvant || c.arts || []; delete c.__artsAvant;
      c.__modele = null; c.__sansModele = {qui: ev.qui || '', quand: dateFr(ev.t)};
      window.__MCF[ev.i] = ''; delete window.__MCB[ev.i];
    } else {
      if(!c.__artsAvant) c.__artsAvant = c.arts || [];
      /* le bloc « Signatures » qui suit le dernier article du Word n'est pas un article : le contrat a déjà le sien */
      c.arts = (ev.arts || []).map(function(a){ return {t: a.t, x: String(a.x || '').split(/\n\s*Signatures\s*(?:\n|$)/i)[0].trim(), s: 'lib v1.0'}; });
      c.__sansModele = null;
      c.__modele = {fichier: ev.fichier, nom: ev.fnom || '', type: ev.ftype || '', taille: ev.ftaille || 0, qui: ev.qui || '', quand: dateFr(ev.t), methode: ev.methode || 'titres'};
      if(!c.fam) c.fam = 'Modèle Word';
      if(!c.role) c.role = 'le Cocontractant';
      if(!c.tiersLong) c.tiersLong = '<b>' + esc(c.tiers && c.tiers !== '—' ? c.tiers : 'Le cocontractant') + '</b>';
      if(ev.fnom) window.__MCF[ev.i] = ev.fnom;
    }
    rafraichir();
  };

  /* la page « Modèles contrat », si elle est affichée, est redessinée par la maquette */
  function rafraichir(){
    var s = $('s16'), nv = document.querySelector('.nv[data-go="s16"]');
    if(s && s.offsetParent && nv) nv.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, view: window}));
  }

  /* ----------------------------------------------------------------
     Dans la liste : un type sans fichier Word n'a que « Télécharger modèle
     contrat » (choisir le fichier Word sur l'ordinateur de Mr.SOUSSI) ;
     un type avec fichier : « Voir contrat » et « Supprimer le fichier ».
     Rien ne se télécharge vers l'ordinateur : le fichier reste dans l'application.
     ---------------------------------------------------------------- */
  function bouton(classe, attr, i, texte, titre){
    var b = document.createElement('button');
    b.className = 'btn sm ' + classe; b.setAttribute('data-pont', ''); b.setAttribute(attr, String(i));
    b.textContent = texte; b.title = titre;
    return b;
  }
  function completer(){
    var body = $('mcBody'); if(!body) return;
    body.querySelectorAll('tr').forEach(function(tr){
      if(tr.hasAttribute('data-pont-mc')) return;
      var b = tr.querySelector('[data-mc]'); if(!b) return;
      var i = +b.dataset.mc, c = CT()[i]; if(!c) return;
      tr.setAttribute('data-pont-mc', '1');
      var cellFichier = tr.children[2], cellActions = tr.children[3];
      if(c.__modele){
        if(cellFichier){
          var info = document.createElement('div'); info.className = 'mut pont-mc-info'; info.setAttribute('data-pont', '');
          info.textContent = 'déposé par ' + c.__modele.qui + ' le ' + c.__modele.quand + (c.__modele.methode === 'ia' ? ' · découpé par l’IA' : '') + ' · conservé dans l’application';
          cellFichier.appendChild(info);
        }
        if(cellActions){
          cellActions.appendChild(document.createTextNode(' '));
          cellActions.appendChild(bouton('pont-mc-suppr', 'data-pont-mcsuppr', i, 'Supprimer le fichier', 'Retire le fichier Word de ce type : il faudra en déposer un autre'));
        }
        return;
      }
      /* aucun fichier Word réellement déposé : la ligne est vide */
      if(cellFichier) cellFichier.innerHTML = '<span class="mut" style="font-size:12px">Aucun fichier déposé</span>'
        + (c.__sansModele ? '<div class="mut pont-mc-info" data-pont>Fichier précédent supprimé par ' + esc(c.__sansModele.qui) + ' le ' + esc(c.__sansModele.quand) + '.</div>' : '');
      if(cellActions){
        cellActions.innerHTML = '';
        cellActions.appendChild(bouton('p', 'data-pont-mcup', i, 'Télécharger modèle contrat', 'Choisir sur votre ordinateur le fichier du modèle (Word, PDF, ODT, RTF, texte ou image) de « ' + c.nom + ' »'));
      }
    });
  }
  var body = $('mcBody');
  if(body) new MutationObserver(completer).observe(body, {childList: true});
  completer();

  /* « Télécharger modèle contrat » : le fichier Word choisi est envoyé et gardé dans l'application */
  document.addEventListener('click', function(e){
    var u = e.target.closest && e.target.closest('[data-pont-mcup]');
    if(!u || !P.enSession()) return;
    var i = +u.dataset.pontMcup; if(!CT()[i]) return;
    var inp = document.createElement('input');
    inp.type = 'file'; inp.setAttribute('data-pont', ''); inp.style.display = 'none';
    inp.addEventListener('change', function(){
      var fic = inp.files && inp.files[0]; inp.remove();
      if(!fic) return;
      var id = P.idFichier();
      lire(i, {id: id, nom: fic.name, type: fic.type || '', taille: fic.size || 0, pret: P.envoyerFichier(id, fic, fic.name)});
    });
    document.body.appendChild(inp);
    if(P.test && P.test.prochainFichier){ var f0 = P.test.prochainFichier; P.test.prochainFichier = null; Object.defineProperty(inp, 'files', {value: [f0]}); inp.dispatchEvent(new Event('change')); }
    else inp.click();
  });

  document.addEventListener('click', function(e){
    var s = e.target.closest && e.target.closest('[data-pont-mcsuppr]');
    if(!s || !P.enSession()) return;
    var i = +s.dataset.pontMcsuppr, c = CT()[i]; if(!c) return;
    if(!s.classList.contains('pont-mc-confirme')){
      s.classList.add('pont-mc-confirme'); s.textContent = 'Confirmer la suppression ?';
      P.vraiSetTimeout(function(){ if(s.isConnected){ s.classList.remove('pont-mc-confirme'); s.textContent = 'Supprimer le fichier'; } }, 6000);
      return;
    }
    P.enregistrerIA('modele', {i: i, nom: c.nom, supprime: true}, P.contexte());
    toast('<b>Fichier Word supprimé</b> pour « ' + esc(c.nom) + ' » : cliquez sur « Télécharger modèle contrat » pour en déposer un autre.');
  });

  /* aucun téléchargement vers l'ordinateur depuis « Modèles contrat » */
  document.addEventListener('click', function(e){
    var d = e.target.closest && e.target.closest('[data-mcdl]');
    if(!d) return;
    e.stopImmediatePropagation(); e.preventDefault();
  }, true);

  /* ----------------------------------------------------------------
     Créer contrat : un type sans modèle le dit à l'utilisateur
     ---------------------------------------------------------------- */
  document.addEventListener('click', function(e){
    var o = e.target.closest && e.target.closest('#a1 .srcopt[data-i]');
    if(!o || !P.enSession()) return;
    var c = CT()[+o.dataset.i];
    if(c && (!c.arts || !c.arts.length)) toast('Aucune clause pour « ' + esc(c.nom) + ' » : Mr.SOUSSI doit d’abord en ajouter dans le Référentiel ou déposer un fichier Word dans « Modèles contrat ».');
  });

  /* ----------------------------------------------------------------
     Référentiel : confirmation après chaque ajout, modification ou
     suppression de clause (seulement chez la personne qui fait le geste)
     ---------------------------------------------------------------- */
  var empreintes = function(){ return CT().map(function(c){ return JSON.stringify((c.arts || []).map(function(a){ return [a.t, a.x]; })); }); };
  document.addEventListener('click', function(e){
    if(!(e.isTrusted || e.__pontTest) || P.rejeu || !P.enSession()) return;
    var b = e.target.closest && e.target.closest('#s1 [data-cok], #s1 [data-cmok], .cfm [data-oui]');
    if(!b) return;
    var avantE = empreintes(), avantN = CT().map(function(c){ return (c.arts || []).length; });
    P.vraiSetTimeout(function(){
      var apresE = empreintes(), i;
      for(i = 0; i < apresE.length; i++) if(apresE[i] !== avantE[i]) break;
      var c = CT()[i]; if(!c) return;
      var n = (c.arts || []).length, quoi = n > avantN[i] ? 'Clause ajoutée' : (n < avantN[i] ? 'Clause supprimée' : 'Clause modifiée');
      toast('<b>Clause enregistrée — visible par tous les utilisateurs</b><br>' + quoi + ' dans « ' + esc(c.nom) + ' ». '
        + (quoi === 'Clause supprimée' ? 'Elle est retirée pour tous les utilisateurs et des prochains contrats générés.' : 'Elle reste après déconnexion et sert à la création des contrats.'));
    }, 80);
  }, true);

  /* ----------------------------------------------------------------
     « Créer contrat » suit la liste réelle des types : un type ajouté
     depuis « Modèles contrat » y apparaît, un type disparu n'y reste pas.
     Chaque choix garde son numéro de type (data-i / value) : les gestes
     déjà enregistrés visent toujours le même type.
     ---------------------------------------------------------------- */
  var signature = '';
  /* un type ajouté depuis « Modèles contrat » n'a que son nom, son pôle et ses articles :
     on lui donne les champs qu'attend « Créer contrat » (sinon « Lancer l'analyse » s'arrête net) */
  function completerTypes(){
    CT().forEach(function(c){
      if(!c) return;
      ['tiers', 'site', 'duree', 'montant', 'annexes'].forEach(function(k){ if(c[k] == null || c[k] === '') c[k] = '—'; });
      if(!c.fam) c.fam = 'Modèle Word';
      if(!c.role) c.role = 'le Cocontractant';
      if(!Array.isArray(c.opts)) c.opts = [];
      if(!Array.isArray(c.ecarts)) c.ecarts = [];
      if(!Array.isArray(c.arts)) c.arts = [];
    });
  }
  function synchroniserTypes(){
    completerTypes();
    var L = CT(), col = $('srcCol'); if(!col || !L.length) return;
    var dispo = function(c){ return !!c && (!window.__typeDisponible || window.__typeDisponible(c)); };
    var sig = L.map(function(c){ return c.nom + '|' + (c.pole || '') + '|' + dispo(c); }).join('§') + '#' + col.querySelectorAll('.srcopt').length;
    /* un libellé peut garder l'ancien nom d'un type (liste redessinée ailleurs) : on le remet d'accord avec le type réel */
    var faux = P.enSession() && [].some.call(col.querySelectorAll('.srcopt[data-i]'), function(o){
      var c = L[+o.dataset.i], fn = o.querySelector('.fn');
      return !!c && !!fn && fn.textContent.replace(/^\s*\d+\s*·\s*/, '') !== c.nom;
    });
    if(sig === signature && !faux) return;
    var change = false;
    L.forEach(function(c, i){
      if(col.querySelector('.srcopt[data-i="' + i + '"]')) return;
      var l = document.createElement('label'); l.className = 'srcopt'; l.dataset.i = i;
      l.innerHTML = '<span class="dotr"></span><span><span class="fn">' + (i + 1) + ' · ' + esc(c.nom) + '</span><br><span class="mut" style="font-size:10.5px">' + esc(c.fam || '—') + '</span></span>';
      col.appendChild(l); change = true;
    });
    col.querySelectorAll('.srcopt[data-i]').forEach(function(o){
      var c = L[+o.dataset.i], cache = !dispo(c);
      if(cache !== o.hasAttribute('data-pont-cache')){ change = true; if(cache) o.setAttribute('data-pont-cache', ''); else o.removeAttribute('data-pont-cache'); }
      var m = o.querySelector('.mut'); if(c && m && m.textContent !== (c.fam || '—')) m.textContent = c.fam || '—';
    });
    ['refSel', 'inedSel'].forEach(function(id){
      var s = $(id); if(!s) return;
      L.forEach(function(c, i){
        var o = s.querySelector('option[value="' + i + '"]');
        if(!o){ o = document.createElement('option'); o.value = i; s.appendChild(o); }
        var t = id === 'inedSel' ? (i + 1) + ' · ' + c.nom : c.nom;
        if(o.textContent !== t) o.textContent = t;
        o.hidden = !dispo(c);
      });
      [].slice.call(s.options).forEach(function(o){ if(+o.value >= L.length) o.hidden = true; });
    });
    if(window.__grouperA1) window.__grouperA1();
    col.querySelectorAll('.srcopt[data-i]').forEach(function(o){
      var c = L[+o.dataset.i], fn = o.querySelector('.fn'); if(!c || !fn) return;
      var num = (fn.textContent.match(/^\s*(\d+)\s*·/) || [0, +o.dataset.i + 1])[1];
      if(fn.textContent.replace(/^\s*\d+\s*·\s*/, '') !== c.nom) fn.textContent = num + ' · ' + c.nom;
    });
    var lab = col.closest('.fl'); lab = lab && lab.querySelector('.lab .mut');
    if(lab && window.__nbTypesDisponibles) lab.textContent = window.__nbTypesDisponibles(L) + ' types';
    signature = L.map(function(c){ return c.nom + '|' + (c.pole || '') + '|' + dispo(c); }).join('§') + '#' + col.querySelectorAll('.srcopt').length;
  }
  /* avant chaque clic (en direct comme au rejeu), puis une fois la page à jour */
  document.addEventListener('click', synchroniserTypes, true);
  P.apresRejeu.push(synchroniserTypes);
  (function veille(){ try { if(P.enSession()) synchroniserTypes(); } catch(e){} P.vraiSetTimeout(veille, 2000); })();
  var _modele = P.IA.modele;
  P.IA.modele = function(ev){ _modele(ev); synchroniserTypes(); };

})();
