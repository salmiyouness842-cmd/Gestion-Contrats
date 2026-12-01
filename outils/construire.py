# ============================================================
#  Contrathèque — construit index.html à partir de la maquette
#  L'application EST la maquette : son fichier HTML est repris tel quel,
#  seules trois lignes sont ajoutées pour charger le pont (pont/avant.js,
#  pont/pont.css, pont/pont.js).
#
#  Usage :  python outils/construire.py                      (maquette/maquette.html)
#           python outils/construire.py <nouvelle-maquette.html>   (remplace la maquette)
# ============================================================
import re
import shutil
import sys
import time
from pathlib import Path

for _flux in (sys.stdout, sys.stderr):   # console Windows : accents et émojis
    try:
        _flux.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

ICI = Path(__file__).resolve().parent.parent
SOURCE = ICI / "maquette" / "maquette.html"
CIBLE = ICI / "index.html"


# Points d'accès ajoutés au code de la maquette (sans rien changer à son affichage ni à son comportement) :
# ils permettent au pont de garder, pour chaque utilisateur, son propre espace « Créer contrat »
# (type choisi, articles modifiés, trame…) quand plusieurs personnes travaillent en même temps.
_ACCES = "window.__PONT && window.__PONT.etatLocal && window.__PONT.etatLocal("
PATCHS = [
    # Administration : la liste des utilisateurs, remplacée par les comptes Microsoft et leurs rôles (pont/acces.js)
    ("      if(window.__toast) window.__toast('<b>Accès enregistrés</b> pour ' + U.length + ' utilisateurs. Chacun verra, à sa connexion, uniquement les domaines cochés.');\n    });\n",
     '    if(window.__PONT) window.__PONT.admin = {U: function(){ return U; }, ROLES: ROLES, dessiner: dessiner,\n      remplacer: function(l){ U.length = 0; l.forEach(function(u){ U.push(u); }); dessiner(); }};\n'),
    # « Vider les contrats » : la liste des contrats transférés entre collègues est vidée aussi
    ("    var RECUS = [], ENVOIS = {}, NUM = 140;\n",
     "    if(window.__PONT) window.__PONT.viderTransferts = function(){ RECUS.length = 0; Object.keys(ENVOIS).forEach(function(k){ delete ENVOIS[k]; }); dessiner(); };\n"),
    # retrait d'un contrat signé (contrats de test), appliqué sur tous les postes
    ("    window.__signesNb = function(){ return Object.keys(SIGNES).length; };\n",
     "    if(window.__PONT) window.__PONT.retirerSigne = function(ref){ if(!SIGNES[ref]) return; delete SIGNES[ref]; dessiner(true); };\n"),
    # liste des références des contrats signés (le pont compte et transmet chaque dépôt)
    ("    window.__signesNb = function(){ return Object.keys(SIGNES).length; };\n",
     "    if(window.__PONT) window.__PONT.signesRefs = function(){ return Object.keys(SIGNES); };\n"),
    # contrat signé et cacheté déposé sur un poste : appliqué tel quel sur tous les postes
    ("    window.__signesNb = function(){ return Object.keys(SIGNES).length; };\n",
     "    if(window.__PONT) window.__PONT.deposerSigne = function(o){\n"
     "      var trx = body.querySelector('tr[data-sg=\"' + o.ref + '\"]');\n"
     "      SIGNES[o.ref] = {nom: o.nom, taille: o.taille, url: o.url, type: o.type, quand: o.quand || horo(), par: o.par, t: o.t || Date.now(),\n"
     "                       titre: o.titre || (trx ? txt(trx.children[1]) : o.ref), tiers: o.tiers || (trx ? txt(trx.children[2]) : '—'),\n"
     "                       enreg: o.enreg || (trx ? txt(trx.children[3]) : ''), proprio: (SIGNES[o.ref] && SIGNES[o.ref].proprio) || o.proprio || o.par};\n"
     "      dessiner(true); majAutres(o.ref);\n"
     "    };\n"),
    ("    var rapRegenFait = false;\n",
     "    " + _ACCES + "'creation', function(){ return {MODIF: MODIF, SUPPR: SUPPR, AJOUTS: AJOUTS, nAjout: nAjout, REVU: REVU, idx: idx, "
     "vDone: vDone, vArts: vArts, NUM_X: NUM_X, dernierTrame: dernierTrame, inedCtx: inedCtx, motsVus: motsVus, rapRegenFait: rapRegenFait}; }, "
     "function(o){ MODIF = o.MODIF; SUPPR = o.SUPPR; AJOUTS = o.AJOUTS; nAjout = o.nAjout; REVU = o.REVU; idx = o.idx; vDone = o.vDone; vArts = o.vArts; "
     "NUM_X = o.NUM_X; dernierTrame = o.dernierTrame; inedCtx = o.inedCtx; motsVus = o.motsVus; rapRegenFait = o.rapRegenFait; });\n"
     "    if(window.__PONT) window.__PONT.rendreCreation = {genere: genere, trame: trame, analyse: analyse};\n"),
    ("    var box = document.getElementById('srcHint');\n    if(!box) return;\n    var choisi = null;\n",
     "    " + _ACCES + "'typeChoisi', function(){ return {choisi: choisi}; }, function(o){ choisi = o.choisi; });\n"),
    ("  var courant = null;\n\n  function champs(c)",
     None),
    # l'affichage d'un écran, tel que la maquette le fait
    ("  function showPane(group, pane){\n", None),
    # les écarts d'un contrat fournisseur analysé par l'IA : propres à chaque utilisateur
    ("  var CT = (window.__DOM === 'ass') ? CT_ASS : CT_JUR;\n",
     "  if(window.__PONT){ window.__PONT.EC = EC; " + _ACCES + "'ecarts', function(){ return {e: (window.__CT || CT).map(function(c){ return c.ecarts; })}; }, "
     "function(o){ (window.__CT || CT).forEach(function(c, i){ if(o.e && o.e[i]) c.ecarts = o.e[i]; }); }); }\n"),
]


