/* RYVEX Messenger — HTML/CSS/JavaScript client. Supabase Realtime + WebRTC P2P. */
(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const app = $('#app');

  // Supabase Publishable key is intended for browser use. Never put a service_role/sb_secret key here.
  const config = {
    SUPABASE_URL: 'https://vnxmvoyseaipzsbjjwob.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_AybzlsH4T7Y12kJTmWJ5PA_syggfxnX',
    // WebRTC STUN helps peers discover direct paths. Add TURN credentials through a secure token service for difficult networks.
    ICE_SERVERS: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
    MAX_FILE_SIZE: 20 * 1024 * 1024,
    MAX_GROUP_SIZE: 100
  };

  const navItems = [
    { id: 'chat', icon: '◈', label: 'گفتگوها' },
    { id: 'groups', icon: '♧', label: 'گروه‌ها' },
    { id: 'contacts', icon: '◎', label: 'مخاطبین' },
    { id: 'stories', icon: '◉', label: 'استوری‌ها' },
    { id: 'files', icon: '▤', label: 'فایل‌ها' },
    { id: 'calls', icon: '◖', label: 'تماس‌ها' },
    { id: 'settings', icon: '⚙', label: 'تنظیمات' }
  ];

  const state = {
    supabase: null, session: null, authMode: 'signup', tab: 'chat',
    profileName: 'کاربر رایوکس', profileBio: '',
    conversations: [], contacts: [], activeId: '', messages: [], stories: [], calls: [], files: [],
    reactions: [], receipts: [], pinned: null,
    notice: '', noticeError: false, busy: false, sending: false,
    showNew: false, newMode: 'direct', storyCaption: '', storyPreview: null,
    messageChannel: null, signalChannel: null, signalSendChannels: new Map(),
    presenceUsers: [], typingUser: '', typingTimeout: null,
    messageSearch: '', replyToId: '',
    call: null, incomingCall: null, pendingIce: [],
    mediaRecorder: null, recorderChunks: [], recording: false,
    currentConversationMembers: []
  };

  const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
  const faDigits = '۰۱۲۳۴۵۶۷۸۹';
  const arDigits = '٠١٢٣٤٥٦٧٨٩';

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  }
  function faDigitsToEn(value) {
    return String(value).replace(/[۰-۹]/g, c => String(faDigits.indexOf(c))).replace(/[٠-٩]/g, c => String(arDigits.indexOf(c)));
  }
  function normalizePhone(value) {
    let digits = faDigitsToEn(value).trim().replace(/\D/g, '');
    if (digits.startsWith('0098')) digits = digits.slice(2);
    else if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('09') && digits.length === 11) digits = `98${digits.slice(1)}`;
    else if (digits.startsWith('9') && digits.length === 10) digits = `98${digits}`;
    if (!digits || digits.length < 8 || digits.length > 15) throw new Error('شماره موبایل معتبر نیست.');
    return `+${digits}`;
  }
  function phoneToAuthEmail(phone) { return `p${phone.replace(/\D/g, '')}@auth.ryvex.invalid`; }
  function formatTime(value) {
    try { return new Date(value).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); }
    catch (_) { return ''; }
  }
  function formatDate(value) {
    try { return new Date(value).toLocaleDateString('fa-IR', { month: 'short', day: 'numeric' }); }
    catch (_) { return ''; }
  }
  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} بایت`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} کیلوبایت`;
    return `${(n / (1024 * 1024)).toFixed(1)} مگابایت`;
  }
  function initials(name) { return esc((String(name || 'ر').trim().slice(0, 1)) || 'ر'); }
  function notify(message, isError = false) {
    state.notice = message; state.noticeError = isError;
    const nodes = $$('.notice');
    if (nodes.length) nodes.forEach(n => { n.textContent = message; n.classList.toggle('error', isError); n.style.display = message ? 'block' : 'none'; });
    else render();
  }
  function isConfigured() {
    return Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY && !config.SUPABASE_URL.includes('YOUR_') && !config.SUPABASE_PUBLISHABLE_KEY.includes('YOUR_'));
  }
  function friendlyError(error) {
    const m = error?.message || String(error || 'خطای ناشناخته');
    if (/Invalid login credentials/i.test(m)) return 'شماره موبایل یا رمز عبور اشتباه است.';
    if (/Email signups are disabled|Email provider is disabled/i.test(m)) return 'ارائه‌دهنده Email در Supabase خاموش است.';
    if (/Email not confirmed/i.test(m)) return 'گزینه Confirm Email را در Supabase خاموش کن.';
    if (/User already registered/i.test(m)) return 'این شماره قبلاً ثبت‌نام کرده است؛ از بخش ورود استفاده کن.';
    if (/relation .* does not exist|schema cache/i.test(m)) return 'ساختار جدید دیتابیس هنوز اجرا نشده است. SQL راه‌اندازی را در Supabase اجرا کن.';
    if (/row-level security|permission denied/i.test(m)) return 'دسترسی دیتابیس اجازه این کار را نمی‌دهد؛ SQL راه‌اندازی و Policyها را بررسی کن.';
    return m;
  }
  function setBusy(value) { state.busy = value; }
  function userId() { return state.session?.user?.id || ''; }

  function renderConfigHelp() {
    app.innerHTML = `<main class="app-root"><section class="auth-card config-card"><div class="brand-mark"><div class="brand-symbol">ϟ</div><div><div class="brand-name">RYVEX</div><div class="brand-sub">LIGHTNING STUDIO</div></div></div><h1>اتصال Supabase لازم است</h1><p>مقادیر SUPABASE_URL و SUPABASE_PUBLISHABLE_KEY در ابتدای app.js بررسی شوند.</p><p class="tiny-note">فقط Publishable key یا anon key مجاز است. کلید محرمانه را در مرورگر قرار نده.</p></section></main>`;
  }
  function renderAuth() {
    const signup = state.authMode === 'signup';
    app.innerHTML = `<main class="app-root"><div class="auth-wrap"><section class="auth-visual"><div class="brand-mark"><div class="brand-symbol">ϟ</div><div><div class="brand-name">RYVEX</div><div class="brand-sub">LIGHTNING STUDIO</div></div></div><div><div class="hero-emblem">ϟ</div><h1 class="hero-title">فراتر از <span class="gradient-text">پیام‌رسانی</span></h1><p class="hero-copy">گفتگو، گروه، مخاطبین، فایل، استوری و تماس مستقیم P2P؛ همه در یک فضای سریع و مدرن.</p></div><div class="hero-footer">CONNECT WITHOUT LIMITS</div></section><section class="auth-form-side"><form class="auth-card" id="auth-form"><span class="eyebrow">WELCOME TO RYVEX</span><h1>${signup ? 'حساب رایوکس بساز' : 'به رایوکس خوش برگشتی'}</h1><p class="muted auth-hint">با شماره موبایل و رمز عبور وارد شو.</p><div class="auth-switch"><button type="button" data-action="auth-signup" class="${signup ? 'active' : ''}">ثبت‌نام</button><button type="button" data-action="auth-login" class="${!signup ? 'active' : ''}">ورود</button></div>${signup ? '<div class="field"><label>نام نمایشی</label><input id="display-name" placeholder="مثلاً محمد" minlength="2" autocomplete="name" required></div>' : ''}<div class="field"><label>شماره موبایل</label><input id="phone" placeholder="09123456789 یا +989123456789" inputmode="tel" autocomplete="tel" required></div><div class="field"><label>رمز عبور</label><input id="password" type="password" placeholder="حداقل ۸ نویسه" minlength="8" autocomplete="${signup ? 'new-password' : 'current-password'}" required></div><div class="notice ${state.noticeError ? 'error' : ''}" style="${state.notice ? '' : 'display:none'}">${esc(state.notice)}</div><button class="primary-btn full" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'در حال انجام…' : (signup ? 'ساخت حساب رایوکس ←' : 'ورود به رایوکس ←')}</button><p class="tiny-note">ورود با شماره و رمز انجام می‌شود. در Supabase باید Email Provider روشن و Confirm Email خاموش باشد. این روش مالکیت شماره را تأیید نمی‌کند.</p></form></section></div></main>`;
  }

  function renderSidebar() {
    return `<aside class="sidebar"><div class="sidebar-brand"><div class="brand-mark"><div class="brand-symbol">ϟ</div><div><div class="brand-name">RYVEX</div><div class="brand-sub">LIGHTNING STUDIO</div></div></div></div><div class="nav-label">فضای کاری</div><nav class="nav-list" aria-label="منوی اصلی">${navItems.map(item => `<button class="nav-item ${state.tab === item.id ? 'active' : ''}" data-action="tab" data-tab="${item.id}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span>${item.id === 'contacts' ? `<small class="nav-count">${state.contacts.length || ''}</small>` : ''}</button>`).join('')}</nav><div class="sidebar-bottom"><div class="user-mini"><div class="avatar">${initials(state.profileName)}</div><div style="min-width:0"><div class="user-name">${esc(state.profileName)}</div><div class="user-phone">${esc(state.session?.user?.user_metadata?.phone || '')}</div></div></div><button class="ghost-btn" style="width:100%;margin-top:13px;font-size:11px" data-action="signout">خروج از حساب ↗</button></div></aside>`;
  }

  function conversationTitle(item) { return item.title || (item.type === 'group' ? 'گروه رایوکس' : 'گفتگوی خصوصی'); }
  function renderConversationList() {
    const shown = state.conversations.filter(item => state.tab !== 'groups' || item.type === 'group');
    return `<aside class="conversation-list"><div class="list-top"><div><div class="list-heading">${state.tab === 'groups' ? 'گروه‌های من' : 'همه گفتگوها'}</div><div class="list-subtitle">${shown.length} گفتگو</div></div><button class="new-button" data-action="new-conversation">＋ جدید</button></div><input class="search-input" id="conversation-search" placeholder="جست‌وجوی گفتگو…"><div id="conversation-list-items" style="margin-top:12px">${shown.map(item => `<button class="conversation-row ${state.activeId === item.id ? 'active' : ''}" data-action="select-conversation" data-id="${esc(item.id)}" data-search="${esc(`${conversationTitle(item)} ${item.type}`.toLowerCase())}"><div class="avatar small">${item.type === 'group' ? '♧' : initials(conversationTitle(item))}</div><div class="conversation-meta"><div class="conversation-title">${esc(conversationTitle(item))}</div><div class="conversation-preview">${item.type === 'group' ? 'گروه' : 'گفتگوی خصوصی'} · ${formatDate(item.created_at)}</div></div>${item.id === state.activeId ? '<span class="active-indicator"></span>' : ''}</button>`).join('') || '<div class="empty-state compact-empty">هنوز گفتگویی نداری.<br>از دکمه «جدید» شروع کن.</div>'}</div></aside>`;
  }

  function renderAttachment(message) {
    if (!message.attachment_name) return '';
    if (message.attachment_deleted_at || !message.attachment_path) return `<div class="attachment-expired">✓ فایل پس از دریافت اعضا از فضای ابری پاک شده است</div>`;
    const url = message.signedUrl || '';
    const mime = message.attachment_mime || '';
    if (mime.startsWith('image/') && url) return `<a class="image-attachment" href="${esc(url)}" target="_blank" rel="noopener"><img class="message-image" data-message-id="${esc(message.id)}" data-sender-id="${esc(message.sender_id)}" src="${esc(url)}" alt="${esc(message.attachment_name)}" loading="lazy"><span>${esc(message.attachment_name)} · ${formatBytes(message.attachment_size)}</span></a>`;
    if (mime.startsWith('video/') && url) return `<div class="media-attachment"><video src="${esc(url)}" controls preload="metadata"></video><button class="download-file-btn" data-action="download-chat-file" data-id="${esc(message.id)}">⬇ دانلود و ذخیره ویدئو · ${formatBytes(message.attachment_size)}</button></div>`;
    if (mime.startsWith('audio/') && url) return `<div class="media-attachment"><audio src="${esc(url)}" controls preload="metadata"></audio><button class="download-file-btn" data-action="download-chat-file" data-id="${esc(message.id)}">⬇ دانلود فایل صوتی</button></div>`;
    const ext = (message.attachment_name.split('.').pop() || 'FILE').slice(0, 5).toUpperCase();
    return `<div class="file-attachment"><div class="file-type-icon">${esc(ext)}</div><div class="file-info"><strong>${esc(message.attachment_name)}</strong><small>${formatBytes(message.attachment_size)} · ${esc(mime || 'فایل')}</small></div><button data-action="download-chat-file" data-id="${esc(message.id)}" title="دریافت فایل">⬇</button></div>`;
  }
  function renderMessage(message) {
    const mine = message.sender_id === userId();
    const reactions = state.reactions.filter(r => r.message_id === message.id);
    const grouped = [...new Set(reactions.map(r => r.emoji))].map(emoji => ({ emoji, count: reactions.filter(r => r.emoji === emoji).length, mine: reactions.some(r => r.emoji === emoji && r.user_id === userId()) }));
    const receipt = state.receipts.some(r => r.message_id === message.id && r.user_id !== userId());
    const reply = state.messages.find(m => m.id === message.reply_to_message_id);
    return `<article class="message ${mine ? 'mine' : ''}" data-message="${esc(message.id)}"><div class="message-tools"><button title="پاسخ" data-action="reply-message" data-id="${esc(message.id)}">↩</button><button title="واکنش" data-action="react-message" data-id="${esc(message.id)}">☺</button>${mine ? `<button title="ویرایش" data-action="edit-message" data-id="${esc(message.id)}">✎</button><button title="حذف" data-action="delete-message" data-id="${esc(message.id)}">⌫</button>` : ''}<button title="سنجاق" data-action="pin-message" data-id="${esc(message.id)}">⌖</button></div>${reply ? `<div class="reply-quote"><strong>${reply.sender_id === userId() ? 'پیام شما' : 'پاسخ به پیام'}</strong><span>${esc(reply.body || reply.attachment_name || 'پیوست')}</span></div>` : ''}${message.body ? `<div class="message-body">${esc(message.body)}</div>` : ''}${renderAttachment(message)}<div class="message-meta"><span>${formatTime(message.created_at)}${message.edited_at ? ' · ویرایش‌شده' : ''}</span>${mine ? `<span class="receipt-mark ${receipt ? 'read' : ''}" title="${receipt ? 'دیده‌شده' : 'ارسال‌شده'}">${receipt ? '✓✓' : '✓'}</span>` : ''}</div>${grouped.length ? `<div class="reaction-list">${grouped.map(r => `<button class="reaction-chip ${r.mine ? 'mine' : ''}" data-action="toggle-reaction" data-id="${esc(message.id)}" data-emoji="${esc(r.emoji)}">${r.emoji} ${r.count}</button>`).join('')}</div>` : ''}<div class="quick-reactions">${EMOJIS.slice(0, 4).map(e => `<button data-action="toggle-reaction" data-id="${esc(message.id)}" data-emoji="${e}">${e}</button>`).join('')}</div></article>`;
  }

  function renderChatArea() {
    const conversation = state.conversations.find(item => item.id === state.activeId);
    if (!conversation) return '<section class="chat-area"><div class="empty-state"><span class="empty-icon">ϟ</span>یک گفتگو انتخاب کن یا گفتگوی تازه‌ای بساز.</div></section>';
    const messages = state.messages.filter(m => !state.messageSearch || `${m.body || ''} ${m.attachment_name || ''}`.toLowerCase().includes(state.messageSearch.toLowerCase()));
    const typing = state.typingUser ? `<div class="typing-indicator">${esc(state.typingUser)} در حال نوشتن است…</div>` : '';
    return `<section class="chat-area"><div class="chat-top"><div class="chat-person"><div class="avatar">${conversation.type === 'group' ? '♧' : initials(conversationTitle(conversation))}</div><div><strong>${esc(conversationTitle(conversation))}</strong><small>${conversation.type === 'group' ? 'گفتگوی گروهی' : (state.presenceUsers.length ? '● آنلاین' : 'گفتگوی خصوصی')}</small></div></div><div class="chat-actions"><input class="chat-search" id="message-search" placeholder="جست‌وجو در پیام‌ها" value="${esc(state.messageSearch)}"><button class="icon-btn" title="تماس صوتی" data-action="start-call" data-video="false" data-id="${esc(conversation.id)}">☎</button><button class="icon-btn" title="تماس تصویری" data-action="start-call" data-video="true" data-id="${esc(conversation.id)}">▣</button><button class="icon-btn" title="ارسال فایل" data-action="pick-chat-file">＋</button></div></div>${state.pinned ? `<button class="pinned-banner" data-action="jump-pinned">⌖ پیام سنجاق‌شده: ${esc(state.pinned.body || state.pinned.attachment_name || 'پیوست')}</button>` : ''}<div class="message-list" id="message-list">${messages.map(renderMessage).join('') || '<div class="empty-state"><span class="empty-icon">✦</span>هنوز پیامی در این گفتگو نیست.<br>اولین پیام رایوکس را بفرست!</div>'}${typing}</div>${state.replyToId ? `<div class="reply-compose"><span>در حال پاسخ به: ${esc(state.messages.find(m => m.id === state.replyToId)?.body || 'پیوست')}</span><button data-action="cancel-reply">✕</button></div>` : ''}<form class="composer" id="message-form"><button type="button" class="attach-btn" title="پیوست" data-action="pick-chat-file">＋</button><input id="message-text" type="text" placeholder="پیامت را بنویس…" autocomplete="off" aria-label="متن پیام"><input id="chat-file" type="file" hidden accept="image/*,video/mp4,video/webm,audio/*,.pdf,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"><button type="button" class="voice-btn ${state.recording ? 'recording' : ''}" title="ضبط پیام صوتی" data-action="voice-record">${state.recording ? '■' : '🎙'}</button><button type="submit" class="send-btn" title="ارسال پیام" ${state.sending ? 'disabled' : ''}>➤</button></form></section>`;
  }

  function renderContacts() {
    return `<div class="section-body"><div class="section-head"><div><h2>مخاطبین رایوکس</h2><p>مخاطب را با شماره اضافه کن؛ برای ساخت گروه، همین مخاطبین را انتخاب کن.</p></div></div><form id="add-contact-form" class="add-contact-form"><div class="field"><label>شماره موبایل کاربر رایوکس</label><input id="contact-phone" placeholder="09123456789" inputmode="tel" required></div><button class="primary-btn" type="submit" ${state.busy ? 'disabled' : ''}>＋ افزودن مخاطب</button></form><div class="contacts-grid">${state.contacts.map(c => `<div class="contact-card"><div class="avatar">${initials(c.display_name)}</div><div class="contact-info"><strong>${esc(c.nickname || c.display_name)}</strong><small>${esc(c.phone || 'کاربر رایوکس')}</small></div><button class="secondary-btn" data-action="contact-chat" data-id="${esc(c.contact_id)}">گفتگو</button><button class="icon-btn contact-remove" data-action="remove-contact" data-id="${esc(c.contact_id)}" title="حذف مخاطب">×</button></div>`).join('') || '<div class="empty-state">هنوز مخاطبی اضافه نکرده‌ای.</div>'}</div></div>`;
  }

  function renderStories() {
    return `<div class="section-body"><div class="section-head"><div><h2>لحظه‌های ۲۴ ساعته</h2><p>استوری‌ها پس از ۲۴ ساعت از دسترس خارج می‌شوند.</p></div><button class="primary-btn" data-action="pick-story" ${state.busy ? 'disabled' : ''}>＋ انتشار استوری</button></div><div class="field story-caption-field"><label>متن استوری (اختیاری)</label><input id="story-caption" value="${esc(state.storyCaption)}" placeholder="امروز چه خبر؟"></div><input id="story-file" hidden type="file" accept="image/jpeg,image/png,image/webp,video/mp4"><div class="story-grid">${state.stories.map(s => `<button class="story-card" data-action="open-story" data-id="${esc(s.id)}"><div class="story-media">${s.signedUrl ? (s.media_mime.startsWith('video/') ? `<video src="${esc(s.signedUrl)}" muted></video>` : `<img src="${esc(s.signedUrl)}" alt="${esc(s.caption || 'استوری')}">`) : '◉'}</div><div class="story-card-foot">${esc(s.user_label)}<small>${esc(s.caption || 'استوری رایوکس')}</small></div></button>`).join('') || '<div class="empty-state" style="grid-column:1/-1">هنوز استوری فعالی وجود ندارد.</div>'}</div></div>`;
  }
  function renderFiles() {
    return `<div class="section-body"><div class="section-head"><div><h2>فایل‌های گفتگو</h2><p>پیوست‌های ارسال‌شده در گفتگوهای شما</p></div></div><div class="cards-grid">${state.files.map(f => `<div class="info-card file-history-card"><div class="file-type-icon">${esc((f.attachment_name || 'FILE').split('.').pop().slice(0, 4).toUpperCase())}</div><h3>${esc(f.attachment_name || 'فایل')}</h3><p>${formatBytes(f.attachment_size)} · ${formatTime(f.created_at)}</p><button class="secondary-btn" data-action="download-chat-file" data-id="${esc(f.id)}">دانلود فایل</button></div>`).join('') || '<div class="empty-state">فایلی ارسال نشده است.</div>'}</div></div>`;
  }
  function renderCalls() {
    return `<div class="section-body"><div class="section-head"><div><h2>تاریخچه تماس‌ها</h2><p>تماس صوتی و تصویری مستقیم P2P</p></div></div><div class="info-card"><p>رسانهٔ تماس مستقیماً بین دو مرورگر منتقل می‌شود. برای تماس پایدار در بعضی شبکه‌ها TURN لازم است.</p></div><div class="cards-grid" style="margin-top:14px">${state.calls.map(c => `<div class="info-card"><h3>◖ ${esc(state.conversations.find(x => x.id === c.conversation_id)?.title || 'گفتگو')}</h3><p>${new Date(c.started_at).toLocaleString('fa-IR')} · ${c.status === 'ended' ? 'پایان‌یافته' : 'شروع‌شده'}</p></div>`).join('') || '<div class="empty-state">هنوز سابقه تماسی وجود ندارد.</div>'}</div></div>`;
  }
  function renderSettings() {
    return `<div class="section-body"><div class="info-card settings-card"><div class="section-head"><div><h2>پروفایل من</h2><p>اطلاعات نمایشی حساب رایوکس</p></div><div class="avatar">${initials(state.profileName)}</div></div><form id="profile-form"><div class="field"><label>نام نمایشی</label><input id="profile-name" value="${esc(state.profileName)}" required minlength="2"></div><div class="field"><label>درباره من</label><textarea id="profile-bio" rows="3" maxlength="160" placeholder="چند کلمه درباره خودت">${esc(state.profileBio)}</textarea></div><div class="field"><label>شماره موبایل</label><input value="${esc(state.session?.user?.user_metadata?.phone || '')}" disabled dir="ltr"></div><button class="primary-btn" type="submit" ${state.busy ? 'disabled' : ''}>ذخیره پروفایل</button></form><button class="secondary-btn notification-btn" data-action="enable-notifications">فعال‌کردن اعلان‌های مرورگر</button></div><div class="info-card settings-card" style="margin-top:14px"><h3>حریم خصوصی و امنیت</h3><p>جلسه با Supabase Auth مدیریت می‌شود؛ پیام‌ها فقط در گفتگوهای عضو قابل مشاهده‌اند. این نسخه هنوز رمزنگاری سرتاسری ندارد.</p><p style="margin-top:8px">نسخه HTML · CSS · JavaScript · Python</p></div></div>`;
  }

  function renderModal() {
    if (state.showNew) {
      const mode = state.newMode;
      return `<div class="modal-backdrop" data-action="close-new-backdrop"><div class="modal" data-modal="new"><h2>${mode === 'direct' ? 'شروع گفتگوی خصوصی' : 'ساخت گروه جدید'}</h2><p>از مخاطبین ذخیره‌شدهٔ خودت انتخاب کن.</p><div class="auth-switch"><button type="button" data-action="new-mode-direct" class="${mode === 'direct' ? 'active' : ''}">گفتگوی خصوصی</button><button type="button" data-action="new-mode-group" class="${mode === 'group' ? 'active' : ''}">گروه جدید</button></div>${mode === 'group' ? '<div class="field"><label>نام گروه</label><input id="new-title" placeholder="مثلاً تیم دوستان" maxlength="60"></div>' : ''}<input class="search-input" id="contact-picker-search" placeholder="جست‌وجوی مخاطب…"> <div class="contact-picker">${state.contacts.map(c => `<label class="contact-pick-row"><input type="${mode === 'direct' ? 'radio' : 'checkbox'}" name="picked-contact" value="${esc(c.contact_id)}" ${mode === 'direct' ? '' : ''}><span class="avatar mini">${initials(c.nickname || c.display_name)}</span><span><b>${esc(c.nickname || c.display_name)}</b><small>${esc(c.phone || '')}</small></span></label>`).join('') || '<div class="empty-state compact-empty">ابتدا از بخش مخاطبین، افراد را اضافه کن.</div>'}</div><div class="modal-actions"><button class="ghost-btn" type="button" data-action="close-new">انصراف</button><button class="primary-btn" type="button" data-action="create-conversation" ${state.busy || !state.contacts.length ? 'disabled' : ''}>${state.busy ? 'در حال ساخت…' : 'ساخت و ادامه ←'}</button></div></div></div>`;
    }
    if (state.storyPreview) {
      const s = state.storyPreview;
      const media = s.signedUrl ? (s.media_mime.startsWith('video/') ? `<video class="story-view-media" src="${esc(s.signedUrl)}" controls autoplay></video>` : `<img class="story-view-media" src="${esc(s.signedUrl)}" alt="${esc(s.caption)}">`) : '';
      return `<div class="modal-backdrop" data-action="close-story-backdrop"><div class="modal story-modal"><div class="section-head"><strong>${esc(s.user_label)}</strong><button class="ghost-btn" data-action="close-story">بستن ✕</button></div>${media}<p>${esc(s.caption)}</p></div></div>`;
    }
    return '';
  }
  function renderCallPanel() {
    if (state.incomingCall && !state.call) {
      return `<div class="modal-backdrop call-incoming"><div class="modal"><div class="call-ringing">☎</div><h2>تماس ورودی</h2><p>${esc(state.incomingCall.callerName || 'کاربر رایوکس')} با شما تماس می‌گیرد (${state.incomingCall.video ? 'تصویری' : 'صوتی'}).</p><div class="modal-actions"><button class="danger-btn" data-action="reject-call">رد تماس</button><button class="primary-btn" data-action="accept-call">پاسخ دادن</button></div></div></div>`;
    }
    if (!state.call) return '';
    return `<div class="call-overlay"><div class="call-overlay-head"><div><strong>${state.call.status === 'calling' ? 'در حال برقراری تماس…' : 'تماس P2P برقرار است'}</strong><small>${state.call.video ? 'تصویری' : 'صوتی'} · ${esc(state.call.peerName || 'کاربر رایوکس')}</small></div><div class="call-controls"><button data-action="toggle-mic" title="میکروفون">🎙</button>${state.call.video ? '<button data-action="toggle-camera" title="دوربین">▣</button>' : ''}<button class="danger-btn" data-action="end-call">پایان تماس</button></div></div><div class="call-body"><video id="remote-video" autoplay playsinline></video><audio id="remote-audio" autoplay></audio><video id="local-video" autoplay muted playsinline></video><div id="call-state" class="call-state">${state.call.status === 'calling' ? 'منتظر پاسخ مخاطب…' : 'تماس مستقیم بین دستگاه‌ها'}</div></div></div>`;
  }
  function renderMainView() {
    if (state.tab === 'chat' || state.tab === 'groups') return `<div class="workspace">${renderConversationList()}${renderChatArea()}</div>`;
    if (state.tab === 'contacts') return renderContacts();
    if (state.tab === 'stories') return renderStories();
    if (state.tab === 'files') return renderFiles();
    if (state.tab === 'calls') return renderCalls();
    return renderSettings();
  }
  function render() {
    if (!isConfigured()) { renderConfigHelp(); return; }
    if (!state.session?.user) { renderAuth(); return; }
    const label = navItems.find(n => n.id === state.tab)?.label || 'گفتگوها';
    app.innerHTML = `<main class="app-root"><div class="app-shell">${renderSidebar()}<section class="content"><header class="content-header"><div><h1 class="page-title">${label}</h1><div class="page-caption">به دنیای ارتباطی RYVEX خوش آمدی</div></div><div class="header-actions"><span class="status-pill">● متصل به Supabase</span><button class="icon-btn" data-action="tab" data-tab="settings" title="تنظیمات">⚙</button></div></header>${state.notice ? `<div class="notice-wrap"><div class="notice ${state.noticeError ? 'error' : ''}">${esc(state.notice)}</div></div>` : ''}${renderMainView()}<div class="footer-note">RYVEX · CONNECT WITHOUT LIMITS · LIGHTNING STUDIO</div></section></div>${renderModal()}${renderCallPanel()}</main>`;
    const list = $('#message-list'); if (list) list.scrollTop = list.scrollHeight;
    attachCallMedia();
  }

  async function loadProfile() {
    const { data, error } = await state.supabase.from('profiles').select('display_name,phone,bio').eq('id', userId()).maybeSingle();
    if (error) console.warn('profile', error.message);
    state.profileName = data?.display_name || state.session.user.user_metadata?.display_name || 'کاربر رایوکس';
    state.profileBio = data?.bio || '';
  }
  async function loadContacts() {
    const { data, error } = await state.supabase.from('contacts').select('id,contact_id,nickname,created_at').eq('owner_id', userId()).order('created_at', { ascending: false });
    if (error) { notify(`دریافت مخاطبین ناموفق بود: ${friendlyError(error)}`, true); return; }
    const ids = (data || []).map(x => x.contact_id);
    let profiles = [];
    if (ids.length) {
      const res = await state.supabase.from('profiles').select('id,display_name,phone,avatar_url,bio').in('id', ids);
      if (res.error) throw res.error;
      profiles = res.data || [];
    }
    state.contacts = (data || []).map(c => ({ ...c, ...(profiles.find(p => p.id === c.contact_id) || {}) })).filter(c => c.id && c.contact_id);
  }
  async function loadConversations() {
    const { data, error } = await state.supabase.from('conversations').select('id,type,title,created_at').order('created_at', { ascending: false });
    if (error) { notify(`دریافت گفتگوها ناموفق بود: ${friendlyError(error)}`, true); return; }
    state.conversations = data || [];
    if (!state.activeId || !state.conversations.some(x => x.id === state.activeId)) state.activeId = state.conversations[0]?.id || '';
    await loadMessages();
  }
  async function signChannel(channel) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('اتصال Realtime پاسخ نداد. SQL قابلیت‌های جدید را اجرا کن.')); } }, 12000);
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED' && !settled) { settled = true; clearTimeout(timer); resolve(channel); }
        if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') && !settled) { settled = true; clearTimeout(timer); reject(new Error(`Realtime: ${status}`)); }
      });
    });
  }
  async function setupUserSignalChannel() {
    if (state.signalChannel) await state.supabase.removeChannel(state.signalChannel);
    const channel = state.supabase.channel(`ryvex:user:${userId()}`, { config: { private: true, broadcast: { ack: true, self: false } } });
    channel.on('broadcast', { event: 'call-signal' }, ({ payload }) => { void handleCallSignal(payload); });
    await signChannel(channel);
    state.signalChannel = channel;
  }
  async function sendCallSignal(to, convId, kind, data = {}) {
    let channel = state.signalSendChannels.get(to);
    if (!channel) {
      channel = state.supabase.channel(`ryvex:user:${to}`, { config: { private: true, broadcast: { ack: true, self: false } } });
      await signChannel(channel);
      state.signalSendChannels.set(to, channel);
    }
    const result = await channel.send({ type: 'broadcast', event: 'call-signal', payload: { from: userId(), to, conversationId: convId, kind, callerName: state.profileName, ...data } });
    if (result !== 'ok') throw new Error('ارسال پیام سیگنال تماس ناموفق بود. دسترسی Realtime را بررسی کن.');
  }
  async function setupConversationChannel() {
    if (state.messageChannel) { await state.supabase.removeChannel(state.messageChannel); state.messageChannel = null; }
    state.presenceUsers = []; state.typingUser = '';
    if (!state.activeId) return;
    const topic = `ryvex:conv:${state.activeId}`;
    const channel = state.supabase.channel(topic, { config: { private: true, presence: { key: userId() }, broadcast: { ack: true, self: false } } });
    channel.on('presence', { event: 'sync' }, () => {
      const presence = channel.presenceState();
      state.presenceUsers = Object.keys(presence).filter(id => id !== userId());
      const peer = state.contacts.find(c => state.presenceUsers.includes(c.contact_id));
      if (peer && state.tab === 'chat') render();
    });
    channel.on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (payload?.user_id === userId()) return;
      state.typingUser = payload?.typing ? (payload.name || 'مخاطب') : '';
      render();
      if (state.typingUser) { clearTimeout(state.typingTimeout); state.typingTimeout = setTimeout(() => { state.typingUser = ''; render(); }, 2600); }
    });
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${state.activeId}` }, () => { void loadMessages(false); });
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, () => { void loadReactions(); });
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'message_receipts' }, () => { void loadReceipts(); void maybeCleanupSentAttachments(); });
    await signChannel(channel);
    state.messageChannel = channel;
    await channel.track({ user_id: userId(), name: state.profileName, online_at: new Date().toISOString() });
  }
  async function loadMessages(setupChannel = true) {
    if (!state.activeId) { state.messages = []; state.reactions = []; state.receipts = []; state.pinned = null; return; }
    const { data, error } = await state.supabase.from('messages')
      .select('id,conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,attachment_deleted_at,created_at,edited_at,reply_to_message_id')
      .eq('conversation_id', state.activeId).order('created_at', { ascending: true }).limit(400);
    if (error) { notify(`دریافت پیام‌ها ناموفق بود: ${friendlyError(error)}`, true); return; }
    state.messages = await Promise.all((data || []).map(async m => {
      if (!m.attachment_path) return m;
      const { data: signed } = await state.supabase.storage.from('chat-files').createSignedUrl(m.attachment_path, 1800);
      return { ...m, signedUrl: signed?.signedUrl || '' };
    }));
    await Promise.all([loadReactions(), loadReceipts(), loadPinnedMessage(), markMessagesRead()]);
    if (setupChannel) { try { await setupConversationChannel(); } catch (e) { notify('برای حضور آنلاین و تماس P2P، ابتدا SQL ارتقای RYVEX را در Supabase اجرا کن.', true); } }
    await maybeCleanupSentAttachments();
    render();
  }
  async function loadReactions() {
    const ids = state.messages.map(m => m.id);
    if (!ids.length) { state.reactions = []; return; }
    const { data, error } = await state.supabase.from('message_reactions').select('id,message_id,user_id,emoji').in('message_id', ids);
    if (!error) state.reactions = data || [];
  }
  async function loadReceipts() {
    const ids = state.messages.map(m => m.id);
    if (!ids.length) { state.receipts = []; return; }
    const { data, error } = await state.supabase.from('message_receipts').select('message_id,user_id,read_at,downloaded_at').in('message_id', ids);
    if (!error) state.receipts = data || [];
  }
  async function loadPinnedMessage() {
    const { data } = await state.supabase.from('conversation_pins').select('message_id').eq('conversation_id', state.activeId).maybeSingle();
    state.pinned = data ? (state.messages.find(m => m.id === data.message_id) || null) : null;
  }
  async function markMessagesRead() {
    const incoming = state.messages.filter(m => m.sender_id !== userId());
    if (!incoming.length) return;
    const rows = incoming.map(m => ({ message_id: m.id, user_id: userId(), read_at: new Date().toISOString() }));
    const { error } = await state.supabase.from('message_receipts').upsert(rows, { onConflict: 'message_id,user_id', ignoreDuplicates: true });
    if (error) console.warn('read receipt', error.message);
  }
  async function maybeCleanupSentAttachments() {
    if (!userId()) return;
    const { data: sent, error } = await state.supabase.from('messages').select('id,conversation_id,attachment_path').eq('sender_id', userId()).not('attachment_path', 'is', null).limit(80);
    if (error || !sent?.length) return;
    for (const msg of sent) {
      const { data: members } = await state.supabase.from('conversation_members').select('user_id').eq('conversation_id', msg.conversation_id);
      const recipients = (members || []).map(x => x.user_id).filter(id => id !== userId());
      if (!recipients.length) continue;
      const { data: receipts } = await state.supabase.from('message_receipts').select('user_id,downloaded_at').eq('message_id', msg.id).not('downloaded_at', 'is', null);
      const downloaded = new Set((receipts || []).map(x => x.user_id));
      if (!recipients.every(id => downloaded.has(id))) continue;
      const { error: removeError } = await state.supabase.storage.from('chat-files').remove([msg.attachment_path]);
      if (removeError) { console.warn('file cleanup', removeError.message); continue; }
      await state.supabase.from('messages').update({ attachment_path: null, attachment_deleted_at: new Date().toISOString() }).eq('id', msg.id).eq('sender_id', userId());
    }
  }
  async function recordAttachmentReceipt(messageId) {
    const message = state.messages.find(m => m.id === messageId) || state.files.find(m => m.id === messageId);
    if (!message || message.sender_id === userId()) return;
    const { error } = await state.supabase.from('message_receipts').upsert({ message_id: messageId, user_id: userId(), downloaded_at: new Date().toISOString(), read_at: new Date().toISOString() }, { onConflict: 'message_id,user_id' });
    if (error && !/row-level security/i.test(error.message || '')) notify(`ثبت دریافت فایل ناموفق بود: ${friendlyError(error)}`, true);
    await loadReceipts();
  }
  async function loadStories() {
    const { data, error } = await state.supabase.from('stories').select('id,user_id,user_label,media_path,media_mime,caption,created_at,expires_at').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(80);
    if (error) return;
    state.stories = await Promise.all((data || []).map(async s => {
      const { data: signed } = await state.supabase.storage.from('stories-media').createSignedUrl(s.media_path, 900);
      return { ...s, signedUrl: signed?.signedUrl || '' };
    }));
  }
  async function loadFiles() {
    if (!state.conversations.length) { state.files = []; return; }
    const { data } = await state.supabase.from('messages').select('id,conversation_id,sender_id,attachment_path,attachment_name,attachment_mime,attachment_size,attachment_deleted_at,created_at').in('conversation_id', state.conversations.map(c => c.id)).not('attachment_name', 'is', null).order('created_at', { ascending: false }).limit(100);
    state.files = data || [];
  }
  async function loadCalls() {
    if (!state.conversations.length) { state.calls = []; return; }
    const { data } = await state.supabase.from('calls').select('id,conversation_id,room_name,status,started_at').in('conversation_id', state.conversations.map(c => c.id)).order('started_at', { ascending: false }).limit(50);
    state.calls = data || [];
  }
  async function refreshAll() {
    await Promise.all([loadProfile(), loadContacts()]);
    await loadConversations();
    await Promise.all([loadStories(), loadFiles(), loadCalls()]);
    try { await setupUserSignalChannel(); } catch (e) { state.notice = 'برای تماس P2P، ابتدا SQL ارتقای RYVEX را در Supabase اجرا کن.'; state.noticeError = true; }
    render();
  }

  async function handleAuth(event) {
    event.preventDefault();
    const rawPhone = $('#phone')?.value || '';
    const password = $('#password')?.value || '';
    const displayName = $('#display-name')?.value || '';
    if (password.length < 8) { notify('رمز عبور باید حداقل ۸ نویسه داشته باشد.', true); return; }
    setBusy(true); render();
    try {
      const phone = normalizePhone(rawPhone);
      const email = phoneToAuthEmail(phone);
      if (state.authMode === 'signup') {
        if (displayName.trim().length < 2) throw new Error('نام نمایشی را وارد کن.');
        const { data, error } = await state.supabase.auth.signUp({ email, password, options: { data: { display_name: displayName.trim(), phone } } });
        if (error) throw error;
        if (!data.session) throw new Error('Supabase نشست ورود نساخت. در Authentication گزینه Confirm Email را خاموش کن.');
      } else {
        const { error } = await state.supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      const { data } = await state.supabase.auth.getSession();
      state.session = data.session;
      if (state.session) await refreshAll(); else render();
    } catch (error) { state.notice = friendlyError(error); state.noticeError = true; render(); }
    finally { setBusy(false); }
  }
  async function signOut() {
    if (state.call) await endCall(false);
    if (state.messageChannel) await state.supabase.removeChannel(state.messageChannel);
    if (state.signalChannel) await state.supabase.removeChannel(state.signalChannel);
    for (const ch of state.signalSendChannels.values()) await state.supabase.removeChannel(ch);
    state.signalSendChannels.clear();
    await state.supabase.auth.signOut();
    Object.assign(state, { session: null, conversations: [], contacts: [], messages: [], stories: [], calls: [], files: [], activeId: '', signalChannel: null, messageChannel: null, notice: '' });
    render();
  }
  async function addContact(event) {
    event.preventDefault();
    const phone = normalizePhone($('#contact-phone')?.value || '');
    setBusy(true); render();
    try {
      const { data, error } = await state.supabase.rpc('find_user_by_phone', { p_phone: phone });
      if (error) throw error;
      const found = data?.[0];
      if (!found) throw new Error('کاربری با این شماره در رایوکس پیدا نشد.');
      const { error: insertError } = await state.supabase.from('contacts').insert({ owner_id: userId(), contact_id: found.id, nickname: found.display_name });
      if (insertError) throw insertError;
      await loadContacts(); state.notice = `${found.display_name} به مخاطبین اضافه شد.`; state.noticeError = false;
    } catch (error) { state.notice = friendlyError(error); state.noticeError = true; }
    finally { setBusy(false); render(); }
  }
  async function removeContact(contactId) {
    if (!confirm('این مخاطب از فهرست شما حذف شود؟ گفتگوهای قبلی حذف نمی‌شوند.')) return;
    const { error } = await state.supabase.from('contacts').delete().eq('owner_id', userId()).eq('contact_id', contactId);
    if (error) notify(friendlyError(error), true); else { await loadContacts(); render(); }
  }
  async function createConversation() {
    const ids = $$('input[name="picked-contact"]:checked').map(i => i.value);
    const mode = state.newMode;
    const title = ($('#new-title')?.value || '').trim();
    if (mode === 'direct' && ids.length !== 1) { notify('برای گفتگوی خصوصی یک مخاطب انتخاب کن.', true); return; }
    if (mode === 'group' && (!ids.length || ids.length > config.MAX_GROUP_SIZE)) { notify(`برای گروه حداقل یک و حداکثر ${config.MAX_GROUP_SIZE} مخاطب انتخاب کن.`, true); return; }
    if (mode === 'group' && title.length < 2) { notify('نام گروه را وارد کن.', true); return; }
    setBusy(true); render();
    try {
      const contactNames = ids.map(id => state.contacts.find(c => c.contact_id === id)?.nickname || state.contacts.find(c => c.contact_id === id)?.display_name).filter(Boolean);
      const chatTitle = mode === 'direct' ? contactNames[0] : title;
      const { data, error } = await state.supabase.rpc('create_conversation', { p_type: mode, p_title: chatTitle, p_member_ids: ids });
      if (error) throw error;
      state.activeId = String(data); state.tab = mode === 'group' ? 'groups' : 'chat'; state.showNew = false;
      await loadConversations(); state.notice = mode === 'group' ? 'گروه ساخته شد.' : 'گفتگو ساخته شد.'; state.noticeError = false; render();
    } catch (error) { state.notice = friendlyError(error); state.noticeError = true; render(); }
    finally { setBusy(false); }
  }
  async function startDirectFromContact(contactId) {
    const c = state.contacts.find(x => x.contact_id === contactId); if (!c) return;
    state.newMode = 'direct';
    const { data, error } = await state.supabase.rpc('create_conversation', { p_type: 'direct', p_title: c.nickname || c.display_name, p_member_ids: [contactId] });
    if (error) { notify(friendlyError(error), true); return; }
    state.activeId = String(data); state.tab = 'chat'; await loadConversations(); render();
  }

  async function sendMessage(event) {
    event.preventDefault();
    const input = $('#message-text'); const body = input?.value.trim();
    if (!body || !state.activeId || state.sending) return;
    state.sending = true;
    const payload = { conversation_id: state.activeId, sender_id: userId(), body, reply_to_message_id: state.replyToId || null };
    const { error } = await state.supabase.from('messages').insert(payload);
    state.sending = false;
    if (error) notify(`ارسال پیام ناموفق بود: ${friendlyError(error)}`, true);
    else { state.replyToId = ''; await loadMessages(false); }
  }
  async function uploadChatFile(file) {
    if (!file || !state.activeId) return;
    if (file.size > config.MAX_FILE_SIZE) { notify('حداکثر حجم فایل ۲۰ مگابایت است.', true); return; }
    const path = `${userId()}/${state.activeId}/${crypto.randomUUID()}-${file.name.replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 90) || 'file'}`;
    state.sending = true; notify('در حال آپلود فایل…');
    try {
      const { error: uploadError } = await state.supabase.storage.from('chat-files').upload(path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
      if (uploadError) throw uploadError;
      const { error } = await state.supabase.from('messages').insert({ conversation_id: state.activeId, sender_id: userId(), body: '', attachment_path: path, attachment_name: file.name, attachment_mime: file.type || 'application/octet-stream', attachment_size: file.size, reply_to_message_id: state.replyToId || null });
      if (error) { await state.supabase.storage.from('chat-files').remove([path]); throw error; }
      state.replyToId = ''; notify('فایل ارسال شد. بعد از دریافت همه اعضا از فضای ذخیره‌سازی پاک می‌شود.'); await loadMessages(false);
    } catch (error) { notify(`ارسال فایل ناموفق بود: ${friendlyError(error)}`, true); }
    finally { state.sending = false; }
  }
  async function downloadChatFile(messageId) {
    const message = state.messages.find(m => m.id === messageId) || state.files.find(m => m.id === messageId);
    if (!message?.attachment_path) return notify('این فایل قبلاً از فضای ابری پاک شده است.', true);
    try {
      const { data, error } = await state.supabase.storage.from('chat-files').download(message.attachment_path);
      if (error || !data) throw error || new Error('دریافت فایل ناموفق بود.');
      const url = URL.createObjectURL(data); const a = document.createElement('a');
      a.href = url; a.download = message.attachment_name || 'ryvex-file'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      await recordAttachmentReceipt(messageId);
      notify('دریافت فایل کامل شد. رسید دریافت ثبت شد.');
    } catch (error) { notify(`دریافت فایل ناموفق بود: ${friendlyError(error)}`, true); }
  }
  async function uploadStory(file) {
    if (!file || !state.session) return;
    if (!/^image\/(jpeg|png|webp)$|^video\/mp4$/.test(file.type)) return notify('استوری فقط می‌تواند JPG، PNG، WebP یا MP4 باشد.', true);
    if (file.size > 50 * 1024 * 1024) return notify('حداکثر حجم استوری ۵۰ مگابایت است.', true);
    setBusy(true);
    try {
      const path = `${userId()}/${crypto.randomUUID()}-${file.name.replace(/[^\p{L}\p{N}._-]/gu, '_')}`;
      const { error: up } = await state.supabase.storage.from('stories-media').upload(path, file, { contentType: file.type, upsert: false });
      if (up) throw up;
      const { error } = await state.supabase.from('stories').insert({ user_id: userId(), user_label: state.profileName, media_path: path, media_mime: file.type, caption: state.storyCaption.trim(), expires_at: new Date(Date.now() + 86400000).toISOString() });
      if (error) { await state.supabase.storage.from('stories-media').remove([path]); throw error; }
      state.storyCaption = ''; await loadStories(); notify('استوری منتشر شد.'); render();
    } catch (error) { notify(`انتشار استوری ناموفق بود: ${friendlyError(error)}`, true); }
    finally { setBusy(false); }
  }
  async function openStory(id) {
    const story = state.stories.find(s => s.id === id); if (!story) return;
    await state.supabase.from('story_views').upsert({ story_id: id, viewer_id: userId() }, { onConflict: 'story_id,viewer_id', ignoreDuplicates: true });
    state.storyPreview = story; render();
  }
  async function saveProfile(event) {
    event.preventDefault();
    const name = ($('#profile-name')?.value || '').trim(); const bio = ($('#profile-bio')?.value || '').trim();
    if (name.length < 2) return notify('نام نمایشی باید حداقل دو نویسه باشد.', true);
    setBusy(true);
    try {
      const { error } = await state.supabase.from('profiles').update({ display_name: name, bio }).eq('id', userId());
      if (error) throw error;
      const { error: metaError } = await state.supabase.auth.updateUser({ data: { display_name: name } }); if (metaError) throw metaError;
      state.profileName = name; state.profileBio = bio; notify('پروفایل ذخیره شد.');
    } catch (error) { notify(friendlyError(error), true); }
    finally { setBusy(false); render(); }
  }

  async function replyMessage(id) { state.replyToId = id; render(); $('#message-text')?.focus(); }
  async function editMessage(id) {
    const message = state.messages.find(m => m.id === id); if (!message || message.sender_id !== userId()) return;
    const value = prompt('متن جدید پیام:', message.body || ''); if (value === null || !value.trim()) return;
    const { error } = await state.supabase.from('messages').update({ body: value.trim(), edited_at: new Date().toISOString() }).eq('id', id).eq('sender_id', userId());
    if (error) notify(friendlyError(error), true); else await loadMessages(false);
  }
  async function deleteMessage(id) {
    const message = state.messages.find(m => m.id === id); if (!message || message.sender_id !== userId()) return;
    if (!confirm('این پیام برای همه اعضای گفتگو حذف شود؟')) return;
    if (message.attachment_path) await state.supabase.storage.from('chat-files').remove([message.attachment_path]);
    const { error } = await state.supabase.from('messages').delete().eq('id', id).eq('sender_id', userId());
    if (error) notify(friendlyError(error), true); else await loadMessages(false);
  }
  async function toggleReaction(messageId, emoji) {
    const existing = state.reactions.find(r => r.message_id === messageId && r.user_id === userId() && r.emoji === emoji);
    const result = existing
      ? await state.supabase.from('message_reactions').delete().eq('id', existing.id)
      : await state.supabase.from('message_reactions').insert({ message_id: messageId, user_id: userId(), emoji });
    if (result.error) notify(friendlyError(result.error), true); else { await loadReactions(); render(); }
  }
  async function togglePin(id) {
    if (state.pinned?.id === id) {
      const { error } = await state.supabase.from('conversation_pins').delete().eq('conversation_id', state.activeId);
      if (error) notify(friendlyError(error), true);
    } else {
      const { error } = await state.supabase.from('conversation_pins').upsert({ conversation_id: state.activeId, message_id: id, pinned_by: userId() }, { onConflict: 'conversation_id' });
      if (error) notify(friendlyError(error), true);
    }
    await loadPinnedMessage(); render();
  }
  async function enableNotifications() {
    if (!('Notification' in window)) return notify('مرورگر شما اعلان وب را پشتیبانی نمی‌کند.', true);
    const permission = await Notification.requestPermission();
    notify(permission === 'granted' ? 'اعلان‌های مرورگر فعال شدند.' : 'اجازه اعلان داده نشد.', permission !== 'granted');
  }

  // Voice notes use the browser MediaRecorder; the recorded file is stored like other chat attachments.
  async function toggleVoiceRecording() {
    if (state.recording && state.mediaRecorder) { state.mediaRecorder.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return notify('ضبط پیام صوتی در این مرورگر پشتیبانی نمی‌شود.', true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream); state.recorderChunks = []; state.mediaRecorder = recorder; state.recording = true; render();
      recorder.ondataavailable = e => { if (e.data.size) state.recorderChunks.push(e.data); };
      recorder.onstop = async () => {
        state.recording = false; stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(state.recorderChunks, { type: recorder.mimeType || 'audio/webm' });
        state.mediaRecorder = null; state.recorderChunks = [];
        if (blob.size) await uploadChatFile(new File([blob], `voice-${Date.now()}.webm`, { type: blob.type }));
        else render();
      };
      recorder.start();
    } catch (error) { state.recording = false; notify(`دسترسی میکروفون داده نشد: ${error.message}`, true); }
  }

  // One-to-one WebRTC P2P. Supabase Realtime transports only signalling metadata, never the media stream.
  function attachCallMedia() {
    if (!state.call) return;
    const remote = $('#remote-video'); const remoteAudio = $('#remote-audio'); const local = $('#local-video');
    if (remote && state.call.remoteStream && remote.srcObject !== state.call.remoteStream) remote.srcObject = state.call.remoteStream;
    if (remoteAudio && state.call.remoteStream && remoteAudio.srcObject !== state.call.remoteStream) remoteAudio.srcObject = state.call.remoteStream;
    if (local && state.call.localStream && local.srcObject !== state.call.localStream) local.srcObject = state.call.localStream;
    if (local) local.style.display = state.call.video ? 'block' : 'none';
    if (remote) remote.style.display = state.call.video ? 'block' : 'none';
  }
  async function createPeerConnection(call) {
    const pc = new RTCPeerConnection({ iceServers: config.ICE_SERVERS, iceCandidatePoolSize: 4 });
    call.pc = pc; call.remoteStream = new MediaStream();
    call.localStream.getTracks().forEach(track => pc.addTrack(track, call.localStream));
    pc.ontrack = event => {
      const stream = event.streams?.[0];
      if (stream) call.remoteStream = stream; else call.remoteStream.addTrack(event.track);
      attachCallMedia();
    };
    pc.onicecandidate = event => {
      if (!event.candidate) return;
      const candidate = event.candidate.toJSON();
      if (!call.signalReady) { (call.pendingLocalIce ||= []).push(candidate); return; }
      void sendCallSignal(call.peerId, call.conversationId, 'ice', { candidate }).catch(e => notify(e.message, true));
    };
    pc.onconnectionstatechange = () => {
      if (state.call !== call) return;
      call.status = pc.connectionState === 'connected' ? 'connected' : pc.connectionState;
      const el = $('#call-state'); if (el) el.textContent = call.status === 'connected' ? 'تماس مستقیم برقرار شد' : `وضعیت اتصال: ${call.status}`;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') notify('اتصال P2P برقرار نشد یا قطع شد. ممکن است شبکه به TURN نیاز داشته باشد.', true);
    };
    return pc;
  }
  async function startCall(conversationId, video = false) {
    const conversation = state.conversations.find(c => c.id === conversationId);
    if (!conversation) return;
    if (conversation.type !== 'direct') return notify('تماس P2P فعلاً برای گفتگوی خصوصی دونفره فعال است؛ تماس گروهی به معماری چندنفره جداگانه نیاز دارد.', true);
    if (state.call || state.incomingCall) return notify('در حال حاضر یک تماس فعال یا ورودی داری.', true);
    try {
      const { data: members, error } = await state.supabase.from('conversation_members').select('user_id').eq('conversation_id', conversationId);
      if (error) throw error;
      const peerId = (members || []).map(x => x.user_id).find(id => id !== userId());
      if (!peerId) throw new Error('مخاطب این گفتگو پیدا نشد.');
      const contact = state.contacts.find(c => c.contact_id === peerId);
      const localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: Boolean(video) });
      const call = { conversationId, peerId, peerName: contact?.nickname || contact?.display_name || conversation.title, localStream, remoteStream: null, video: Boolean(video), status: 'calling', initiated: true, pc: null };
      state.call = call;
      await createPeerConnection(call);
      const offer = await call.pc.createOffer(); await call.pc.setLocalDescription(offer);
      const { data: row, error: insertError } = await state.supabase.from('calls').insert({ conversation_id: conversationId, started_by: userId(), room_name: `p2p-${conversationId}`, status: 'started' }).select('id').single();
      if (!insertError) call.recordId = row.id;
      await sendCallSignal(peerId, conversationId, 'offer', { description: call.pc.localDescription.toJSON(), video: call.video, callerName: state.profileName });
      call.signalReady = true;
      for (const candidate of (call.pendingLocalIce || []).splice(0)) await sendCallSignal(peerId, conversationId, 'ice', { candidate });
      render();
    } catch (error) { if (state.call) await endCall(false); notify(`شروع تماس ناموفق بود: ${friendlyError(error)}`, true); }
  }
  async function handleCallSignal(payload) {
    if (!payload || payload.to !== userId() || payload.from === userId()) return;
    if (payload.kind === 'offer') {
      if (state.call || state.incomingCall) { void sendCallSignal(payload.from, payload.conversationId, 'busy'); return; }
      state.incomingCall = payload; render();
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification('تماس ورودی RYVEX', { body: `${payload.callerName || 'مخاطب'} با شما تماس می‌گیرد.` });
      return;
    }
    if (payload.kind === 'ice' && state.incomingCall && state.incomingCall.from === payload.from && state.incomingCall.conversationId === payload.conversationId) {
      if (payload.candidate) state.pendingIce.push(payload.candidate);
      return;
    }
    const call = state.call;
    if (!call || call.peerId !== payload.from || call.conversationId !== payload.conversationId) return;
    if (payload.kind === 'answer' && payload.description) {
      await call.pc.setRemoteDescription(new RTCSessionDescription(payload.description));
      for (const c of state.pendingIce.splice(0)) await call.pc.addIceCandidate(new RTCIceCandidate(c));
    } else if (payload.kind === 'ice' && payload.candidate) {
      if (call.pc.remoteDescription) await call.pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); else state.pendingIce.push(payload.candidate);
    } else if (payload.kind === 'hangup' || payload.kind === 'reject') {
      await endCall(false); notify(payload.kind === 'reject' ? 'تماس رد شد.' : 'تماس پایان یافت.');
    } else if (payload.kind === 'busy') { await endCall(false); notify('مخاطب در حال حاضر مشغول است.'); }
  }
  async function acceptCall() {
    const incoming = state.incomingCall; if (!incoming) return;
    try {
      const localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: Boolean(incoming.video) });
      const call = { conversationId: incoming.conversationId, peerId: incoming.from, peerName: incoming.callerName || 'کاربر رایوکس', localStream, remoteStream: null, video: Boolean(incoming.video), status: 'connecting', initiated: false, pc: null };
      state.call = call; state.incomingCall = null;
      await createPeerConnection(call);
      await call.pc.setRemoteDescription(new RTCSessionDescription(incoming.description));
      for (const c of state.pendingIce.splice(0)) await call.pc.addIceCandidate(new RTCIceCandidate(c));
      const answer = await call.pc.createAnswer(); await call.pc.setLocalDescription(answer);
      await sendCallSignal(call.peerId, call.conversationId, 'answer', { description: call.pc.localDescription.toJSON() });
      call.signalReady = true;
      for (const candidate of (call.pendingLocalIce || []).splice(0)) await sendCallSignal(call.peerId, call.conversationId, 'ice', { candidate });
      render();
    } catch (error) { state.incomingCall = null; await endCall(false); notify(`پاسخ به تماس ناموفق بود: ${error.message}`, true); }
  }
  async function rejectCall() {
    const incoming = state.incomingCall; state.incomingCall = null;
    if (incoming) await sendCallSignal(incoming.from, incoming.conversationId, 'reject').catch(() => {});
    render();
  }
  async function endCall(notifyPeer = true) {
    const call = state.call; if (!call) return;
    if (notifyPeer) await sendCallSignal(call.peerId, call.conversationId, 'hangup').catch(() => {});
    try { call.pc?.close(); } catch (_) {}
    call.localStream?.getTracks().forEach(t => t.stop());
    if (call.recordId) await state.supabase.from('calls').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', call.recordId);
    state.call = null; state.pendingIce = [];
    for (const ch of state.signalSendChannels.values()) await state.supabase.removeChannel(ch);
    state.signalSendChannels.clear();
    await loadCalls(); render();
  }
  function toggleMic() {
    const track = state.call?.localStream.getAudioTracks()[0]; if (!track) return;
    track.enabled = !track.enabled; notify(track.enabled ? 'میکروفون روشن شد.' : 'میکروفون بی‌صدا شد.');
  }
  function toggleCamera() {
    const track = state.call?.localStream.getVideoTracks()[0]; if (!track) return;
    track.enabled = !track.enabled; notify(track.enabled ? 'دوربین روشن شد.' : 'دوربین خاموش شد.');
  }

  async function handleClick(event) {
    const target = event.target.closest('[data-action]'); if (!target) return;
    const action = target.dataset.action;
    if (action === 'auth-signup' || action === 'auth-login') { state.authMode = action === 'auth-signup' ? 'signup' : 'login'; state.notice = ''; render(); }
    else if (action === 'tab') { state.tab = target.dataset.tab; state.notice = ''; if (state.tab === 'files') await loadFiles(); if (state.tab === 'calls') await loadCalls(); render(); }
    else if (action === 'signout') await signOut();
    else if (action === 'new-conversation') { state.newMode = state.tab === 'groups' ? 'group' : 'direct'; state.showNew = true; render(); }
    else if (action === 'close-new' || (action === 'close-new-backdrop' && event.target === target)) { state.showNew = false; render(); }
    else if (action === 'new-mode-direct' || action === 'new-mode-group') { state.newMode = action === 'new-mode-direct' ? 'direct' : 'group'; render(); }
    else if (action === 'create-conversation') await createConversation();
    else if (action === 'select-conversation') { state.activeId = target.dataset.id; state.messageSearch = ''; await loadMessages(); render(); }
    else if (action === 'contact-chat') await startDirectFromContact(target.dataset.id);
    else if (action === 'remove-contact') await removeContact(target.dataset.id);
    else if (action === 'pick-chat-file') $('#chat-file')?.click();
    else if (action === 'download-chat-file') await downloadChatFile(target.dataset.id);
    else if (action === 'pick-story') $('#story-file')?.click();
    else if (action === 'open-story') await openStory(target.dataset.id);
    else if (action === 'close-story' || (action === 'close-story-backdrop' && event.target === target)) { state.storyPreview = null; render(); }
    else if (action === 'start-call') await startCall(target.dataset.id, target.dataset.video === 'true');
    else if (action === 'end-call') await endCall();
    else if (action === 'accept-call') await acceptCall();
    else if (action === 'reject-call') await rejectCall();
    else if (action === 'toggle-mic') toggleMic();
    else if (action === 'toggle-camera') toggleCamera();
    else if (action === 'reply-message') await replyMessage(target.dataset.id);
    else if (action === 'cancel-reply') { state.replyToId = ''; render(); }
    else if (action === 'edit-message') await editMessage(target.dataset.id);
    else if (action === 'delete-message') await deleteMessage(target.dataset.id);
    else if (action === 'toggle-reaction') await toggleReaction(target.dataset.id, target.dataset.emoji);
    else if (action === 'react-message') { const current = state.reactions.find(r => r.message_id === target.dataset.id && r.user_id === userId()); await toggleReaction(target.dataset.id, current ? current.emoji : '👍'); }
    else if (action === 'pin-message') await togglePin(target.dataset.id);
    else if (action === 'jump-pinned') { const node = $(`[data-message="${CSS.escape(state.pinned?.id || '')}"]`); node?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (action === 'voice-record') await toggleVoiceRecording();
    else if (action === 'enable-notifications') await enableNotifications();
  }

  app.addEventListener('click', event => { void handleClick(event).catch(error => notify(friendlyError(error), true)); });
  app.addEventListener('submit', event => {
    if (event.target.id === 'auth-form') void handleAuth(event);
    else if (event.target.id === 'message-form') void sendMessage(event);
    else if (event.target.id === 'profile-form') void saveProfile(event);
    else if (event.target.id === 'add-contact-form') void addContact(event);
  });
  app.addEventListener('input', event => {
    if (event.target.id === 'story-caption') state.storyCaption = event.target.value;
    if (event.target.id === 'conversation-search') $$('.conversation-row').forEach(n => n.style.display = (n.dataset.search || '').includes(event.target.value.toLowerCase()) ? 'flex' : 'none');
    if (event.target.id === 'message-search') { state.messageSearch = event.target.value; const list = $('#message-list'); if (list) { const term = state.messageSearch.toLowerCase(); $$('.message', list).forEach(n => { const m = state.messages.find(x => x.id === n.dataset.message); n.style.display = `${m?.body || ''} ${m?.attachment_name || ''}`.toLowerCase().includes(term) ? '' : 'none'; }); } }
    if (event.target.id === 'contact-picker-search') $$('.contact-pick-row').forEach(n => n.style.display = n.textContent.toLowerCase().includes(event.target.value.toLowerCase()) ? 'flex' : 'none');
    if (event.target.id === 'message-text' && state.messageChannel) {
      void state.messageChannel.send({ type: 'broadcast', event: 'typing', payload: { user_id: userId(), name: state.profileName, typing: true } }).catch(() => {});
      clearTimeout(state.typingTimeout); state.typingTimeout = setTimeout(() => { void state.messageChannel?.send({ type: 'broadcast', event: 'typing', payload: { user_id: userId(), typing: false } }); }, 1400);
    }
  });
  app.addEventListener('change', event => {
    if (event.target.id === 'chat-file') { const f = event.target.files?.[0]; event.target.value = ''; if (f) void uploadChatFile(f); }
    if (event.target.id === 'story-file') { const f = event.target.files?.[0]; event.target.value = ''; if (f) void uploadStory(f); }
  });
  app.addEventListener('load', event => {
    const image = event.target;
    if (image?.matches?.('.message-image[data-message-id]') && image.dataset.senderId !== userId()) void recordAttachmentReceipt(image.dataset.messageId).then(() => maybeCleanupSentAttachments());
  }, true);

  async function initialize() {
    if (!isConfigured()) return renderConfigHelp();
    if (!window.supabase?.createClient) { app.innerHTML = '<div class="loading-screen">کتابخانه Supabase بارگذاری نشد؛ اتصال اینترنت را بررسی کن.</div>'; return; }
    state.supabase = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } });
    const { data, error } = await state.supabase.auth.getSession();
    if (error) throw error;
    state.session = data.session;
    if (state.session) await refreshAll(); else render();
    state.supabase.auth.onAuthStateChange(async (_event, session) => {
      const changed = state.session?.user?.id !== session?.user?.id;
      state.session = session;
      if (changed && session) { try { await refreshAll(); } catch (e) { notify(friendlyError(e), true); } }
      else if (!session) { state.conversations = []; state.contacts = []; state.messages = []; state.activeId = ''; render(); }
    });
  }

  initialize().catch(error => { app.innerHTML = `<div class="loading-screen">خطا در شروع رایوکس: ${esc(error.message || error)}</div>`; });
})();
