/* Панель керування: редактор сторінок.
   Сторінка відкривається в рамці без власних скриптів, тож те, що видно в рамці, і є
   вихідним HTML. Службові позначки редактора починаються з data-ed і не потрапляють на сайт. */
(function () {
  'use strict';

  const D = window.SchoolData;

  const INLINE = 'A,B,STRONG,I,EM,SPAN,SMALL,U,SUP,SUB,MARK,TIME'.split(',');
  const ONE_LINE = /^(H[1-6]|A|SPAN|EM|STRONG|B|TD|TH|LABEL)$/;
  const UNITS = '.card,.course-card,.contact-item,.stat-item,.faq-item,.gallery-card,.frame,.slide,li,tr,blockquote,section';
  const LIVE_PARTS = 'form,iframe,#newsGrid,#reviewsGrid,#openReviewBtn,.gallery-grid';

  const FRAME_CSS = `
    *,*::before,*::after{animation:none!important;transition:none!important}
    html{scroll-behavior:auto}
    body{padding-bottom:40px}
    .reveal,.hero p,.hero-actions{opacity:1!important;transform:none!important}
    .hero h1 em,.flag,.frame img{transform:none!important}
    .hero h1 span{overflow:visible!important}
    .header{position:absolute!important}
    .header *{pointer-events:none}
    .faq-answer{max-height:none!important;padding:0 24px 22px!important}
    .faq-arrow{transform:rotate(180deg)}
    main,footer{cursor:pointer}
    main img{cursor:pointer!important}
    main iframe{pointer-events:none}
    .hero{min-height:0!important;flex-direction:column;align-items:stretch!important;padding-top:var(--header)}
    .hero::before{display:none}
    .hero-inner{padding-top:32px!important;padding-bottom:40px!important}
    .slides{position:static!important;display:flex;gap:12px;overflow-x:auto;padding:16px}
    .slide{position:relative!important;inset:auto!important;opacity:1!important;flex:0 0 200px;height:130px}
    .slide img{transform:none!important;border-radius:10px}
    .hero .scroll,.hero .dots{display:none}
    .gallery-badge{opacity:1!important;transform:none!important}
    .gallery-card::after{opacity:1!important;pointer-events:none}
    #newsGrid::before,#reviewsGrid::before{grid-column:1/-1;padding:26px;border:2px dashed var(--line);border-radius:16px;text-align:center;color:var(--ink-soft)}
    #newsGrid::before{content:"Тут показуються новини. Їх додають у розділі «Новини»."}
    #reviewsGrid::before{content:"Тут показуються відгуки. Їх додають у розділі «Відгуки»."}
    [data-ed-sel]{outline:3px solid #c8102e!important;outline-offset:3px}
    img[data-ed-sel],.slide[data-ed-sel],.gallery-card[data-ed-sel],section[data-ed-sel],tr[data-ed-sel],td[data-ed-sel],th[data-ed-sel],.footer-inner[data-ed-sel]{outline-offset:-3px}
    [contenteditable]{outline-color:#18864b!important;cursor:text}
  `;

  const el = id => document.getElementById(id);
  let page = null;      // {file, main, footer} - опублікований вміст
  let doc = null;       // документ у рамці
  let selected = null;
  let typing = null;    // елемент, текст якого зараз змінюють
  let history = [];
  let saveTimer = 0;
  let ui = null;        // toast/ask/pickPhoto з admin.js
  let turn = 0;         // редактор могли закрити, поки сторінка ще вантажилася

  // ---------- Відкриття ----------
  async function open(file, helpers) {
    const mine = ++turn;
    ui = helpers;
    selected = typing = null;
    history = [];
    el('editor').hidden = false;
    document.documentElement.classList.add('ed-open');
    el('edTitle').textContent = D.pageName(file);
    el('edLoading').hidden = false;
    renderBar();
    const raw = await D.readFile(file);
    if (mine !== turn) return;
    page = { file, main: D.cut(raw, 'main').html, footer: D.cut(raw, 'footer').html };
    const src = new DOMParser().parseFromString(raw, 'text/html');
    const drafts = D.S.drafts;
    if (drafts.pages[file]) src.querySelector('main').innerHTML = drafts.pages[file].html;
    if (drafts.footer) src.querySelector('footer').innerHTML = drafts.footer.html;
    src.querySelectorAll('script,noscript,#overlay,#lightbox,.review-modal,.news-modal').forEach(x => x.remove());
    dress(src);
    if (document.documentElement.dataset.theme) src.documentElement.dataset.theme = document.documentElement.dataset.theme;
    const style = src.createElement('style');
    style.textContent = FRAME_CSS;
    src.head.appendChild(style);

    src.documentElement.setAttribute('data-ed-turn', mine);
    el('edFrame').srcdoc = '<!DOCTYPE html>' + src.documentElement.outerHTML;
    doc = await ready(mine);
    if (!doc) return;
    listen();
    el('edLoading').hidden = true;
    renderBar();
  }

  // Чекає, доки в рамці буде саме ця сторінка. Не чекає всіх фото: на телефоні це довго
  async function ready(mine) {
    while (mine === turn) {
      const d = el('edFrame').contentDocument;
      if (d && d.readyState !== 'loading' && d.documentElement.getAttribute('data-ed-turn') === String(mine)) return d;
      await new Promise(done => setTimeout(done, 40));
    }
    return null;
  }

  async function close() {
    turn++;
    finishTyping();
    clearTimeout(saveTimer);
    if (doc) await save();
    doc = page = selected = null;
    el('edFrame').srcdoc = '';
    el('editor').hidden = true;
    document.documentElement.classList.remove('ed-open');
  }

  // Показує фото з чернетки й робить кнопки звичайними блоками: текст у <button> браузери редагують погано
  function dress(root) {
    root.querySelectorAll('main img, footer img').forEach(img => {
      const src = img.getAttribute('src');
      if (!D.S.photos.has(src)) return;
      img.setAttribute('data-ed-src', src);
      img.setAttribute('data-ed-srcset', img.getAttribute('srcset') || '');
      img.removeAttribute('srcset');
      img.setAttribute('src', D.photoUrl(src));
    });
    root.querySelectorAll('main button').forEach(b => swap(b, 'div').setAttribute('data-ed-button', ''));
  }

  function swap(node, tag) {
    const next = node.ownerDocument.createElement(tag);
    [...node.attributes].forEach(a => next.setAttribute(a.name, a.value));
    next.append(...node.childNodes);
    node.replaceWith(next);
    return next;
  }

  // Чистий HTML без службових позначок
  function clean(root) {
    const copy = root.cloneNode(true);
    copy.querySelectorAll('[data-ed-src]').forEach(img => {
      img.setAttribute('src', img.getAttribute('data-ed-src'));
      const set = img.getAttribute('data-ed-srcset');
      if (set) img.setAttribute('srcset', set);
    });
    copy.querySelectorAll('[data-ed-button]').forEach(b => swap(b, 'button'));
    copy.querySelectorAll('*').forEach(x => {
      [...x.attributes].forEach(a => {
        if (a.name.startsWith('data-ed') || a.name === 'contenteditable') x.removeAttribute(a.name);
      });
    });
    return copy.innerHTML;
  }

  const mainEl = () => doc.querySelector('main');
  const footerEl = () => doc.querySelector('footer');

  async function save() {
    try {
      await D.setPage(page.file, clean(mainEl()), page.main);
      await D.setFooter(clean(footerEl()), page.footer);
    } catch (e) {
      ui.toast(e.message);
    }
  }

  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 500);
  }

  // ---------- Скасування ----------
  function snapshot() {
    return { main: clean(mainEl()), footer: clean(footerEl()) };
  }

  function remember(state) {
    history.push(state || snapshot());
    if (history.length > 60) history.shift();
    renderBar();
  }

  function undo() {
    finishTyping();
    const state = history.pop();
    if (!state) return;
    const top = doc.documentElement.scrollTop;
    mainEl().innerHTML = state.main;
    footerEl().innerHTML = state.footer;
    dress(doc);
    selected = null;
    doc.documentElement.scrollTop = top;
    save();
    renderBar();
  }

  // ---------- Вибір елемента ----------
  const hasText = node => [...node.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
  const isPhoto = node => node.tagName === 'IMG';

  function inside(node) {
    const root = node.closest('main,footer');
    return !!root && node !== root;
  }

  function pick(target) {
    let node = target.nodeType === 1 ? target : target.parentElement;
    if (!node || !inside(node)) return null;
    const svg = node.closest('svg');
    if (svg) node = svg.parentElement;
    const photoBox = node.closest('.gallery-card,.frame,.slide');
    if (photoBox && !node.closest('.gallery-badge')) return photoBox.querySelector('img') || photoBox;
    if (hasText(node)) {
      while (INLINE.includes(node.tagName) && inside(node.parentElement) && hasText(node.parentElement)) node = node.parentElement;
      return node;
    }
    if (isPhoto(node)) return node;
    return node.closest(UNITS) || node;
  }

  const NAMES = [
    ['img', 'Фото'], ['h1,h2,h3,h4', 'Заголовок'], ['h1 *,h2 *,h3 *,h4 *', 'Рядок заголовка'], ['.faq-item', 'Запитання'], ['.gallery-card,.frame,.slide', 'Рамка з фото'],
    ['.card,.course-card,.contact-item,.stat-item', 'Картка'], ['li', 'Пункт'], ['tr', 'Рядок таблиці'], ['td,th', 'Клітинка'],
    ['section', 'Розділ'], ['.btn', 'Кнопка'], ['a', 'Посилання'], ['p', 'Абзац'], ['blockquote', 'Цитата']
  ];

  function nameOf(node) {
    const hit = NAMES.find(([sel]) => node.matches(sel));
    return hit ? hit[1] : 'Напис';
  }

  // Вибраний елемент і більші блоки, до яких він належить
  function levels(node) {
    const out = [node];
    for (let up = node.parentElement; up && inside(up); up = up.parentElement) {
      if (up.matches(UNITS)) out.push(up);
    }
    return out.slice(0, 4);
  }

  function select(node) {
    if (selected) selected.removeAttribute('data-ed-sel');
    selected = node;
    if (node) node.setAttribute('data-ed-sel', '');
    renderBar();
  }

  // ---------- Текст ----------
  function startTyping(event) {
    if (!selected || !hasText(selected)) return;
    typing = { node: selected, before: snapshot(), html: selected.innerHTML, kids: [...selected.querySelectorAll('*')] };
    selected.setAttribute('contenteditable', 'true');
    selected.focus();
    const spot = event && caretAt(event.clientX, event.clientY);
    if (spot && selected.contains(spot.node)) doc.getSelection().collapse(spot.node, spot.offset);
    renderBar();
  }

  // Курсор стає туди, куди торкнулися
  function caretAt(x, y) {
    if (doc.caretPositionFromPoint) {
      const p = doc.caretPositionFromPoint(x, y);
      return p && { node: p.offsetNode, offset: p.offset };
    }
    const r = doc.caretRangeFromPoint && doc.caretRangeFromPoint(x, y);
    return r && { node: r.startContainer, offset: r.startOffset };
  }

  function finishTyping() {
    if (!typing) return;
    const { node, before, html, kids } = typing;
    typing = null;
    node.removeAttribute('contenteditable');
    tidy(node, kids);
    if (!node.textContent.trim()) {
      node.innerHTML = html;
      ui.toast('Текст не може бути порожнім. Щоб прибрати його, натисніть «Видалити».');
    } else if (node.innerHTML !== html) {
      syncContact(node);
      remember(before);
    }
    saveSoon();
    renderBar();
  }

  // Прибирає зайве, що браузер додав під час набору, і повертає випадково стерті значки
  function tidy(node, kids) {
    [...node.querySelectorAll('*')].reverse().forEach(x => {
      if (!kids.includes(x) && x.tagName !== 'BR') x.replaceWith(...x.childNodes);
    });
    const walker = doc.createTreeWalker(node, 4);
    while (walker.nextNode()) walker.currentNode.nodeValue = walker.currentNode.nodeValue.replace(/\u00a0/g, ' ');
    kids.filter(x => x.tagName.toLowerCase() === 'svg' && !node.contains(x)).forEach(x => node.append(x));
    if (node.lastElementChild && node.lastElementChild.tagName === 'BR' && !node.lastElementChild.nextSibling) node.lastElementChild.remove();
  }

  // Змінили видимий номер або пошту - дзвінок і лист теж мають іти за новою адресою
  function syncContact(node) {
    const links = node.matches('a') ? [node] : [...node.querySelectorAll('a')];
    links.forEach(a => {
      const href = a.getAttribute('href') || '';
      const text = a.textContent.trim();
      const digits = D.phoneDigits(text);
      let next = href;
      if (href.startsWith('tel:') && digits) next = 'tel:+38' + digits;
      if (href.startsWith('mailto:') && /^\S+@\S+\.\S+$/.test(text)) next = 'mailto:' + text;
      if (next === href) return;
      a.setAttribute('href', next);
      ui.toast('Змінено лише в цьому місці. Щоб змінити на всіх сторінках, відкрийте розділ «Контакти».');
    });
  }

  function listen() {
    doc.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (typing && typing.node.contains(e.target)) return;
      finishTyping();
      const node = pick(e.target);
      if (node && node === selected && hasText(node)) startTyping(e);
      else select(node);
    }, true);
    doc.addEventListener('submit', e => e.preventDefault(), true);
    // Відкрилася клавіатура телефона: рядок, у якому пишуть, має лишитися на видноті
    const win = doc.defaultView;
    win.addEventListener('resize', () => {
      if (!typing) return;
      const sel = doc.getSelection();
      const caret = sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
      const box = caret && caret.height ? caret : typing.node.getBoundingClientRect();
      if (box.top < 0 || box.bottom > win.innerHeight - 16) win.scrollBy(0, box.top - win.innerHeight / 3);
    });
    doc.addEventListener('input', () => { if (typing) saveSoon(); });
    doc.addEventListener('beforeinput', e => {
      if (!typing) return;
      if (e.inputType.startsWith('format') || e.inputType === 'insertFromDrop') e.preventDefault();
      if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
        if (ONE_LINE.test(typing.node.tagName)) {
          e.preventDefault();
          finishTyping();
        } else if (e.inputType === 'insertParagraph') {
          e.preventDefault();
          doc.execCommand('insertLineBreak');
        }
      }
    });
    doc.addEventListener('paste', e => {
      if (!typing) return;
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ');
      doc.execCommand('insertText', false, text);
    });
    doc.addEventListener('keydown', e => {
      if (e.key === 'Escape' && typing) finishTyping();
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !typing) {
        e.preventDefault();
        undo();
      }
    });
  }

  // ---------- Дії ----------
  async function remove() {
    if (!selected) return;
    finishTyping();
    if (selected.matches(LIVE_PARTS) || selected.querySelector(LIVE_PARTS)) {
      const ok = await ui.ask({
        title: 'Видалити цей блок?',
        text: 'У ньому працює форма, новини, відгуки, галерея або карта. Без нього ця частина сторінки зникне.',
        ok: 'Видалити', danger: true
      });
      if (!ok || !doc) return;
    }
    remember();
    let node = selected;
    // Порожня рамка чи список без фото або тексту нікому не потрібні
    while (inside(node.parentElement) && !node.parentElement.matches('section') &&
           node.parentElement.children.length === 1 && !hasText(node.parentElement)) node = node.parentElement;
    if (isPhoto(node) && node.closest('.gallery-card,.slide,.frame')) node = node.closest('.gallery-card,.slide,.frame');
    select(null);
    node.remove();
    saveSoon();
    ui.toast('Видалено', { label: 'Повернути', run: undo });
  }

  // Що саме копіювати й переставляти: фото разом із рамкою, а напис разом із його рядком чи пунктом списку
  function whole(node) {
    if (isPhoto(node)) return node.closest('.gallery-card,.slide') || node;
    for (let up = node.parentElement; INLINE.includes(node.tagName) && (INLINE.includes(up.tagName) || up.tagName === 'LI') &&
         up.children.length === 1 && !hasText(up); up = node.parentElement) node = up;
    return node;
  }

  const neighbour = step => whole(selected)[step < 0 ? 'previousElementSibling' : 'nextElementSibling'];

  function duplicate() {
    finishTyping();
    const node = whole(selected);
    if (node.matches(LIVE_PARTS) || node.querySelector(LIVE_PARTS)) {
      ui.toast('Цей блок не можна копіювати: форма, новини, галерея чи карта мають бути на сторінці в одному місці.');
      return;
    }
    remember();
    const copy = node.cloneNode(true);
    const twin = node === selected ? copy : copy.querySelector('[data-ed-sel]');
    [copy, ...copy.querySelectorAll('*')].forEach(x => { x.removeAttribute('id'); x.removeAttribute('data-ed-sel'); });
    copy.classList.remove('on');
    if (!copy.classList.length) copy.removeAttribute('class');
    node.after(copy);
    select(twin);
    copy.scrollIntoView({ block: 'nearest' });
    saveSoon();
    ui.toast('Копію додано. Змініть у ній текст або фото.');
  }

  function move(step) {
    finishTyping();
    const node = whole(selected);
    const other = neighbour(step);
    if (!other) return;
    remember();
    if (step < 0) other.before(node);
    else other.after(node);
    selected.scrollIntoView({ block: 'nearest' });
    saveSoon();
    renderBar();
  }

  async function replacePhoto() {
    const img = selected;
    const files = await ui.pickPhoto(false);
    if (!files.length) return;
    ui.busy('Готую фото');
    try {
      const photo = await D.addPhoto(files[0]);
      if (!doc) return;
      remember();
      img.setAttribute('data-ed-src', photo.src);
      img.setAttribute('data-ed-srcset', photo.srcset);
      img.removeAttribute('srcset');
      img.setAttribute('src', D.photoUrl(photo.src));
      // Старий опис до нового фото вже не підходить
      img.setAttribute('alt', 'Польська суботня школа в Дрогобичі');
      saveSoon();
    } catch (e) {
      ui.toast(e.message);
    } finally {
      ui.busy('');
    }
  }

  async function editLink() {
    finishTyping();
    const a = selected.matches('a') ? selected : selected.querySelector('a');
    const next = await ui.askLink(a.getAttribute('href') || '');
    if (!doc || next === null || next === a.getAttribute('href')) return;
    remember();
    a.setAttribute('href', next);
    if (/^https?:/.test(next)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener');
    } else {
      a.removeAttribute('target');
    }
    saveSoon();
    ui.toast('Посилання змінено');
  }

  // ---------- Нижня панель ----------
  function button(label, icon, run, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ed-act' + (cls ? ' ' + cls : '');
    b.innerHTML = '<svg aria-hidden="true"><use href="#i-' + icon + '"/></svg>';
    b.append(label);
    b.addEventListener('click', run);
    return b;
  }

  function renderBar() {
    el('edUndo').disabled = !history.length;
    const chips = el('edChips');
    const acts = el('edActs');
    chips.replaceChildren();
    acts.replaceChildren();
    el('edHint').hidden = !!selected;
    if (!selected) return;

    if (typing) {
      chips.textContent = 'Змінюйте текст просто на сторінці';
      acts.append(button('Готово', 'ok', finishTyping, 'main'));
      return;
    }
    levels(selected).forEach((node, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = nameOf(node);
      b.setAttribute('aria-pressed', String(i === 0));
      b.addEventListener('click', () => select(node));
      chips.append(b);
    });
    if (isPhoto(selected)) acts.append(button('Замінити фото', 'photo', replacePhoto, 'main'));
    else if (hasText(selected)) acts.append(button('Змінити текст', 'edit', () => startTyping(), 'main'));
    if (selected.matches('a') || (selected.querySelectorAll('a').length === 1 && hasText(selected))) acts.append(button('Куди веде', 'link', editLink));
    const up = button('Вище', 'up', () => move(-1));
    const down = button('Нижче', 'down', () => move(1));
    up.disabled = !neighbour(-1);
    down.disabled = !neighbour(1);
    acts.append(button('Копія', 'copy', duplicate), up, down);
    acts.append(button('Видалити', 'trash', remove, 'bad'));
  }

  window.SchoolEditor = { open, close, undo, isOpen: () => !el('editor').hidden };
})();