# États du document « Enchaînement de la Contrathèque » : Signé et cacheté, Reconduit, Résilié, Renégocié.
# (la maquette gardait « Enregistré » après le dépôt du fichier signé, et « Arrêté / À renégocier » à l'échéance)
REMPLACEMENTS = [
    # création assistée par l'IA : la carte « Types de contrat consultés » est masquée (le calcul reste en place)
    ("""        <div class="card">
          <div class="chd" style="padding:12px 16px"><h3 class="cti" style="font-size:13px">Types de contrat consultés</h3>""",
     """        <div class="card" style="display:none">
          <div class="chd" style="padding:12px 16px"><h3 class="cti" style="font-size:13px">Types de contrat consultés</h3>"""),
    # contrat transféré : tout article réécrit (manuellement ou par « Régénérer ») compte comme modifié
    ("""        var nArt = Object.keys(ed).length;
        var arts = r.doc.arts.map(function(a, k){ var e = ed[k], x1 = e ? e.x : brut(remplacer(a.x, r, false)), t1 = e ? e.t : a.t; return {k: k, t0: a.t, x0: a.x, t1: t1, x1: x1, manuel: !!e, chg: !!e || x1 !== a.x || t1 !== a.t}; });""",
     """        var arts = r.doc.arts.map(function(a, k){ var e = ed[k], x1 = e ? e.x : brut(remplacer(a.x, r, false)), t1 = e ? e.t : a.t; return {k: k, t0: a.t, x0: a.x, t1: t1, x1: x1, manuel: !!e, chg: !!e || x1 !== a.x || t1 !== a.t}; });
        var nArt = arts.filter(function(a){ return a.chg; }).length;"""),
    # fiche de validation : section séparée pour l'article issu de la description additionnelle
    ("""            : '')
        + '</div>';
    };""",
     """            : '')
        + (f.descriptif && f.descriptif.t && f.descriptif.t !== 'Aucune description additionnelle' ? '<div class="fsys"><div class="hd" style="color:var(--accent-text)">Résumé séparé de la description additionnelle</div>'
            + '<div class="fsyl" style="display:block;white-space:normal"><b>' + esc(f.descriptif.t || '') + '</b> — '
            + '<span style="font-weight:600;color:' + (f.descriptif.statut === 'critique' ? 'var(--crit-text)' : f.descriptif.statut === 'confirmer' ? 'var(--warn-text)' : 'var(--ok-text)') + '">'
            + (f.descriptif.statut === 'critique' ? 'Point critique' : f.descriptif.statut === 'confirmer' ? 'À confirmer' : 'Conforme') + '</span>'
            + (f.descriptif.d ? '<p style="margin:6px 0 0">' + esc(f.descriptif.d) + '</p>' : '')
            + (f.descriptif.w ? '<p style="margin:6px 0 0"><b>Impact et remarques :</b> ' + esc(f.descriptif.w) + '</p>' : '')
            + '</div></div>' : '')
        + '</div>';
    };"""),
    # transfert d'un contrat : un message vocal peut accompagner le message écrit
    ("""<input class="inp" data-shmsg placeholder="Ex. : même contrat pour ton domaine, change seulement le tiers, le site et le montant." style="width:100%;box-sizing:border-box;font:inherit;color:inherit;background:var(--surface)"></div>'""",
     """<div data-shrow style="display:flex;gap:8px;align-items:center"><span data-shvtag style="display:flex;gap:8px;align-items:center"></span><input class="inp" data-shmsg placeholder="Ex. : même contrat pour ton domaine, change seulement le tiers, le site et le montant." style="flex:1;min-width:0;box-sizing:border-box;font:inherit;color:inherit;background:var(--surface)"><span data-shvact style="display:flex;gap:8px;align-items:center"><button class="btn sm" data-shmic title="Message vocal"><svg class="i" viewBox="0 0 16 16"><use href="#i-mic"/></svg></button></span></div></div>'"""),
    ("""      var ok = e.target.closest('#ceBody [data-shok]');""",
     """      var sm = e.target.closest('#ceBody [data-shmic]');
      if(sm){
        var ps = sm.closest('tr.shp');
        if(ps.__rec){ ps.__rec.stop(); return; }
        if(!navigator.mediaDevices || !window.MediaRecorder){ if(window.__toast) window.__toast('Le microphone n’est pas disponible dans ce navigateur.'); return; }
        navigator.mediaDevices.getUserMedia({audio: true}).then(function(flux){
          var rec = new MediaRecorder(flux), morceaux = [], debut = Date.now();
          rec.ondataavailable = function(ev){ if(ev.data && ev.data.size) morceaux.push(ev.data); };
          rec.onstop = function(){
            flux.getTracks().forEach(function(t){ t.stop(); });
            clearInterval(ps.__minuteur); ps.__rec = null; ps.querySelector('[data-shvact]').innerHTML = micHtml;
            if(ps.__annul){ ps.__annul = false; ps.querySelector('[data-shvtag]').innerHTML = ''; return; }
            var blob = new Blob(morceaux, {type: rec.mimeType || 'audio/webm'});
            ps.__vocal = {url: URL.createObjectURL(blob), duree: (Date.now() - debut) / 1000};
            ps.querySelector('[data-shvtag]').innerHTML = '<audio controls preload="metadata" src="' + ps.__vocal.url + '" style="height:32px"></audio><button class="btn sm g" data-shvdel>Supprimer</button>';
          };
          var micHtml = ps.querySelector('[data-shvact]').innerHTML;
          rec.start(); ps.__rec = rec;
          ps.querySelector('[data-shvact]').innerHTML = '<button class="btn sm g" data-shvnon>Annuler</button>'
            + '<button class="btn sm chat-go" data-shvstop><svg class="i" viewBox="0 0 16 16"><use href="#i-check"/></svg>Terminer et envoyer</button>';
          ps.querySelector('[data-shvtag]').innerHTML = '<div class="rec"><i></i><span>Enregistrement en cours… <b data-shvt>0:00</b></span></div>';
          ps.__minuteur = setInterval(function(){ var t = ps.querySelector('[data-shvt]'); if(t){ var s = Math.round((Date.now() - debut) / 1000); t.textContent = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); } }, 300);
        }).catch(function(){ if(window.__toast) window.__toast('Microphone refusé — autorisez-le dans le navigateur.'); });
        return;
      }
      if(e.target.closest('#ceBody [data-shvdel]')){ var pv = e.target.closest('tr.shp'); pv.__vocal = null; pv.querySelector('[data-shvtag]').innerHTML = ''; return; }
      if(e.target.closest('#ceBody [data-shvstop]')){ var pst = e.target.closest('tr.shp'); if(pst.__rec) pst.__rec.stop(); return; }
      if(e.target.closest('#ceBody [data-shvnon]')){ var pan = e.target.closest('tr.shp'); if(pan.__rec){ pan.__annul = true; pan.__rec.stop(); } return; }
      var ok = e.target.closest('#ceBody [data-shok]');"""),
    ("""        (ENVOIS[ref] = ENVOIS[ref] || []).push({a: a, h: horo()});
        p.remove();""",
     """        (ENVOIS[ref] = ENVOIS[ref] || []).push({a: a, h: horo()});
        var vo = p.__vocal;
        p.remove();"""),
    ("        window.__partagerVers(ref, moi(), msg, a);",
     "        window.__partagerVers(ref, moi(), msg, a, vo);"),
    ("window.__partagerVers = function(ref, de, msg, pour){",
     "window.__partagerVers = function(ref, de, msg, pour, vocal){"),
    ("deja.msg = msg || deja.msg; deja.h = horo();",
     "deja.msg = msg || deja.msg; deja.vocal = vocal || deja.vocal; deja.h = horo();"),
    ("var r = {ref: ref, titre: c.row ? c.row[1] : ref, de: de, msg: msg || '', h: horo(), pour: pour}; initVal(r);",
     "var r = {ref: ref, titre: c.row ? c.row[1] : ref, de: de, msg: msg || '', vocal: vocal || null, h: horo(), pour: pour}; initVal(r);"),
    ("+ (r.msg ? '<div class=\"shm\"><b>' + esc(r.de) + ' :</b> ' + esc(r.msg) + '</div>' : '')",
     "+ (r.msg ? '<div class=\"shm\"><b>' + esc(r.de) + ' :</b> ' + esc(r.msg) + '</div>' : '')\n          + (r.vocal ? '<div class=\"shm\"><b>' + esc(r.de) + ' :</b> <audio controls preload=\"metadata\" onloadedmetadata=\"if(this.duration===Infinity){this.currentTime=1e101;this.ontimeupdate=function(){this.ontimeupdate=null;this.currentTime=0;};}\" src=\"' + r.vocal.url + '\" style=\"height:32px;vertical-align:middle\"></audio> <span>Message vocal' + (r.vocal.duree ? ' · ' + Math.round(r.vocal.duree) + ' s' : '') + '</span></div>' : '')"),
    # message vocal : la zone de saisie reste visible pendant l'enregistrement, et le texte part avec le vocal
    ("""        var zone = host.querySelector('.chat-i');
        zone.innerHTML = '<div class="rec"><i></i><span>Enregistrement en cours… <b data-rec-t>0:00</b></span></div>'
          + '<button class="btn sm g" data-rec-non>Annuler</button>'
          + '<button class="btn sm chat-go" data-rec-ok><svg class="i" viewBox="0 0 16 16"><use href="#i-check"/></svg>Terminer et envoyer</button>';""",
     """        var zone = host.querySelector('.chat-i');
        zone.querySelectorAll('[data-chat-mic], [data-chat-send]').forEach(function(b){ b.remove(); });
        zone.insertAdjacentHTML('afterbegin', '<div class="rec"><i></i><span>Enregistrement en cours… <b data-rec-t>0:00</b></span></div>');
        zone.insertAdjacentHTML('beforeend', '<button class="btn sm g" data-rec-non>Annuler</button>'
          + '<button class="btn sm chat-go" data-rec-ok><svg class="i" viewBox="0 0 16 16"><use href="#i-check"/></svg>Terminer et envoyer</button>');"""),
    ("""      var ref = host.dataset.chat, ta = host.querySelector('textarea'), t = ta ? ta.value.trim() : '';
      if(!t && !audio) return;
      var me = moi();
      if(audio){ if(window.__ajoutAudio) window.__ajoutAudio(ref, me, audio.url, audio.duree); }
      else { if(window.__ajoutMsg) window.__ajoutMsg(ref, me, t); if(ta) ta.value = ''; }""",
     """      var ref = host.dataset.chat, ta = host.querySelector('textarea'), t = ta ? ta.value.trim() : '';
      if(!t && !audio) return;
      var me = moi();
      if(ta) ta.value = '';
      if(t && window.__ajoutMsg) window.__ajoutMsg(ref, me, t);
      if(audio && window.__ajoutAudio) window.__ajoutAudio(ref, me, audio.url, audio.duree);"""),
    ("""      if(r.envoi && r.chunks.length){
        var blob = new Blob(r.chunks, {type: r.rec.mimeType || 'audio/webm'});
        var sec = (Date.now() - r.debut) / 1000;
        envoyer(host, {url: URL.createObjectURL(blob), duree: sec});
      } else {
        window.__chatRafraichir(host.dataset.chat);
      }""",
     """      host.dataset.mode = '';
      if(r.envoi && r.chunks.length){
        var blob = new Blob(r.chunks, {type: r.rec.mimeType || 'audio/webm'});
        var sec = (Date.now() - r.debut) / 1000;
        envoyer(host, {url: URL.createObjectURL(blob), duree: sec});
      } else {
        window.__chatRafraichir(host.dataset.chat);
      }"""),
    # un seul panneau « Messages et notifications » : plus d'onglets, les messages suivent les notifications
    ("  new MutationObserver(function(){ poser(bellBox, 'n'); }).observe(bellBox, {attributes: true, attributeFilter: ['style']});\n"
     "  new MutationObserver(function(){ poser(msgBox, 'm'); }).observe(msgBox, {attributes: true, attributeFilter: ['style']});\n",
     ""),
    ("    var cible = (!compte(nbN) && compte(nbM)) ? ico : bell;\n    setTimeout(function(){ cible.click(); }, 0);",
     "    bellBox.innerHTML = '';\n    setTimeout(function(){ bell.click(); ico.click(); bellBox.appendChild(msgBox); bellBox.style.display = ''; }, 0);"),
    # « Tout marquer comme lu » efface : une notification lue disparaît de la liste
    ("NOTIFS[moi()].forEach(function(n){ n.lu = true; }); maj(); box.style.display = 'none'; return; }",
     "NOTIFS[moi()].length = 0; maj(); box.style.display = 'none'; return; }"),
    ("Tout marquer comme lu</span>' : '') + '</div>'\n        + (l.length ? l.slice(0, 12)",
     "Tout effacer</span>' : '') + '</div>'\n        + (l.length ? l.slice(0, 12)"),
    ("#inbox .mbadge{display:none!important}\n",
     "#inbox .mbadge{display:none!important}\n"
     "#bellBox #msgBox{position:static;width:auto;right:auto;top:auto;margin:0;box-shadow:none;border:0;border-radius:0;background:none;display:block}\n"),
    ("(nl ? '<span class=\"lk\" data-tout-lu style=\"text-transform:none;letter-spacing:0;font-weight:500\">Tout marquer comme lu</span>' : '')",
     "(nl ? '<span class=\"lk\" data-tout-lu style=\"text-transform:none;letter-spacing:0;font-weight:500\">Tout effacer</span>' : '')"),
    ("if(e.target.closest('[data-tout-lu]')){ liste().forEach(function(x){ lire(x.ref); }); box.style.display = 'none'; return; }",
     "if(e.target.closest('[data-tout-lu]')){ liste(true).forEach(function(x){ RETIRES[moi()][x.ref] = recus(x.ref, moi()).length; lire(x.ref); }); box.style.display = 'none'; return; }"),
    # Échéancier : les contrats validés restent affichés (en vert), même enregistrés ou signés ensuite
    ("var ACTIFS = /^(En cours|À corriger|Validé)$/;",
     "var ACTIFS = /^(En cours|À corriger|Validé|Enregistré|Signé et cacheté)$/;"),
    ("e = e || etatDe(ref); if(!ACTIFS.test(e)) return;",
     "e = e || etatDe(ref); if(/^Signé/.test(etatDe(ref, ''))) e = 'Signé et cacheté'; if(!ACTIFS.test(e)) return;"),
    ("var CLS = {'En cours': 'wa', 'À corriger': 'wa', 'Validé': 'ok'};",
     "var CLS = {'En cours': 'wa', 'À corriger': 'wa', 'Validé': 'ok', 'Enregistré': 'ok', 'Signé et cacheté': 'ok'};"),
    ("if(e === 'Validé') return jurRole() ? 'l’utilisateur — à enregistrer' : 'Vous — à enregistrer';",
     "if(e === 'Validé') return jurRole() ? 'l’utilisateur — à signer' : 'Vous — à signer';\n      if(e === 'Enregistré' || e === 'Signé et cacheté') return 'validé — ' + (e === 'Enregistré' ? 'enregistré' : 'signé et cacheté');"),
    # son : un carillon « joué » pendant le rejeu (muet) bloquait pendant 600 ms le vrai carillon qui suit
    ("var now = Date.now(); if(now - dernierDing < 600) return; dernierDing = now;",
     "if(window.__PONT && (window.__PONT.rejeu || window.__PONT.muet)) return;\n      var now = Date.now(); if(now - dernierDing < 600) return; dernierDing = now;"),
    # fiche de validation : pas de case « Mode de création »
    ("['DURÉE', f.duree], ['MONTANT', f.montant], ['MODE DE CRÉATION', f.methode]];",
     "['DURÉE', f.duree], ['MONTANT', f.montant]];"),
    ("if(st === 'Enregistré')  return 'actif';",
     "if(st === 'Enregistré' || st === 'Signé et cacheté' || st === 'Reconduit')  return 'actif';"),
    ("var CLOS = ['Terminé','Arrêté','Remplacé','Refusé'];",
     "var CLOS = ['Terminé','Arrêté','Résilié','Renégocié','Remplacé','Refusé'];"),
    ("var lab = dec === 'rec' ? 'Reconduit' : (dec === 'res' ? 'Arrêté' : 'À renégocier');",
     "var lab = dec === 'rec' ? 'Reconduit' : (dec === 'res' ? 'Résilié' : 'Renégocié');"),
    ("dec === 'rec' ? 'Enregistré' : (dec === 'res' ? 'Arrêté' : 'À renégocier'));",
     "dec === 'rec' ? 'Reconduit' : (dec === 'res' ? 'Résilié' : 'Renégocié'));"),
    ("if(!/Enregistré|Terminé|Remplacé/.test(st)){",
     "if(!/Enregistré|Signé|Reconduit|Résilié|Renégocié|Terminé|Remplacé/.test(st)){"),
    ("enregistre = /Enregistré/.test(st);",
     "enregistre = /Enregistré|Signé|Reconduit/.test(st);"),
    # Modèles contrat : la colonne « Articles » (nombre d'articles du modèle) est retirée
    ('<th class="r" style="width:90px">Articles</th>', ''),
    ("              + '<td class=\"r num\">' + (c.arts ? c.arts.length : 0) + '</td>'\n", ''),
    # Référentiel des contrats : la colonne « Clauses » (nombre de clauses du type) est retirée
    ('<th class="r" style="width:110px">Clauses</th>', ''),
    # Référentiel des contrats : chaque type démarre vide, sans aucune clause ;
    # ce sont les clauses ajoutées dans le Référentiel (ou un modèle Word déposé) qui le remplissent
    ("  var CT = (window.__DOM === 'ass') ? CT_ASS : CT_JUR;\n",
     "  CT_ASS.concat(CT_JUR).forEach(function(c){ c.arts = []; });\n"
     "  var CT = (window.__DOM === 'ass') ? CT_ASS : CT_JUR;\n"),
    # une clause ajoutée ou modifiée par Mr.SOUSSI dans le Référentiel fait partie de la bibliothèque :
    # l'utilisateur la voit « Bibliothèque · ajoutée par Mr.SOUSSI » (et non « ajoutée par vous »)
    ("CT[i].arts.push({t: t2, x: x2, s: 'ex ajoutée par vous'});",
     "CT[i].arts.push({t: t2, x: x2, s: 'lib · ajoutée par Mr.SOUSSI'});"),
    ("CT[i].arts[n2].s = 'ex modifiée par vous';",
     "CT[i].arts[n2].s = 'lib · modifiée par Mr.SOUSSI';"),
    # préambule : Les Domaines Agricoles ne sont « le Souscripteur » que dans un contrat d'assurance
    ("ci-après dénommée « le Souscripteur », <i>d\\'une part",
     "ci-après dénommée « ' + (window.__nomDA ? window.__nomDA(c.role) : 'le Souscripteur') + ' », <i>d\\'une part"),
    ("ICE n° 000 097 331 000 0, représentée par son Directeur Général, ci-après « le Souscripteur », <i>d\\'une part</i>,</p>'",
     "ICE n° 000 097 331 000 0, représentée par son Directeur Général, ci-après « ' + (window.__nomDA ? window.__nomDA(c.role) : 'le Souscripteur') + ' », <i>d\\'une part</i>,</p>'"),
    ("ci-après « le Souscripteur », <i>d’une part</i>",
     "ci-après « ' + (window.__nomDA ? window.__nomDA(d.role) : 'le Souscripteur') + ' », <i>d’une part</i>"),
    # Semences et multiplication et Transport de personnel : champs du formulaire = blancs des clauses et du modèle
    ('"Semences et multiplication": [["Variété", "Blé tendre Arrehane"], ["Quantité de semences de base", "12 t"], ["Superficie de multiplication", "60 ha"], ["Rendement attendu", "45 q/ha"], ["Certification", "ONSSA — catégorie R1"]]', '"Semences et multiplication": [["Variété", ""], ["Quantité de semences de base (kg)", ""], ["Superficie de multiplication (ha)", ""], ["Lieu de multiplication", ""], ["Rendement attendu (q/ha)", ""], ["Prix par quintal (MAD/q)", ""], ["Catégorie de certification", ""], ["Délai de règlement après certification (jours)", ""], ["Campagne (ex. 2026-2027)", ""], ["Ville du tribunal", ""]]'),
    ('"Transport de personnel": [["Effectif transporté", "260 salariés"], ["Trajets et horaires", "Aït Melloul → Belfaa, 6 h 30 et 17 h"], ["Nombre de véhicules", "6 bus de 50 places"], ["Tarif mensuel", "96 000 MAD"], ["Assurance exigée", "RC transport de personnes, passagers"]]', '"Transport de personnel": [["Effectif transporté (salariés)", ""], ["Points de ramassage", ""], ["Sites desservis", ""], ["Nombre de véhicules", ""], ["Capacité par véhicule (places)", ""], ["Montant mensuel HT (MAD)", ""], ["Tarif par rotation supplémentaire (MAD)", ""], ["Délai de paiement (jours)", ""], ["Campagne (ex. 2026-2027)", ""], ["Date de début", ""], ["Date de fin", ""], ["Pénalité par occurrence (MAD)", ""], ["Préavis de résiliation (jours)", ""], ["Ville du tribunal", ""]]'),
    # signatures : « Pour le Souscripteur » seulement face à un assureur, sinon le nom des Domaines Agricoles
    ("<div><b>Pour le Souscripteur</b><div class=\"mut\" style=\"margin-top:4px\">",
     "<div><b>Pour ' + (window.__nomDA ? window.__nomDA(c.role) : 'le Souscripteur') + '</b><div class=\"mut\" style=\"margin-top:4px\">"),
    ("<table width=\"100%\"><tr><td width=\"50%\"><b>Pour le Souscripteur</b><br>",
     "<table width=\"100%\"><tr><td width=\"50%\"><b>Pour ' + (window.__nomDA ? window.__nomDA(c.role) : 'le Souscripteur') + '</b><br>"),
    ("<p><b>Pour le Souscripteur</b> — Les Domaines Agricoles SA",
     "<p><b>Pour ' + (window.__nomDA ? window.__nomDA(d.role) : 'le Souscripteur') + '</b> — Les Domaines Agricoles SA"),
    # préambule des vues de validation, d'aperçu et de contrat complet : même règle que ci-dessus
    ("         + 'siège social à Casablanca, ICE n° 000 097 331 000 0, ci-après « le Souscripteur",
     "         + 'siège social à Casablanca, ICE n° 000 097 331 000 0, ci-après « ' + (window.__nomDA ? window.__nomDA(ctx.role) : 'le Souscripteur') + '"),
    (':21px"><b>Les Domaines Agricoles SA</b>, société anonyme de droit marocain, siège à Casablanca, ICE n° 000 097 331 000 0, ci-après « le Souscripteur',
     ':21px"><b>Les Domaines Agricoles SA</b>, société anonyme de droit marocain, siège à Casablanca, ICE n° 000 097 331 000 0, ci-après « \' + (window.__nomDA ? window.__nomDA(ct.role) : \'le Souscripteur\') + \''),
    (':22px"><b>Les Domaines Agricoles SA</b>, société anonyme de droit marocain, siège à Casablanca, ICE n° 000 097 331 000 0, ci-après « le Souscripteur',
     ':22px"><b>Les Domaines Agricoles SA</b>, société anonyme de droit marocain, siège à Casablanca, ICE n° 000 097 331 000 0, ci-après « \' + (window.__nomDA ? window.__nomDA(c.role) : \'le Souscripteur\') + \''),
    ('Les Domaines Agricoles SA, société anonyme de droit marocain, siège social à Casablanca, ICE n° 000 097 331 000 0, ci-après « le Souscripteur',
     "Les Domaines Agricoles SA, société anonyme de droit marocain, siège social à Casablanca, ICE n° 000 097 331 000 0, ci-après « ' + (window.__nomDA ? window.__nomDA(ct.role) : 'le Souscripteur') + '"),
    # Échéancier : un contrat validé s'affiche « Validé » en vert dans le calendrier (et non « En cours »)
    ('evs += \'<span class="ev ec" title="\' + esc(c.titre) + \' · \' + esc(c.etat) + \'">En cours · \' + esc(c.ref) + \'</span>\';',
     '{ var stv = window.__statutDe ? window.__statutDe(c.ref) : null, vd = /Validé|Enregistré|Signé/.test((stv && stv[1]) || c.etat || \'\'); evs += \'<span class="ev \' + (vd ? \'ok\' : \'ec\') + \'" title="\' + esc(c.titre) + \' · \' + esc(c.etat) + \'">\' + (vd ? \'Validé\' : \'En cours\') + \' · \' + esc(c.ref) + \'</span>\'; }'),
    # Pilotage : une échéance déjà décidée (Reconduit, Résilié, Renégocié) ne compte plus dans les tuiles
    ("return tr.children.length > 8 && tr.dataset.fhide !== '1'; })",
     "return tr.children.length > 8 && tr.dataset.fhide !== '1' && !/décidé le/.test(tr.lastElementChild ? tr.lastElementChild.textContent : ''); })"),
    # Pilotage : « Signés et cachetés » compte tous les contrats signés déposés (même une nouvelle référence)
    ("signes = L.filter(function(o){ return window.__signeDe && window.__signeDe(o.k[0]); }).length;",
     "signes = window.__signesNb ? window.__signesNb() : L.filter(function(o){ return window.__signeDe && window.__signeDe(o.k[0]); }).length;"),
    # Contrats validés → Contrats signés : on ne signe qu'un contrat validé ; signé, il reste aussi dans « Contrats validés »
    ('      var l = liste().filter(function(c){ return !SIGNES[c.ref]; });\n      sel.innerHTML = (l.length ? \'<optgroup label="Contrats validés à signer">\' + l.map(function(c){ return \'<option value="\' + esc(c.ref) + \'">\' + esc(c.ref + \' · \' + c.titre) + \'</option>\'; }).join(\'\') + \'</optgroup>\' : \'\')\n        + \'<option value="__autre">➕ Nouveau contrat à ajouter — signé hors de l’application</option>\';',
     '      var l = [].slice.call(document.querySelectorAll(\'#ceBody tr[data-ce]:not([data-uhide="1"])\')).map(function(tr){ return {ref: tr.dataset.ce, titre: txt(tr.children[1])}; }).filter(function(c){ return !SIGNES[c.ref]; });\n      sel.innerHTML = l.length ? \'<optgroup label="Contrats validés à signer">\' + l.map(function(c){ return \'<option value="\' + esc(c.ref) + \'">\' + esc(c.ref + \' · \' + c.titre) + \'</option>\'; }).join(\'\') + \'</optgroup>\'\n        : \'<option value="" selected disabled>Aucun contrat validé à signer</option>\';'),
    ("      remplir(); sel.value = '__autre'; basculer(); form.style.display = '';\n      var r = document.getElementById('sgRef'); if(r){ r.focus(); }",
     "      remplir(); basculer(); form.style.display = '';"),
    ("      var ref = sel.value, titre, tiers, enreg = '';",
     "      var ref = sel.value, titre, tiers, enreg = '';\n      if(!ref){ if(window.__toast) window.__toast('Choisissez d’abord un contrat dans « Contrats validés » : seul un contrat validé peut être signé et cacheté.'); return; }"),
    ('      if(t13 && s) t13.children[7].innerHTML = \'<span class="pill p-vig">Signé et cacheté</span>\';',
     '      if(t13 && s){ t13.children[7].innerHTML = \'<span class="pill p-vig">Signé et cacheté</span>\'; t13.dataset.signe = \'1\'; }'),   # signé, il reste aussi dans « Contrats validés »
    ("nCe = document.querySelectorAll('#ceBody tr[data-ce]').length",
     "nCe = document.querySelectorAll('#ceBody tr[data-ce]:not([data-pont-retire])').length"),
    ('    var enr = document.querySelectorAll(\'#ceBody tr[data-ce]:not([data-uhide="1"])\').length;',
     '    var enr = document.querySelectorAll(\'#ceBody tr[data-ce]:not([data-uhide="1"]):not([data-pont-retire])\').length;'),
    # Contrats signés (utilisateur) : un seul bouton par contrat validé, au libellé simple
    (': \'<button class="btn sm p" data-sgdep>\' + ICO(\'up\') + \'Déposer le contrat signé</button>\')',
     ': \'<button class="btn sm p" data-sgdep>\' + ICO(\'up\') + \'Ajouter le fichier signé</button>\')'),
    # Échéancier : plus de filtre de durée (30/60/90/180 j) ni de bascule Calendrier/Liste
    ('      var horizonN = 60;',
     '      var horizonN = 100000;   /* plus de choix de durée : toutes les échéances suivies */'),
    ("if(h3) h3.textContent = 'Les ' + n + ' prochains jours';",
     "if(h3) h3.textContent = 'Toutes les échéances';"),
    ("' dans les ' + n + ' prochains jours · '",
     "' à venir · '"),
    ('if(b) horizon(+b.dataset.h); });',
     'if(b) horizon(horizonN); });'),
    # Échéancier : plus d'horizon à choisir
    ('\'<div class="mut" style="font-size:12px">Aucune échéance dans l’horizon choisi.</div>\'',
     '\'<div class="mut" style="font-size:12px">Aucune échéance à venir.</div>\''),
    # comptes retirés de l'Administration : N. Idrissi et A. El Fassi
    ("      {nom: 'A. El Fassi', role: 'adm',  jur: true,  ass: true,  dom: 'Tous les domaines'},\n"
     "      {nom: 'N. Idrissi',  role: 'jur',  jur: false, ass: true,  dom: 'Tous les domaines'},\n", ""),
    # Étape 0 : le compte détermine le rôle ET le domaine (créés dans Administration)
    ("window.__ACCES[u.nom] = {jur: !!u.jur, ass: !!u.ass, role: u.role};",
     "window.__ACCES[u.nom] = {jur: !!u.jur, ass: !!u.ass, role: u.role, dom: u.dom || ''};"),
    ("    var USERS = [['H. Ouazzani', 'HO', 'Agadir Bio'], ['Y. Amrani', 'YA', 'Mnasra'], ['K. Bennani', 'KB', 'Agrimed Jorf 1']];\n",
     "    var USERS = [['H. Ouazzani', 'HO', 'Agadir Bio'], ['Y. Amrani', 'YA', 'Mnasra'], ['K. Bennani', 'KB', 'Agrimed Jorf 1']];\n"
     "    if(window.__PONT) window.__PONT.ajouterUtilisateur = function(nom, ini, dom){ for(var i = 0; i < USERS.length; i++) if(USERS[i][0] === nom){ if(dom) USERS[i][2] = dom; return; } "
     "USERS.push([nom, ini, dom || '—']); if(sel){ var o = document.createElement('option'); o.value = nom; o.textContent = nom + ' — ' + (dom || '—'); sel.appendChild(o); } };\n"),
]


