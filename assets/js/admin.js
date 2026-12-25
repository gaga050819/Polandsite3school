/* Панель керування: екрани, форми та діалоги */
(function () {
  'use strict';

  // Панель не можна вбудувати в чужу сторінку
  if (window.top !== window.self) {
    document.body.textContent = '';
    return;
  }

  const D = window.SchoolData;
  const Editor = window.SchoolEditor;
  const CLIENT_ID = '749327851839-me3jil7t4ecdfgae838k20ljmukcatad.apps.googleusercontent.com';
  const EMAILS = ['gaga050819@gmail.com', 'polska.school@gmail.com'];
  const EMBLEM = 'assets/icons/school-emblem.jpg';
  const NEWS_PHOTO = 'assets/img/web/img_45_IMG_6320-640.webp';
  const GALLERY = 'fotogalereya.html';

  const $ = id => document.getElementById(id);
  const all = (sel, root) => [...(root || document).querySelectorAll(sel)];

  // Створює елемент; текст завжди вставляється як текст, а не як HTML
  function h(tag, props, ...kids) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    });
    node.append(...kids.filter(x => x !== null && x !== undefined && x !== ''));
    return node;
  }

  function icon(name) {
    const box = document.createElement('template');
    box.innerHTML = '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
    return box.content.firstChild;
  }

  function plural(n, one, few, many) {
    const d = n % 10, h2 = n % 100;
    return n + ' ' + (d === 1 && h2 !== 11 ? one : d > 1 && d < 5 && (h2 < 12 || h2 > 14) ? few : many);
  }

  const today = () => {
    const d = new Date();
    return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const showDate = iso => /^\d{4}-\d\d-\d\d/.test(iso || '') ? iso.slice(0, 10).split('-').reverse().join('.') : iso || '';

  // ---------- Повідомлення й діалоги ----------
  let toastTimer = 0;
  function toast(text, action) {
    clearTimeout(toastTimer);
    const box = $('toast');
    const [label, button] = box.children;
    label.textContent = text;
    button.hidden = !action;
    if (action) {
      button.textContent = action.label;
      button.onclick = () => { box.hidden = true; action.run(); };
    }
    box.hidden = false;
    toastTimer = setTimeout(() => { box.hidden = true; }, action ? 8000 : 5000);
  }

  function busy(text) {
    $('busy').hidden = !text;
    $('busy').querySelector('span').textContent = text;
  }

  function ask(o) {
    const dlg = $('dlgAsk');
    const [yes, no] = all('button', dlg);
    dlg.querySelector('h2').textContent = o.title;
    dlg.querySelector('p').textContent = o.text || '';
    yes.textContent = o.ok;
    no.textContent = o.cancel || 'Скасувати';
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise(done => {
      dlg.addEventListener('close', () => done(dlg.returnValue === 'yes'), { once: true });
    });
  }

  // Якщо вікно просто закрити, публікація зупиниться, а чернетка лишиться
  async function conflict(title) {
    await ask({
      title: '«' + title + '» тим часом змінили',
      text: 'Після того як ви почали редагувати, цю частину сайту змінив хтось інший або ви самі з іншого пристрою.\n\nОпублікувати вашу версію замість тієї? Якщо відкинути, ваші зміни тут зникнуть.',
      ok: 'Опублікувати мою', cancel: 'Відкинути мою'
    });
    const answer = $('dlgAsk').returnValue;
    if (!answer) throw new D.Trouble('Публікацію зупинено. Ваші зміни лишилися в чернетці.');
    return answer === 'yes';
  }

  function pickPhoto(many) {
    const input = $('filePick');
    input.multiple = many;
    input.value = '';
    return new Promise(done => {
      input.onchange = () => done([...input.files]);
      input.oncancel = () => done([]);
      input.click();
    });
  }

  // Виконує дію й показує зрозумілу помилку, якщо щось пішло не так
  async function guard(run) {
    try {
      return await run();
    } catch (e) {
      busy('');
      if (!(e instanceof D.Trouble)) console.error(e);
      toast(e instanceof D.Trouble ? e.message : 'Щось пішло не так. Оновіть сторінку й спробуйте ще раз.');
      if (e.kind === 'key') lostKey();
    }
  }

  function photo(path, fallback) {
    const img = h('img', { loading: 'lazy', alt: '', src: D.photoUrl(path || fallback) });
    img.addEventListener('error', () => { img.src = path && path.startsWith('assets/') ? D.rawUrl(path) : fallback; }, { once: true });
    return img;
  }

  // ---------- Вхід ----------
  const session = {
    get: () => { try { return JSON.parse(sessionStorage.getItem('admin_session')); } catch (e) { return null; } },
    set: user => sessionStorage.setItem('admin_session', JSON.stringify(user)),
    end: () => sessionStorage.removeItem('admin_session')
  };

  function showLogin(message) {
    $('panel').hidden = $('bar').hidden = true;
    $('login').hidden = false;
    $('loginError').hidden = !message;
    $('loginError').textContent = message || '';
    googleButton(0);
  }

  function googleButton(tries) {
    const api = window.google && window.google.accounts && window.google.accounts.id;
    if (!api) {
      if (tries < 40) setTimeout(() => googleButton(tries + 1), 250);
      else $('googleWait').textContent = 'Вхід через Google не завантажився. Перевірте інтернет і оновіть сторінку або увійдіть з ключем.';
      return;
    }
    $('googleWait').hidden = true;
    api.initialize({ client_id: CLIENT_ID, callback: googleLogin, auto_select: false });
    api.renderButton($('googleBtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', width: 290 });
  }

  // Перевірка пошти лише ховає панель від сторонніх. Змінити сайт без ключа GitHub однаково не можна
  function googleLogin(res) {
    let user = {};
    try {
      const part = res.credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      user = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), c => c.charCodeAt(0))));
    } catch (e) {}
    const email = String(user.email || '').toLowerCase();
    let extra = [];
    try { extra = JSON.parse(localStorage.getItem('school_admin_emails')) || []; } catch (e) {}
    const allowed = EMAILS.concat(extra).map(x => String(x).trim().toLowerCase());
    if (!user.email_verified || !allowed.includes(email)) {
      showLogin(email ? 'Пошта ' + email + ' не має доступу до панелі.' : 'Google не підтвердив вхід. Спробуйте ще раз.');
      return;
    }
    session.set({ name: user.name || email });
    enter();
  }

  function keyForm(box, onDone) {
    box.replaceChildren($('keyFormTpl').content.cloneNode(true));
    const link = new URL('https://github.com/settings/personal-access-tokens/new');
    Object.entries({
      // Назви ключів не можуть повторюватися, тому додаємо дату й час
      name: 'Polska szkola panel ' + today() + ' ' + new Date().toTimeString().slice(0, 5),
      target_name: D.OWNER, expires_in: '366', contents: 'write'
    }).forEach(([k, v]) => link.searchParams.set(k, v));
    box.querySelector('[data-key-link]').href = link.href;
    const form = box.querySelector('form');
    const error = form.querySelector('.say');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const key = form.elements.key.value.trim();
      error.hidden = true;
      if (!/^(github_pat_|ghp_)\w{20,}$/.test(key)) {
        error.textContent = 'Це не схоже на ключ GitHub. Він починається з github_pat_ і довший за 40 символів.';
        error.hidden = false;
        return;
      }
      busy('Перевіряю ключ');
      try {
        await D.checkKey(key);
        D.setKey(key, form.elements.remember.checked);
        form.reset();
        await onDone();
      } catch (err) {
        error.textContent = err.kind === 'key' ? 'GitHub не впізнав цей ключ. Скопіюйте його ще раз повністю.' : err.message;
        error.hidden = false;
      } finally {
        busy('');
      }
    });
  }

  function lostKey() {
    D.forgetKey();
    if (!session.get()) showLogin('Ключ GitHub більше не діє. Увійдіть через Google або з новим ключем. Ваші зміни лишилися в чернетці.');
    else if ($('panel').hidden) enter();
    else if (at().view === 'settings') route();
    else render();
  }

  async function enter() {
    $('login').hidden = true;
    busy('Завантажую');
    try {
      await D.loadPublished();
    } catch (e) {
      busy('');
      if (e.kind === 'key') return lostKey();
      if (await ask({ title: 'Не вдалося завантажити дані сайту', text: e.message, ok: 'Спробувати ще раз', cancel: 'Закрити' })) enter();
      else showLogin();
      return;
    }
    busy('');
    const user = session.get();
    $('hello').textContent = user ? 'Вітаємо, ' + user.name + '!' : 'Вітаємо!';
    $('panel').hidden = false;
    legacy();
    route();
  }

  async function logout() {
    if (D.S.key && !(await ask({
      title: 'Вийти з панелі?',
      text: 'Ключ буде видалено з цього пристрою. Щоб публікувати знову, його треба буде вставити ще раз. Чернетки лишаться тут.',
      ok: 'Вийти'
    }))) return;
    D.forgetKey();
    session.end();
    location.hash = '';
    location.reload();
  }

  // ---------- Перехід між розділами ----------
  const VIEWS = {
    home: () => {},
    news: arg => arg ? newsForm(arg) : newsList(),
    gallery: () => galleryView(),
    note: () => noteView(),
    reviews: arg => arg ? reviewForm(arg) : reviewsList(),
    pages: arg => pagesView(arg),
    contacts: () => contactsView(),
    requests: () => requestsView(),
    settings: () => settingsView()
  };

  const at = () => {
    const [view, arg] = location.hash.slice(1).split('/');
    return Object.prototype.hasOwnProperty.call(VIEWS, view) ? { view, arg } : { view: 'home' };
  };

  // Кожен запис в історії браузера пам'ятає, з якого екрана прийшли. Тому «‹ Меню» і «Зберегти»
  // вертаються назад, а не додають новий запис, і кнопка «Назад» на телефоні не водить колами
  const here = () => location.hash || '#home';
  let previous = '';

  function goUp(hash) {
    if ((history.state || {}).from === hash) history.back();
    else location.replace(hash);
  }

  document.addEventListener('click', e => {
    const link = e.target.closest('[data-up]');
    if (!link) return;
    e.preventDefault();
    if ('drop' in link.dataset) sessionStorage.removeItem(D.FORM);
    goUp(link.getAttribute('href'));
  });

  async function route() {
    if ($('panel').hidden) return;
    if (!history.state) history.replaceState({ from: previous }, '');
    previous = here();
    unsaved = null;
    all('dialog[open]').forEach(d => { if (d.id !== 'dlgPublish') d.close(); });
    if (!$('toast').lastElementChild.hidden) $('toast').hidden = true; // «Повернути» діє лише на своєму екрані
    const { view, arg } = at();
    if (Editor.isOpen() && view !== 'pages') await Editor.close();
    const name = arg && (view === 'news' || view === 'reviews') ? view + '-form' : view;
    all('[data-view]').forEach(s => { s.hidden = s.dataset.view !== name; });
    all('.menu a').forEach(a => {
      if (a.hash === '#' + view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    document.body.dataset.at = view;
    window.scrollTo(0, 0);
    render();
    guard(() => VIEWS[view](arg));
  }

  // Оновлює меню та смугу публікації
  function render() {
    if (!D.S.published || $('panel').hidden) return;
    const n = D.changes().length;
    $('bar').hidden = !n;
    $('barList').textContent = plural(n, 'зміна', 'зміни', 'змін') + ' ще не на сайті';
    const info = (key, text, warn) => {
      const node = document.querySelector('[data-info="' + key + '"]');
      node.textContent = text;
      node.classList.toggle('warn', !!warn);
    };
    const news = D.list('news').length;
    const reviews = D.list('reviews').length;
    info('news', news ? plural(news, 'новина', 'новини', 'новин') : 'Поки немає');
    info('reviews', reviews ? plural(reviews, 'відгук', 'відгуки', 'відгуків') : 'Поки немає');
    info('note', (D.S.drafts.announcement || D.S.published.announcement).enabled ? 'Показується' : 'Вимкнено');
    info('key', D.S.key ? 'Ключ підключено' : 'Потрібен ключ', !D.S.key);
    $('needKey').hidden = !!D.S.key;
  }

  function saved(text) {
    toast((text || 'Збережено') + '. Щоб це побачили на сайті, натисніть «Опублікувати».');
  }

  // ---------- Незбережений текст ----------
  // Телефон може закрити вкладку, поки вибирають фото. Набране у формі повертаємо після перезавантаження
  let unsaved = null; // форма, у якій щось змінили, але ще не натиснули «Зберегти»

  ['newsForm', 'reviewsForm', 'noteForm', 'contactsForm'].forEach(id => {
    $(id).addEventListener('input', () => { unsaved = $(id); });
  });

  function keepForm(form, item) {
    unsaved = $(form);
    sessionStorage.setItem(D.FORM, JSON.stringify({ at: here(), item }));
  }

  function keptForm() {
    try {
      const kept = JSON.parse(sessionStorage.getItem(D.FORM));
      return kept && kept.at === here() ? kept.item : null;
    } catch (e) {
      return null;
    }
  }

  const dropForm = () => sessionStorage.removeItem(D.FORM);

  function tellKept(form) {
    unsaved = $(form);
    toast('Це ваш незбережений текст.', { label: 'Очистити', run: () => { dropForm(); route(); } });
  }

  // ---------- Новини ----------
  const STATES = { new: 'Ще не на сайті', changed: 'Зміни ще не на сайті' };
  const tagFor = (kind, id) => {
    const st = D.stateOf(kind, id);
    return st ? h('span', { className: 'tag' }, STATES[st]) : null;
  };

  const actions = (kind, x, name) => h('div', { className: 'row' },
    h('a', { className: 'btn sm ghost', href: '#' + kind + '/' + x.id, 'aria-label': 'Змінити: ' + name }, 'Змінити'),
    h('button', {
      className: 'btn sm ghost bad', type: 'button', 'aria-label': 'Видалити: ' + name,
      onclick: () => guard(async () => {
        if (!(await ask({ title: 'Видалити?', text: name, ok: 'Видалити' }))) return;
        await D.removeItem(kind, x.id);
        route();
      })
    }, 'Видалити'));

  function newsList() {
    const items = D.list('news');
    $('newsList').replaceChildren(...(items.length ? items.map(x => h('div', { className: 'item' },
      photo(x.thumb || x.photo, NEWS_PHOTO),
      h('div', {}, h('b', {}, x.title), h('p', {}, showDate(x.date) + ' · ' + x.category), tagFor('news', x.id)),
      actions('news', x, x.title)
    )) : [h('div', { className: 'empty' }, 'Новин поки немає. Додайте першу: вона з\'явиться на головній сторінці та в розділі «Новини».')]));
  }

  let newsDraft = null;

  function newsForm(id) {
    const old = D.list('news').find(x => x.id === id);
    if (!old && id !== 'new') return goUp('#news');
    const kept = keptForm();
    if (kept) tellKept('newsForm');
    newsDraft = kept || (old ? Object.assign({}, old) : { id: D.newId('news') });
    $('newsFormTitle').textContent = old ? 'Змінити новину' : 'Нова новина';
    const f = $('newsForm').elements;
    f.title.value = newsDraft.title || '';
    f.date.value = newsDraft.date || today();
    f.category.value = newsDraft.category || 'Подія';
    if (!f.category.value) f.category.value = 'Подія';
    f.text.value = newsDraft.text || '';
    newsPhotoView();
  }

  const newsFields = () => {
    const f = $('newsForm').elements;
    return { title: f.title.value.trim(), date: f.date.value, category: f.category.value, text: f.text.value.trim() };
  };
  const keepNews = () => keepForm('newsForm', Object.assign({}, newsDraft, newsFields()));
  $('newsForm').addEventListener('input', keepNews);

  function newsPhotoView() {
    const img = $('newsPhoto');
    const has = !!newsDraft.photo;
    img.hidden = !has;
    if (has) img.replaceWith(Object.assign(photo(newsDraft.thumb || newsDraft.photo, NEWS_PHOTO), { id: 'newsPhoto' }));
    $('newsPhotoDrop').hidden = !has;
    $('newsPhotoPick').querySelector('span').textContent = has ? 'Замінити фото' : 'Вибрати фото';
  }

  $('newsPhotoPick').addEventListener('click', () => guard(async () => {
    const files = await pickPhoto(false);
    if (!files.length) return;
    busy('Готую фото');
    const p = await D.addPhoto(files[0]);
    busy('');
    newsDraft.photo = p.src;
    newsDraft.thumb = p.thumb;
    keepNews();
    newsPhotoView();
  }));

  $('newsPhotoDrop').addEventListener('click', () => {
    delete newsDraft.photo;
    delete newsDraft.thumb;
    keepNews();
    newsPhotoView();
  });

  $('newsForm').addEventListener('submit', e => {
    e.preventDefault();
    guard(async () => {
      const fields = newsFields();
      if (!fields.text || !fields.title) return toast('Заповніть заголовок і текст новини.');
      await D.putItem('news', Object.assign(newsDraft, fields));
      dropForm();
      goUp('#news');
      saved('Новину збережено');
    });
  });

  // ---------- Відгуки ----------
  function reviewsList() {
    const items = D.list('reviews');
    $('reviewsList').replaceChildren(...(items.length ? items.map(x => h('div', { className: 'item' },
      photo('', EMBLEM),
      h('div', {}, h('b', {}, x.name + ' ', h('span', { className: 'stars', 'aria-label': 'Оцінка ' + x.rating + ' з 5' }, '★'.repeat(x.rating))),
        h('p', {}, x.text), tagFor('reviews', x.id)),
      actions('reviews', x, x.name)
    )) : [h('div', { className: 'empty' }, 'Опублікованих відгуків поки немає.')]));
  }

  let reviewDraft = null;

  function reviewForm(id) {
    const old = D.list('reviews').find(x => x.id === id);
    if (!old && id !== 'new') return goUp('#reviews');
    const kept = keptForm();
    if (kept) tellKept('reviewsForm');
    reviewDraft = kept || (old ? Object.assign({}, old) : { id: D.newId('review') });
    $('reviewsFormTitle').textContent = old ? 'Змінити відгук' : 'Новий відгук';
    const f = $('reviewsForm').elements;
    f.name.value = reviewDraft.name || '';
    f.badge.value = reviewDraft.badge || 'parents';
    if (!f.badge.value) f.badge.value = 'parents';
    f.rating.value = String(reviewDraft.rating || 5);
    f.date.value = reviewDraft.date || today();
    f.text.value = reviewDraft.text || '';
  }

  const reviewFields = () => {
    const f = $('reviewsForm').elements;
    return {
      name: f.name.value.trim(), badge: f.badge.value, badgeLabel: f.badge.selectedOptions[0].text,
      rating: Number(f.rating.value), text: f.text.value.trim(), date: f.date.value
    };
  };
  $('reviewsForm').addEventListener('input', () => keepForm('reviewsForm', Object.assign({}, reviewDraft, reviewFields())));

  $('reviewsForm').addEventListener('submit', e => {
    e.preventDefault();
    guard(async () => {
      const fields = reviewFields();
      if (!fields.name || !fields.text) return toast('Заповніть ім\'я та текст відгуку.');
      await D.putItem('reviews', Object.assign(reviewDraft, fields));
      dropForm();
      goUp('#reviews');
      saved('Відгук збережено');
    });
  });

  // ---------- Оголошення ----------
  function noteView() {
    const note = D.S.drafts.announcement || D.S.published.announcement;
    const f = $('noteForm').elements;
    f.enabled.checked = !!note.enabled;
    f.text.value = note.text || '';
    notePreview();
  }

  function notePreview() {
    const f = $('noteForm').elements;
    $('noteView').classList.toggle('off', !f.enabled.checked);
    $('noteView').textContent = f.enabled.checked ? f.text.value.trim() || 'Напишіть текст оголошення' : 'Оголошення не показується';
  }

  $('noteForm').addEventListener('input', notePreview);
  $('noteForm').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target.elements;
    guard(async () => {
      const next = { enabled: f.enabled.checked, text: f.text.value.trim() };
      if (next.enabled && !next.text) return toast('Напишіть текст оголошення.');
      const now = D.S.published.announcement;
      const same = !!now.enabled === next.enabled && (now.text || '') === next.text;
      D.S.drafts.announcement = same ? null : next;
      await D.saveDrafts();
      unsaved = null;
      if (same) toast('На сайті вже саме так, публікувати нічого.');
      else saved();
    });
  });

  // ---------- Контакти ----------
  let contactsNow = null;

  async function contactsView() {
    contactsNow = null;
    busy('Завантажую');
    contactsNow = await D.currentContacts();
    busy('');
    const d = D.S.drafts.contacts || {};
    const f = $('contactsForm').elements;
    ['phone1', 'phone2'].forEach(k => {
      const v = d[k] ? d[k][1] : contactsNow[k];
      f[k].value = v ? '+38 ' + D.prettyPhone(v) : '';
      f[k].closest('.field').hidden = !contactsNow[k];
      f[k].required = !!contactsNow[k];
    });
    f.email.value = d.email ? d.email[1] : contactsNow.email;
    f.email.closest('.field').hidden = !contactsNow.email;
    f.email.required = !!contactsNow.email;
  }

  $('contactsForm').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target.elements;
    guard(async () => {
      if (!contactsNow) return route(); // минулого разу не завантажилося
      const next = contactsNow.email ? { email: f.email.value.trim() } : {};
      for (const k of ['phone1', 'phone2']) {
        if (!contactsNow[k]) continue;
        next[k] = D.phoneDigits(f[k].value);
        if (!next[k]) {
          f[k].focus();
          return toast('Перевірте номер: має бути 10 цифр, наприклад 096 953 9065.');
        }
      }
      if (next.phone1 && next.phone1 === next.phone2) return toast('Обидва номери однакові. Введіть різні.');
      const diff = {};
      Object.keys(next).forEach(k => { if (next[k] !== contactsNow[k]) diff[k] = [contactsNow[k], next[k]]; });
      D.S.drafts.contacts = Object.keys(diff).length ? diff : null;
      await D.saveDrafts();
      unsaved = null;
      if (D.S.drafts.contacts) saved('Контакти збережено');
      else toast('На сайті вже саме так, публікувати нічого.');
    });
  });

  // ---------- Фотогалерея ----------
  let gallery = null; // {published, box, was}: опублікований HTML, робоча копія, адреси опублікованих фото

  async function loadGallery() {
    const published = D.cut(await D.readFile(GALLERY), 'main').html;
    const draft = D.S.drafts.pages[GALLERY];
    const box = document.implementation.createHTMLDocument('').createElement('div');
    box.innerHTML = draft ? draft.html : published;
    gallery = { published, box, was: sources(published) };
  }

  async function galleryView() {
    gallery = null;
    busy('Завантажую');
    await loadGallery();
    busy('');
    drawGallery();
  }

  // Нові картки стають на початку галереї. photo - {src, srcset} або просто адреса
  function addCards(list) {
    const grid = gallery.box.querySelector('.gallery-grid');
    if (!grid) throw new D.Trouble('На сторінці «Фотогалерея» видалено місце для фото. Скасуйте її зміни й спробуйте ще раз.');
    const doc = grid.ownerDocument;
    const fresh = list.map(({ photo, caption }) => {
      const img = doc.createElement('img');
      img.setAttribute('src', photo.src);
      if (photo.srcset) {
        img.setAttribute('srcset', photo.srcset);
        img.setAttribute('sizes', '(max-width:480px) 100vw, (max-width:1024px) 50vw, 400px');
      }
      img.setAttribute('alt', 'Фотогалерея польської школи - фото');
      const badge = doc.createElement('span');
      badge.className = 'gallery-badge';
      badge.textContent = caption || 'Світлина';
      const card = doc.createElement('div');
      card.className = 'gallery-card reveal';
      card.setAttribute('data-lightbox', '');
      card.append('\n        ', img, '\n        ', badge, '\n      ');
      return card;
    });
    grid.prepend(...fresh.flatMap(card => ['\n      ', card]));
  }

  function sources(html) {
    const box = document.createElement('template');
    box.innerHTML = html;
    return new Set(all('.gallery-card img', box.content).map(i => i.getAttribute('src')));
  }

  const cards = () => all('.gallery-grid .gallery-card', gallery.box).filter(c => c.querySelector('img'));

  // Підпис під фото: прочитати або змінити
  function captionOf(card, text) {
    let badge = card.querySelector('.gallery-badge');
    if (text !== undefined) {
      if (!badge) {
        badge = card.ownerDocument.createElement('span');
        badge.className = 'gallery-badge';
        card.append(badge);
      }
      badge.textContent = text;
    }
    return badge ? badge.textContent.trim() : '';
  }

  function drawGallery() {
    const list = cards();
    $('galleryInfo').textContent = plural(list.length, 'фото', 'фото', 'фото') + '. Нові з\'являються на початку. Торкніться фото, щоб підписати його чи прибрати.';
    $('galleryGrid').replaceChildren(...list.map(card => {
      const src = card.querySelector('img').getAttribute('src');
      return h('button', { type: 'button', className: gallery.was.has(src) ? '' : 'new', onclick: () => openPhoto(card) },
        photo(smallOf(card), EMBLEM), h('span', {}, captionOf(card)));
    }));
  }

  // Мала копія фото з srcset, щоб сітка з сотні фото відкривалася швидко
  function smallOf(card) {
    const img = card.querySelector('img');
    return (img.getAttribute('srcset') || '').split(' ')[0] || img.getAttribute('src');
  }

  async function saveGallery() {
    cards().forEach((card, i) => {
      const img = card.querySelector('img');
      if (/^Світлина( \d+)?$/.test(captionOf(card))) captionOf(card, 'Світлина ' + (i + 1));
      if (/ - фото( \d+)?$/.test(img.alt)) img.alt = img.alt.replace(/ - фото( \d+)?$/, ' - фото ' + (i + 1));
      // Перші фото видно одразу, решта вантажиться під час гортання
      if (i < 6) img.removeAttribute('loading');
      else img.setAttribute('loading', 'lazy');
    });
    const now = new Set(cards().map(c => c.querySelector('img').getAttribute('src')));
    const added = [...now].filter(x => !gallery.was.has(x)).length;
    const gone = [...gallery.was].filter(x => !now.has(x)).length;
    const note = [added && 'додано ' + added, gone && 'прибрано ' + gone].filter(Boolean).join(', ') || 'підписи чи порядок';
    drawGallery();
    await D.setPage(GALLERY, gallery.box.innerHTML, gallery.published, note);
  }

  $('galleryAdd').addEventListener('click', () => guard(async () => {
    if (!gallery) return route(); // минулого разу не завантажилося
    const files = await pickPhoto(true);
    const failed = [];
    const fresh = [];
    for (let i = 0; i < files.length; i++) {
      busy('Готую фото ' + (i + 1) + ' з ' + files.length);
      try {
        fresh.push({ photo: await D.addPhoto(files[i]) });
      } catch (e) {
        if (!(e instanceof D.Trouble)) throw e;
        failed.push(e.message);
      }
    }
    busy('');
    if (fresh.length) {
      addCards(fresh);
      await saveGallery();
      saved('Додано ' + fresh.length + ' фото');
    }
    if (failed.length) toast((fresh.length ? 'Додано ' + fresh.length + ' з ' + files.length + '. ' : '') + failed[0]);
  }));

  let openCard = null;

  function openPhoto(card) {
    openCard = card;
    const src = card.querySelector('img').getAttribute('src');
    $('photoBig').onerror = () => { $('photoBig').onerror = null; $('photoBig').src = D.rawUrl(src); };
    $('photoBig').src = D.photoUrl(src);
    $('photoForm').elements.caption.value = captionOf(card);
    $('dlgPhoto').showModal();
  }

  $('photoForm').addEventListener('submit', e => {
    e.preventDefault();
    $('dlgPhoto').close();
    captionOf(openCard, e.target.elements.caption.value.trim() || 'Світлина');
    guard(saveGallery);
  });

  $('photoFirst').addEventListener('click', () => {
    $('dlgPhoto').close();
    openCard.parentElement.prepend('\n      ', openCard);
    guard(saveGallery);
  });

  $('photoDrop').addEventListener('click', () => {
    $('dlgPhoto').close();
    const card = openCard;
    const next = card.nextElementSibling;
    const grid = card.parentElement;
    card.remove();
    guard(saveGallery);
    toast('Фото прибрано з галереї', { label: 'Повернути', run: () => {
      grid.insertBefore(card, next && next.parentElement === grid ? next : null);
      guard(saveGallery);
    } });
  });

  // ---------- Сторінки ----------
  async function pagesView(file) {
    if (Editor.isOpen()) await Editor.close();
    const page = D.PAGES.find(p => p.file === file && !p.hidden);
    if (page) {
      try {
        await Editor.open(file, { toast, ask, askLink, pickPhoto, busy });
      } catch (e) {
        await Editor.close();
        goUp('#pages');
        throw e;
      }
      return;
    }
    $('pagesList').replaceChildren(...D.PAGES.filter(p => !p.hidden).map(p => h('a', { className: 'item bare', href: '#pages/' + p.file },
      h('div', {}, h('b', {}, p.name), D.S.drafts.pages[p.file] ? h('span', { className: 'tag' }, STATES.changed) : null),
      icon('edit'))));
  }

  $('edClose').addEventListener('click', () => goUp('#pages'));
  $('edUndo').addEventListener('click', () => Editor.undo());
  all('.ed-size button').forEach(b => b.addEventListener('click', () => {
    all('.ed-size button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('edFrame').style.maxWidth = b.dataset.size;
  }));

  function askLink(href) {
    const form = $('linkForm');
    const f = form.elements;
    const own = D.PAGES.find(p => p.file === href && !p.hidden);
    f.page.replaceChildren(h('option', { value: '' }, 'Інша адреса'), ...D.PAGES.filter(p => !p.hidden).map(p => h('option', { value: p.file }, p.name)));
    f.page.value = own ? href : '';
    f.url.value = own ? '' : href.replace(/^(tel|mailto):/, '');
    $('linkError').hidden = true;
    f.page.onchange = () => { if (f.page.value) f.url.value = ''; };
    f.url.oninput = () => { if (f.url.value) f.page.value = ''; };
    $('dlgLink').showModal();
    return new Promise(done => {
      let result = null;
      form.onsubmit = e => {
        e.preventDefault();
        result = f.page.value || toHref(f.url.value.trim());
        if (result) $('dlgLink').close();
        else {
          $('linkError').textContent = 'Виберіть сторінку або введіть адресу, телефон чи пошту.';
          $('linkError').hidden = false;
        }
      };
      $('dlgLink').addEventListener('close', () => done(result), { once: true });
    });
  }

  // Приймає лише безпечні види адрес
  function toHref(text) {
    if (/^https?:\/\/\S+$/i.test(text)) return text;
    if (/^#[\w-]+$/.test(text) || /^[\w-]+\.html(#[\w-]+)?$/.test(text)) return text;
    if (/^[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/.test(text)) return 'mailto:' + text;
    if (D.phoneDigits(text)) return 'tel:+38' + D.phoneDigits(text);
    if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text)) return 'https://' + text;
    return '';
  }

  // ---------- Заявки ----------
  function requestsView() {
    const url = localStorage.getItem('school_sheet_url') || '';
    $('sheetForm').elements.url.value = url;
    $('sheetOpen').href = /^https:\/\//.test(url) ? url : 'https://docs.google.com/spreadsheets/u/0/';
  }

  $('sheetForm').addEventListener('submit', e => {
    e.preventDefault();
    localStorage.setItem('school_sheet_url', e.target.elements.url.value.trim());
    requestsView();
    toast('Запам\'ятав на цьому пристрої.');
  });

  // ---------- Налаштування ----------
  let last = null;

  async function settingsView() {
    $('keyOn').hidden = !D.S.key;
    $('keyOff').hidden = !!D.S.key;
    $('lastBox').hidden = true;
    if (!D.S.key) {
      keyForm($('keyOff').querySelector('[data-key-form]'), async () => {
        await D.loadPublished();
        route();
        toast(D.changes().length ? 'Ключ підключено. Тепер натисніть «Опублікувати».' : 'Ключ підключено.');
      });
      return;
    }
    const since = D.keySince();
    $('keySince').textContent = since
      ? 'Цей пристрій пам\'ятає ключ із ' + showDate(since) + '. Ключ діє рік, потім GitHub попросить створити новий.'
      : 'Ключ діятиме, доки ви не закриєте вкладку.';
    last = await D.lastChange();
    $('lastText').textContent = new Date(last.date).toLocaleString('uk-UA', { dateStyle: 'long', timeStyle: 'short' }) + '. ' +
      (last.parent ? last.title : 'Цю зміну внесли не з панелі, а прямо на GitHub.');
    $('lastUndo').hidden = !last.parent;
    $('lastBox').hidden = false;
  }

  $('keyForget').addEventListener('click', () => guard(async () => {
    if (!(await ask({ title: 'Забути ключ?', text: 'Щоб публікувати з цього пристрою знову, ключ треба буде вставити ще раз.', ok: 'Забути' }))) return;
    if (!session.get()) session.set({ name: 'адміністраторе' });
    D.forgetKey();
    route();
  }));

  $('lastUndo').addEventListener('click', () => guard(async () => {
    if (!(await ask({ title: 'Скасувати публікацію?', text: last.title + '\n\nСайт стане таким, як був перед нею.', ok: 'Скасувати публікацію', cancel: 'Ні' }))) return;
    showPublish('Скасовую публікацію', 'Повертаю попередній вигляд сайту');
    try {
      await follow(await D.undoLast(last), 'Публікацію скасовано');
    } catch (e) {
      failPublish(e);
    }
  }));

  $('logout').addEventListener('click', logout);

  // ---------- Публікація ----------
  let publishing = false;
  let followed = 0;

  function showPublish(title, text, done) {
    $('pubTitle').textContent = title;
    $('pubText').textContent = text;
    $('pubMeter').hidden = !!done;
    $('pubClose').hidden = publishing;
    $('pubSite').hidden = done !== 'live';
    if (!$('dlgPublish').open) $('dlgPublish').showModal();
  }

  async function startPublish() {
    if ($('dlgList').open) $('dlgList').close();
    if (publishing) return;
    if (unsaved) {
      const save = unsaved.querySelector('[type=submit]');
      save.scrollIntoView({ block: 'center' });
      save.focus({ preventScroll: true });
      toast('Спершу натисніть «Зберегти», щоб ці зміни теж опублікувалися.');
      return;
    }
    if (!D.S.key) {
      location.hash = '#settings';
      toast('Щоб публікувати, підключіть ключ. Це потрібно зробити один раз.');
      return;
    }
    publishing = true;
    showPublish('Публікую', 'Не закривайте цю вкладку');
    try {
      const stamp = await D.publish(text => showPublish('Публікую', text + '\nНе закривайте цю вкладку.'), conflict);
      publishing = false;
      if (!stamp) {
        $('dlgPublish').close();
        toast('Публікувати нічого: усі зміни скасовано.');
        route();
        return;
      }
      await follow(stamp, 'Опубліковано');
    } catch (e) {
      publishing = false;
      failPublish(e);
    }
  }

  // Каже «на сайті» лише тоді, коли сайт справді віддає нову версію
  async function follow(stamp, title) {
    const turn = ++followed;
    showPublish(title, 'Сайт оновлюється, зазвичай це одна-дві хвилини. Вікно можна закрити.');
    route();
    const live = await D.waitLive(stamp);
    if (turn !== followed) return;
    const text = live ? 'Зміни вже на сайті. Якщо на іншому пристрої видно старе, оновіть там сторінку.' : 'Зміни збережено, але сайт оновлюється довше, ніж звичайно. Перевірте його за кілька хвилин.';
    if ($('dlgPublish').open) showPublish(live ? 'Готово' : title, text, live ? 'live' : 'slow');
    else toast(text);
  }

  function failPublish(e) {
    if (!(e instanceof D.Trouble)) console.error(e);
    if (e.kind === 'key' && !session.get()) {
      $('dlgPublish').close();
      return lostKey();
    }
    showPublish('Не опубліковано', e instanceof D.Trouble ? e.message : 'Сталася неочікувана помилка. Ваші зміни лишилися в чернетці.', 'fail');
    if (e.kind === 'key') lostKey();
  }

  $('dlgPublish').addEventListener('cancel', e => { if (publishing) e.preventDefault(); });
  $('barPublish').addEventListener('click', startPublish);
  $('listPublish').addEventListener('click', startPublish);
  $('barList').addEventListener('click', () => { drawChanges(); $('dlgList').showModal(); });

  function drawChanges() {
    $('changesList').replaceChildren(...D.changes().map(c => h('li', {}, c.text,
      h('button', { type: 'button', 'aria-label': 'Скасувати: ' + c.text, onclick: () => guard(async () => {
        await c.undo();
        if (D.changes().length) drawChanges();
        else $('dlgList').close();
        route();
      }) }, 'Скасувати'))));
  }

  window.addEventListener('beforeunload', e => {
    if (!publishing) return;
    e.preventDefault();
    e.returnValue = '';
  });

  // ---------- Дані старої панелі, що лежали лише в цьому браузері ----------
  function readOld(name) {
    try { return JSON.parse(localStorage.getItem(name)); } catch (e) { return null; }
  }

  function oldDate(text, id) {
    const months = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
    const two = n => String(n).padStart(2, '0');
    let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text || '');
    if (m) return m[3] + '-' + two(m[2]) + '-' + two(m[1]);
    m = /^(\d{1,2})\s+([а-яіїє]{3})\S*\s+(\d{4})/i.exec(text || '');
    if (m && months.includes(m[2].toLowerCase())) return m[3] + '-' + two(months.indexOf(m[2].toLowerCase()) + 1) + '-' + two(m[1]);
    m = /\d{13}/.exec(id || '');
    return m ? new Date(Number(m[0])).toISOString().slice(0, 10) : today();
  }

  const OLD_DONE = 'school_old_done'; // 'items' - усе, крім сторінок, перенесено; 'all' - більше не показувати

  function oldData() {
    const list = x => (Array.isArray(x) ? x.filter(Boolean) : []);
    const content = readOld('school_site_content') || {};
    const photos = content.gallery || {};
    const note = content.announcement || {};
    const pages = Object.assign({}, content.page_html);
    D.PAGES.forEach(p => {
      const html = localStorage.getItem('school_page_main_' + p.file);
      if (html) pages[p.file] = html;
    });
    const moved = localStorage.getItem(OLD_DONE) === 'items';
    return {
      news: moved ? [] : list(readOld('school_news_list')).filter(x => x.title),
      reviews: moved ? [] : list(readOld('school_approved_reviews')).filter(x => x.text),
      added: moved ? [] : list(photos.added).filter(x => x.src),
      deleted: moved ? [] : list(photos.deleted),
      note: !moved && note.enabled && note.text ? { enabled: true, text: String(note.text) } : null,
      pages
    };
  }

  function legacy() {
    if (localStorage.getItem(OLD_DONE) === 'all') return;
    const old = oldData();
    const names = Object.keys(old.pages);
    const parts = [
      old.news.length && plural(old.news.length, 'новина', 'новини', 'новин'),
      old.added.length && old.added.length + ' фото для галереї',
      old.deleted.length && plural(old.deleted.length, 'прибране фото', 'прибрані фото', 'прибраних фото'),
      old.reviews.length && plural(old.reviews.length, 'відгук', 'відгуки', 'відгуків'),
      old.note && 'оголошення'
    ].filter(Boolean);
    $('legacy').hidden = !parts.length && !names.length;
    $('legacyText').textContent = parts.length
      ? parts.join(', ') + '. Стара панель зберігала це лише в цьому браузері, тож відвідувачі нічого не бачили. Додати в чернетки, щоб опублікувати?'
      : 'Стара панель зберігала зміни лише в цьому браузері, тож відвідувачі їх не бачили.';
    $('legacyAdd').hidden = !parts.length;
    $('legacySkip').textContent = parts.length ? 'Не потрібно' : 'Сховати';
    $('legacyPages').hidden = !names.length;
    $('legacyList').replaceChildren(...names.map(file => h('button', {
      type: 'button', className: 'btn sm ghost', onclick: () => showOldText(file, old.pages[file])
    }, D.pageName(file))));
  }

  function showOldText(file, html) {
    const box = new DOMParser().parseFromString(html, 'text/html').body;
    box.querySelectorAll('script,style').forEach(x => x.remove());
    $('dlgText').querySelector('h2').textContent = D.pageName(file);
    $('dlgText').querySelector('textarea').value = box.textContent.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
    $('dlgText').showModal();
  }

  // Старе фото - це картинка просто в тексті або звичайна адреса
  async function oldPhoto(src, name) {
    if (!/^data:image\//.test(src)) return /^(https:\/\/|assets\/)/.test(src) ? { src } : null;
    try {
      const [head, body] = src.split(',');
      const bytes = Uint8Array.from(atob(body), c => c.charCodeAt(0));
      return await D.addPhoto(new File([bytes], name, { type: head.slice(5).split(';')[0] }));
    } catch (e) {
      return null;
    }
  }

  async function importOld() {
    const old = oldData();
    let lost = 0;
    busy('Переношу');
    if (old.added.length || old.deleted.length) await loadGallery();
    for (const x of old.news) {
      const item = { id: String(x.id || D.newId('news')), title: String(x.title), category: x.category || 'Подія', date: oldDate(x.date, x.id), text: String(x.text || x.excerpt || '') };
      if (x.photo && x.photo !== 'assets/img/web/img_45_IMG_6320.webp') {
        const p = await oldPhoto(String(x.photo), item.title);
        if (p) Object.assign(item, { photo: p.src }, p.thumb ? { thumb: p.thumb } : {});
        else lost++;
      }
      D.S.drafts.news.set[item.id] = item;
    }
    old.reviews.forEach(x => {
      const id = String(x.id || D.newId('review'));
      // Пошту людини навмисно не переносимо: файл з відгуками бачать усі
      D.S.drafts.reviews.set[id] = {
        id, name: String(x.name || 'Без імені'), badge: x.badge || 'school', badgeLabel: x.badgeLabel || 'Учень суботньої школи',
        rating: Math.min(5, Math.max(1, Number(x.rating) || 5)), text: String(x.text), date: oldDate(x.date, x.id)
      };
    });
    const note = D.S.published.announcement;
    if (old.note && !(note.enabled && note.text === old.note.text)) D.S.drafts.announcement = old.note;
    if (old.added.length || old.deleted.length) {
      cards().forEach(card => {
        const src = card.querySelector('img').getAttribute('src');
        if (old.deleted.some(gone => src.includes(gone))) card.remove();
      });
      const fresh = [];
      for (const x of old.added) {
        const photo = await oldPhoto(String(x.src), String(x.title || 'фото'));
        if (photo) fresh.unshift({ photo, caption: x.title === 'Нова світлина' ? '' : x.title });
        else lost++;
      }
      addCards(fresh);
      await saveGallery();
    }
    await D.saveDrafts();
    busy('');
    localStorage.setItem(OLD_DONE, 'items');
    legacy();
    route();
    if (lost) toast('Додано в чернетки. ' + plural(lost, 'фото', 'фото', 'фото') + ' перенести не вдалося, додайте їх ще раз.');
    else saved('Додано в чернетки');
  }

  $('legacyAdd').addEventListener('click', () => guard(importOld));
  $('legacySkip').addEventListener('click', () => {
    localStorage.setItem(OLD_DONE, 'all');
    $('legacy').hidden = true;
  });

  // ---------- Старт ----------
  $('theme').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    if (dark) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    localStorage.setItem('site_theme', dark ? 'dark' : 'light');
  });
  if (localStorage.getItem('site_theme') === 'dark') document.documentElement.dataset.theme = 'dark';

  all('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  window.addEventListener('hashchange', route);

  // Людина повернулася до цієї вкладки: у сусідній могли щось змінити
  async function syncTabs() {
    if ($('panel').hidden || publishing || document.hidden) return;
    if (!(await D.syncTabs())) return;
    if (Editor.isOpen()) render();
    else route();
  }
  document.addEventListener('visibilitychange', () => guard(syncTabs));
  window.addEventListener('focus', () => guard(syncTabs));

  D.onChange(render);

  keyForm($('loginKey').querySelector('[data-key-form]'), enter);

  if (at().view === 'home') history.replaceState(null, '', '#home');

  D.init().then(() => {
    if (D.S.key || session.get()) enter();
    else showLogin();
  }).catch(e => {
    console.error(e);
    showLogin('Браузер не дає зберігати чернетки. Вимкніть приватний режим або відкрийте панель в іншому браузері.');
  });
})();
