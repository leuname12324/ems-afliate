/* EMS Afliate — lógica compartilhada (landing, ferramenta e lojinha).
   Sem dependências. Roda no navegador (window.EMS) e no Node (require) para testes. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EMS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAILY_GOAL = 5;
  var FLOW_URL = 'https://labs.google/fx/tools/flow';
  var SESSION_KEY = 'ems.session';
  var STATE_PREFIX = 'ems.v1:';

  var SHOPEE_HOST = /(^|\.)(shopee\.com\.br|shope\.ee|shp\.ee)$/;
  var ML_HOST = /(^|\.)(mercadolivre\.com\.br|mercadolivre\.com|mercadolibre\.com|meli\.la)$/;
  var SHORT_HOST = /^(s\.shopee\.com\.br|shope\.ee|shp\.ee|meli\.la)$/;

  var MARKETPLACES = {
    shopee: { label: 'Shopee', pack: 'pacote de entrega laranja da Shopee' },
    mercadolivre: { label: 'Mercado Livre', pack: 'caixa de entrega do Mercado Livre' },
    outro: { label: 'Outro', pack: 'pacote de entrega' }
  };

  var STEPS = [
    { key: 'video', label: 'Criar o vídeo com IA' },
    { key: 'juntar', label: 'Juntar as partes' },
    { key: 'postar', label: 'Postar' }
  ];

  /* ---------- utilidades ---------- */
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function clip(s, n) { s = String(s == null ? '' : s).trim(); return s.length > n ? s.slice(0, n).trim() : s; }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function hash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function upperFirst(s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function validIso(s) { return typeof s === 'string' && s && !isNaN(Date.parse(s)) ? s : ''; }
  function newId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function safeUrl(u, httpsOnly) {
    try {
      var x = new URL(String(u));
      if (x.protocol === 'https:' || (!httpsOnly && x.protocol === 'http:')) return x.href;
    } catch (e) { /* url inválida */ }
    return '';
  }
  function toB64Url(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64Url(b) {
    b = String(b).replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    var bin = atob(b), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function slugify(s) {
    var out = norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
    return out || 'minha-loja';
  }
  function isValidEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim()); }

  /* ---------- leitura do link de afiliado ---------- */
  function parseLink(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return null;
    var found = text.match(/https?:\/\/[^\s]+/i);
    var candidate = found ? found[0] : text;
    if (!/^https?:\/\//i.test(candidate)) {
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(candidate)) candidate = 'https://' + candidate;
      else return null;
    }
    var u;
    try { u = new URL(candidate); } catch (e) { return null; }
    var host = u.hostname.toLowerCase();
    var marketplace = SHOPEE_HOST.test(host) ? 'shopee' : (ML_HOST.test(host) ? 'mercadolivre' : 'outro');
    var short = SHORT_HOST.test(host) || (marketplace === 'mercadolivre' && /^\/sec\//.test(u.pathname));
    var path = safeDecode(u.pathname);
    var name = '', itemId = null, m;
    if (marketplace === 'shopee') {
      m = path.match(/\/([^\/]+?)-i\.\d+\.\d+/i);
      if (m) name = m[1];
    } else if (marketplace === 'mercadolivre') {
      m = path.match(/MLB-?(\d{6,})-([^\/]*?)-?_JM/i);
      if (m) { itemId = 'MLB' + m[1]; name = m[2]; }
      else {
        m = path.match(/^\/([^\/]+)\/p\/MLB/i);
        if (m) name = m[1];
      }
    }
    name = name.replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
    return { url: u.href, marketplace: marketplace, short: short, name: clip(upperFirst(name), 90), itemId: itemId };
  }

  /* Tenta buscar título e foto de um anúncio do Mercado Livre. Se falhar, devolve null. */
  function lookupMercadoLivre(itemId, timeoutMs) {
    if (!itemId || typeof fetch === 'undefined') return Promise.resolve(null);
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 6000) : null;
    return fetch('https://api.mercadolibre.com/items/' + encodeURIComponent(itemId), ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.title) return null;
        var img = (j.pictures && j.pictures[0] && (j.pictures[0].secure_url || j.pictures[0].url)) || j.thumbnail || '';
        return { name: clip(j.title, 120), image: safeUrl(String(img).replace(/^http:/, 'https:'), true) };
      })
      .catch(function () { return null; })
      .then(function (res) { if (timer) clearTimeout(timer); return res; });
  }

  /* ---------- categorias (deixam o prompt mais específico) ---------- */
  var CATEGORIES = [
    { id: 'casa', emoji: '🏠', label: 'Casa', kw: ['organizador', 'cozinha', 'panela', 'pote', 'lixo', 'limpeza', 'toalha', 'cortina', 'luminaria', 'esponja', 'vassoura', 'mop', 'prato', 'copo', 'tapete', 'lencol', 'travesseiro', 'decoracao', 'prateleira', 'cabide', 'gaveta', 'tempero', 'garrafa termica', 'faca', 'utensilio', 'jogo de'],
      acao: 'usando o produto numa bancada ou num cômodo da casa, mostrando como ele facilita a rotina', detalhe: 'o material, o acabamento e o encaixe do produto' },
    { id: 'beleza', emoji: '💄', label: 'Beleza', kw: ['creme', 'hidratante', 'shampoo', 'condicionador', 'perfume', 'batom', 'maquiagem', 'serum', 'skincare', 'esmalte', 'sabonete', 'protetor', 'cabelo', 'unha', 'sombra', 'rimel', 'locao', 'desodorante', 'escova', 'espelho'],
      acao: 'abrindo a embalagem e aplicando uma pequena quantidade do produto nas costas da mão', detalhe: 'a textura do produto e a embalagem' },
    { id: 'bebe', emoji: '👶', label: 'Bebê', kw: ['bebe', 'sling', 'mamadeira', 'fralda', 'carrinho', 'berco', 'infantil', 'chupeta', 'mordedor', 'maternidade', 'enxoval'],
      acao: 'ajustando e mostrando o produto com cuidado, ao lado de itens de bebê, sem nenhuma criança aparecendo', detalhe: 'as costuras, o tecido e as regulagens' },
    { id: 'eletronico', emoji: '🔌', label: 'Eletrônicos', kw: ['fone', 'carregador', 'cabo', 'celular', 'smartwatch', 'caixa de som', 'mouse', 'teclado', 'led', 'camera', 'suporte', 'bluetooth', 'usb', 'powerbank', 'tomada', 'lampada', 'ventilador'],
      acao: 'ligando e usando o produto em cima de uma mesa', detalhe: 'os botões, as luzes e o acabamento' },
    { id: 'moda', emoji: '👗', label: 'Moda', kw: ['camiseta', 'vestido', 'bolsa', 'tenis', 'oculos', 'bijuteria', 'brinco', 'colar', 'pulseira', 'meia', 'calca', 'blusa', 'short', 'saia', 'jaqueta', 'cinto', 'mochila', 'sandalia', 'anel', 'relogio'],
      acao: 'segurando o produto e girando devagar para mostrar todos os ângulos, sem mostrar o rosto', detalhe: 'o tecido, as costuras e os detalhes' },
    { id: 'pet', emoji: '🐾', label: 'Pet', kw: ['cachorro', 'gato', 'pet', 'coleira', 'racao', 'petisco', 'caminha', 'arranhador', 'focinheira'],
      acao: 'mostrando o produto sendo usado; se couber, um animal calmo aparece ao fundo', detalhe: 'o material e o acabamento do produto' },
    { id: 'fitness', emoji: '💪', label: 'Fitness', kw: ['academia', 'treino', 'garrafa', 'yoga', 'elastico', 'halter', 'corda', 'esteira', 'fitness'],
      acao: 'usando o produto num espaço de treino em casa', detalhe: 'o material e a pegada do produto' },
    { id: 'brinquedo', emoji: '🧸', label: 'Brinquedos', kw: ['mola', 'brinquedo', 'fidget', 'slime', 'pelucia', 'quebra cabeca', 'jogo', 'boneca', 'anti estresse', 'squishy', 'pop it', 'lego', 'massinha', 'carrinho de brinquedo'],
      acao: 'brincando com o produto, esticando, apertando ou montando, para mostrar o movimento', detalhe: 'as cores e o movimento do produto' }
  ];
  var GENERIC = { id: 'geral', emoji: '🛍️', label: 'Geral',
    acao: 'segurando o produto, mostrando os detalhes de perto e usando do jeito que ele foi feito para ser usado', detalhe: 'o material e o acabamento do produto' };

  function detectCategory(name) {
    var n = norm(name), best = GENERIC, bestScore = 0;
    CATEGORIES.forEach(function (c) {
      var score = 0;
      c.kw.forEach(function (k) { if (new RegExp('(^|[^a-z0-9])' + k).test(n)) score++; });
      if (score > bestScore) { best = c; bestScore = score; }
    });
    return best;
  }

  var STOP = ['de', 'da', 'do', 'das', 'dos', 'para', 'pra', 'com', 'sem', 'e', 'ou', 'kit', 'original', 'novo', 'nova', 'promocao', 'frete', 'gratis', 'envio', 'imediato', 'pronta', 'entrega', 'oferta', 'barato', 'top', 'em', 'a', 'o', 'as', 'os', 'um', 'uma', 'premium', 'oficial', 'importado', 'importada'];
  function shortName(name) {
    var words = String(name || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean), out = [];
    for (var i = 0; i < words.length && out.length < 3; i++) {
      var n = norm(words[i]);
      if (STOP.indexOf(n) > -1) continue;
      if (/^\d+(cm|mm|ml|g|kg|l|w|v|un|pcs)?$/.test(n)) continue;
      out.push(words[i]);
    }
    if (!out.length) out = words.slice(0, 3);
    return out.join(' ').toLowerCase();
  }

  /* ---------- os 3 estilos e o gerador do super prompt ---------- */
  var STYLES = {
    review: {
      id: 'review', label: 'Review', emoji: '🎤',
      desc: 'Mãos abrindo o pacote e mostrando o produto, com voz de quem dá uma dica.',
      tom: 'animada',
      hooks: ['Gente, olha isso: {p}!', 'Para tudo e olha isso: {p}.', 'Você já viu {p} assim de perto?', 'Olha só o que {p} faz.'],
      mids: ['Olha como é simples de usar.', 'Dá pra ver o detalhe de pertinho.', 'Repara no acabamento.'],
      ctas: ['Quer ver mais? O link está na bio.', 'Deixei o link na bio pra você conferir o preço.', 'Link na bio, vai lá dar uma olhada.'],
      telas: ['Você precisa ver isso 👀', 'Olha o que esse achadinho faz 😮', 'Achadinho que vale a olhada 🔎'],
      tags: ['#review', '#achadinhos'],
      scenes: [
        ['Gancho', 'Close nas mãos de um adulto abrindo o {pack} sobre uma mesa, câmera na altura do peito como num vídeo de celular, luz natural de janela. De dentro sai o produto ({produto}). Voz {voz} {tom}, natural e brasileira, diz em português do Brasil: “{hook}”'],
        ['Demonstração', 'Mãos de adulto {acao}. Câmera em plano fechado, mostrando {detalhe}. Voz {voz} {tom} diz: “{mid}”'],
        ['Fechamento', 'Plano médio: as mãos colocam o produto em destaque no centro do quadro e giram devagar. Voz {voz} {tom} diz: “{cta}”']
      ]
    },
    desejo: {
      id: 'desejo', label: 'Desejo', emoji: '✨',
      desc: 'Câmera de perto, câmera lenta e detalhes que dão vontade de ter.',
      tom: 'suave, quase sussurrada,',
      hooks: ['Isso aqui deu vontade de ter.', 'Impossível não querer: {p}.', 'Fala a verdade: você também quer.', 'Olha esse detalhe em {p}.'],
      mids: ['Olha esse detalhe.', 'Repara no acabamento.', 'Que visual bonito.'],
      ctas: ['Link na bio pra você ver de pertinho.', 'Veja os detalhes no link da bio.', 'Quer um igual? O link está na bio.'],
      telas: ['Impossível não querer ✨', 'Deu vontade, né? ✨', 'Detalhes que encantam ✨'],
      tags: ['#satisfying', '#desejo'],
      scenes: [
        ['Gancho', 'Imagem macro em câmera lenta do produto ({produto}) sobre fundo neutro, luz suave e contraste elegante, reflexos delicados. Voz {voz} {tom} diz em português do Brasil: “{hook}”'],
        ['Detalhes', 'Mãos de adulto {acao}. Câmera bem próxima, foco em {detalhe}, movimentos lentos e satisfatórios, som ambiente nítido. Voz {voz} {tom} diz: “{mid}”'],
        ['Fechamento', 'Plano aberto: o produto sobre uma superfície bonita com iluminação de estúdio, a câmera se afasta devagar. Voz {voz} {tom} diz: “{cta}”']
      ]
    },
    pinterest: {
      id: 'pinterest', label: 'Pinterest', emoji: '📌',
      desc: 'Visual estético, luz suave e frase curta, no estilo de inspiração.',
      tom: 'calma e suave,',
      hooks: ['Inspiração do dia: {p}.', 'Salva pra depois: {p}.', 'Um detalhe que muda o ambiente: {p}.'],
      mids: ['Paleta suave, tudo combinando.', 'Calma e organização em cada detalhe.', 'Repara como tudo se encaixa.'],
      ctas: ['Salva esse e veja o link na bio.', 'O link está na bio, salva pra depois.', 'Quer ver mais? Link na bio.'],
      telas: ['Salva pra depois 📌', 'Inspiração do dia 📌', 'Achado estético 📌'],
      tags: ['#pinterest', '#aesthetic'],
      scenes: [
        ['Gancho', 'Composição estética vista de cima com o produto ({produto}) sobre superfície clara, tons suaves, luz natural e elementos neutros ao redor, no estilo de foto de inspiração do Pinterest. A câmera desce devagar. Voz {voz} {tom} diz em português do Brasil: “{hook}”'],
        ['Detalhes', 'Mãos de adulto {acao}, com movimentos calmos e paleta de cores harmoniosa, foco em {detalhe}. Voz {voz} {tom} diz: “{mid}”'],
        ['Fechamento', 'Plano final em luz dourada: o produto no centro de um cenário organizado e bonito, câmera parada e depois um leve zoom. Voz {voz} {tom} diz: “{cta}”']
      ]
    }
  };

  var CAT_TAGS = {
    casa: ['#casa', '#utilidades'], beleza: ['#beleza', '#skincare'], bebe: ['#maternidade', '#bebe'],
    eletronico: ['#tecnologia', '#gadgets'], moda: ['#moda', '#look'], pet: ['#pet'], fitness: ['#treino', '#fitness'],
    brinquedo: ['#brinquedos', '#antiestresse'], geral: ['#achados', '#dicas']
  };
  var MK_TAGS = { shopee: ['#shopee', '#shopeebrasil'], mercadolivre: ['#mercadolivre'], outro: [] };

  function pick(arr, variant, salt) { return arr[(Math.abs(variant | 0) + salt) % arr.length]; }

  function buildPrompt(opts) {
    opts = opts || {};
    var name = clip(opts.name, 120);
    if (!name) throw new Error('Informe o nome do produto.');
    var S = STYLES[opts.style] || STYLES.review;
    var variant = opts.variant | 0;
    var voice = opts.voice === 'masculina' ? 'masculina' : 'feminina';
    var mk = MARKETPLACES[opts.marketplace] || MARKETPLACES.outro;
    var cat = detectCategory(name);
    var short = shortName(name);
    var salt = hash(name) % 97;

    var map = {
      produto: name, p: short, pack: mk.pack, acao: cat.acao, detalhe: cat.detalhe, voz: voice, tom: S.tom,
      hook: pick(S.hooks, variant, salt).replace(/\{p\}/g, short),
      mid: pick(S.mids, variant, salt + 1),
      cta: pick(S.ctas, variant, salt + 2)
    };
    function fill(t) { return t.replace(/\{(\w+)\}/g, function (all, k) { return map[k] != null ? map[k] : all; }); }

    var scenes = S.scenes.map(function (s, i) { return { n: i + 1, titulo: s[0], texto: fill(s[1]) + '.' }; });
    var formato = 'FORMATO (vale para todas as cenas): vídeo vertical 9:16, 8 segundos por cena, com aparência de vídeo gravado em celular de alta qualidade. Produto: ' + name +
      '. Use a foto de referência anexada e mantenha formato, cor e detalhes do produto. Mostre somente mãos de adulto, sem nenhum rosto. Não escreva textos, legendas nem logotipos novos dentro do vídeo. Áudio: voz ' +
      voice + ' em português do Brasil e som ambiente suave.';
    var prompt = formato + '\n\n' + scenes.map(function (s) { return 'CENA ' + s.n + ' — ' + s.titulo + '\n' + s.texto; }).join('\n\n');

    var hookTela = pick(S.telas, variant, salt);
    var hashtags = ['#publi'].concat(MK_TAGS[opts.marketplace] || [], CAT_TAGS[cat.id] || [], S.tags, ['#achadinhos']);
    hashtags = hashtags.filter(function (t, i) { return hashtags.indexOf(t) === i; }).slice(0, 9);
    var caption = hookTela + '\n\n' + upperFirst(short) + ': dá uma olhada de pertinho! O link está na bio. 🔗\n\nContém link de afiliado · Vídeo criado com IA\n' + hashtags.join(' ');

    return {
      style: S.id, styleLabel: S.label, category: cat.id, categoryLabel: cat.label, emoji: cat.emoji, short: short, voice: voice,
      scenes: scenes, formato: formato, prompt: prompt, hookTela: hookTela, caption: caption, hashtags: hashtags,
      fullText: prompt + '\n\nFRASE NA TELA (coloque na edição): ' + hookTela + '\n\nLEGENDA:\n' + caption
    };
  }

  /* ---------- armazenamento (por e-mail, neste aparelho) ---------- */
  var mem = {}, memStore = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; }
  };
  var store = null, usingMemory = false;
  function setStorage(s) { store = s; usingMemory = s === memStore; }
  function getStore() {
    if (store) return store;
    try {
      var s = window.localStorage;
      s.setItem('__ems_t', '1'); s.removeItem('__ems_t');
      store = s;
    } catch (e) { store = memStore; usingMemory = true; }
    return store;
  }
  function storageIsPersistent() { getStore(); return !usingMemory; }

  function sanitizeProduct(p) {
    if (!p || typeof p !== 'object') return null;
    var name = clip(p.name, 120);
    if (!name) return null;
    var image = '';
    if (typeof p.image === 'string') {
      if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(p.image) && p.image.length < 400000) image = p.image;
      else image = safeUrl(p.image, true);
    }
    var st = p.steps && typeof p.steps === 'object' ? p.steps : {};
    var nowIso = new Date().toISOString();
    return {
      id: clip(p.id, 40) || newId(),
      url: p.url ? safeUrl(p.url) : '',
      marketplace: MARKETPLACES[p.marketplace] ? p.marketplace : 'outro',
      name: name, image: image,
      style: STYLES[p.style] ? p.style : 'review',
      voice: p.voice === 'masculina' ? 'masculina' : 'feminina',
      variant: Math.max(0, p.variant | 0),
      createdAt: validIso(p.createdAt) || nowIso,
      steps: { video: !!st.video, juntar: !!st.juntar, postar: !!st.postar },
      postedAt: st.postar ? (validIso(p.postedAt) || nowIso) : null,
      showInShop: p.showInShop !== false
    };
  }

  function sanitizeState(obj, email) {
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.products)) return null;
    var pr = obj.profile && typeof obj.profile === 'object' ? obj.profile : {};
    var name = clip(pr.name, 60);
    return {
      version: 1,
      profile: { email: email || '', name: name, slug: slugify(pr.slug || name || String(email || '').split('@')[0]), createdAt: validIso(pr.createdAt) || new Date().toISOString() },
      products: obj.products.slice(0, 300).map(sanitizeProduct).filter(Boolean)
    };
  }

  function emptyState(email, name) {
    return { version: 1, profile: { email: email, name: clip(name, 60), slug: slugify(name || String(email).split('@')[0]), createdAt: new Date().toISOString() }, products: [] };
  }
  function loadState(email) {
    var raw = getStore().getItem(STATE_PREFIX + email);
    if (!raw) return null;
    try { return sanitizeState(JSON.parse(raw), email); } catch (e) { return null; }
  }
  function saveState(email, state) {
    try { getStore().setItem(STATE_PREFIX + email, JSON.stringify(state)); return { ok: true }; }
    catch (e) { return { ok: false, error: String((e && e.name) || e) }; }
  }
  function login(email, name) {
    email = String(email || '').trim().toLowerCase();
    if (!isValidEmail(email)) throw new Error('Digite um e-mail válido.');
    var state = loadState(email) || emptyState(email, name);
    if (clip(name, 60)) { state.profile.name = clip(name, 60); }
    saveState(email, state);
    try { getStore().setItem(SESSION_KEY, email); } catch (e) { /* sem persistência */ }
    return state;
  }
  function currentEmail() { var e = getStore().getItem(SESSION_KEY); return e && isValidEmail(e) ? e : null; }
  function logout() { try { getStore().removeItem(SESSION_KEY); } catch (e) { /* ok */ } }

  /* ---------- produtos, passo a passo e meta do dia ---------- */
  function addOrUpdateProduct(state, fields) {
    var url = fields.url || '', name = clip(fields.name, 120);
    var existing = null;
    state.products.forEach(function (p) {
      if (existing) return;
      if (url && p.url === url) existing = p;
      else if (!url && !p.url && norm(p.name) === norm(name)) existing = p;
    });
    var now = new Date().toISOString();
    if (existing) {
      existing.name = name || existing.name;
      if (fields.image) existing.image = fields.image;
      ['marketplace', 'style', 'voice', 'variant'].forEach(function (k) { if (fields[k] != null) existing[k] = fields[k]; });
      return existing;
    }
    var p = sanitizeProduct({ id: newId(), url: url, marketplace: fields.marketplace, name: name, image: fields.image || '', style: fields.style, voice: fields.voice, variant: fields.variant || 0, createdAt: now });
    state.products.unshift(p);
    return p;
  }
  function setStep(p, key, value, now) {
    if (!p.steps || !(key in p.steps)) return p;
    p.steps[key] = !!value;
    if (key === 'postar') p.postedAt = value ? (now || new Date()).toISOString() : null;
    return p;
  }
  function stepsDone(p) { return STEPS.filter(function (s) { return p.steps && p.steps[s.key]; }).length; }
  function todayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function postsToday(state, now) {
    var key = todayKey(now);
    return state.products.filter(function (p) { return p.postedAt && todayKey(new Date(p.postedAt)) === key; }).length;
  }
  function goalStatus(state, now) {
    var done = postsToday(state, now);
    return { done: done, goal: DAILY_GOAL, remaining: Math.max(0, DAILY_GOAL - done), reached: done >= DAILY_GOAL };
  }

  /* ---------- lojinha pública (os dados vão dentro do link) ---------- */
  function buildShopPayload(state) {
    var items = state.products.filter(function (p) { return p.showInShop; }).slice(0, 60).map(function (p) {
      var o = { t: clip(p.name, 100), m: p.marketplace };
      var u = safeUrl(p.url); if (u && u.length <= 700) o.u = u;
      var i = safeUrl(p.image, true); if (i && i.length <= 500) o.i = i;
      return o;
    });
    return { v: 1, n: clip(state.profile.name, 60), s: slugify(state.profile.slug || state.profile.name), p: items };
  }
  function encodeShop(payload) { return toB64Url(JSON.stringify(payload)); }
  function decodeShop(str) {
    try {
      var o = JSON.parse(fromB64Url(str));
      if (!o || typeof o !== 'object' || !Array.isArray(o.p)) return null;
      var products = o.p.slice(0, 60).map(function (x) {
        if (!x || typeof x !== 'object') return null;
        var t = clip(x.t, 100);
        if (!t) return null;
        return { title: t, marketplace: MARKETPLACES[x.m] ? x.m : 'outro', url: safeUrl(x.u), image: safeUrl(x.i, true), emoji: detectCategory(t).emoji };
      }).filter(Boolean);
      return { name: clip(o.n, 60) || 'Minha lojinha', slug: slugify(o.s), products: products };
    } catch (e) { return null; }
  }
  function shopUrl(base, state) {
    var payload = buildShopPayload(state);
    return base + '?v=' + encodeURIComponent(payload.s) + '#d=' + encodeShop(payload);
  }

  return {
    DAILY_GOAL: DAILY_GOAL, FLOW_URL: FLOW_URL, STEPS: STEPS, STYLES: STYLES, MARKETPLACES: MARKETPLACES, CATEGORIES: CATEGORIES,
    parseLink: parseLink, lookupMercadoLivre: lookupMercadoLivre, detectCategory: detectCategory, shortName: shortName, buildPrompt: buildPrompt,
    isValidEmail: isValidEmail, slugify: slugify, safeUrl: safeUrl,
    setStorage: setStorage, memoryStorage: memStore, storageIsPersistent: storageIsPersistent,
    login: login, logout: logout, currentEmail: currentEmail, loadState: loadState, saveState: saveState, sanitizeState: sanitizeState,
    addOrUpdateProduct: addOrUpdateProduct, setStep: setStep, stepsDone: stepsDone, todayKey: todayKey, postsToday: postsToday, goalStatus: goalStatus,
    buildShopPayload: buildShopPayload, encodeShop: encodeShop, decodeShop: decodeShop, shopUrl: shopUrl
  };
});