def appliquer_patchs(html):
    for ancien, nouveau in REMPLACEMENTS:
        if html.count(ancien) != 1:
            raise SystemExit("❌ Ligne à aligner introuvable (ou en double) dans la maquette : " + ancien[:60])
        html = html.replace(ancien, nouveau)
    for ancre, ajout in PATCHS:
        if ajout is None and ancre.startswith("  function showPane"):   # code inséré juste avant l'ancre
            if html.count(ancre) != 1:
                raise SystemExit("❌ Point d'accès introuvable dans la maquette : " + ancre.strip()[:60])
            i = html.find(ancre)
            html = html[:i] + "  if(window.__PONT) window.__PONT.go = go;\n" + html[i:]
            continue
        if ajout is None:   # ancre suivie d'un code à insérer juste après la première ligne
            premiere = ancre.split("\n", 1)[0] + "\n"
            ajout = "  " + _ACCES + "'specifiques', function(){ return {courant: courant}; }, function(o){ courant = o.courant; });\n"
            ancre_pos = html.find(ancre)
            if ancre_pos < 0 or html.count(ancre) != 1:
                raise SystemExit("❌ Point d'accès introuvable dans la maquette : " + ancre.strip()[:60])
            i = ancre_pos + len(premiere)
            html = html[:i] + ajout + html[i:]
            continue
        if html.count(ancre) != 1:
            raise SystemExit("❌ Point d'accès introuvable (ou en double) dans la maquette : " + ancre.strip()[:60])
        i = html.find(ancre) + len(ancre)
        html = html[:i] + ajout + html[i:]
    return html


