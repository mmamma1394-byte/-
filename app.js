/* RYVEX Messenger — plain JavaScript frontend (no React, Next.js or TypeScript). */
(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const app = $('#app');
  // فقط این سه مقدار عمومی/آدرس را تنظیم کن؛ کلید محرمانه را اینجا قرار نده.
  const config = {
    SUPABASE_URL: "https://vnxmvoyseaipzsbjjwob.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_AybzlsH4T7Y12kJTmWJ5PA_syggfxnX",
    PYTHON_API_URL: ""
  };
  const navItems = [
    { id: 'chat', icon: '◈', label: 'گفتگوها' },
    { id: 'groups', icon: '♧', label: 'گروه‌ها' },
    { id: 'calls', icon: '◖', label: 'تماس‌ها' },
    { id: 'files', icon: '▤', label: 'فایل‌ها' },
    { id: 'stories', icon: '◉', label: 'استوری‌ها' },
    { id: 'settings', icon: '⚙', label: 'تنظیمات' }
  ];

  const state = {
    supabase: null,
    session: null,
    authMode: 'signup',
    tab: 'chat',
    profileName: 'کاربر رایوکس',
    conversations: [],
    activeId: '',
    messages: [],
    stories: [],
    calls: [],
    files: [],
    notice: '',
    noticeError: false,
    busy: false,
    sending: false,
    showNew: false,
    newMode: 'direct',
    storyCaption: '',
    storyPreview: null,
    messageChannel: null,
    callRoom: null,
    callRecordId: null,
    callMedia: []
  };

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function faDigitsToEn(value) {
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    const ar = '٠١٢٣٤٥٦٧٨٩';
    return String(value).replace(/[۰-۹]/g, c => String(fa.indexOf(c))).replace(/[٠-٩]/g, c => String(ar.indexOf(c)));
  }

  function normalizePhone(value) {
    let digits = faDigitsToEn(value).trim().replace(/\D/g, '');
    if (digits.startsWith('0098')) digits = digits.slice(2);
    else if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('09') && digits.length === 11) digits = `98${digits.slice(1)}`;
    else if (digits.startsWith('9') && digits.length === 10) digits = `98${digits}`;
    if (!digits) throw new Error('شماره موبایل را وارد کن.');
    if (digits.length < 8 || digits.length > 15) throw new Error('شماره موبایل معتبر نیست.');
    return `+${digits}`;
  }

  function phoneToAuthEmail(phone) {
    return `p${phone.replace(/\D/g, '')}@auth.ryvex.invalid`;
  }

  function friendlyError(error) {
    const message = error?.message || String(error || 'خطای ناشناخته');
    if (/Invalid login credentials/i.test(message)) return 'شماره موبایل یا رمز عبور اشتباه است.';
    if (/Email signups are disabled|Email provider is disabled/i.test(message)) return 'ارائه‌دهنده Email در Supabase خاموش است؛ آن را در Authentication فعال کن.';
    if (/Email not confirmed/i.test(message)) return 'گزینه Confirm Email در Supabase هنوز روشن است؛ آن را خاموش کن.';
    if (/User already registered/i.test(message)) return 'این شماره قبلاً در رایوکس ثبت‌نام کرده است. از بخش ورود استفاده کن.';
    if (/duplicate key|unique constraint/i.test(message)) return 'این شماره از قبل در رایوکس ثبت شده است.';
    return message;
  }

  function formatTime(value) {
    try { return new Date(value).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); }
    catch (_) { return ''; }
  }

  function formatBytes(bytes) {
    const size = Number(bytes || 0);
    if (!size) return '';
    if (size < 1024) return `${size} بایت`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} کیلوبایت`;
    return `${(size / (1024 * 1024)).toFixed(1)} مگابایت`;
  }

  function notify(message, isError = false) {
    state.notice = message;
    state.noticeError = isError;
    const nodes = document.querySelectorAll('.notice');
    if (nodes.length) {
      nodes.forEach(node => {
        node.textContent = message;
        node.classList.toggle('error', isError);
        node.style.display = message ? 'block' : 'none';
      });
    } else {
      render();
    }
  }

  function isConfigured() {
    return Boolean(
      config.SUPABASE_URL &&
      config.SUPABASE_PUBLISHABLE_KEY &&
      !config.SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
      !config.SUPABASE_PUBLISHABLE_KEY.includes('YOUR_SUPABASE')
    );
  }

  function renderConfigHelp() {
    app.innerHTML = `
      <main class="app-root">
        <div class="auth-wrap">
          <section class="auth-visual">
            <div class="brand-mark"><div class="brand-symbol">ϟ</div><div><div class="brand-name">RYVEX</div><div class="brand-sub">LIGHTNING STUDIO</div></div></div>
            <div><div class="hero-emblem">ϟ</div><h1 class="hero-title">ارتباطی <span class="gradient-text">بدون مرز</span></h1><p class="hero-copy">پیام‌رسان نسل جدید؛ ساخته‌شده با قدرت LIGHTNING STUDIO.</p></div>
            <div class="hero-footer">RYVEX MESSENGER · WEB EDITION</div>
          </section>
          <section class="auth-form-side"><div class="auth-card">
            <span class="eyebrow">شروع راه‌اندازی</span><h1>اتصال Supabase لازم است</h1>
            <p class="muted">در ابتدای فایل <b>app.js</b> مقدار SUPABASE_URL و SUPABASE_PUBLISHABLE_KEY را وارد کن.</p>
            <div class="info-card" dir="ltr"><code>SUPABASE_URL: "https://PROJECT.supabase.co"</code><code>SUPABASE_PUBLISHABLE_KEY: "sb_publishable_..."</code></div>
            <p class="tiny-note">فقط Publishable key یا anon key مجاز است. هرگز sb_secret یا service_role را در فایل‌های مرورگر یا GitHub قرار نده.</p>
          </div></section>
        </div>
      </main>`;
  }

  function renderAuth() {
    const signup = state.authMode === 'signup';
    app.innerHTML = `
      <main class="app-root">
        <div class="auth-wrap">
          <section class="auth-visual">
            <div class="brand-mark"><div class="brand-symbol">ϟ</div><div><div class="brand-name">RYVEX</div><div class="brand-sub">LIGHTNING STUDIO</div></div></div>
            <div><div class="hero-emblem">ϟ</div><h1 class="hero-title">فراتر از <span class="gradient-text">پیام‌رسانی</span></h1><p class="hero-copy">گفتگو کن، گروه بساز، فایل بفرست و استوری به اشتراک بگذار. همه‌چیز در یک فضای سریع و مدرن.</p></div>
            <div class="hero-footer">CONNECT WITHOUT LIMITS</div>
          </section>
          <section class="auth-form-side">
            <form class="auth-card" id="auth-form">
              <span class="eyebrow">WELCOME TO RYVEX</span>
              <h1>${signup ? 'حساب رایوکس بساز' : 'به رایوکس خوش برگشتی'}</h1>
              <p class="muted" style="font-size:12px;margin-top:0">برای ادامه با شماره موبایل و رمز عبور وارد شو.</p>
              <div class="auth-switch"><button type="button" data-action="auth-signup" class="${signup ? 'active' : ''}">ثبت‌نام</button><button type="button" data-action="auth-login" class="${!signup ? 'active' : ''}">ورود</button></div>
              ${signup ? '<div class="field"><label>نام نمایشی</label><input id="display-name" placeholder="مثلاً محمد" autocomplete="name" minlength="2" required></div>' : ''}
              <div class="field"><label>شماره موبایل</label><input id="phone" placeholder="09123456789 یا +989123456789" inputmode="tel" autocomplete="tel" required></div>
              <div class="field"><label>رمز عبور</label><input id="password" type="password" placeholder="حداقل ۸ نویسه" minlength="8" autocomplete="${signup ? 'new-password' : 'current-password'}" required></div>
              <div class="notice ${state.noticeError ? 'error' : ''}" style="${state.notice ? '' : 'display:none'}">${esc(state.notice)}</div>
              <button class="primary-btn full" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'در حال انجام…' : (signup ? 'ساخت حساب رایوکس ←' : 'ورود به رایوکس ←')}</button>
              <p class="tiny-note">ورود با شماره و رمز انجام می‌شود و پیامک یا ایمیلی ارسال نمی‌شود. در Supabase باید Email Provider روشن و Confirm Email خاموش باشد. چون شماره تأیید نمی‌شود، مالکیت آن اثبات نخواهد شد.</p>
            </form>
          </section>
        </div>
      </main>`;
  }

  function renderSidebar() {
    return `
      <aside class="sidebar">
        <div class="sidebar-brand"><div class="brand-mark"><div class="brand-symbol">ϟ</div><div><div class="brand-name">RYVEX</div><div class="brand-sub">LIGHTNING STUDIO</div></div></div></div>
        <div class="nav-label">فضای کاری</div>
        <nav class="nav-list" aria-label="منوی اصلی">
          ${navItems.map(item => `<button class="nav-item ${state.tab === item.id ? 'active' : ''}" data-action="tab" data-tab="${item.id}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span></button>`).join('')}
        </nav>
        <div class="sidebar-bottom">
          <div class="user-mini"><div class="avatar">${esc((state.profileName || 'ر').slice(0, 1))}</div><div style="min-width:0"><div class="user-name">${esc(state.profileName)}</div><div class="user-phone">${esc(state.session?.user?.user_metadata?.phone || '')}</div></div></div>
          <button class="ghost-btn" style="width:100%;margin-top:13px;font-size:11px" data-action="signout">خروج از حساب ↗</button>
        </div>
      </aside>`;
  }

  function renderConversationList() {
    const shown = state.conversations.filter(item => state.tab !== 'groups' || item.type === 'group');
    return `
      <aside class="conversation-list">
        <div class="list-top"><div class="list-heading">${state.tab === 'groups' ? 'گروه‌های من' : 'همه گفتگوها'}</div><button class="new-button" data-action="new-conversation">＋ جدید</button></div>
        <input class="search-input" id="conversation-search" placeholder="جست‌وجو در فهرست…">
        <div id="conversation-list-items" style="margin-top:12px">
          ${shown.map(item => `<button class="conversation-row ${state.activeId === item.id ? 'active' : ''}" data-action="select-conversation" data-id="${esc(item.id)}" data-search="${esc(`${item.title} ${item.type}`.toLowerCase())}">
            <div class="avatar small">${item.type === 'group' ? '♧' : esc((item.title || 'گ').slice(0, 1))}</div>
            <div class="conversation-meta"><div class="conversation-title">${esc(item.title || (item.type === 'group' ? 'گروه رایوکس' : 'گفتگوی خصوصی'))}</div><div class="conversation-preview">${item.type === 'group' ? 'گروه' : 'گفتگوی خصوصی'}</div></div>
          </button>`).join('') || '<div class="empty-state" style="padding:30px 8px"><span class="empty-icon">✧</span>هنوز گفتگویی نداری.<br>با دکمه «جدید» شروع کن.</div>'}
        </div>
      </aside>`;
  }

  function renderChatArea() {
    const conversation = state.conversations.find(item => item.id === state.activeId);
    if (!conversation) return '<section class="chat-area"><div class="empty-state"><span class="empty-icon">ϟ</span>یک گفتگو انتخاب کن یا گفتگوی تازه‌ای بساز.</div></section>';
    return `
      <section class="chat-area">
        <div class="chat-top">
          <div class="chat-person"><div class="avatar">${conversation.type === 'group' ? '♧' : esc((conversation.title || 'گ').slice(0, 1))}</div><div><strong>${esc(conversation.title)}</strong><small>${conversation.type === 'group' ? 'گفتگوی گروهی' : 'گفتگوی خصوصی'}</small></div></div>
          <div class="chat-actions"><button class="icon-btn" title="تماس صوتی و تصویری" data-action="start-call" data-id="${esc(conversation.id)}">◖</button><button class="icon-btn" title="ارسال فایل" data-action="pick-chat-file">＋</button></div>
        </div>
        <div class="message-list" id="message-list">
          ${state.messages.map(message => `<div class="message ${message.sender_id === state.session.user.id ? 'mine' : ''}">
            ${message.body ? `<div>${esc(message.body)}</div>` : ''}
            ${message.attachment_path ? `<button class="file-link" data-action="open-chat-file" data-id="${esc(message.id)}">▤ ${esc(message.attachment_name || 'دریافت فایل')} ${formatBytes(message.attachment_size)}</button>` : ''}
            <span class="message-time">${formatTime(message.created_at)}</span>
          </div>`).join('') || '<div class="empty-state"><span class="empty-icon">✦</span>هنوز پیامی در این گفتگو نیست.<br>اولین پیام رایوکس را بفرست!</div>'}
        </div>
        <form class="composer" id="message-form">
          <input id="message-text" type="text" placeholder="پیامت را بنویس…" aria-label="متن پیام" autocomplete="off">
          <input id="chat-file" type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,audio/mpeg,audio/mp4,application/pdf,application/zip,text/plain">
          <button type="button" class="attach-btn" title="ارسال فایل" data-action="pick-chat-file">＋</button>
          <button type="submit" class="send-btn" title="ارسال پیام" ${state.sending ? 'disabled' : ''}>➤</button>
        </form>
      </section>`;
  }

  function renderStories() {
    return `<div class="section-body">
      <div class="section-head"><div><h2>لحظه‌های ۲۴ ساعته</h2><p>استوری‌ها پس از ۲۴ ساعت از دسترس خارج می‌شوند.</p></div><button class="primary-btn" data-action="pick-story" ${state.busy ? 'disabled' : ''}>＋ انتشار استوری</button></div>
      <div class="field" style="max-width:500px"><label>متن استوری (اختیاری)</label><input id="story-caption" value="${esc(state.storyCaption)}" placeholder="امروز چه خبر؟"></div>
      <input id="story-file" hidden type="file" accept="image/jpeg,image/png,image/webp,video/mp4">
      <div class="story-grid">${state.stories.map(story => `<button class="story-card" data-action="open-story" data-id="${esc(story.id)}">
        <div class="story-media">${story.signedUrl ? (story.media_mime.startsWith('video/') ? `<video src="${esc(story.signedUrl)}" muted></video>` : `<img src="${esc(story.signedUrl)}" alt="${esc(story.caption || 'استوری')}">`) : '◉'}</div>
        <div class="story-card-foot">${esc(story.user_label)}<small>${esc(story.caption || 'استوری رایوکس')}</small></div>
      </button>`).join('') || '<div class="empty-state" style="grid-column:1/-1;padding:45px"><span class="empty-icon">◉</span>هنوز استوری فعالی وجود ندارد.<br>اولین استوری را منتشر کن.</div>'}</div>
    </div>`;
  }

  function renderFiles() {
    return `<div class="section-body"><div class="section-head"><div><h2>فایل‌های گفتگو</h2><p>فایل‌های ارسال‌شده در گفتگوهایی که عضو آن‌ها هستی.</p></div></div><div class="cards-grid">
      ${state.files.map(file => `<div class="info-card"><h3>▤ ${esc(file.attachment_name || 'فایل')}</h3><p>${formatBytes(file.attachment_size)} · ${formatTime(file.created_at)}</p><button class="secondary-btn" style="margin-top:13px;width:100%" data-action="open-chat-file" data-id="${esc(file.id)}">باز کردن فایل</button></div>`).join('') || '<div class="empty-state" style="grid-column:1/-1;padding:45px"><span class="empty-icon">▤</span>هنوز فایلی ارسال نشده است.</div>'}
    </div></div>`;
  }

  function renderCalls() {
    return `<div class="section-body"><div class="section-head"><div><h2>تاریخچه تماس‌ها</h2><p>برای تماس جدید، وارد یک گفتگو شو و آیکون تماس را بزن.</p></div></div><div class="cards-grid">
      ${state.calls.map(call => { const conversation = state.conversations.find(item => item.id === call.conversation_id); return `<div class="info-card"><h3>◖ ${esc(conversation?.title || 'گفتگو')}</h3><p>${new Date(call.started_at).toLocaleString('fa-IR')} · ${call.status === 'ended' ? 'پایان‌یافته' : 'شروع‌شده'}</p><button class="secondary-btn" style="margin-top:13px" data-action="start-call" data-id="${esc(call.conversation_id)}">تماس دوباره</button></div>`; }).join('') || '<div class="empty-state" style="grid-column:1/-1;padding:45px"><span class="empty-icon">◖</span>هنوز سابقه تماسی وجود ندارد.</div>'}
    </div><p class="tiny-note">تماس‌ها به API پایتون و تنظیمات LiveKit نیاز دارند. برای تماس باید فایل main.py را روی یک میزبان Python اجرا و نشانی آن را در app.js وارد کنی.</p></div>`;
  }

  function renderSettings() {
    return `<div class="section-body">
      <div class="info-card settings-card"><div class="section-head"><div><h2>پروفایل من</h2><p>اطلاعات نمایشی حساب رایوکس</p></div><div class="avatar">${esc((state.profileName || 'ر').slice(0, 1))}</div></div>
        <form id="profile-form"><div class="field"><label>نام نمایشی</label><input id="profile-name" value="${esc(state.profileName)}" required minlength="2"></div><div class="field"><label>شماره موبایل</label><input value="${esc(state.session.user.user_metadata?.phone || '')}" disabled dir="ltr"></div><button class="primary-btn" type="submit" ${state.busy ? 'disabled' : ''}>ذخیره تغییرات</button></form>
      </div>
      <div class="info-card settings-card" style="margin-top:14px"><h3>درباره RYVEX</h3><p>RYVEX Messenger · محصول LIGHTNING STUDIO</p><p style="margin-top:8px">نسخه HTML · CSS · JavaScript · Python</p></div>
    </div>`;
  }

  function renderModal() {
    if (state.showNew) {
      return `<div class="modal-backdrop" data-action="close-new-backdrop"><div class="modal" data-modal="new">
        <h2>${state.newMode === 'direct' ? 'شروع گفتگوی خصوصی' : 'ساخت گروه جدید'}</h2><p>کاربر مقصد باید قبلاً در رایوکس ثبت‌نام کرده باشد. برای پیدا کردن مخاطب، شماره موبایل دقیق او را وارد کن.</p>
        <div class="auth-switch"><button type="button" data-action="new-mode-direct" class="${state.newMode === 'direct' ? 'active' : ''}">گفتگوی خصوصی</button><button type="button" data-action="new-mode-group" class="${state.newMode === 'group' ? 'active' : ''}">گروه</button></div>
        ${state.newMode === 'group' ? '<div class="field"><label>نام گروه</label><input id="new-title" placeholder="مثلاً تیم دوستان"></div>' : ''}
        <div class="field"><label>${state.newMode === 'direct' ? 'شماره موبایل مخاطب' : 'شماره اعضا (با ویرگول جدا کن)'}</label><textarea id="new-phones" rows="${state.newMode === 'direct' ? '2' : '3'}" placeholder="${state.newMode === 'direct' ? '09123456789' : '09123456789, 09351234567'}"></textarea></div>
        <div class="modal-actions"><button class="ghost-btn" type="button" data-action="close-new">انصراف</button><button class="primary-btn" type="button" data-action="create-conversation" ${state.busy ? 'disabled' : ''}>${state.busy ? 'در حال ساخت…' : 'ساخت و ادامه ←'}</button></div>
      </div></div>`;
    }
    if (state.storyPreview) {
      const story = state.storyPreview;
      const media = story.signedUrl ? (story.media_mime.startsWith('video/') ? `<video class="story-view-media" src="${esc(story.signedUrl)}" controls autoplay></video>` : `<img class="story-view-media" src="${esc(story.signedUrl)}" alt="${esc(story.caption)}">`) : '';
      return `<div class="modal-backdrop" data-action="close-story-backdrop"><div class="modal" style="max-width:540px"><div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:12px"><strong>${esc(story.user_label)}</strong><button class="ghost-btn" data-action="close-story">بستن ✕</button></div>${media}<p style="margin-top:12px">${esc(story.caption)}</p></div></div>`;
    }
    return '';
  }

  function renderCallPanel() {
    if (!state.callRoom) return '';
    return `<div class="modal-backdrop"><div class="modal" style="max-width:760px"><div class="section-head"><h2>تماس RYVEX</h2><button class="ghost-btn" data-action="end-call">پایان تماس ✕</button></div><div id="call-media" class="cards-grid"><p class="muted">در حال اتصال به اتاق تماس…</p></div><p class="tiny-note">برای استفاده از میکروفون و دوربین، اجازهٔ مرورگر را صادر کن.</p></div></div>`;
  }

  function renderMainView() {
    if (state.tab === 'chat' || state.tab === 'groups') return `<div class="workspace">${renderConversationList()}${renderChatArea()}</div>`;
    if (state.tab === 'stories') return renderStories();
    if (state.tab === 'files') return renderFiles();
    if (state.tab === 'calls') return renderCalls();
    return renderSettings();
  }

  function render() {
    if (!isConfigured()) { renderConfigHelp(); return; }
    if (!state.session?.user) { renderAuth(); return; }
    const currentLabel = navItems.find(item => item.id === state.tab)?.label || 'گفتگوها';
    app.innerHTML = `<main class="app-root"><div class="app-shell">${renderSidebar()}<section class="content">
      <header class="content-header"><div><h1 class="page-title">${currentLabel}</h1><div class="page-caption">به دنیای ارتباطی RYVEX خوش آمدی</div></div><div class="header-actions"><span class="status-pill">● متصل به Supabase</span><button class="icon-btn" title="تنظیمات" data-action="tab" data-tab="settings">⚙</button></div></header>
      ${state.notice ? `<div style="padding:12px 20px 0"><div class="notice ${state.noticeError ? 'error' : ''}">${esc(state.notice)}</div></div>` : ''}
      ${renderMainView()}<div class="footer-note">RYVEX · CONNECT WITHOUT LIMITS · LIGHTNING STUDIO</div>
    </section></div>${renderModal()}${renderCallPanel()}</main>`;
    const messageList = $('#message-list');
    if (messageList) messageList.scrollTop = messageList.scrollHeight;
  }

  async function loadProfile() {
    if (!state.supabase || !state.session?.user) return;
    const { data } = await state.supabase.from('profiles').select('display_name,phone').eq('id', state.session.user.id).maybeSingle();
    state.profileName = data?.display_name || state.session.user.user_metadata?.display_name || 'کاربر رایوکس';
  }

  async function loadConversations() {
    if (!state.supabase || !state.session?.user) return;
    const { data, error } = await state.supabase.from('conversations').select('id,type,title,created_at').order('created_at', { ascending: false });
    if (error) { notify(`دریافت گفتگوها ناموفق بود: ${error.message}`, true); return; }
    state.conversations = data || [];
    if (!state.activeId || !state.conversations.some(row => row.id === state.activeId)) state.activeId = state.conversations[0]?.id || '';
    await loadMessages();
    render();
  }

  async function loadMessages() {
    if (state.messageChannel) {
      await state.supabase.removeChannel(state.messageChannel);
      state.messageChannel = null;
    }
    if (!state.supabase || !state.session?.user || !state.activeId) { state.messages = []; return; }
    const { data, error } = await state.supabase.from('messages')
      .select('id,conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,created_at')
      .eq('conversation_id', state.activeId).order('created_at', { ascending: true }).limit(300);
    if (error) { notify(`دریافت پیام‌ها ناموفق بود: ${error.message}`, true); return; }
    state.messages = data || [];
    state.messageChannel = state.supabase.channel(`ryvex-messages-${state.activeId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${state.activeId}` }, payload => {
        if (!state.messages.some(row => row.id === payload.new.id)) {
          state.messages.push(payload.new);
          if (state.tab === 'chat' || state.tab === 'groups') render();
        }
      }).subscribe();
  }

  async function loadStories() {
    if (!state.supabase || !state.session?.user) return;
    const { data, error } = await state.supabase.from('stories')
      .select('id,user_id,user_label,media_path,media_mime,caption,created_at,expires_at')
      .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(60);
    if (error) return;
    state.stories = await Promise.all((data || []).map(async story => {
      const { data: signed } = await state.supabase.storage.from('stories-media').createSignedUrl(story.media_path, 900);
      return { ...story, signedUrl: signed?.signedUrl || '' };
    }));
  }

  async function loadFiles() {
    if (!state.supabase || !state.session?.user || !state.conversations.length) { state.files = []; return; }
    const { data } = await state.supabase.from('messages')
      .select('id,conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,created_at')
      .in('conversation_id', state.conversations.map(row => row.id)).not('attachment_path', 'is', null)
      .order('created_at', { ascending: false }).limit(100);
    state.files = data || [];
  }

  async function loadCalls() {
    if (!state.supabase || !state.session?.user || !state.conversations.length) { state.calls = []; return; }
    const { data } = await state.supabase.from('calls').select('id,conversation_id,room_name,status,started_at')
      .in('conversation_id', state.conversations.map(row => row.id)).order('started_at', { ascending: false }).limit(50);
    state.calls = data || [];
  }

  async function refreshAll() {
    await loadProfile();
    await loadConversations();
    await Promise.all([loadStories(), loadFiles(), loadCalls()]);
    render();
  }

  async function handleAuth(event) {
    event.preventDefault();
    const phoneValue = $('#phone')?.value || '';
    const password = $('#password')?.value || '';
    const displayName = $('#display-name')?.value || '';
    if (password.length < 8) { notify('رمز عبور باید حداقل ۸ نویسه داشته باشد.', true); return; }
    state.busy = true; render();
    try {
      const normalized = normalizePhone(phoneValue);
      const authEmail = phoneToAuthEmail(normalized);
      if (state.authMode === 'signup') {
        if (displayName.trim().length < 2) throw new Error('نام نمایشی را وارد کن.');
        const { data, error } = await state.supabase.auth.signUp({ email: authEmail, password, options: { data: { display_name: displayName.trim(), phone: normalized } } });
        if (error) throw error;
        if (!data.session) throw new Error('Supabase نشست ورود نساخت. در Authentication → Providers گزینه Confirm Email را خاموش کن.');
        state.notice = 'حساب رایوکس ساخته شد. خوش آمدی! ⚡';
      } else {
        const { error } = await state.supabase.auth.signInWithPassword({ email: authEmail, password });
        if (error) throw error;
        state.notice = 'با موفقیت وارد رایوکس شدی. خوش آمدی!';
      }
    } catch (error) {
      state.notice = friendlyError(error); state.noticeError = true;
    } finally { state.busy = false; }
    const { data } = await state.supabase.auth.getSession();
    state.session = data.session;
    if (state.session) await refreshAll(); else render();
  }

  async function signOut() {
    if (state.messageChannel) await state.supabase.removeChannel(state.messageChannel);
    await state.supabase.auth.signOut();
    state.session = null; state.conversations = []; state.messages = []; state.stories = []; state.notice = '';
    render();
  }

  async function createConversation() {
    if (!state.supabase || !state.session?.user) return;
    const inputPhones = ($('#new-phones')?.value || '').split(/[،,\n]+/).map(part => part.trim()).filter(Boolean);
    const titleInput = ($('#new-title')?.value || '').trim();
    const mode = state.newMode;
    state.busy = true; render();
    try {
      const uniquePhones = [...new Set(inputPhones.map(normalizePhone))];
      if (mode === 'direct' && uniquePhones.length !== 1) throw new Error('برای گفتگوی خصوصی دقیقاً یک شماره وارد کن.');
      if (mode === 'group' && uniquePhones.length < 1) throw new Error('برای ساخت گروه حداقل شماره یک عضو دیگر را وارد کن.');
      const matches = [];
      for (const phone of uniquePhones) {
        const { data, error } = await state.supabase.rpc('find_user_by_phone', { p_phone: phone });
        if (error) throw error;
        const match = data?.[0];
        if (!match) throw new Error(`کاربری با شماره ${phone} پیدا نشد. ابتدا باید در رایوکس ثبت‌نام کرده باشد.`);
        matches.push(match);
      }
      const title = mode === 'direct' ? matches[0].display_name : titleInput;
      if (mode === 'group' && title.length < 2) throw new Error('نام گروه را وارد کن.');
      const { data: conversationId, error } = await state.supabase.rpc('create_conversation', {
        p_type: mode, p_title: title, p_member_ids: matches.map(item => item.id)
      });
      if (error) throw error;
      state.activeId = String(conversationId);
      state.tab = mode === 'group' ? 'groups' : 'chat';
      state.showNew = false;
      state.notice = mode === 'group' ? 'گروه رایوکس ساخته شد.' : 'گفتگوی خصوصی ساخته شد.';
      state.noticeError = false;
      await loadConversations();
      render();
    } catch (error) {
      state.busy = false; state.notice = friendlyError(error); state.noticeError = true; render();
    } finally { state.busy = false; }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const input = $('#message-text');
    const body = input?.value.trim();
    if (!body || !state.activeId || state.sending) return;
    state.sending = true;
    const { error } = await state.supabase.from('messages').insert({ conversation_id: state.activeId, sender_id: state.session.user.id, body });
    state.sending = false;
    if (error) notify(`ارسال پیام ناموفق بود: ${error.message}`, true);
    else {
      input.value = '';
      const { data } = await state.supabase.from('messages').select('id,conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,created_at').eq('conversation_id', state.activeId).order('created_at', { ascending: true }).limit(300);
      state.messages = data || state.messages;
      render();
    }
  }

  async function uploadChatFile(file) {
    if (!file || !state.activeId) return;
    if (file.size > 20 * 1024 * 1024) { notify('حداکثر حجم فایل در نسخه فعلی ۲۰ مگابایت است.', true); return; }
    state.sending = true;
    try {
      const safeName = file.name.replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 100) || 'file';
      const path = `${state.session.user.id}/${state.activeId}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await state.supabase.storage.from('chat-files').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
      if (uploadError) throw uploadError;
      const { error: messageError } = await state.supabase.from('messages').insert({ conversation_id: state.activeId, sender_id: state.session.user.id, body: '', attachment_path: path, attachment_name: file.name, attachment_mime: file.type || 'application/octet-stream', attachment_size: file.size });
      if (messageError) { await state.supabase.storage.from('chat-files').remove([path]); throw messageError; }
      notify('فایل با موفقیت ارسال شد.');
    } catch (error) { notify(`ارسال فایل ناموفق بود: ${friendlyError(error)}`, true); }
    finally { state.sending = false; }
  }

  async function openChatFile(messageId) {
    const message = [...state.messages, ...state.files].find(row => row.id === messageId);
    if (!message?.attachment_path) return;
    const { data, error } = await state.supabase.storage.from('chat-files').createSignedUrl(message.attachment_path, 300);
    if (error || !data?.signedUrl) { notify(`بازکردن فایل ناموفق بود: ${error?.message || 'لینک فایل ساخته نشد.'}`, true); return; }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  async function uploadStory(file) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$|^video\/mp4$/.test(file.type)) { notify('استوری فقط می‌تواند JPG، PNG، WebP یا MP4 باشد.', true); return; }
    if (file.size > 50 * 1024 * 1024) { notify('حداکثر حجم استوری ۵۰ مگابایت است.', true); return; }
    state.busy = true;
    try {
      const path = `${state.session.user.id}/${crypto.randomUUID()}-${file.name.replace(/[^\p{L}\p{N}._-]/gu, '_')}`;
      const { error: uploadError } = await state.supabase.storage.from('stories-media').upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { error } = await state.supabase.from('stories').insert({ user_id: state.session.user.id, user_label: state.profileName, media_path: path, media_mime: file.type, caption: state.storyCaption.trim(), expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() });
      if (error) { await state.supabase.storage.from('stories-media').remove([path]); throw error; }
      state.storyCaption = '';
      await loadStories();
      notify('استوری منتشر شد و پس از ۲۴ ساعت منقضی می‌شود.');
      render();
    } catch (error) { notify(`انتشار استوری ناموفق بود: ${friendlyError(error)}`, true); }
    finally { state.busy = false; }
  }

  async function openStory(storyId) {
    const story = state.stories.find(item => item.id === storyId);
    if (!story) return;
    await state.supabase.from('story_views').upsert({ story_id: story.id, viewer_id: state.session.user.id }, { onConflict: 'story_id,viewer_id', ignoreDuplicates: true });
    state.storyPreview = story; render();
  }

  async function saveProfile(event) {
    event.preventDefault();
    const name = ($('#profile-name')?.value || '').trim();
    if (name.length < 2) { notify('نام نمایشی باید حداقل دو نویسه باشد.', true); return; }
    state.busy = true;
    try {
      const { error } = await state.supabase.from('profiles').update({ display_name: name }).eq('id', state.session.user.id);
      if (error) throw error;
      const { error: metadataError } = await state.supabase.auth.updateUser({ data: { display_name: name } });
      if (metadataError) throw metadataError;
      state.profileName = name; state.notice = 'پروفایل ذخیره شد.'; state.noticeError = false;
    } catch (error) { state.notice = friendlyError(error); state.noticeError = true; }
    state.busy = false; render();
  }

  async function startCall(conversationId) {
    const apiBase = String(config.PYTHON_API_URL || '').replace(/\/$/, '');
    if (!apiBase) { notify('برای تماس، API پایتون را روی یک میزبان اجرا کن و آدرس آن را در app.js داخل PYTHON_API_URL قرار بده.', true); return; }
    const conversation = state.conversations.find(item => item.id === conversationId);
    if (!conversation) return;
    try {
      const { data: sessionData } = await state.supabase.auth.getSession();
      if (!sessionData.session) throw new Error('نشست ورود منقضی شده است. دوباره وارد شو.');
      const response = await fetch(`${apiBase}/api/livekit/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionData.session.access_token}` },
        body: JSON.stringify({ conversationId, roomName: `ryvex-${conversationId}`, displayName: state.profileName })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || result.error || 'ساخت توکن تماس ناموفق بود.');
      if (!window.LivekitClient?.Room) throw new Error('کتابخانه تماس LiveKit بارگذاری نشد؛ صفحه را تازه‌سازی کن.');
      const { data: callRecord, error } = await state.supabase.from('calls').insert({ conversation_id: conversationId, started_by: state.session.user.id, room_name: `ryvex-${conversationId}`, status: 'started' }).select('id').single();
      if (error) throw error;
      state.callRecordId = callRecord.id;
      const room = new window.LivekitClient.Room();
      const events = window.LivekitClient.RoomEvent;
      room.on(events.TrackSubscribed, (track, _publication, participant) => mountCallTrack(track, participant.identity));
      room.on(events.TrackUnsubscribed, (track) => track.detach().forEach(element => element.remove()));
      room.on(events.ParticipantConnected, () => notify('یک نفر به تماس پیوست.'));
      await room.connect(result.serverUrl || result.server_url, result.token);
      state.callRoom = room;
      try {
        await room.localParticipant.setMicrophoneEnabled(true);
        await room.localParticipant.setCameraEnabled(true);
      } catch (mediaError) {
        notify(`به اتاق وصل شدی، اما دسترسی دوربین یا میکروفون داده نشد: ${mediaError.message}`, true);
      }
      render();
      mountLocalCallTracks(room);
      notify('به اتاق تماس RYVEX متصل شدی.');
      // The API key and secret stay on the Python server; only a time-limited room token reaches this browser.
    } catch (error) { notify(friendlyError(error), true); }
  }

  function mountCallTrack(track, identity) {
    const host = $('#call-media');
    if (!host) return;
    const tile = document.createElement('div');
    tile.className = 'info-card call-tile';
    const heading = document.createElement('strong');
    heading.textContent = identity || 'شرکت‌کننده';
    tile.appendChild(heading);
    const element = track.attach();
    element.className = track.kind === 'video' ? 'call-video' : 'call-audio';
    tile.appendChild(element);
    host.appendChild(tile);
  }

  function mountLocalCallTracks(room) {
    const host = $('#call-media');
    if (!host) return;
    const participant = room.localParticipant;
    participant.trackPublications.forEach(publication => {
      if (!publication.track) return;
      const tile = document.createElement('div');
      tile.className = 'info-card call-tile';
      const heading = document.createElement('strong');
      heading.textContent = 'شما';
      tile.appendChild(heading);
      const element = publication.track.attach();
      element.className = publication.kind === 'video' ? 'call-video' : 'call-audio';
      tile.appendChild(element);
      host.appendChild(tile);
    });
    room.remoteParticipants.forEach(participant => {
      participant.trackPublications.forEach(publication => {
        if (publication.track) mountCallTrack(publication.track, participant.identity);
      });
    });
  }

  async function endCall() {
    if (state.callRoom) {
      try { await state.callRoom.disconnect(); } catch (_) { /* no-op */ }
      state.callRoom = null;
    }
    if (state.callRecordId) {
      await state.supabase.from('calls').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', state.callRecordId);
      state.callRecordId = null;
      await loadCalls();
    }
    render();
  }

  async function handleClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'auth-signup' || action === 'auth-login') { state.authMode = action === 'auth-signup' ? 'signup' : 'login'; state.notice = ''; render(); }
    else if (action === 'tab') { state.tab = target.dataset.tab; state.notice = ''; if (state.tab === 'files') await loadFiles(); if (state.tab === 'calls') await loadCalls(); render(); }
    else if (action === 'signout') await signOut();
    else if (action === 'new-conversation') { state.newMode = state.tab === 'groups' ? 'group' : 'direct'; state.showNew = true; render(); }
    else if (action === 'close-new' || action === 'close-new-backdrop' && event.target === target) { state.showNew = false; render(); }
    else if (action === 'new-mode-direct' || action === 'new-mode-group') { state.newMode = action === 'new-mode-direct' ? 'direct' : 'group'; render(); }
    else if (action === 'create-conversation') await createConversation();
    else if (action === 'select-conversation') { state.activeId = target.dataset.id; await loadMessages(); render(); }
    else if (action === 'pick-chat-file') $('#chat-file')?.click();
    else if (action === 'open-chat-file') await openChatFile(target.dataset.id);
    else if (action === 'pick-story') $('#story-file')?.click();
    else if (action === 'open-story') await openStory(target.dataset.id);
    else if (action === 'close-story' || action === 'close-story-backdrop' && event.target === target) { state.storyPreview = null; render(); }
    else if (action === 'start-call') await startCall(target.dataset.id);
    else if (action === 'end-call') await endCall();
  }

  app.addEventListener('click', event => { void handleClick(event); });
  app.addEventListener('submit', event => {
    if (event.target.id === 'auth-form') void handleAuth(event);
    else if (event.target.id === 'message-form') void sendMessage(event);
    else if (event.target.id === 'profile-form') void saveProfile(event);
  });
  app.addEventListener('input', event => {
    if (event.target.id === 'story-caption') state.storyCaption = event.target.value;
    if (event.target.id === 'conversation-search') {
      const query = event.target.value.toLowerCase();
      document.querySelectorAll('[data-action="select-conversation"]').forEach(node => {
        node.style.display = (node.dataset.search || '').includes(query) ? 'flex' : 'none';
      });
    }
  });
  app.addEventListener('change', event => {
    if (event.target.id === 'chat-file') { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadChatFile(file); }
    if (event.target.id === 'story-file') { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadStory(file); }
  });

  async function initialize() {
    if (!isConfigured()) { renderConfigHelp(); return; }
    if (!window.supabase?.createClient) {
      app.innerHTML = '<div class="loading-screen">کتابخانه Supabase بارگذاری نشد؛ اتصال اینترنت را بررسی کن.</div>';
      return;
    }
    state.supabase = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
    });
    const { data } = await state.supabase.auth.getSession();
    state.session = data.session;
    if (state.session) await refreshAll(); else render();
    state.supabase.auth.onAuthStateChange(async (_event, session) => {
      const changed = state.session?.user?.id !== session?.user?.id;
      state.session = session;
      if (changed && session) await refreshAll();
      else if (!session) { state.conversations = []; state.messages = []; state.activeId = ''; render(); }
    });
  }

  initialize().catch(error => {
    app.innerHTML = `<div class="loading-screen">خطا در شروع رایوکس: ${esc(error.message || error)}</div>`;
  });
})();
