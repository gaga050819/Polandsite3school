/* Панель керування: чернетки, фото та публікація змін.
   Чернетки лежать у цьому браузері (IndexedDB). Публікація - це один коміт у репозиторій
   сайту через GitHub API. Доступ перевіряє сам GitHub: без ключа змінити сайт неможливо. */
(function () {
  'use strict';

  const OWNER = 'gaga050819';
  const REPO = 'Polandsite3school';
  const BRANCH = 'main';
  const API = 'https://api.github.com/repos/' + OWNER + '/' + REPO;
  const CONTENT = 'assets/data/site-content.json';
  const UPLOADS = 'assets/img/uploads/';
  const MARK = 'Опубліковано з панелі керування сайтом';
  const KEY_NAME = 'school_admin_key';
  const FORM = 'school_admin_form';

  const PAGES = [
    { file: 'index.html', name: 'Головна' },
    { file: 'pro-mene.html', name: 'Про нас' },
    { file: 'novyny.html', name: 'Новини' },
    { file: 'rozklad-navchannya.html', name: 'Розклад занять' },
    { file: 'rozklad-dzvinkiv.html', name: 'Розклад дзвінків' },
    { file: 'fotogalereya.html', name: 'Фотогалерея' },
    { file: 'prajs-list.html', name: 'Курси' },
    { file: 'ekskursiji-wycieczki.html', name: 'Екскурсії' },
    { file: 'uroczystosci.html', name: 'Свята' },
    { file: 'kontakti.html', name: 'Контакти' },
    { file: '404.html', name: 'Сторінку не знайдено', hidden: true }
  ];

  // Помилка з текстом, який можна показати людині
  class Trouble extends Error {
    constructor(message, kind) {
      super(message);
      this.kind = kind || '';
    }
  }

  const S = { drafts: null, published: null, key: '', photos: new Map() };
  const listeners = [];
  const uploaded = new Map();

  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const pageName = file => (PAGES.find(p => p.file === file) || { name: file }).name;

  // ---------- Сховище браузера ----------
  let dbReady = null;

  function openDb() {
    if (!dbReady) {
      dbReady = new Promise((resolve, reject) => {
        const rq = indexedDB.open('school-admin', 1);
        rq.onupgradeneeded = () => {
          rq.result.createObjectStore('kv');
          rq.result.createObjectStore('photos');
        };
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => reject(rq.error);
      });
    }
    return dbReady;
  }

  async function store(name, mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const rq = action(tx.objectStore(name));
      tx.oncomplete = () => resolve(rq && rq.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  function emptyDrafts() {
    return {
      news: { set: {}, del: [] },
      reviews: { set: {}, del: [] },
      announcement: null,
      contacts: null,
      pages: {},
      footer: null,
      recent: [] // фото з останньої публікації: сайт іще хвилину оновлюється, тож показуємо їх звідси
    };
  }

  let stored = ''; // чернетки в тому вигляді, як ця вкладка востаннє їх прочитала чи записала

  async function readDrafts() {
    const saved = await store('kv', 'readonly', s => s.get('drafts'));
    const text = JSON.stringify(saved) || '';
    if (S.drafts && text === stored) return false;
    stored = text;
    S.drafts = Object.assign(emptyDrafts(), saved);
    const names = await store('photos', 'readonly', s => s.getAllKeys());
    const blobs = await store('photos', 'readonly', s => s.getAll());
    names.forEach((name, i) => {
      if (!S.photos.has(name)) S.photos.set(name, { blob: blobs[i], url: URL.createObjectURL(blobs[i]) });
    });
    return true;
  }

  async function init() {
    S.key = sessionStorage.getItem(KEY_NAME) || localStorage.getItem(KEY_NAME) || '';
    await readDrafts();
    // Фото, які вже опубліковано або скасовано, більше не займають місця
    const used = JSON.stringify(S.drafts) + (sessionStorage.getItem(FORM) || '');
    for (const name of [...S.photos.keys()].filter(x => !used.includes(x))) {
      URL.revokeObjectURL(S.photos.get(name).url);
      S.photos.delete(name);
      await store('photos', 'readwrite', s => s.delete(name));
    }
  }

  // Панель може бути відкрита у двох вкладках. Підхоплює те, що зробили в іншій, щоб не затерти його
  async function syncTabs() {
    if (!(await readDrafts())) return false;
    await loadPublished();
    return true;
  }

  async function saveDrafts() {
    listeners.forEach(fn => fn());
    const copy = JSON.parse(JSON.stringify(S.drafts));
    try {
      await store('kv', 'readwrite', s => s.put(copy, 'drafts'));
      stored = JSON.stringify(copy);
    } catch (e) {
      throw new Trouble('Браузер не зміг зберегти чернетку. Звільніть трохи місця на пристрої.');
    }
  }

  // ---------- Фото ----------
  async function shrink(img, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const encode = (type, q) => new Promise(done => canvas.toBlob(done, type, q));
    let blob = await encode('image/webp', 0.82);
    // Safari не вміє записувати WebP
    if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg', 0.85);
    if (!blob) throw new Trouble('Це фото завелике для браузера. Спробуйте зменшити його.');
    const width = canvas.width;
    canvas.width = canvas.height = 0; // одразу звільняємо пам'ять телефона
    return { blob, width };
  }

  async function keepPhoto(path, blob) {
    try {
      await store('photos', 'readwrite', s => s.put(blob, path));
    } catch (e) {
      throw new Trouble('Немає місця, щоб зберегти фото в чернетці. Опублікуйте вже додані зміни й спробуйте ще раз.');
    }
    S.photos.set(path, { blob, url: URL.createObjectURL(blob) });
  }

  // Зменшує фото, прибирає з нього приховані дані (місце зйомки тощо) і кладе в чернетку
  async function addPhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
      } catch (e) {
        throw new Trouble('Не вдалося відкрити файл «' + file.name + '». Потрібне фото у форматі JPG, PNG або WebP.');
      }
      const big = await shrink(img, Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)));
      const small = await shrink(img, Math.min(1, 640 / img.naturalWidth));
      const ext = big.blob.type === 'image/webp' ? '.webp' : '.jpg';
      const name = UPLOADS + new Date().toISOString().slice(0, 10) + '-' + Math.random().toString(36).slice(2, 10);
      const photo = {
        src: name + ext,
        thumb: name + '-640' + ext,
        srcset: name + '-640' + ext + ' ' + small.width + 'w, ' + name + ext + ' ' + big.width + 'w'
      };
      await keepPhoto(photo.src, big.blob);
      await keepPhoto(photo.thumb, small.blob);
      return photo;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function photoUrl(path) {
    const own = S.photos.get(path);
    return own ? own.url : path;
  }

  // Щойно опубліковане фото вже є в репозиторії, але сайт ще хвилину оновлюється
  function rawUrl(path) {
    return 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/' + BRANCH + '/' + path;
  }

  function usedPhotos() {
    const text = JSON.stringify(Object.assign({}, S.drafts, { recent: [] }));
    return [...S.photos.keys()].filter(path => text.includes(path));
  }

  function toBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  // ---------- GitHub ----------
  async function gh(method, path, body, opts) {
    const o = opts || {};
    const headers = {
      Accept: o.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      Authorization: 'Bearer ' + (o.key || S.key)
    };
    if (body) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    } catch (e) {
      throw new Trouble('Немає зв\'язку з GitHub. Перевірте інтернет і спробуйте ще раз.', 'network');
    }
    if (res.ok) return o.raw ? res.text() : res.json();

    let info = {};
    try { info = await res.json(); } catch (e) {}
    const why = String(info.message || '');
    if (res.status === 401) throw new Trouble('Ключ GitHub більше не діє. Створіть новий у розділі «Налаштування».', 'key');
    if (res.status === 429 || /rate limit/i.test(why)) throw new Trouble('GitHub просить зачекати кілька хвилин. Зміни збережено в чернетці, спробуйте опублікувати пізніше.', 'wait');
    if (res.status === 404 && method === 'GET') throw new Trouble('Не знайдено на GitHub: ' + path.split('?')[0]);
    if (res.status === 403 || res.status === 404) throw new Trouble('Цей ключ не дає права змінювати сайт. Перевірте крок 2 в інструкції: має бути вибрано «Only select repositories» і репозиторій ' + REPO + '.', 'rights');
    if (res.status === 409 || res.status === 422) throw new Trouble('GitHub не прийняв зміну: ' + (why || res.status), 'conflict');
    throw new Trouble('GitHub тимчасово не відповідає (' + res.status + '). Зміни збережено в чернетці, спробуйте за кілька хвилин.', 'server');
  }

  // Пробний запис: такий файл-заготовка на сайті не з'являється, але показує, чи дає ключ право писати
  async function checkKey(key) {
    await gh('POST', '/git/blobs', { content: 'ok', encoding: 'utf-8' }, { key });
  }

  function setKey(key, remember) {
    forgetKey();
    S.key = key;
    (remember ? localStorage : sessionStorage).setItem(KEY_NAME, key);
    if (remember) localStorage.setItem(KEY_NAME + '_since', new Date().toISOString().slice(0, 10));
  }

  function forgetKey() {
    S.key = '';
    sessionStorage.removeItem(KEY_NAME);
    localStorage.removeItem(KEY_NAME);
    localStorage.removeItem(KEY_NAME + '_since');
  }

  // Із ключем читаємо одразу з репозиторію: там новіші дані, ніж на сайті, який ще оновлюється
  async function readFile(path, ref) {
    if (S.key) return gh('GET', '/contents/' + path + '?ref=' + (ref || BRANCH), null, { raw: true });
    let res;
    try {
      res = await fetch(path, { cache: 'no-cache' });
    } catch (e) {
      throw new Trouble('Немає зв\'язку із сайтом. Перевірте інтернет.', 'network');
    }
    if (!res.ok) throw new Trouble('Не вдалося завантажити дані сайту (' + res.status + ').');
    return res.text();
  }

  function parseContent(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Trouble('Файл із новинами на сайті пошкоджено (' + CONTENT + ').');
    }
    data.news = data.news || [];
    data.reviews = data.reviews || [];
    data.announcement = data.announcement || { enabled: false, text: '' };
    return data;
  }

  async function loadPublished() {
    S.published = parseContent(await readFile(CONTENT));
  }

  // ---------- Новини та відгуки ----------
  function merge(kind, published, draft) {
    const known = new Set(published.map(x => x.id));
    const kept = published.filter(x => !draft.del.includes(x.id)).map(x => draft.set[x.id] || x);
    const added = Object.values(draft.set).filter(x => !known.has(x.id));
    return kept.concat(added).sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
  }

  function list(kind) {
    return merge(kind, S.published ? S.published[kind] : [], S.drafts[kind]);
  }

  function stateOf(kind, id) {
    if (!S.drafts[kind].set[id]) return '';
    return S.published[kind].some(x => x.id === id) ? 'changed' : 'new';
  }

  function putItem(kind, item) {
    S.drafts[kind].set[item.id] = item;
    return saveDrafts();
  }

  function removeItem(kind, id) {
    const d = S.drafts[kind];
    delete d.set[id];
    if (S.published[kind].some(x => x.id === id) && !d.del.includes(id)) d.del.push(id);
    return saveDrafts();
  }

  function newId(prefix) {
    return prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
  }

  // ---------- Сторінки ----------
  // Межі вмісту <main> або <footer> у вихідному тексті сторінки
  function cut(raw, tag) {
    const open = raw.match(new RegExp('<' + tag + '\\b[^>]*>', 'gi')) || [];
    const close = raw.match(new RegExp('</' + tag + '>', 'gi')) || [];
    if (open.length !== 1 || close.length !== 1) throw new Trouble('Незвична будова сторінки: не знайдено <' + tag + '>.');
    const from = raw.indexOf(open[0]) + open[0].length;
    const to = raw.indexOf(close[0]);
    return { from, to, html: raw.slice(from, to) };
  }

  // Однаковий вигляд для порівняння: відступи й спосіб запису атрибутів не мають значення
  function canon(html) {
    const box = document.createElement('template');
    box.innerHTML = html;
    return box.innerHTML.replace(/\s+/g, ' ').trim();
  }

  function setPart(place, key, html, published, note) {
    const old = place[key];
    if (canon(html) === canon(published)) delete place[key];
    else place[key] = { html, base: old ? old.base : canon(published), note: note || (old && old.note) || '' };
  }

  function setPage(file, html, published, note) {
    setPart(S.drafts.pages, file, html, published, note);
    return saveDrafts();
  }

  function setFooter(html, published) {
    setPart(S.drafts, 'footer', html, published);
    if (!S.drafts.footer) S.drafts.footer = null;
    return saveDrafts();
  }

  // ---------- Контакти ----------
  // Замінює номери в будь-якому записі: +380969539065, +38 096 953 9065, 096 9539 065
  function replaceContacts(text, c) {
    const phones = {};
    ['phone1', 'phone2'].forEach(k => { if (c[k] && c[k][0]) phones[c[k][0]] = c[k][1]; });
    const old = Object.keys(phones);
    if (old.length) {
      const gap = '[\\s\\u00a0()-]*';
      const re = new RegExp('(^|\\D)(\\+?38' + gap + ')?(' + old.map(n => n.split('').join(gap)).join('|') + ')(?!\\d)', 'g');
      text = text.replace(re, (all, before, prefix, number) => {
        const to = phones[number.replace(/\D/g, '')];
        const spaced = /\D/.test(number);
        return before + (prefix ? '+38' + (spaced ? ' ' : '') : '') + (spaced ? prettyPhone(to) : to);
      });
    }
    if (c.email && c.email[0]) text = text.split(c.email[0]).join(c.email[1]);
    return text;
  }

  function prettyPhone(ten) {
    return ten.slice(0, 3) + ' ' + ten.slice(3, 6) + ' ' + ten.slice(6);
  }

  // Повертає 10 цифр (0969539065) або порожній рядок, якщо це не український номер
  function phoneDigits(text) {
    const m = /^(?:38)?(0\d{9})$/.exec(String(text).replace(/\D/g, ''));
    return m ? m[1] : '';
  }

  async function currentContacts() {
    const doc = new DOMParser().parseFromString(await readFile('kontakti.html'), 'text/html');
    const phones = [...doc.querySelectorAll('main a[href^="tel:"]')].map(a => phoneDigits(a.getAttribute('href')));
    const mail = doc.querySelector('main a[href^="mailto:"]');
    return { phone1: phones[0] || '', phone2: phones[1] || '', email: mail ? mail.getAttribute('href').slice(7) : '' };
  }

  // ---------- Що змінено ----------
  function changes() {
    const d = S.drafts;
    const out = [];
    const add = (text, undo) => out.push({ text, undo: () => { undo(); return saveDrafts(); } });

    [['news', 'title', 'Новина', 'Видалити новину'], ['reviews', 'name', 'Відгук', 'Видалити відгук']].forEach(([kind, label, word, gone]) => {
      Object.values(d[kind].set).forEach(x => {
        add(word + ' «' + x[label] + '»' + (stateOf(kind, x.id) === 'changed' ? ' (зміни)' : ''), () => { delete d[kind].set[x.id]; });
      });
      d[kind].del.forEach(id => {
        const x = S.published[kind].find(p => p.id === id);
        if (x) add(gone + ' «' + x[label] + '»', () => { d[kind].del = d[kind].del.filter(v => v !== id); });
      });
    });
    if (d.announcement) {
      add(d.announcement.enabled ? 'Оголошення: показати на сайті' : 'Оголошення: прибрати із сайту', () => { d.announcement = null; });
    }
    if (d.contacts) add('Контакти на всіх сторінках', () => { d.contacts = null; });
    Object.keys(d.pages).forEach(file => {
      const note = d.pages[file].note;
      add('Сторінка «' + pageName(file) + '»' + (note ? ': ' + note : ''), () => { delete d.pages[file]; });
    });
    if (d.footer) add('Низ сайту на всіх сторінках', () => { d.footer = null; });
    return out;
  }

  // ---------- Публікація ----------
  async function buildFiles(ref, stamp, askConflict) {
    const d = S.drafts;
    const everywhere = d.footer || d.contacts;
    const names = everywhere ? PAGES.map(p => p.file) : Object.keys(d.pages);
    const read = path => gh('GET', '/contents/' + path + '?ref=' + ref, null, { raw: true });
    const raws = await Promise.all(names.map(read));
    const files = [];
    let contactsFound = false;

    // Чернетку зроблено з іншої версії - значить, частину сайту тим часом змінив хтось іще
    const put = async (raw, tag, part, title) => {
      const now = cut(raw, tag);
      if (/blob:|data-ed/.test(part.html)) throw new Trouble('У чернетці «' + title + '» лишилися службові дані. Скасуйте її та внесіть зміни ще раз.');
      if (canon(now.html) !== part.base && !(await askConflict(title))) return null;
      return raw.slice(0, now.from) + part.html + raw.slice(now.to);
    };

    for (let i = 0; i < names.length; i++) {
      let text = raws[i];
      const page = d.pages[names[i]];
      if (page) {
        const next = await put(text, 'main', page, pageName(names[i]));
        if (next === null) delete d.pages[names[i]];
        else text = next;
      }
      if (d.footer) {
        const next = await put(text, 'footer', d.footer, 'Низ сайту');
        if (next === null) {
          d.footer = null;
          return buildFiles(ref, stamp, askConflict);
        }
        text = next;
      }
      if (d.contacts) {
        const next = replaceContacts(text, d.contacts);
        if (next !== text) contactsFound = true;
        text = next;
      }
      if (text !== raws[i]) files.push({ path: names[i], content: text });
    }
    if (d.contacts && !contactsFound) {
      throw new Trouble('Старих контактів на сайті вже немає: їх, мабуть, змінили з іншого пристрою. Скасуйте зміну контактів і введіть їх ще раз.');
    }

    let data = parseContent(await read(CONTENT));
    data.news = merge('news', data.news, d.news);
    data.reviews = merge('reviews', data.reviews, d.reviews);
    if (d.announcement) data.announcement = d.announcement;
    if (d.contacts) data = JSON.parse(replaceContacts(JSON.stringify(data), d.contacts));
    data = Object.assign({ published_at: '' }, data, { published_at: stamp });
    files.push({ path: CONTENT, content: JSON.stringify(data, null, 2) + '\n' });
    return { files, data };
  }

  // GitHub приймає близько 80 файлів за хвилину. Коли фото багато, чекаємо й продовжуємо самі
  async function sendPhoto(path, onStep) {
    const body = { content: await toBase64(S.photos.get(path).blob), encoding: 'base64' };
    for (let tries = 0; ; tries++) {
      try {
        return (await gh('POST', '/git/blobs', body)).sha;
      } catch (e) {
        if (e.kind !== 'wait' || tries === 4) throw e;
        onStep('Фото багато, GitHub просить перерву. За хвилину продовжу.');
        await sleep(60000);
      }
    }
  }

  async function uploadPhotos(onStep) {
    const paths = usedPhotos();
    const entries = [];
    let done = 0;
    const next = async () => {
      while (paths.length) {
        const path = paths.shift();
        if (!uploaded.has(path)) {
          uploaded.set(path, await sendPhoto(path, onStep));
        }
        entries.push({ path, mode: '100644', type: 'blob', sha: uploaded.get(path) });
        done++;
        onStep('Завантажую фото: ' + Math.ceil(done / 2) + ' з ' + total / 2);
      }
    };
    const total = paths.length;
    if (total) onStep('Завантажую фото: 0 з ' + total / 2);
    await Promise.all([next(), next(), next()]);
    return entries;
  }

  // true - сайт тепер на нашому коміті; false - хтось устиг змінити його раніше
  async function moveBranch(sha) {
    try {
      await gh('PATCH', '/git/refs/heads/' + BRANCH, { sha, force: false });
      return true;
    } catch (e) {
      if (e.kind === 'conflict') return false;
      if (e.kind !== 'network' && e.kind !== 'server') throw e;
      // Відповідь загубилася: з'ясовуємо, чи зміна таки відбулася
      for (let i = 0; i < 3; i++) {
        await sleep(2000);
        try {
          return (await gh('GET', '/git/ref/heads/' + BRANCH)).object.sha === sha;
        } catch (again) {}
      }
      throw new Trouble('Зв\'язок обірвався в останню мить. Перевірте за дві хвилини, чи з\'явилися зміни на сайті, і лише тоді публікуйте ще раз.', 'network');
    }
  }

  async function commit(parent, baseTree, entries, message) {
    const tree = await gh('POST', '/git/trees', { base_tree: baseTree, tree: entries });
    return (await gh('POST', '/git/commits', { message, tree: tree.sha, parents: [parent] })).sha;
  }

  function messageFor(what) {
    const first = what.length === 1 ? what[0] : what[0] + ' та ще ' + (what.length - 1);
    return first.slice(0, 100) + '\n\n' + what.map(t => '- ' + t).join('\n') + '\n\n' + MARK;
  }

  async function publish(onStep, askConflict) {
    const photos = await uploadPhotos(onStep);
    const answers = {};
    const askOnce = async title => {
      if (!(title in answers)) answers[title] = await askConflict(title);
      return answers[title];
    };
    for (let attempt = 0; attempt < 4; attempt++) {
      onStep('Зберігаю зміни');
      const head = (await gh('GET', '/git/ref/heads/' + BRANCH)).object.sha;
      const base = await gh('GET', '/git/commits/' + head);
      const stamp = new Date().toISOString();
      const built = await buildFiles(head, stamp, askOnce);
      const what = changes().map(c => c.text);
      if (!what.length) {
        await saveDrafts();
        return null;
      }
      const texts = built.files.map(f => ({ path: f.path, mode: '100644', type: 'blob', content: f.content }));
      const sha = await commit(head, base.tree.sha, photos.concat(texts), messageFor(what));
      if (await moveBranch(sha)) {
        const recent = usedPhotos();
        S.published = built.data;
        S.drafts = Object.assign(emptyDrafts(), { recent });
        await saveDrafts();
        return stamp;
      }
    }
    throw new Trouble('Сайт саме зараз змінює хтось інший. Спробуйте опублікувати за хвилину.');
  }

  // Чекає, доки зміни справді з'являться на сайті
  async function waitLive(stamp) {
    const until = Date.now() + 6 * 60 * 1000;
    while (Date.now() < until) {
      await sleep(5000);
      try {
        const res = await fetch(CONTENT + '?t=' + Date.now(), { cache: 'no-store' });
        if (res.ok && (await res.json()).published_at >= stamp) {
          await refreshCache();
          return true;
        }
      } catch (e) {}
    }
    return false;
  }

  // Браузер до 10 хвилин пам'ятає старі сторінки. Оновлюємо їх, щоб після публікації одразу було видно нове
  function refreshCache() {
    const files = ['./'].concat(PAGES.map(p => p.file));
    return Promise.allSettled(files.map(f => fetch(f, { cache: 'reload' })));
  }

  async function lastChange() {
    const sha = (await gh('GET', '/git/ref/heads/' + BRANCH)).object.sha;
    const c = await gh('GET', '/git/commits/' + sha);
    return {
      sha,
      title: c.message.split('\n')[0],
      date: c.committer.date,
      parent: c.parents.length === 1 && c.message.includes(MARK) ? c.parents[0].sha : ''
    };
  }

  // Повертає сайт до стану перед останньою публікацією; сама публікація лишається в історії
  async function undoLast(last) {
    const before = await gh('GET', '/git/commits/' + last.parent);
    const data = parseContent(await gh('GET', '/contents/' + CONTENT + '?ref=' + last.parent, null, { raw: true }));
    const stamp = new Date().toISOString();
    data.published_at = stamp;
    const entry = { path: CONTENT, mode: '100644', type: 'blob', content: JSON.stringify(data, null, 2) + '\n' };
    // Скасувати скасування - означає повернути публікацію
    const word = last.title.startsWith('Скасовано: ') ? 'Повернуто: ' : 'Скасовано: ';
    const sha = await commit(last.sha, before.tree.sha, [entry], word + last.title.replace(/^(Скасовано|Повернуто): /, '') + '\n\n' + MARK);
    if (!(await moveBranch(sha))) throw new Trouble('Сайт щойно змінився. Оновіть сторінку й спробуйте ще раз.');
    S.published = data;
    return stamp;
  }

  window.SchoolData = {
    S, PAGES, OWNER, FORM, Trouble,
    init, syncTabs, saveDrafts, onChange: fn => listeners.push(fn),
    addPhoto, photoUrl, rawUrl,
    checkKey, setKey, forgetKey, keySince: () => localStorage.getItem(KEY_NAME + '_since') || '',
    readFile, loadPublished, list, stateOf, putItem, removeItem, newId,
    cut, canon, setPage, setFooter, pageName,
    currentContacts, phoneDigits, prettyPhone,
    changes, publish, waitLive, lastChange, undoLast
  };
})();