def construire(source=SOURCE):
    html = appliquer_patchs(Path(source).read_text(encoding="utf-8"))
    version = time.strftime("%Y%m%d%H%M%S")
    avant = f'<script src="pont/avant.js?v={version}"></script>'
    apres = (f'<link rel="stylesheet" href="pont/pont.css?v={version}">\n'
             f'<script src="pont/pont.js?v={version}"></script>\n'
             f'<script src="pont/ia.js?v={version}"></script>\n'
             f'<script src="pont/enchainement.js?v={version}"></script>\n'
             f'<script src="pont/modeles.js?v={version}"></script>\n'
             f'<script src="pont/pilotage.js?v={version}"></script>\n'
             f'<script src="pont/acces.js?v={version}"></script>\n'   # avant base.js (contrôle de version)
             f'<script src="pont/base.js?v={version}"></script>\n')
    # le pont (1/2) avant le premier script de la maquette
    m = re.search(r"<head(\s[^>]*)?>", html, re.I)
    if not m:
        raise SystemExit("❌ <head> introuvable dans la maquette.")
    html = html[:m.end()] + "\n" + avant + html[m.end():]
    # le pont (2/2) après le dernier script de la maquette
    i = html.lower().rfind("</body>")
    if i < 0:
        html = html + "\n" + apres
    else:
        html = html[:i] + apres + html[i:]
    CIBLE.write_text(html, encoding="utf-8")
    print(f"✅ {CIBLE.name} construit depuis {Path(source).name} ({len(html) // 1024} Ko)")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        nouvelle = Path(sys.argv[1])
        if nouvelle.resolve() != SOURCE.resolve():
            SOURCE.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(nouvelle, SOURCE)
            print(f"📄 Maquette remplacée par {nouvelle.name}")
    construire()
