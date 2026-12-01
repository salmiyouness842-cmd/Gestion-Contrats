/* ============================================================
   Contrathèque — pont (1/2), chargé AVANT la maquette.

   La maquette garde tout son état dans la page. Pour que l'application
   soit partagée entre les postes, chaque action est enregistrée sur le
   serveur puis rejouée dans les autres navigateurs (pont.js).
   Une action rejouée doit donner exactement le même résultat que lors de
   sa saisie : ce fichier rend donc maîtrisables
   - l'horloge (Date) : figée à l'heure de l'action pendant qu'on la rejoue ;
   - les minuteries (setTimeout / setInterval) : exécutées dans l'ordre,
     sans attendre, pendant le chargement et le rejeu ;
   - le hasard (Math.random) : suite reproductible, réamorcée à chaque action ;
   - les effets extérieurs (téléchargements, impression, micro, sons) :
     neutralisés pendant le rejeu.
   ============================================================ */
(function(){
  'use strict';
  var P = window.__PONT = {
    rejeu: false,       // vrai pendant qu'on rejoue des actions (chargement ou actions des autres)
    muet: false,        // vrai : aucun son
    origine: null,      // date de départ des données (ms), donnée par le serveur
    horsLigne: false    // vrai : page ouverte sans le serveur (démonstration seule)
  };

  /* ---- origine des données : lue tout de suite, avant le premier script de la maquette ---- */
  try {
    var x = new XMLHttpRequest();
    x.open('GET', '/api/etat', false);
    x.send(null);
    if(x.status === 200){ var e = JSON.parse(x.responseText); P.origine = +e.origine; P.totalInitial = +e.total || 0; }
    else P.horsLigne = true;
  } catch(err){ P.horsLigne = true; }

  /* ---- horloge ---- */
  var VraiDate = Date, vraiNow = Date.now.bind(Date);
  var fige = P.horsLigne || !P.origine ? null : P.origine;   // la maquette s'initialise à l'heure d'origine
  P.vraiMaintenant = vraiNow;
  P.maintenant = function(){ return fige != null ? fige : vraiNow(); };
  P.figer = function(t){ fige = t; };
  P.liberer = function(){ fige = null; };
  P.estFige = function(){ return fige != null; };
  function DateP(){
    if(!new.target) return new VraiDate(P.maintenant()).toString();
    return arguments.length
      ? Reflect.construct(VraiDate, arguments, new.target)
      : Reflect.construct(VraiDate, [P.maintenant()], new.target);
  }
  DateP.prototype = VraiDate.prototype;
  DateP.now = function(){ return P.maintenant(); };
  DateP.parse = VraiDate.parse;
  DateP.UTC = VraiDate.UTC;
  window.Date = DateP;

  /* ---- hasard reproductible (mulberry32) ---- */
  var etatHasard = 1;
  function hacher(s){
    s = String(s); var h = 2166136261;
    for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  P.graine = function(s){ etatHasard = hacher(s) || 1; };
  P.graine('origine');
  Math.random = function(){
    etatHasard = (etatHasard + 0x6D2B79F5) | 0;
    var t = etatHasard;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /* ---- minuteries ----
     Mode « virtuel » (chargement et rejeu) : les minuteries attendent qu'on les
     exécute (P.avancer / P.vider), dans l'ordre de leur échéance.
     Mode « réel » (après le chargement) : elles partent normalement, mais celles
     de moins de SEUIL ms restent connues pour pouvoir être exécutées tout de suite
     avant l'action suivante, comme au rejeu. */
  var vraiST = window.setTimeout.bind(window), vraiCT = window.clearTimeout.bind(window);
  var vraiSI = window.setInterval.bind(window), vraiCI = window.clearInterval.bind(window);
  P.vraiSetTimeout = vraiST; P.vraiClearTimeout = vraiCT;
  /* nom des Domaines Agricoles dans le préambule : « le Souscripteur » face à un assureur, sinon leur propre nom */
  window.__nomDA = function(role){ return /assureur/i.test(role || '') ? 'le Souscripteur' : 'Les Domaines Agricoles'; };
  P.vraiSetInterval = vraiSI; P.vraiClearInterval = vraiCI;
  var SEUIL = P.SEUIL = 3000;   // au-delà : effets visuels (disparition d'un message), jamais exécutés en avance
  var mode = 'virtuel';
  var temps = fige != null ? fige : vraiNow();   // temps virtuel des minuteries
  var seq = 0;
  var file = new Map();   // id → {id, fn, args, du, periode, reel}

  P.compteMinuteries = null;   // diagnostic : {source → [nombre, ms]} quand activé ({})
  function appeler(t){
    var c = P.compteMinuteries, h = c ? performance.now() : 0;
    try { t.fn.apply(window, t.args); }
    catch(err){ if(window.console) console.error('[pont] minuterie', err); }
    if(c){ var k = String(t.fn).slice(0, 90).replace(/\s+/g, ' '); var x = c[k] || (c[k] = [0, 0]); x[0]++; x[1] += performance.now() - h; }
  }
  /* rafraîchissements d'affichage de la maquette (en-têtes, compteurs, regroupements) :
     pendant le rejeu, ils passent une seule fois, à la fin (ou dès qu'un geste en a besoin) */
  /* (majJur n'en fait pas partie : il ajoute « enregistré par … » aux lignes, texte que la maquette relit ensuite) */
  var DIFFERABLES = ['function grouper(){',
                     'function maj(){ var CT = window.__CT || [], L = contrats();', 'function annoterTout(){', 'function majEntete(){'];
  /* rafraîchissements de l'Échéancier seul : ils attendent un geste fait sur cet écran, ou la fin */
  var DIFFERABLES_S4 = ['function(){ window.__majEnCours(true); }'];
  var differable = new WeakMap(), differes = new Set(), differesS4 = new Set();
  function estDifferable(fn){
    var d = differable.get(fn);
    if(d == null){
      var s = String(fn).replace(/\s+/g, ' ');
      d = DIFFERABLES.some(function(p){ return s.indexOf(p) === 0; }) ? 1 : DIFFERABLES_S4.some(function(p){ return s.indexOf(p) === 0; }) ? 2 : 0;
      differable.set(fn, d);
    }
    return d;
  }
  /* un rafraîchissement d'affichage demandé pendant le rejeu passe une seule fois, plus tard
     (avant un geste qui en aurait besoin, ou à la fin) ; hors rejeu, il part tout de suite */
  P.differer = function(fn, s4){ if(P.rejeu && mode === 'virtuel') (s4 ? differesS4 : differes).add(fn); else fn(); };
  /* sansS4 : laisser de côté les rafraîchissements propres à l'Échéancier */
  P.lancerDifferes = function(sansS4){
    var l = Array.from(differes); differes.clear();
    if(!sansS4){ differesS4.forEach(function(fn){ l.push(fn); }); differesS4.clear(); }
    l.forEach(function(fn){ appeler({fn: fn, args: []}); });
    return l.length;
  };
  function enregistrer(fn, delai, args, periode){
    if(typeof fn !== 'function'){ var code = String(fn); fn = function(){ (0, eval)(code); }; }
    delai = Math.max(0, +delai || 0);
    if(P.rejeu && mode === 'virtuel' && !periode && delai <= SEUIL){ var df = estDifferable(fn); if(df){ (df === 2 ? differesS4 : differes).add(fn); return ++seq; } }
    /* pendant le rejeu, un rafraîchissement déjà en attente n'est pas programmé une seconde fois */
    if(P.rejeu && mode === 'virtuel' && !periode && !args.length && delai <= SEUIL){
      var deja = null;
      file.forEach(function(t){ if(!deja && t.fn === fn && !t.periode && !t.args.length && t.reel == null) deja = t; });
      if(deja) return deja.id;
    }
    var id = ++seq;
    var t = {id: id, fn: fn, args: args, delai: delai, du: (mode === 'virtuel' ? temps : vraiNow()) + delai, periode: periode};
    if(mode === 'reel') planifierReel(t);
    else file.set(id, t);
    return id;
  }
  function planifierReel(t){
    if(t.periode){
      t.reel = vraiSI(function(){ appeler(t); }, t.periode);
      file.set(t.id, t);
      return;
    }
    if(t.delai <= SEUIL) file.set(t.id, t);
    t.reel = vraiST(function(){ file.delete(t.id); appeler(t); }, Math.max(0, t.du - vraiNow()));
  }
  window.setTimeout = function(fn, delai){ return enregistrer(fn, delai, [].slice.call(arguments, 2), 0); };
  window.setInterval = function(fn, delai){ return enregistrer(fn, delai, [].slice.call(arguments, 2), Math.max(10, +delai || 10)); };
  window.clearTimeout = window.clearInterval = function(id){
    var t = file.get(id); if(!t) return;
    file.delete(id);
    if(t.reel != null){ if(t.periode) vraiCI(t.reel); else vraiCT(t.reel); }
  };

  /* exécute, dans l'ordre, les minuteries dont l'échéance est atteinte (temps virtuel) */
  P.avancer = function(jusqua, avecIntervalles){
    var n = 0;
    while(n < 20000){
      var prochaine = null;
      file.forEach(function(t){
        if(t.reel != null) return;
        if(t.periode && !avecIntervalles) return;
        if(t.du > jusqua) return;
        if(!prochaine || t.du < prochaine.du || (t.du === prochaine.du && t.id < prochaine.id)) prochaine = t;
      });
      if(!prochaine) break;
      n++;
      if(prochaine.du > temps) temps = prochaine.du;
      if(fige != null) fige = Math.max(fige, temps);
      if(prochaine.periode) prochaine.du += prochaine.periode; else file.delete(prochaine.id);
      appeler(prochaine);
    }
    if(jusqua > temps) temps = jusqua;
    return n;
  };
  /* exécute tout de suite les minuteries courtes en attente (mode réel ou virtuel).
     Pendant le rejeu, une même fonction ne repart pas plus de `limite` fois par geste :
     certains rafraîchissements de la maquette se relancent eux-mêmes sans fin. */
  var cycle = new Map();
  P.nouveauCycle = function(){ cycle = new Map(); };
  P.vider = function(limite){
    var n = 0;
    while(n < 20000){
      var prochaine = null;
      file.forEach(function(t){
        if(t.periode || t.delai > SEUIL) return;
        if(!prochaine || t.du < prochaine.du || (t.du === prochaine.du && t.id < prochaine.id)) prochaine = t;
      });
      if(!prochaine) break;
      file.delete(prochaine.id);
      if(prochaine.reel != null) vraiCT(prochaine.reel);
      if(limite){
        var deja = cycle.get(prochaine.fn) || 0;
        if(deja >= limite) continue;
        cycle.set(prochaine.fn, deja + 1);
      }
      n++;
      if(mode === 'virtuel'){ if(prochaine.du > temps) temps = prochaine.du; if(fige != null) fige = Math.max(fige, temps); }
      appeler(prochaine);
    }
    return n;
  };
  /* les rafraîchissements périodiques en retard ne passent qu'une fois (comme un onglet resté caché) */
  P.recalerIntervalles = function(t){
    file.forEach(function(x){ if(x.periode && x.reel == null && x.du < t) x.du = t; });
  };
  P.enAttente = function(){ var n = 0; file.forEach(function(t){ if(!t.periode && t.delai <= SEUIL) n++; }); return n; };
  P.modeMinuteries = function(){ return mode; };
  P.tempsVirtuel = function(){ return temps; };
  P.regler = function(t){ if(t > temps) temps = t; };
  /* passage au mode virtuel (rejeu) : les minuteries réelles en cours restent réelles */
  P.virtuel = function(){
    if(mode === 'virtuel') return;
    mode = 'virtuel';
    temps = Math.max(temps, fige != null ? fige : vraiNow());
  };
  /* passage au mode réel : ce qui attend encore part pour de vrai */
  P.reel = function(){
    if(mode === 'reel') return;
    mode = 'reel';
    var maintenant = vraiNow();
    file.forEach(function(t){
      if(t.reel != null) return;
      var reste = Math.max(0, t.du - temps);
      file.delete(t.id);
      t.du = maintenant + reste;
      if(t.periode){ t.reel = vraiSI(function(){ appeler(t); }, t.periode); file.set(t.id, t); }
      else {
        if(t.delai <= SEUIL) file.set(t.id, t);
        t.reel = vraiST(function(){ file.delete(t.id); appeler(t); }, reste);
      }
    });
  };

  /* ---- effets extérieurs neutralisés pendant le rejeu ---- */
  var clicLien = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){
    if(P.rejeu && (this.hasAttribute('download') || /^(blob|data):/.test(this.href || ''))) return;
    return clicLien.apply(this, arguments);
  };
  var clicChamp = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function(){
    if(P.rejeu && this.type === 'file') return;
    return clicChamp.apply(this, arguments);
  };
  var ouvrir = window.open;
  window.open = function(){ if(P.rejeu) return null; return ouvrir.apply(window, arguments); };
  var imprimer = window.print;
  window.print = function(){ if(P.rejeu) return; return imprimer.apply(window, arguments); };
  /* les cadres d'impression créés pendant le rejeu n'impriment jamais */
  var ajouter = Node.prototype.appendChild;
  Node.prototype.appendChild = function(n){
    var r = ajouter.apply(this, arguments);
    if(P.rejeu && n && n.tagName === 'IFRAME'){
      try { n.contentWindow.print = function(){}; n.contentWindow.focus = function(){}; } catch(err){}
      n.setAttribute('data-pont-rejeu', '');
    }
    return r;
  };
  /* les messages éphémères (toast) d'une action rejouée ne s'affichent pas */
  var vraiRAF = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function(fn){ if(P.rejeu) return 0; return vraiRAF(fn); };
  /* mesures d'affichage : pendant le rejeu, la maquette ne s'en sert que pour animer ou faire
     défiler ; les lire forcerait à recalculer toute la page à chaque geste */
  function sansMesure(proto, nom){
    var d = Object.getOwnPropertyDescriptor(proto, nom);
    if(!d || !d.get) return;
    Object.defineProperty(proto, nom, {
      configurable: true, enumerable: d.enumerable,
      get: function(){ return P.rejeu ? 0 : d.get.call(this); },
      set: d.set ? function(v){ if(P.rejeu) return; d.set.call(this, v); } : undefined
    });
  }
  ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft'].forEach(function(n){ sansMesure(HTMLElement.prototype, n); });
  ['scrollHeight', 'scrollWidth', 'clientHeight', 'clientWidth', 'scrollTop', 'scrollLeft'].forEach(function(n){ sansMesure(Element.prototype, n); });
  var rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function(){ if(P.rejeu) return new DOMRect(0, 0, 0, 0); return rect.apply(this, arguments); };
  var defiler = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function(){ if(P.rejeu) return; return defiler.apply(this, arguments); };
  var focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function(){ if(P.rejeu) return; return focus.apply(this, arguments); };
  /* sons : coupés pendant le rejeu */
  var jouerMedia = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function(){
    if(P.rejeu || P.muet) return Promise.resolve();
    return jouerMedia.apply(this, arguments);
  };
  if(window.AudioScheduledSourceNode){
    var demarrer = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function(){
      if(P.rejeu || P.muet) return;
      return demarrer.apply(this, arguments);
    };
  }

  /* ---- état propre à chaque utilisateur, déclaré par la maquette (voir outils/construire.py) ---- */
  P.etatsLocaux = {};
  P.etatLocal = function(nom, lire, ecrire){ P.etatsLocaux[nom] = {lire: lire, ecrire: ecrire}; };

  /* ---- fichiers : un fichier venu du serveur garde son adresse ---- */
  var vraiCreerURL = URL.createObjectURL;
  P.vraiCreerURL = vraiCreerURL;
  URL.createObjectURL = function(o){
    if(o && o.__pontId) return '/api/fichiers/' + o.__pontId;
    var url = vraiCreerURL.apply(URL, arguments);
    if(P.surCreerURL) try { P.surCreerURL(o, url); } catch(err){}
    return url;
  };
  var VraiBlob = window.Blob;
  /* un Blob fait d'un seul fichier du serveur reste ce fichier (messages vocaux rejoués) */
  window.Blob = function(parts, opts){
    if(!new.target) throw new TypeError("Failed to construct 'Blob'");
    if(P.rejeu && parts && parts.length === 1 && parts[0] && parts[0].__pontId) return parts[0];
    return Reflect.construct(VraiBlob, arguments, new.target);
  };
  window.Blob.prototype = VraiBlob.prototype;
  P.VraiBlob = VraiBlob;
  P.fichierServeur = function(m){
    var f = new File([], m.nom || 'fichier', {type: m.type || '', lastModified: m.lm || 0});
    try { Object.defineProperty(f, 'size', {value: +m.taille || 0}); } catch(err){}
    f.__pontId = m.id;
    return f;
  };

  /* ---- micro : pendant le rejeu, l'enregistrement est simulé avec le fichier déjà envoyé ---- */
  if(navigator.mediaDevices && navigator.mediaDevices.getUserMedia){
    var gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = function(c){
      if(P.rejeu) return Promise.resolve({getTracks: function(){ return []; }, __pontFaux: true});
      return gum(c);
    };
  }
  var VraiMR = window.MediaRecorder;
  if(VraiMR){
    window.MediaRecorder = function(flux, opts){
      if(flux && flux.__pontFaux){
        var r = {mimeType: 'audio/webm', state: 'inactive', ondataavailable: null, onstop: null};
        r.start = function(){ r.state = 'recording'; };
        r.stop = function(){
          r.state = 'inactive';
          var voc = P.vocalAttendu; P.vocalAttendu = null;
          if(voc){
            r.mimeType = voc.type || r.mimeType;
            if(r.ondataavailable) r.ondataavailable({data: P.fichierServeur({id: voc.id, nom: 'message-vocal', type: voc.type, taille: voc.taille})});
          }
          if(r.onstop) r.onstop();
        };
        return r;
      }
      return Reflect.construct(VraiMR, arguments, new.target);
    };
    window.MediaRecorder.prototype = VraiMR.prototype;
    window.MediaRecorder.isTypeSupported = VraiMR.isTypeSupported ? VraiMR.isTypeSupported.bind(VraiMR) : function(){ return true; };
  }
})();
