/* Sur 20 — analyse d'une phrase dictée en français.
   Renvoie :
   {type:'grade', score, bareme?, target?, name?} | {type:'bareme', bareme} | {type:'target', target}
   | {type:'total'} | {type:'validate', name?} | {type:'feedback'} | {type:'undo'} | null */
(function (root) {
  const UNITS = {
    'zero': 0, 'zéro': 0, 'rien': 0, 'un': 1, 'une': 1, 'deux': 2, 'trois': 3, 'quatre': 4, 'cinq': 5, 'six': 6,
    'sept': 7, 'huit': 8, 'neuf': 9, 'dix': 10, 'onze': 11, 'douze': 12, 'treize': 13, 'quatorze': 14,
    'quinze': 15, 'seize': 16, 'vingt': 20, 'vingts': 20, 'trente': 30, 'quarante': 40, 'cinquante': 50,
    'soixante': 60, 'septante': 70, 'huitante': 80, 'octante': 80, 'nonante': 90
  };
  const STOP = new Set(['note', 'notes', 'a', 'à', 'eu', 'il', 'elle', 'pour', 'de', 'la', 'le', 'les', 'l', 'et',
    'obtenu', 'obtient', 'fait', 'avec', 'ok', 'alors', 'euh', 'donc', 'puis', 'ensuite', 'sur', 'en', 'ramené', 'ramenée',
    'ramener', 'est', 'c', 'ça', 'points', 'pts', 'pt', 'point', 'copie', 'élève', 'eleve', 'plus', 'moins',
    'question', 'exercice', 'ramène', 'convertis', 'mets', 'donne', 'du', 'des']);
  const UNDO = new Set(['annule', 'annuler', 'efface', 'effacer', 'supprime', 'supprimer', 'retire', 'oups']);
  const BAREME = new Set(['barème', 'bareme', 'barèmes', 'baremes']);
  const TOTAL = new Set(['total', 'fini', 'finie', 'terminé', 'terminée', 'fin', 'résultat', 'combien']);
  const VALIDATE = new Set(['valide', 'valider', 'validé', 'validée', 'suivante', 'suivant', 'enregistre', 'enregistrer']);
  const FEEDBACK = new Set(['appréciation', 'appreciation', 'appréciations', 'commentaire', 'feedback']);
  const BONUS = new Set(['bonus', 'bonnus', 'bonu']);
  const isNum = t => typeof t === 'number';
  const cap = w => w.charAt(0).toUpperCase() + w.slice(1);

  function tokenize(text) {
    let s = ' ' + text.toLowerCase().normalize('NFC') + ' ';
    s = s.replace(/[’']/g, ' ').replace(/(\d)\s*\/\s*(\d)/g, '$1 sur $2').replace(/\//g, ' sur ');
    s = s.replace(/(\s)[-−](\d)/g, '$1moins $2');
    s = s.replace(/(\d)[.,](\d)/g, '$1§$2');
    s = s.replace(/[-,;:!?.«»"()]/g, ' ').replace(/§/g, '.');
    return s.split(/\s+/).filter(Boolean);
  }

  function wordsToNumbers(tokens) {
    const out = [];
    let cur = null, lastWord = null;
    const flush = () => { if (cur !== null) out.push(cur); cur = null; lastWord = null; };
    for (let i = 0; i < tokens.length; i++) {
      const w = tokens[i];
      if (/^\d+(\.\d+)?$/.test(w)) { flush(); out.push(parseFloat(w)); continue; }
      if (w === 'cent' || w === 'cents') { cur = (cur || 1) * 100; lastWord = w; continue; }
      if (w === 'mille') { cur = (cur || 1) * 1000; lastWord = w; continue; }
      if (w in UNITS) {
        const v = UNITS[w];
        if ((w === 'vingt' || w === 'vingts') && lastWord === 'quatre' && cur !== null) { cur += 76; lastWord = w; continue; }
        if (cur !== null) {
          const r = cur % 100;
          if (w !== 'un' && w !== 'une' && v >= 10 && r % 10 !== 0 && r !== 60 && r !== 80) flush();
          else if (v < 10 && cur % 10 !== 0) flush();
        }
        cur = (cur || 0) + v; lastWord = w; continue;
      }
      if (w === 'et' && cur !== null && ['un', 'une', 'onze'].includes(tokens[i + 1])) continue;
      flush(); out.push(w);
    }
    flush();
    return out;
  }

  function decimals(t) {
    const out = [];
    for (let i = 0; i < t.length; i++) {
      const x = t[i], prev = out[out.length - 1];
      if ((x === 'virgule' || x === 'point') && isNum(prev) && isNum(t[i + 1])) {
        const digits = String(t[i + 1]).replace('.', '');
        out[out.length - 1] = prev + parseFloat('0.' + digits); i++; continue;
      }
      if (x === 'et' && isNum(prev)) {
        if (t[i + 1] === 'demi' || t[i + 1] === 'demie') { out[out.length - 1] = prev + 0.5; i++; continue; }
        if (t[i + 1] === 'quart') { out[out.length - 1] = prev + 0.25; i++; continue; }
        if (t[i + 1] === 3 && (t[i + 2] === 'quarts' || t[i + 2] === 'quart')) { out[out.length - 1] = prev + 0.75; i += 2; continue; }
      }
      if ((x === 'demi' || x === 'demie') && (prev === 1 || !isNum(prev))) {
        if (prev === 1) out[out.length - 1] = 0.5; else out.push(0.5);
        continue;
      }
      out.push(x);
    }
    return out;
  }

  // Nombres dits seuls, souvent mal transcrits par la dictée (« deux » → « de », « sept » → « cette »…)
  const SOLO = { 'de': '2', 'deu': '2', 'eux': '2', 'd': '2', 'cette': '7', 'set': '7', 'sète': '7', 'dis': '10', 'dit': '10',
                 'neuve': '9', 'hein': '1', 'uns': '1', 'trou': '3', 'quatres': '4', 'sank': '5', 'cinque': '5', 'huitre': '8' };

  function parseCommand(text) {
    if (!text || !text.trim()) return null;
    // Nombre mal transcrit dit seul (« de ») ou avant « sur » (« de sur trois » → « 2 sur trois »)
    const w = text.trim().toLowerCase().replace(/[.!?,]/g, '').replace(/^(et|euh)\s+/, '').split(/\s+/);
    if (SOLO[w[0]] && (w.length === 1 || w[1] === 'sur')) { w[0] = SOLO[w[0]]; text = w.join(' '); }
    let t = decimals(wordsToNumbers(tokenize(text)));
    // « moins 1 » → -1
    for (let j = 0; j < t.length - 1; j++) {
      if (t[j] === 'moins' && isNum(t[j + 1])) { t[j + 1] = -t[j + 1]; t.splice(j, 1); }
    }
    const words = t.filter(x => !isNum(x));
    const nums = t.filter(isNum);

    if (words.some(w => UNDO.has(w))) return { type: 'undo' };
    if (!nums.length && words.some(w => FEEDBACK.has(w))) return { type: 'feedback' };
    if (words.some(w => BONUS.has(w))) return { type: 'bonus', value: nums.length ? nums[0] : null };

    const vi = t.findIndex(x => !isNum(x) && VALIDATE.has(x));
    if (vi >= 0) {
      const nameWords = t.slice(vi + 1).filter(w => !isNum(w) && !STOP.has(w) && !VALIDATE.has(w)).map(cap);
      return { type: 'validate', name: nameWords.length ? nameWords.join(' ') : undefined };
    }

    const ni = t.findIndex(isNum);
    if (nums.length === 1 && ni > 0 && t[ni - 1] === 'sur') return { type: 'target', target: nums[0] };

    if (words.some(w => TOTAL.has(w))) return { type: 'total' };

    const bi = t.findIndex(x => !isNum(x) && BAREME.has(x));
    if (bi >= 0) {
      const before = t.slice(0, bi).some(isNum);
      const n = t.slice(bi + 1).find(isNum);
      if (!before && n != null) return { type: 'bareme', bareme: n };
    }

    if (!nums.length) return null;
    const nameWords = t.slice(0, ni).filter(w => !STOP.has(w)).map(cap);
    const cmd = { type: 'grade', score: nums[0] };
    if (nums.length >= 2) cmd.bareme = nums[1];
    if (nums.length >= 3) cmd.target = nums[2];
    if (nameWords.length) cmd.name = nameWords.join(' ');
    return cmd;
  }

  /* Listes d'élèves */
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const wordsOf = s => norm(s).split(/[^a-z]+/).filter(Boolean);

  function parseList(text) {
    const names = [];
    for (const raw of text.split(/\r?\n/)) {
      const cols = raw.split(/[;\t,]/).map(c => c.trim().replace(/^"|"$/g, '').trim()).filter(c => c && !/\d/.test(c));
      if (!cols.length) continue;
      const joined = (cols[0].includes(' ') || cols.length === 1) ? cols[0] : cols.slice(0, 2).join(' ');
      const name = joined.split(/\s+/).join(' ');
      const n = norm(name);
      if (!names.length && (n.startsWith('nom') || n.startsWith('prenom') || n.startsWith('eleve'))) continue;
      if (name && !names.includes(name)) names.push(name);
    }
    return names;
  }

  function matchStudent(spoken, students) {
    const w = wordsOf(spoken).filter(x => x.length >= 2);
    if (!w.length) return null;
    const hits = students.filter(s => { const sw = new Set(wordsOf(s)); return w.every(x => sw.has(x)); });
    return hits.length === 1 ? hits[0] : null;
  }

  function firstName(name) {
    const parts = name.split(' ');
    const notCaps = parts.filter(p => p.length < 2 || p !== p.toUpperCase());
    return notCaps.length ? notCaps.join(' ') : name;
  }

  const api = { parseCommand, parseList, matchStudent, firstName };
  Object.assign(root, api);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
