// ============================================================
//  KP Science — คอร์สออนไลน์: โมดูลกลาง (ใช้ทั้งหน้าเรียนและหน้าครู)
//  เว็บนี้แยกจากเว็บ simulation: มี Firebase โปรเจกต์ของตัวเอง (firebase-config.js)
//  ต้องโหลดหลัง firebase-*-compat.js และ firebase-config.js
//
//  บทบาท: แอดมิน (ADMIN_EMAIL) · ครู (staff/{email} active) · นักเรียน (ล็อกอิน) · ผู้เยี่ยมชม
//  Firestore (ดู firestore.rules):
//    staff/{email}                 { email, name, active }  แอดมินเขียน
//    students/{uid}                { email, name, courses:[] (ระบบเดิม), createdAt }
//    courses/{cid}                 ข้อมูลคอร์ส + outline + owner (อีเมลครูเจ้าของ) · อ่านได้เมื่อ published
//    courses/{cid}/lessons/{lid}   เนื้อหาบท · อ่านได้เมื่อมีสิทธิ์ หรือบท free
//    enrollments/{uid}_{cid}       { uid, email, name, courseId, owner, by, createdAt }  สิทธิ์เข้าเรียน
//    course_progress/{uid}_{cid}   { uid, email, courseId, owner, done:[lid], total, last, lastAt, updatedAt }
//    course_requests/{uid}_{cid}   { uid, email, name, courseId, owner, note, contact?, amount?, payRef?, createdAt }
//    course_rejections/{uid}_{cid} { uid, courseId, owner, reason, by, createdAt }
//    course_threads/{uid}_{cid}    { uid, email, name, courseId, owner, lastAt, lastBy, lastText, unreadTeacher, unreadStudent } + /messages/{id} { from, by, text, lessonTitle?, createdAt }
//    support_threads/{uid}         { uid, email, name, lastAt, lastBy, lastText, unreadAdmin, unreadStudent } + /messages/{id} { from, by, text, createdAt }
//    course_invites/{code}         { courseId, owner, email ('' = ใครก็ได้), usedBy ('' = ยังไม่ใช้), usedEmail, usedAt?, by, createdAt }
//    course_revoked/{uid}_{cid}    { uid, email, name, contact?, courseId, owner, reason, by, createdAt }
//    course_slips/{uid}_{cid}      { uid, courseId, owner, image (data URL JPEG ≤ 500 KB), createdAt }
//    courses/{cid}/games/{lid}     { engine, data (JSON ข้อความ), by, updatedAt }  ข้อมูลเกมของบท (lessons.game = ชื่อเกม)
//    game_scores/{uid}_{cid}_{lid} { uid, email, name, courseId, lessonId, owner, engine, stars:{เกม:[ดาวรายด่าน]}, tries:{เกม:[ครั้งที่เล่น]}, xp, topics:{หัวข้อ:%}, updatedAt }
//    courses/{cid}.price           ราคา (บาท · 0/ไม่มี = ฟรี) · courses/{cid}/meta/pay { promptpay, name, note } อ่านได้เมื่อล็อกอิน
// ============================================================
(function (W) {
'use strict';

const KPC = W.KPC = {};
KPC.ADMIN_EMAIL = 'komanepapato@gmail.com';
KPC.SIM_SITE = 'https://kp-science.github.io/physics-simulations/';

/* ===================== Firebase ===================== */
let cfg = W.KPC_FIREBASE_CONFIG || {};
KPC.configured = !!(cfg.apiKey && cfg.projectId);
// ทดสอบในเครื่องกับ Firebase Emulator: เปิด http://localhost:…/?emu (จำไว้ในแท็บนั้น) — ไม่แตะฐานข้อมูลจริง
const EMU = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && (/[?&]emu\b/.test(location.search) || sessionStorage.getItem('kpc-emu') === '1');
let auth = null, db = null;
if (KPC.configured) {
  if (EMU) { sessionStorage.setItem('kpc-emu', '1'); cfg = Object.assign({}, cfg, { projectId: 'demo-kp-course' }); }
  firebase.initializeApp(cfg);
  auth = KPC.auth = firebase.auth();
  db = KPC.db = firebase.firestore();
  db.settings({ experimentalAutoDetectLongPolling: true, merge: true });   // เครือข่าย/โปรแกรมที่บล็อกการเชื่อมต่อแบบสตรีม → สลับเป็น long polling เอง
  if (EMU) { auth.useEmulator('http://127.0.0.1:9099'); db.useEmulator('127.0.0.1', 8080); }
}
const FS = () => firebase.firestore.FieldValue;

/* ===================== เครื่องมือทั่วไป ===================== */
const esc = KPC.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = KPC.safeUrl = u => /^https?:[/][/]/i.test(u || '') ? u : '';
const ytId = KPC.ytId = u => { const m = /(?:youtu\.be[/]|youtube\.com[/](?:watch\?(?:.*&)?v=|embed[/]|shorts[/]|live[/]))([\w-]{11})/.exec(u || ''); return m ? m[1] : ''; };
const driveId = KPC.driveId = u => { const m = /drive\.google\.com[/](?:file[/]d[/]|open\?id=|uc\?(?:.*&)?id=)([\w-]{20,})/.exec(u || ''); return m ? m[1] : ''; };

// Vimeo: vimeo.com/123 · /123/แฮช (Unlisted) · ?h=แฮช · manage/videos/123 · showcase/9/video/123
// · reviews/…/videos/123 · player.vimeo.com/video/123?h=แฮช · หรือวางโค้ดฝัง <iframe> ทั้งก้อน
const vimeoParts = KPC.vimeoParts = u => {
  const s = String(u || '');
  if (!/vimeo\.com/i.test(s) || /vimeo\.com[/](showcase|album)[/]\d+[/]?(?:[?#"'\s]|$)/i.test(s)) return null;
  const m = /vimeo\.com[/](?:[^"'\s?#]*[/])?(\d{5,})(?:[/]([\da-f]{6,}))?(?=[/?#&"'\s]|$)/i.exec(s);
  if (!m) return null;
  const q = /[?&](?:amp;)?h=([\da-f]{6,})/i.exec(s);
  return { id: m[1], hash: m[2] || (q ? q[1] : '') };
};
// ลิงก์คลิปที่เล่นในจอใหญ่ได้ (YouTube / Vimeo) → URL สำหรับ iframe · เล่นไม่ได้ = ''
const videoSrc = KPC.videoSrc = u => {
  const y = ytId(u); if (y) return 'https://www.youtube-nocookie.com/embed/' + y + '?rel=0';
  const v = vimeoParts(u); if (!v) return '';
  return 'https://player.vimeo.com/video/' + v.id + '?' + (v.hash ? 'h=' + v.hash + '&' : '') + 'title=0&byline=0&portrait=0';
};
// ปัญหาของลิงก์คลิป (ข้อความบอกครู) · ใช้ได้ = ''
KPC.videoIssue = u => {
  const s = String(u || '').trim(); if (!s) return '';
  const review = /vimeo\.com[/](?:[^/?#]+[/])?reviews?[/]/i.test(s);
  if (review) return videoSrc(s)
    ? 'นี่คือลิงก์รีวิวของ Vimeo อาจเล่นบนเว็บไม่ได้ ถ้าคลิปไม่ขึ้นให้ใช้ลิงก์จากปุ่ม Share ของคลิปแทน'
    : 'นี่คือลิงก์รีวิวของ Vimeo เล่นบนเว็บไม่ได้ ให้ใช้ลิงก์จากปุ่ม Share ของคลิปแทน เช่น vimeo.com/123456789/abcdef1234';
  return videoSrc(s) ? '' : 'ไม่รู้จักลิงก์นี้ ใช้ลิงก์คลิปจาก YouTube หรือ Vimeo';
};

// แลปใน Virtual Physics Lab มี frame-busting (ถ้าฝังใน iframe จะพาทั้งหน้าไปที่แลป)
// → แสดงเป็นปุ่มเปิดแท็บใหม่แทนการฝัง
KPC.noEmbed = u => /Virtual(%20| )Physics(%20| )Lab/i.test(u || '');

function embedSrc(u) {
  u = safeUrl(u); if (!u) return '';
  const vs = videoSrc(u); if (vs) return vs;
  const d = driveId(u); if (d) return 'https://drive.google.com/file/d/' + d + '/preview';
  const g = /docs\.google\.com[/](presentation|document|spreadsheets|forms)[/]d[/](e[/])?([\w-]{20,})/.exec(u);
  if (g) return g[1] === 'presentation' ? u.replace(/[/](edit|pub|view)\b.*$/, '') + '/embed'
    : g[1] === 'forms' ? u.replace(/[/](edit|viewform)\b.*$/, '') + '/viewform?embedded=true'
    : u.replace(/[/](edit|view|pub)\b.*$/, '') + '/preview';
  return u;
}
KPC.embedSrc = embedSrc;

/* ---------- พร้อมเพย์ (มาตรฐาน EMVCo QR ของ ธปท.) ----------
   id: เบอร์มือถือ 10 หลัก · เลขบัตรประชาชน/ผู้เสียภาษี 13 หลัก · e-Wallet 15 หลัก
   amount > 0 → QR แบบใส่ยอดเงิน (ใช้ครั้งเดียว) · คืน '' ถ้ารูปแบบเลขไม่ถูก */
KPC.promptpay = function (id, amount) {
  const d = String(id || '').replace(/\D/g, '');
  let sub;
  if (d.length === 10 && d[0] === '0') sub = ['01', '0066' + d.slice(1)];
  else if (d.length === 13) sub = ['02', d];
  else if (d.length === 15) sub = ['03', d];
  else return '';
  const f = (tag, v) => tag + String(v.length).padStart(2, '0') + v;
  const amt = Number(amount) > 0 ? Number(amount).toFixed(2) : '';
  let s = f('00', '01') + f('01', amt ? '12' : '11') + f('29', f('00', 'A000000677010111') + f(sub[0], sub[1])) + f('58', 'TH') + f('53', '764') + (amt ? f('54', amt) : '') + '6304';
  let crc = 0xFFFF;
  for (let i = 0; i < s.length; i++) { crc ^= s.charCodeAt(i) << 8; for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF; }
  return s + crc.toString(16).toUpperCase().padStart(4, '0');
};
KPC.baht = n => '฿' + Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });

const ICON = KPC.ICON = {
  out: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 17L17 7M8 7h9v9"/></svg>',
};

/* ===================== การเคลื่อนไหว =====================
   KPC.motion(root, selector) — องค์ประกอบที่ตรง selector ลอยขึ้นทีละชิ้นเมื่อเลื่อนมาเห็น
   (ไล่ลำดับในพ่อเดียวกัน 70ms) · แถบ % และวงแหวนวิ่งจาก 0 · เสร็จแล้วถอดคลาสออก (ไม่กวน hover)
   KPC.pageIn(el) — จางเข้าตอนเปลี่ยนหน้า */
const REDUCED = () => W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches;
KPC.motion = function (root, sel) {
  if (!root || REDUCED() || !('IntersectionObserver' in W)) return;
  const show = el => {
    io.unobserve(el);
    setTimeout(() => {   // ไม่ใช้ requestAnimationFrame — แท็บที่ถูกซ่อนจะไม่รัน
      el.classList.add('in');
      el.querySelectorAll('[data-w]').forEach(b => { b.style.width = b.dataset.w; });
      el.querySelectorAll('[data-off]').forEach(c => { c.style.strokeDashoffset = c.dataset.off; });
    }, 30);
    setTimeout(() => { el.classList.remove('reveal', 'in'); el.style.removeProperty('--d'); }, 1000 + (parseInt(el.style.getPropertyValue('--d')) || 0));
  };
  const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting && e.target.classList.contains('reveal') && !e.target.classList.contains('in')) show(e.target); }), { rootMargin: '0px 0px -6% 0px' });
  const order = new Map();
  root.querySelectorAll(sel).forEach(el => {
    if (el.classList.contains('reveal')) return;
    const i = order.get(el.parentElement) || 0; order.set(el.parentElement, i + 1);
    el.style.setProperty('--d', Math.min(i, 6) * 70 + 'ms');
    el.classList.add('reveal');
    el.querySelectorAll('.bar > i').forEach(b => { b.dataset.w = b.style.width; b.style.width = '0'; });
    el.querySelectorAll('.ring .fg').forEach(c => { c.dataset.off = c.getAttribute('stroke-dashoffset'); c.style.strokeDashoffset = c.getAttribute('stroke-dasharray'); });
    io.observe(el);
  });
  // กันพลาด: ถ้าผ่านไป 2.5 วิ แล้วอะไรที่อยู่บนจออยู่แล้วยังไม่ขึ้น (เช่น แท็บถูกซ่อน) ให้แสดงเลย
  setTimeout(() => root.querySelectorAll('.reveal:not(.in)').forEach(el => { if (el.getBoundingClientRect().top < innerHeight) show(el); }), 2500);
};
KPC.pageIn = function (el) {
  if (!el || REDUCED()) return;
  el.classList.remove('page-in'); void el.offsetWidth; el.classList.add('page-in');
};
// แถบเมนูทึบขึ้นเล็กน้อยเมื่อเลื่อนลง
W.addEventListener('scroll', () => { const t = document.querySelector('.topbar'); if (t) t.classList.toggle('scrolled', W.scrollY > 8); }, { passive: true });

/* ===================== แปลงเนื้อหาบท =====================
   ## หัวข้อ · ### หัวข้อย่อย · - รายการ · 1. รายการ · > กล่องเน้น · **ตัวหนา** · $สมการ$ · $$สมการ$$
   [รูป: ลิงก์ | คำบรรยาย] · [คลิป: ลิงก์ YouTube/Vimeo] · [PDF: ลิงก์ Drive] · [ฝัง: ลิงก์ | ชื่อ] · [ลิงก์: ข้อความ | ลิงก์]
   บรรทัดที่มีแต่ลิงก์ YouTube/Vimeo จะกลายเป็นคลิปให้เอง */
const imgSrc = s => {
  s = String(s || '').trim();
  const d = driveId(s); if (d) return 'https://drive.google.com/thumbnail?id=' + d + '&sz=w1600';
  return safeUrl(s);
};
KPC.imgSrc = imgSrc;   // ลิงก์รูป: ลิงก์แชร์ Google Drive → ลิงก์รูปตรง
const inline = s => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/(^|[\s(])(https?:[/][/][^\s<]+)/g, (m, a, u) => `${a}<a href="${u}" target="_blank" rel="noopener">${u.length > 60 ? u.slice(0, 57) + '…' : u}</a>`);

function block(kind, arg) {
  const [a, b] = String(arg).split('|').map(x => x.trim());
  kind = kind.toLowerCase();
  if (kind === 'รูป') {
    const s = imgSrc(a); if (!s) return '';
    return `<figure><img src="${esc(s)}" alt="${esc(b || '')}" loading="lazy">${b ? `<figcaption>${esc(b)}</figcaption>` : ''}</figure>`;
  }
  if (kind === 'ลิงก์') {
    const url = safeUrl(b || a); if (!url) return '';
    return `<p><a class="lbtn" href="${esc(url)}" target="_blank" rel="noopener">${esc(b ? a : 'เปิดลิงก์')} ${ICON.out}</a></p>`;
  }
  const url = safeUrl(a); if (!url) return '';
  if (KPC.noEmbed(url)) return `<p><a class="lbtn" href="${esc(url)}" target="_blank" rel="noopener">🧪 ${esc(b || 'เปิด Virtual Lab')} ${ICON.out}</a></p>`;
  const src = embedSrc(url);
  const cls = videoSrc(url) ? 'v' : (driveId(url) || /docs\.google\.com/.test(url)) ? 'doc' : 'web';
  return `<div class="embed ${cls}"><iframe src="${esc(src)}" loading="lazy" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen title="${esc(b || kind)}"></iframe></div>`
    + (cls === 'v' ? '' : `<div class="embed-cap"><a href="${esc(url)}" target="_blank" rel="noopener">${esc(b || 'เปิดในแท็บใหม่')} ${ICON.out}</a></div>`);
}

KPC.renderBody = function (src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let html = '', para = [], list = null, math = null;
  const flushP = () => { if (para.length) { html += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
  const flushL = () => {
    if (!list) return;
    html += list.tag === 'blockquote' ? `<blockquote>${list.items.map(inline).join('<br>')}</blockquote>`
      : `<${list.tag}>${list.items.map(x => '<li>' + inline(x) + '</li>').join('')}</${list.tag}>`;
    list = null;
  };
  const flush = () => { flushP(); flushL(); };
  const into = (tag, x) => { flushP(); if (!list || list.tag !== tag) { flushL(); list = { tag, items: [] }; } list.items.push(x); };
  for (const raw of lines) {
    const line = raw.trim();
    if (math) { math.push(line); if (line.endsWith('$$')) { html += `<div class="math">${esc(math.join('\n'))}</div>`; math = null; } continue; }
    if (!line) { flush(); continue; }
    if (line.startsWith('$$')) { flush(); if (line.length > 4 && line.endsWith('$$')) html += `<div class="math">${esc(line)}</div>`; else math = [line]; continue; }
    let m;
    if ((m = /^(#{2,3})\s*(.+)$/.exec(line))) { flush(); html += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; continue; }
    if ((m = /^>\s?(.*)$/.exec(line))) { into('blockquote', m[1]); continue; }
    if ((m = /^[-•*]\s+(.+)$/.exec(line))) { into('ul', m[1]); continue; }
    if ((m = /^\d+[.)]\s+(.+)$/.exec(line))) { into('ol', m[1]); continue; }
    if ((m = /^\[\s*(รูป|คลิป|PDF|ไฟล์|ฝัง|ลิงก์)\s*:\s*(.+)\]$/i.exec(line))) { flush(); html += block(m[1], m[2]); continue; }
    if (/^https?:\S+$/.test(line) && videoSrc(line)) { flush(); html += block('คลิป', line); continue; }
    flushL(); para.push(line);
  }
  if (math) html += `<div class="math">${esc(math.join('\n'))}</div>`;
  flush();
  return html;
};

KPC.typeset = function (el) {
  if (!el) return;
  const run = () => W.renderMathInElement && W.renderMathInElement(el, {
    delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }, { left: '\\(', right: '\\)', display: false }],
    throwOnError: false
  });
  if (W.renderMathInElement) run(); else W.addEventListener('load', run, { once: true });
};

// แยกซิมูเลชัน ([ฝัง: …]) ออกจากเนื้อหาบท → ไปอยู่ในจอใหญ่/แท็บ Simulation
KPC.splitSims = function (body) {
  const sims = [], rest = [];
  String(body || '').split('\n').forEach(line => {
    const m = /^\s*\[\s*ฝัง\s*:\s*(.+)\]\s*$/.exec(line);
    if (m) { const [u, lab] = m[1].split('|').map(x => x.trim()); if (safeUrl(u)) { sims.push({ url: u, label: lab || '' }); return; } }
    rest.push(line);
  });
  return { sims, text: rest.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
};

/* ===================== บัญชี + บทบาท =====================
   role: 'admin' | 'teacher' | 'student' | 'guest'  (rules ตรวจแบบเดียวกัน) */
const col = name => db.collection(name);
const pid = (uid, cid) => uid + '_' + cid;
const lower = s => String(s || '').trim().toLowerCase();

/* ===================== สายเชื่อมต่อค้าง =====================
   สายหลุดแบบเงียบ (เครื่องตื่นจาก sleep · เปลี่ยน Wi-Fi · โปรแกรมบล็อก) SDK ไม่รู้ตัว รอไปเรื่อย ๆ แม้เน็ตกลับมาแล้ว
   จนกว่าจะรีเฟรช → รอนานเกินให้ต่อสายใหม่เอง */
const within = (p, ms) => {
  let h;
  const late = new Promise((_, no) => { h = setTimeout(() => no(Object.assign(new Error('เชื่อมต่อฐานข้อมูลไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'), { code: 'kpc/timeout' })), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(h));
};
const isStalled = e => e.code === 'kpc/timeout' || e.code === 'unavailable';
let waking = null, wokeAt = 0;
KPC.reconnect = () => {
  if (!waking && Date.now() - wokeAt < 3000) return Promise.resolve();   // เพิ่งต่อใหม่ อย่าตัดงานที่กำลังอ่านรอบใหม่
  return waking || (waking = db.disableNetwork().then(() => db.enableNetwork()).catch(() => {}).then(() => { waking = null; wokeAt = Date.now(); }));
};
// อ่าน: ระหว่างต่อสายใหม่งานอ่านเดิมจะล้มเหลว จึงต้องส่ง fn ให้อ่านรอบใหม่ได้
KPC.read = async fn => {
  try { return await within(fn(), 5000); } catch (e) { if (!isStalled(e)) throw e; }
  await KPC.reconnect();
  return within(fn(), 12000);
};
// เขียน: งานยังอยู่ในคิวของ SDK และส่งต่อเองเมื่อต่อสายได้ จึงไม่ส่งซ้ำ แค่รอ
KPC.write = async p => {
  try { return await within(p, 5000); } catch (e) { if (!isStalled(e)) throw e; }
  await KPC.reconnect();
  return within(p, 15000);
};
if (db) {
  // กลับมาใช้งานหลังเงียบไปนาน → ลองอ่านสั้น ๆ ถ้าไม่ตอบให้ต่อสายใหม่ก่อน งานที่ผู้ใช้เพิ่งกดจะไม่ค้าง
  let activeAt = Date.now();
  const back = () => {
    const idle = Date.now() - activeAt > 30000; activeAt = Date.now();
    if (idle && !document.hidden) within(col('courses').where('published', '==', true).limit(1).get({ source: 'server' }), 4000).catch(e => { if (isStalled(e)) KPC.reconnect(); });
  };
  addEventListener('pointerdown', back, true);
  addEventListener('keydown', back, true);
  document.addEventListener('visibilitychange', back);
  addEventListener('online', () => KPC.reconnect());
}

KPC.me = null;         // students/{uid} ของคนที่ล็อกอิน
KPC.staff = null;      // staff/{email} ถ้าเป็นครู
KPC.enrollDocs = [];   // เอกสารสิทธิ์ของตัวเอง (ใช้ในกล่องข้อความนักเรียน)
KPC.enrolled = [];     // รหัสคอร์สที่มีสิทธิ์เรียน (enrollments + ระบบเดิม students.courses)
KPC.role = 'guest';
KPC.user = () => (auth && auth.currentUser) || null;
KPC.uid = () => (KPC.user() || {}).uid || '';
KPC.email = () => lower((KPC.user() || {}).email);
KPC.ROLE = {
  admin:   { label: 'แอดมิน', icon: '👑' },
  teacher: { label: 'ครู', icon: '🧑‍🏫' },
  student: { label: 'นักเรียน', icon: '🎓' },
  guest:   { label: 'ผู้เยี่ยมชม', icon: '👀' },
};
// แอดมิน = อีเมลเจ้าของ + ยืนยันอีเมลแล้ว (ล็อกอินด้วย Google)
KPC.isAdmin = () => { const u = KPC.user(); return !!(u && u.emailVerified && lower(u.email) === KPC.ADMIN_EMAIL); };
KPC.isTeacher = () => KPC.role === 'teacher';
KPC.isStaff = () => KPC.role === 'admin' || KPC.role === 'teacher';
// เวลาที่ครูเปิดดูรายชื่อนักเรียนล่าสุด (จำแยกเครื่อง) — ใช้นับ “นักเรียนใหม่” · ยังไม่เคยดู = นับย้อน 7 วัน
KPC.seenStudentsAt = cid => { try { const v = Number(localStorage.getItem('kpc-seen:' + cid)); if (v) return v; } catch (e) { /* ข้าม */ } return Date.now() / 1000 - 7 * 86400; };
KPC.markStudentsSeen = cid => { try { localStorage.setItem('kpc-seen:' + cid, String(Date.now() / 1000)); } catch (e) { /* ข้าม */ } };
// จัดการคอร์สนี้ได้ไหม (แอดมิน หรือครูเจ้าของ) — c = เอกสารคอร์ส
KPC.ownsCourse = c => KPC.role === 'admin' || (KPC.role === 'teacher' && !!c && c.owner === KPC.email());
KPC.canCourse = (cid, c) => KPC.ownsCourse(c) || KPC.enrolled.includes(cid) || KPC.enrolled.includes('*');
KPC.displayName = () => { const u = KPC.user(); return u ? ((KPC.staff && KPC.staff.name) || (KPC.me && KPC.me.name) || u.displayName || (u.email || '').split('@')[0]) : ''; };

// สร้าง students/{uid} ให้ครั้งแรกที่ล็อกอิน (courses ว่าง — ครูเป็นคนให้สิทธิ์)
async function ensureStudent(u) {
  const ref = col('students').doc(u.uid);
  try {
    const s = await KPC.read(() => ref.get());
    if (s.exists) return s.data();
    const data = { email: u.email || '', name: u.displayName || '', courses: [], createdAt: FS().serverTimestamp() };
    await ref.set(data);
    return data;
  } catch (e) { console.warn('ensureStudent', e); return null; }
}
async function loadStaff(u) {
  if (!u.emailVerified || !u.email) return null;
  try { const s = await KPC.read(() => col('staff').doc(lower(u.email)).get()); return s.exists && s.data().active ? s.data() : null; }
  catch (e) { return null; }
}
async function loadEnrolled(u) {
  try {
    const s = await KPC.read(() => col('enrollments').where('uid', '==', u.uid).get({ source: 'server' }));
    KPC.enrollDocs = s.docs.map(d => d.data());
    return KPC.enrollDocs.map(d => d.courseId);
  } catch (e) { console.warn('enrollments', e); KPC.enrollDocs = []; return []; }
}
async function loadUser(u) {
  if (!u) { KPC.me = KPC.staff = null; KPC.enrolled = []; KPC.enrollDocs = []; KPC.role = 'guest'; return; }
  const [me, staff, en] = await Promise.all([ensureStudent(u), loadStaff(u), loadEnrolled(u)]);
  KPC.me = me; KPC.staff = staff;
  KPC.enrolled = Array.from(new Set(en.concat((me && me.courses) || [])));
  KPC.role = KPC.isAdmin() ? 'admin' : staff ? 'teacher' : 'student';
}

// เรียก cb(user) ทุกครั้งที่สถานะล็อกอินเปลี่ยน — หลังโหลดบทบาท + สิทธิ์แล้ว
KPC.onUser = function (cb) {
  if (!auth) { cb(null); return; }
  auth.onAuthStateChanged(async u => { await loadUser(u); cb(u || null); });
};
KPC.refreshMe = async () => { await loadUser(KPC.user()); return KPC.me; };

KPC.loginGoogle = () => auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
KPC.loginEmail = (email, pass) => auth.signInWithEmailAndPassword(String(email).trim(), pass);
KPC.register = async (email, pass, name) => {
  const cred = await auth.createUserWithEmailAndPassword(String(email).trim(), pass);
  if (name) { try { await cred.user.updateProfile({ displayName: name }); } catch (e) { /* ข้าม */ } }
  return cred;
};
KPC.resetPassword = email => auth.sendPasswordResetEmail(String(email).trim());
KPC.logout = () => auth.signOut();
KPC.authError = function (code) {
  const map = {
    'auth/user-not-found': 'ไม่พบบัญชีนี้ในระบบ',
    'auth/wrong-password': 'รหัสผ่านไม่ถูกต้อง',
    'auth/invalid-credential': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    'auth/invalid-login-credentials': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    'auth/email-already-in-use': 'อีเมลนี้มีบัญชีอยู่แล้ว — เข้าสู่ระบบแทน',
    'auth/invalid-email': 'รูปแบบอีเมลไม่ถูกต้อง',
    'auth/weak-password': 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร',
    'auth/too-many-requests': 'ลองใหม่ภายหลัง (เข้าสู่ระบบผิดหลายครั้ง)',
    'auth/network-request-failed': 'ไม่มีการเชื่อมต่ออินเทอร์เน็ต',
    'auth/popup-blocked': 'เบราว์เซอร์บล็อกหน้าต่างล็อกอิน — อนุญาต popup แล้วลองใหม่',
    'auth/unauthorized-domain': 'โดเมนนี้ยังไม่ได้เพิ่มใน Firebase (Authentication → Settings → Authorized domains)',
    'auth/operation-not-allowed': 'ยังไม่ได้เปิดวิธีล็อกอินนี้ใน Firebase (Authentication → Sign-in method)',
  };
  return map[code] || 'เกิดข้อผิดพลาด: ' + code;
};

/* ===================== ข้อมูลคอร์ส ===================== */
const byOrder = (a, b) => (a.order || 0) - (b.order || 0) || String(a.title).localeCompare(String(b.title), 'th');
const docs = snap => snap.docs.map(d => Object.assign({ id: d.id }, d.data()));

// รายการคอร์ส — นักเรียน/ผู้เยี่ยมชม: ที่เผยแพร่ · ครู: ที่เผยแพร่ + ร่างของตัวเอง · แอดมิน: ทั้งหมด
KPC.listCourses = async function () {
  // ต้องอ่านจากเซิร์ฟเวอร์: get() ปกติเมื่อเชื่อมต่อไม่ได้จะคืนรายการว่างจากแคช ไม่ error → ดูเหมือนไม่มีคอร์ส
  const SERVER = { source: 'server' };
  if (KPC.role === 'admin') return docs(await col('courses').get(SERVER)).sort(byOrder);
  const qs = [col('courses').where('published', '==', true).get(SERVER)];
  if (KPC.role === 'teacher') qs.push(col('courses').where('owner', '==', KPC.email()).get(SERVER));
  const map = {};
  (await Promise.all(qs)).forEach(s => docs(s).forEach(c => { map[c.id] = c; }));
  return Object.values(map).sort(byOrder);
};

KPC.getCourse = async function (cid) {
  const s = await KPC.read(() => col('courses').doc(cid).get());
  return s.exists ? Object.assign({ id: s.id }, s.data()) : null;
};

// เนื้อหาบทเดียว (null ถ้าไม่มีสิทธิ์ / ไม่พบ)
KPC.getLesson = async function (cid, lid) {
  try {
    const s = await KPC.read(() => col('courses').doc(cid).collection('lessons').doc(lid).get());
    return s.exists ? Object.assign({ id: s.id }, s.data()) : null;
  } catch (e) {
    if (e.code === 'permission-denied') return null;
    throw e;
  }
};

KPC.listLessons = async function (cid) {
  // ต้องอ่านจากเซิร์ฟเวอร์: get() ปกติเมื่อเชื่อมต่อไม่ได้คืนรายการว่างจากแคช ไม่ error
  const snap = await KPC.read(() => col('courses').doc(cid).collection('lessons').get({ source: 'server' }));
  return docs(snap).sort((a, b) => (a.order || 0) - (b.order || 0));
};

/* ---------- ใบงาน (ขายเอกสาร) ----------
   ใบงาน = courses/{sid} ที่ kind 'sheet' (ใช้ราคา/คำขอ/สลิป/โค้ดเชิญ/enrollments ชุดเดียวกับคอร์ส)
   courses.files = [{ id, name, type: 'pdf'|'link', size, parts }] รายชื่อไฟล์ (ทุกคนเห็น ไม่มีลิงก์)
   courses/{sid}/files/{fid} = ของลับ: { type, name, url } หรือ { type:'pdf', name, size, parts } + /parts/{n} { data: base64 }
   courses.sheets = รหัสใบงานที่แถมกับคอร์ส (คอร์สมีราคา + เจ้าของเดียวกัน) · courses.sheetLinks = ใบงานที่ขายแยกในคอร์ส (แสดงอย่างเดียว ไม่ให้สิทธิ์) */
KPC.isSheet = c => !!c && c.kind === 'sheet';
// คอร์สเตรียมสอบ: ครูติ๊กในฟอร์มคอร์ส (courses.exam) · คอร์สที่ยังไม่เคยบันทึกค่านี้ดูจากชื่อ
KPC.isExam = c => !!c && !KPC.isSheet(c) && (typeof c.exam === 'boolean' ? c.exam : /IJSO|สอวน|โอลิมปิก|ก่อนสอบ|เตรียมสอบ|สอบเข้า|ข้อสอบ|A-?Level|TCAS|TGAT|TPAT/i.test(c.title || ''));
KPC.PDF_MAX = 8 * 1024 * 1024;   // ไฟล์ละไม่เกิน 8 MB (เก็บใน Firestore เพราะแผนฟรีไม่มี Storage)
KPC.PART = 750000;               // ตัวอักษร base64 ต่อชิ้น (rules รับ ≤ 800,000 · เอกสารละไม่เกิน 1 MiB)
KPC.fmtSize = b => !b ? '' : b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1) + ' MB';
// อ่านไฟล์ของใบงาน: ลิงก์ → { type:'link', url, name } · PDF → { type:'pdf', name, blob } · ไม่มีสิทธิ์ = null
KPC.sheetFile = async function (sid, fid, onProgress) {
  const ref = col('courses').doc(sid).collection('files').doc(fid);
  let f;
  try { f = await KPC.read(() => ref.get({ source: 'server' })); }
  catch (e) { if (e.code === 'permission-denied') return null; throw e; }
  if (!f.exists) return null;
  const d = f.data();
  if (d.type !== 'pdf') return { type: 'link', url: d.url || '', name: d.name || '' };
  const n = Number(d.parts) || 0, chunks = [];
  for (let k = 0; k < n; k++) {
    const p = await KPC.read(() => ref.collection('parts').doc(String(k)).get({ source: 'server' }));
    if (!p.exists) throw new Error('ไฟล์ไม่ครบ (ชิ้นที่ ' + (k + 1) + ') — ให้ครูอัปโหลดใหม่');
    chunks.push(p.data().data);
    if (onProgress) onProgress((k + 1) / n);
  }
  const bin = atob(chunks.join('')), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { type: 'pdf', name: d.name || 'worksheet.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) };
};
// มีสิทธิ์โหลดใบงานไหม (ฝั่งหน้าเว็บ · rules ตรวจซ้ำตอนอ่านไฟล์)
// ได้พร้อมคอร์ส (by 'bundle') ใช้ได้ตราบที่ยังมีสิทธิ์ในคอร์ส via
KPC.canSheet = s => {
  if (!s || !KPC.user()) return false;
  if (KPC.ownsCourse(s) || KPC.enrolled.includes('*')) return true;
  const e = KPC.enrollDocs.find(d => d.courseId === s.id);
  if (!e) return KPC.enrolled.includes(s.id);   // ระบบเดิม students.courses
  return e.by !== 'bundle' || KPC.enrollDocs.some(d => d.courseId === e.via && d.by !== 'bundle');
};
// รับใบงานที่ได้พร้อมคอร์ส: คอร์สมีราคาที่ตัวเองมีสิทธิ์ (enrollment จริง) + ใบงานเจ้าของเดียวกัน
// ลองครั้งเดียวต่อบัญชีต่อใบงานต่อการเปิดหน้า · rules ปฏิเสธ (เช่น เคยถูกถอนสิทธิ์ใบงาน) = เงียบ
const claimTried = new Set();
KPC.claimBundles = async function (courses, sheets) {
  const u = KPC.user(), got = []; if (!u) return got;
  // รายการ bundle ที่คอร์ส via ถูกถอนแล้ว = ใช้ไม่ได้ → ลบทิ้ง (rules ให้ลบของตัวเองได้)
  // ไม่ลบไว้จะขวางการซื้อ/โค้ดเชิญ/ครูให้สิทธิ์ใบงานนี้ภายหลัง (เขียนทับเอกสารเดิม = update ซึ่ง rules ไม่ให้)
  for (const d of KPC.enrollDocs.filter(d => d.by === 'bundle' && !KPC.enrollDocs.some(x => x.courseId === d.via && x.by !== 'bundle'))) {
    try {
      await KPC.write(col('enrollments').doc(pid(u.uid, d.courseId)).delete());
      KPC.enrollDocs = KPC.enrollDocs.filter(x => x !== d);
      KPC.enrolled = KPC.enrolled.filter(x => x !== d.courseId);
    } catch (e) { console.warn('bundle cleanup', e.code || e); }
  }
  for (const c of courses || []) {
    if (!(c.price > 0) || !KPC.enrollDocs.some(d => d.courseId === c.id && d.by !== 'bundle')) continue;
    for (const sid of c.sheets || []) {
      const s = (sheets || []).find(x => x.id === sid), key = u.uid + '_' + sid;
      if (!s || s.owner !== c.owner || claimTried.has(key)) continue;
      if (KPC.enrollDocs.some(d => d.courseId === sid)) continue;   // มีสิทธิ์อยู่แล้ว
      claimTried.add(key);
      try {
        await KPC.write(col('enrollments').doc(pid(u.uid, sid)).set({ uid: u.uid, email: u.email || '', name: KPC.displayName(), courseId: sid, owner: s.owner, by: 'bundle', via: c.id, createdAt: FS().serverTimestamp() }));
        KPC.enrolled = Array.from(new Set(KPC.enrolled.concat(sid)));
        KPC.enrollDocs = KPC.enrollDocs.concat({ courseId: sid, by: 'bundle', via: c.id, createdAt: { seconds: Date.now() / 1000 } });
        got.push(s);
      } catch (e) { console.warn('bundle', sid, e.code || e); }
    }
  }
  return got;
};
// ประทับ “อีเมลผู้ซื้อ · วันที่” ที่ขอบล่างทุกหน้า (pdf-lib จาก cdnjs โหลดเมื่อใช้ครั้งแรก)
// ฟอนต์มาตรฐานของ PDF ไม่มีอักษรไทย จึงใช้อีเมล (ตัวอักษรอังกฤษ) ไม่ใช้ชื่อ
let pdfLibP = null;
const loadPdfLib = () => pdfLibP = pdfLibP || new Promise((ok, no) => {
  if (W.PDFLib) return ok(W.PDFLib);
  const sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
  sc.integrity = 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI';
  sc.crossOrigin = 'anonymous';
  sc.onload = () => ok(W.PDFLib);
  sc.onerror = () => { pdfLibP = null; no(new Error('โหลดตัวประทับชื่อไม่สำเร็จ')); };
  document.head.appendChild(sc);
});
KPC.stampText = () => {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  return ('Licensed to ' + ((KPC.user() || {}).email || '') + ' | ' + d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' | KP Science - do not share').replace(/[^\x20-\x7e]/g, '');
};
KPC.stampPdf = async function (blob, text) {
  const P = await loadPdfLib();
  const pdf = await P.PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
  const font = await pdf.embedFont(P.StandardFonts.Helvetica), size = 7, w = font.widthOfTextAtSize(text, size);
  pdf.getPages().forEach(pg => {
    const b = pg.getCropBox ? pg.getCropBox() : Object.assign({ x: 0, y: 0 }, pg.getSize());
    pg.drawText(text, { x: b.x + Math.max(6, (b.width - w) / 2), y: b.y + 8, size, font, color: P.rgb(0.45, 0.45, 0.45), opacity: 0.85 });
  });
  pdf.setSubject(text);
  return new Blob([await pdf.save()], { type: 'application/pdf' });
};
// ไฟล์พร้อมส่งให้ผู้ใช้: ลิงก์ = { type:'link', url } · PDF = { type:'pdf', blob (ประทับชื่อแล้ว), name }
// ประทับไม่สำเร็จ (PDF แปลก/โหลดไลบรารีไม่ได้) → ส่งไฟล์เดิม ไม่ให้นักเรียนที่จ่ายแล้วโหลดไม่ได้
KPC.downloadSheetFile = async function (s, f, onProgress) {
  const r = await KPC.sheetFile(s.id, f.id, onProgress);
  if (!r) return null;
  if (r.type === 'link') return r;
  let blob = r.blob, stamped = false;
  if (!KPC.ownsCourse(s)) { try { blob = await KPC.stampPdf(blob, KPC.stampText()); stamped = true; } catch (e) { console.warn('stamp', e); } }
  return { type: 'pdf', blob, stamped, name: String(f.name || r.name || 'worksheet').replace(/[\\/:*?"<>|]+/g, ' ').trim().replace(/\.pdf$/i, '') + '.pdf' };
};
// ลิงก์ Google Drive แบบ /file/d/<id>/view → ใช้ได้ตามเดิม · ต้องเป็น https
KPC.linkOk = u => /^https:\/\/[^\s]+$/.test(String(u || '').trim());

/* ---------- ความคืบหน้า ---------- */
// null = ยังไม่เคยเรียน · undefined = อ่านไม่สำเร็จ (ห้ามถือว่าว่าง ไม่งั้นบันทึกทับรายการที่เรียนแล้ว)
KPC.getProgress = async function (cid) {
  const uid = KPC.uid(); if (!uid) return null;
  try {
    const s = await KPC.read(() => col('course_progress').doc(pid(uid, cid)).get());
    return s.exists ? s.data() : null;
  } catch (e) { return e.code === 'permission-denied' ? null : undefined; }
};

// c = เอกสารคอร์ส (ต้องมี owner — rules ตรวจว่าตรงกับคอร์ส)
KPC.saveProgress = function (c, patch) {
  const u = KPC.user(); if (!u) return Promise.resolve();
  const data = Object.assign({ uid: u.uid, email: u.email || '', courseId: c.id, owner: c.owner || '', updatedAt: FS().serverTimestamp() }, patch);
  return col('course_progress').doc(pid(u.uid, c.id)).set(data, { merge: true });
};

/* ---------- เกมในบทเรียน ----------
   ตัวเกมอยู่ใน game/<ชื่อเกม>/ (repo สาธารณะ จึงไม่มีคำถาม) · คำถาม/ข้อมูลของเกมอยู่ใน courses/{cid}/games/{lid}
   คะแนนอยู่ใน game_scores/{uid}_{cid}_{lid} — มาจากเครื่องนักเรียน ใช้ติดตามการฝึก ไม่ใช่คะแนนสอบ */
KPC.GAMES = { 'motion-lab': 'Motion Lab — การเคลื่อนที่และแรง' };
// เกมย่อยของแต่ละเกม (หน้าคะแนนในห้องครูใช้): [รหัส, ชื่อ, จำนวนด่าน] · null = ด่านละหัวข้อ (TOPICS ในข้อมูลเกม)
KPC.GAME_PARTS = { 'motion-lab': [['shoot', 'ยิงให้ถึงเป้า', 6], ['force', 'แล็บแรง', 6], ['orbit', 'ปล่อยเชือก', 6], ['graph', 'สร้างกราฟ v–t', 7], ['spot', 'จับผิดคำ', null], ['cards', 'จับคู่การ์ด', null], ['domino', 'โดมิโนคำถาม', null]] };
KPC.gameUrl = (engine, cid, lid) => 'game/' + encodeURIComponent(engine) + '/index.html?c=' + encodeURIComponent(cid) + '&l=' + encodeURIComponent(lid);
KPC.gamePack = async function (cid, lid) {
  const s = await KPC.read(() => col('courses').doc(cid).collection('games').doc(lid).get());
  return s.exists ? s.data() : null;
};
// null = ยังไม่เคยเล่น · undefined = อ่านไม่สำเร็จ (ห้ามบันทึกทับ)
KPC.getGameScore = async function (cid, lid) {
  const uid = KPC.uid(); if (!uid) return null;
  try {
    const s = await KPC.read(() => col('game_scores').doc(pid(uid, cid) + '_' + lid).get());
    return s.exists ? s.data() : null;
  } catch (e) { return e.code === 'permission-denied' ? null : undefined; }
};
// c = เอกสารคอร์ส (ต้องมี owner) · score = { engine, stars, tries, xp, topics }
KPC.saveGameScore = function (c, lid, score) {
  const u = KPC.user(); if (!u) return Promise.resolve();
  const data = Object.assign({ uid: u.uid, email: u.email || '', name: KPC.displayName(), courseId: c.id, lessonId: lid, owner: c.owner || '', updatedAt: FS().serverTimestamp() }, score);
  return KPC.write(col('game_scores').doc(pid(u.uid, c.id) + '_' + lid).set(data));
};

/* ---------- คำขอสิทธิ์ ---------- */
// เหตุผลล่าสุดที่ครูไม่อนุมัติคำขอ หรือถอนสิทธิ์ (kind: 'revoke') · ไม่มี = null
KPC.getMyRejection = async function (cid) {
  const read = async (name, extra) => { try { const s = await col(name).doc(pid(KPC.uid(), cid)).get(); return s.exists ? Object.assign(s.data(), extra) : null; } catch (e) { return null; } };
  const [rj, rv] = await Promise.all([read('course_rejections', {}), read('course_revoked', { kind: 'revoke' })]);
  const at = d => (d && d.createdAt && d.createdAt.seconds) || 0;
  return at(rv) >= at(rj) ? (rv || rj) : rj;
};
/* ---------- ข้อความนักเรียน ↔ ครู: ห้องละหนึ่งนักเรียนต่อหนึ่งคอร์ส ---------- */
KPC.threadId = cid => pid(KPC.uid(), cid);
KPC.myThreads = async () => docs(await col('course_threads').where('uid', '==', KPC.uid()).get());
// ไม่เคยคุย = ไม่มีเอกสาร (rules ตอบ permission-denied) → ถือเป็นว่าง
KPC.threadMessages = async tid => {
  try { return docs(await col('course_threads').doc(tid).collection('messages').orderBy('createdAt').get()); }
  catch (e) { if (e.code === 'permission-denied') return []; throw e; }
};
KPC.askTeacher = function (c, text, lessonTitle) {
  const u = KPC.user(), tid = pid(u.uid, c.id), t = String(text).trim().slice(0, 1000), b = db.batch();
  b.set(col('course_threads').doc(tid), { uid: u.uid, email: u.email || '', name: KPC.displayName(), courseId: c.id, owner: c.owner || '', lastAt: FS().serverTimestamp(), lastBy: 'student', lastText: t.slice(0, 120), unreadTeacher: true, unreadStudent: false }, { merge: true });
  b.set(col('course_threads').doc(tid).collection('messages').doc(), Object.assign({ from: 'student', by: u.uid, text: t, createdAt: FS().serverTimestamp() }, lessonTitle ? { lessonTitle: String(lessonTitle).slice(0, 200) } : {}));
  return b.commit();
};
// แจ้งเตือนทางเมลผ่าน Google Apps Script (mail-script/Code.gs): ส่งแค่ประเภท + รหัสเอกสาร ผู้รับและเนื้อหาสคริปต์กำหนดเอง
// ส่งไม่สำเร็จไม่กระทบงานหลัก · emulator ไม่ส่ง (ทดสอบโดยตั้ง KPC.MAIL_URL เอง)
KPC.MAIL_URL = EMU ? '' : (W.KPC_MAIL_URL || '');
KPC.notify = async function (type, id) {
  if (!KPC.MAIL_URL || !auth.currentUser) return { skipped: true };
  try {
    const idToken = await auth.currentUser.getIdToken();
    const r = await fetch(KPC.MAIL_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ idToken, type, id }) });
    return await r.json();
  } catch (e) { console.warn('notify', e); return { ok: false }; }
};
/* ---------- ข้อความนักเรียน ↔ แอดมิน: ห้องละหนึ่งคน ไม่ผูกกับคอร์ส ---------- */
KPC.mySupport = async () => { try { const s = await col('support_threads').doc(KPC.uid()).get(); return s.exists ? s.data() : null; } catch (e) { return null; } };
KPC.supportMessages = async uid => {
  try { return docs(await col('support_threads').doc(uid).collection('messages').orderBy('createdAt').get()); }
  catch (e) { if (e.code === 'permission-denied') return []; throw e; }
};
KPC.askAdmin = function (text) {
  const u = KPC.user(), t = String(text).trim().slice(0, 1000), b = db.batch(), ref = col('support_threads').doc(u.uid);
  b.set(ref, { uid: u.uid, email: u.email || '', name: KPC.displayName(), lastAt: FS().serverTimestamp(), lastBy: 'student', lastText: t.slice(0, 120), unreadAdmin: true, unreadStudent: false }, { merge: true });
  b.set(ref.collection('messages').doc(), { from: 'student', by: u.uid, text: t, createdAt: FS().serverTimestamp() });
  return b.commit();
};
KPC.markSupportRead = (uid, flag) => col('support_threads').doc(uid).update({ [flag]: false }).catch(() => {});
KPC.courseNews = async (cid, n) => docs(await col('courses').doc(cid).collection('announcements').orderBy('createdAt', 'desc').limit(n || 5).get());
KPC.markThreadRead = (tid, flag) => col('course_threads').doc(tid).update({ [flag]: false }).catch(() => {});

// ใช้โค้ดเชิญ: ผูกโค้ดกับบัญชีนี้และสร้างสิทธิ์ในชุดคำสั่งเดียว แล้วล้างคำขอ/เหตุผลเดิมของคอร์สนี้
KPC.normalizeInvite = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
KPC.redeemInvite = async function (c, input) {
  const u = KPC.user(), code = KPC.normalizeInvite(input);
  if (code.length < 10) throw new Error('โค้ดไม่ถูกต้อง');
  const ref = col('course_invites').doc(code), snap = await ref.get({ source: 'server' });
  const inv = snap.exists ? snap.data() : null;
  if (!inv) throw new Error('โค้ดไม่ถูกต้อง');
  if (inv.courseId !== c.id) {
    const other = await KPC.getCourse(inv.courseId).catch(() => null);   // ร่างอ่านไม่ได้ → ไม่บอกชื่อ
    throw new Error(other ? 'โค้ดนี้สำหรับคอร์ส ' + other.title : 'โค้ดนี้สำหรับคอร์สอื่น');
  }
  if (inv.usedBy) throw new Error('โค้ดนี้ถูกใช้แล้ว');
  if (inv.email && inv.email !== lower(u.email || '')) throw new Error('โค้ดนี้สำหรับอีเมลอื่น');
  const b = db.batch();
  b.set(col('enrollments').doc(pid(u.uid, c.id)), { uid: u.uid, email: u.email || '', name: KPC.displayName(), courseId: c.id, owner: inv.owner, by: 'invite', code, createdAt: FS().serverTimestamp() });
  b.update(ref, { usedBy: u.uid, usedEmail: u.email || '', usedAt: FS().serverTimestamp() });
  await b.commit();
  KPC.enrolled = Array.from(new Set(KPC.enrolled.concat(c.id)));
  KPC.enrollDocs = KPC.enrollDocs.concat({ courseId: c.id, by: 'invite', createdAt: { seconds: Date.now() / 1000 } });
  // ล้างของเดิม: อ่านก่อนลบ ไม่ส่งคำสั่งเขียนที่ rules จะปฏิเสธเพราะไม่มีเอกสาร
  if (await KPC.getMyRequest(c.id)) await KPC.cancelRequest(c.id).catch(() => {});
  for (const name of ['course_rejections', 'course_revoked']) {
    try { const s = await col(name).doc(pid(u.uid, c.id)).get(); if (s.exists) await s.ref.delete(); } catch (e) { /* ไม่มี = จบ */ }
  }
};
// คอร์สที่ครูเปิด “สมัครแล้วเรียนได้ทันที” · rules ตรวจว่าฟรี เผยแพร่แล้ว และไม่เคยถูกถอนสิทธิ์
KPC.joinOpenCourse = async function (c) {
  const u = KPC.user(); if (!u) throw new Error('ยังไม่ได้เข้าสู่ระบบ');
  await col('enrollments').doc(pid(u.uid, c.id)).set({ uid: u.uid, email: u.email || '', name: KPC.displayName(), courseId: c.id, owner: c.owner || '', by: 'open', createdAt: FS().serverTimestamp() });
  KPC.enrolled = Array.from(new Set(KPC.enrolled.concat(c.id)));
  KPC.enrollDocs = KPC.enrollDocs.concat({ courseId: c.id, by: 'open', createdAt: { seconds: Date.now() / 1000 } });
  // คำขอหรือเหตุผลเก่าจากตอนยังต้องอนุมัติ ไม่ใช้แล้ว
  if (await KPC.getMyRequest(c.id)) await KPC.cancelRequest(c.id).catch(() => {});
  await KPC.clearRejection(c.id);
};
KPC.clearRejection = cid => col('course_rejections').doc(pid(KPC.uid(), cid)).delete().catch(() => {});
KPC.getMyRequest = async function (cid) {
  const uid = KPC.uid(); if (!uid) return null;
  try {
    const s = await KPC.read(() => col('course_requests').doc(pid(uid, cid)).get());
    return s.exists ? s.data() : null;
  } catch (e) { return null; }
};

// ย่อรูปสลิปในเครื่องให้เก็บใน Firestore ได้ (แผนฟรีไม่มี Cloud Storage) → data URL JPEG ไม่เกิน ~400 KB
KPC.slipImage = async function (file) {
  if (!file || !/^image[/]/.test(file.type)) throw new Error('กรุณาเลือกไฟล์รูปภาพ');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('เปิดรูปนี้ไม่ได้ ลองใช้ไฟล์ JPG หรือ PNG')); i.src = url; });
    for (const [side, q] of [[1400, .75], [1100, .7], [900, .6], [700, .5]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/jpeg', q);
      if (out.length <= 400000) return out;
    }
    throw new Error('รูปใหญ่เกินไป ลองครอปเฉพาะสลิป');
  } finally { URL.revokeObjectURL(url); }
};

// pay = { ref, image } เมื่อเป็นคอร์สมีราคา (แจ้งชำระเงิน + สลิป) — ครูตรวจยอดในบัญชีแล้วอนุมัติเอง
KPC.requestAccess = function (c, note, pay, contact) {
  const u = KPC.user(); if (!u) return Promise.reject(new Error('ยังไม่ได้เข้าสู่ระบบ'));
  const data = { uid: u.uid, email: u.email || '', name: KPC.displayName(), courseId: c.id, owner: c.owner || '',
    note: String(note || '').slice(0, 300), createdAt: FS().serverTimestamp() };
  if (contact) data.contact = String(contact).slice(0, 100);
  if (pay) { data.amount = Number(c.price) || 0; data.payRef = String(pay.ref || '').slice(0, 100); }
  if (!pay) return col('course_requests').doc(pid(u.uid, c.id)).set(data);
  const b = db.batch();   // สลิปกับคำขอเข้าพร้อมกัน ครูจะไม่เห็นคำขอที่สลิปหาย
  b.set(col('course_slips').doc(pid(u.uid, c.id)), { uid: u.uid, courseId: c.id, owner: c.owner || '', image: pay.image, createdAt: FS().serverTimestamp() });
  b.set(col('course_requests').doc(pid(u.uid, c.id)), data);
  return b.commit();
};

/* ---------- ข้อมูลรับเงิน: courses/{cid}/meta/pay (อ่านได้เฉพาะคนที่ล็อกอิน) ---------- */
KPC.getPayInfo = async function (cid) {
  try { const s = await col('courses').doc(cid).collection('meta').doc('pay').get(); return s.exists ? s.data() : null; }
  catch (e) { return null; }
};
// ลบสลิปก่อนคำขอ (rules ให้นักเรียนลบสลิปได้เมื่อคำขอยังอยู่) · คำขอคอร์สฟรีไม่มีสลิป จึงไม่สนใจ error
KPC.cancelRequest = async cid => {
  await col('course_slips').doc(pid(KPC.uid(), cid)).delete().catch(() => {});
  return col('course_requests').doc(pid(KPC.uid(), cid)).delete();
};

/* ===================== ฝั่งครู / แอดมิน =====================
   ครู: ทุกคำค้นใส่ where('owner','==',อีเมลตัวเอง) — rules อนุญาตเฉพาะแบบนี้
   แอดมิน: ค้นได้ทั้งหมด */
const mine = q => KPC.role === 'admin' ? q : q.where('owner', '==', KPC.email());

KPC.admin = {
  saveCourse: (cid, data) => col('courses').doc(cid).set(Object.assign({}, data, { updatedAt: FS().serverTimestamp() }), { merge: true }),
  deleteCourse: async cid => {
    const ls = await col('courses').doc(cid).collection('lessons').get();
    const batch = db.batch();
    ls.docs.forEach(d => batch.delete(d.ref));
    (await col('courses').doc(cid).collection('announcements').get()).docs.forEach(d => batch.delete(d.ref));
    (await col('courses').doc(cid).collection('games').get()).docs.forEach(d => batch.delete(d.ref));
    for (const f of (await col('courses').doc(cid).collection('files').get()).docs) await KPC.admin.dropFileParts(f.ref);
    (await col('courses').doc(cid).collection('files').get()).docs.forEach(d => batch.delete(d.ref));
    batch.delete(col('courses').doc(cid).collection('meta').doc('pay'));
    batch.delete(col('courses').doc(cid));
    return batch.commit();
  },
  // ---- ไฟล์ใบงาน ----
  // ลบชิ้นของ PDF ทีละ 400 (ไม่ลบเอกสารไฟล์)
  dropFileParts: async fref => {
    const ps = (await fref.collection('parts').get()).docs;
    for (let i = 0; i < ps.length; i += 400) { const b = db.batch(); ps.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
  },
  // อัปโหลด PDF: แบ่ง base64 เป็นชิ้น เขียนทีละชิ้น (ไม่ผ่าน KPC.write เพราะชิ้นใหญ่ใช้เวลาเกิน 5 วินาทีได้บนเน็ตช้า)
  // เขียนเอกสารไฟล์ + รายชื่อไฟล์ในใบงานเป็นขั้นสุดท้าย → อัปโหลดค้างกลางทางจะไม่มีไฟล์ครึ่งเดียวโผล่ให้นักเรียน
  uploadPdf: async (c, file, name, onProgress) => {
    if (!file || file.size > KPC.PDF_MAX) throw new Error('ไฟล์ใหญ่เกิน ' + KPC.fmtSize(KPC.PDF_MAX) + ' — ลดขนาด PDF ก่อน หรือใช้ลิงก์ Google Drive แทน');
    const buf = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...buf.slice(0, 5)) !== '%PDF-') throw new Error('ไฟล์นี้ไม่ใช่ PDF');
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    const b64 = btoa(bin), n = Math.ceil(b64.length / KPC.PART);
    const fref = col('courses').doc(c.id).collection('files').doc();
    for (let k = 0; k < n; k++) {
      await fref.collection('parts').doc(String(k)).set({ data: b64.slice(k * KPC.PART, (k + 1) * KPC.PART) });
      if (onProgress) onProgress((k + 1) / n);
    }
    const meta = { id: fref.id, name: String(name || file.name).slice(0, 120), type: 'pdf', size: file.size, parts: n };
    await fref.set({ type: 'pdf', name: meta.name, size: file.size, parts: n, by: KPC.email(), createdAt: FS().serverTimestamp() });
    await KPC.write(col('courses').doc(c.id).set({ files: (c.files || []).concat([meta]), updatedAt: FS().serverTimestamp() }, { merge: true }));
    return meta;
  },
  addLink: async (c, name, url) => {
    url = String(url || '').trim();
    if (!KPC.linkOk(url)) throw new Error('ลิงก์ต้องขึ้นต้นด้วย https://');
    const fref = col('courses').doc(c.id).collection('files').doc();
    const meta = { id: fref.id, name: String(name || 'ลิงก์เอกสาร').slice(0, 120), type: 'link' };
    const b = db.batch();
    b.set(fref, { type: 'link', name: meta.name, url, by: KPC.email(), createdAt: FS().serverTimestamp() });
    b.set(col('courses').doc(c.id), { files: (c.files || []).concat([meta]), updatedAt: FS().serverTimestamp() }, { merge: true });
    await KPC.write(b.commit());
    return meta;
  },
  // ลบไฟล์: เอาออกจากรายชื่อก่อน (นักเรียนไม่เห็นทันที) แล้วค่อยลบของจริง
  dropFile: async (c, fid) => {
    await KPC.write(col('courses').doc(c.id).set({ files: (c.files || []).filter(f => f.id !== fid), updatedAt: FS().serverTimestamp() }, { merge: true }));
    const fref = col('courses').doc(c.id).collection('files').doc(fid);
    await KPC.admin.dropFileParts(fref);
    await fref.delete();
  },
  // เรียง/เปลี่ยนชื่อไฟล์ = เขียนรายชื่อใหม่ทั้งชุด
  saveFileList: (c, files) => KPC.write(col('courses').doc(c.id).set({ files, updatedAt: FS().serverTimestamp() }, { merge: true })),

  savePayInfo: (cid, data) => col('courses').doc(cid).collection('meta').doc('pay').set(Object.assign({}, data, { updatedAt: FS().serverTimestamp() })),
  newLessonId: cid => col('courses').doc(cid).collection('lessons').doc().id,
  lessonRef: (cid, lid) => col('courses').doc(cid).collection('lessons').doc(lid),
  gameRef: (cid, lid) => col('courses').doc(cid).collection('games').doc(lid),
  // ข้อมูลเกมของบท: data = JSON ข้อความ (Firestore เก็บอาร์เรย์ซ้อนอาร์เรย์ไม่ได้)
  saveGamePack: (cid, lid, engine, data) => KPC.write(KPC.admin.gameRef(cid, lid).set({ engine, data, by: KPC.email(), updatedAt: FS().serverTimestamp() })),
  gamePack: async (cid, lid) => { const s = await KPC.read(() => KPC.admin.gameRef(cid, lid).get({ source: 'server' })); return s.exists ? s.data() : null; },
  gameScores: async cid => docs(await KPC.read(() => mine(col('game_scores')).where('courseId', '==', cid).get({ source: 'server' }))),

  // เขียนสารบัญ (outline) ลงเอกสารคอร์ส — ให้คนที่ยังไม่มีสิทธิ์เห็นรายชื่อบท (ไม่มีเนื้อหา)
  syncOutline: async cid => {
    const lessons = await KPC.listLessons(cid);
    const outline = KPC.admin.outlineOf(lessons);
    await col('courses').doc(cid).set({ outline, lessonCount: outline.length, updatedAt: FS().serverTimestamp() }, { merge: true });
    return outline;
  },
  outlineOf: lessons => lessons.map(l => ({ id: l.id, unit: l.unit || '', title: l.title || '', dur: l.dur || '', free: !!l.free, video: !!l.video })),
  // เขียนลำดับบท + สารบัญ (และบทที่แก้/ลบ) ใน batch เดียว ไม่ต้องอ่านกลับ
  // lessons = รายการบทหลังเปลี่ยนแล้ว เรียงตามลำดับใหม่ · change = { set: รหัสบทที่เขียนทั้งเอกสาร } หรือ { del: รหัสบทที่ลบ }
  saveLessons: async (cid, lessons, change) => {
    const A = KPC.admin, batch = db.batch(), { set, del } = change || {};
    if (del) { batch.delete(A.lessonRef(cid, del)); batch.delete(A.gameRef(cid, del)); }
    lessons.forEach((l, k) => {
      if (l.id === set) { const data = Object.assign({}, l, { order: k + 1 }); delete data.id; batch.set(A.lessonRef(cid, l.id), data); }
      else if (l.order !== k + 1) batch.update(A.lessonRef(cid, l.id), { order: k + 1 });
    });
    batch.set(col('courses').doc(cid), { outline: A.outlineOf(lessons), lessonCount: lessons.length, updatedAt: FS().serverTimestamp() }, { merge: true });
    await KPC.write(batch.commit());
    lessons.forEach((l, k) => { l.order = k + 1; });   // ตั้งหลังสำเร็จ ส่งไม่ผ่านแล้วลองใหม่จะยังเขียนลำดับครบ
  },

  // ---- นักเรียน / สิทธิ์ ----
  enrollments: async cid => docs(await (cid ? mine(col('enrollments')).where('courseId', '==', cid) : mine(col('enrollments'))).get()),
  findStudentByEmail: async email => {
    const s = await col('students').where('email', '==', String(email).trim()).limit(1).get();
    return s.empty ? null : Object.assign({ id: s.docs[0].id }, s.docs[0].data());
  },
  // st = { uid|id, email, name } · c = เอกสารคอร์ส
  grant: async (st, c) => {
    const uid = st.uid || st.id, ref = col('enrollments').doc(pid(uid, c.id));
    KPC.admin.dropRevoked(pid(uid, c.id));   // ให้สิทธิ์แล้ว ไม่อยู่ในรายชื่อที่ถอนอีกต่อไป
    // ใบงานที่เคยได้พร้อมคอร์ส (by bundle) ค้างอยู่ → ลบก่อน เพราะเขียนทับ = update ซึ่ง rules ให้เฉพาะแอดมิน
    try { const ex = await ref.get({ source: 'server' }); if (ex.exists && ex.data().by === 'bundle') await ref.delete(); } catch (e) { /* อ่านไม่ได้ = ไม่มี */ }
    // ช่องทางติดต่อย้ายจากคำขอมาเก็บกับสิทธิ์ (คำขอถูกลบหลังอนุมัติ)
    return ref.set(Object.assign({ uid, email: st.email || '', name: st.name || '', courseId: c.id,
      owner: c.owner || '', by: KPC.email(), createdAt: FS().serverTimestamp() }, st.contact ? { contact: st.contact } : {}));
  },
  // ถอนสิทธิ์: ชื่อยังอยู่ใน course_revoked พร้อมเหตุผล (สลิปและความคืบหน้าเก็บไว้)
  revoke: async (en, c, reason) => {
    const data = { uid: en.uid, email: en.email || '', name: en.name || '', courseId: c.id, owner: c.owner || '', reason: String(reason || '').slice(0, 200), by: KPC.email(), createdAt: FS().serverTimestamp() };
    if (en.contact) data.contact = en.contact;
    await col('course_revoked').doc(pid(en.uid, c.id)).set(data);
    await col('enrollments').doc(pid(en.uid, c.id)).delete();
  },
  revoked: async cid => docs(await (cid ? mine(col('course_revoked')).where('courseId', '==', cid) : mine(col('course_revoked'))).get())
    .sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0)),
  threads: async () => docs(await mine(col('course_threads')).get())
    .sort((a, b) => ((b.lastAt && b.lastAt.seconds) || 0) - ((a.lastAt && a.lastAt.seconds) || 0)),
  thread: async tid => { try { const s = await col('course_threads').doc(tid).get(); return s.exists ? Object.assign({ id: s.id }, s.data()) : null; } catch (e) { return null; } },
  // ประกาศ: แสดงในเว็บ ไม่ส่งเมล (กันโควตา Gmail รายวันหมด)
  postNews: (cid, text) => col('courses').doc(cid).collection('announcements').add({ text: String(text).trim().slice(0, 2000), by: KPC.uid(), createdAt: FS().serverTimestamp() }),
  dropNews: (cid, id) => col('courses').doc(cid).collection('announcements').doc(id).delete(),
  // fresh = ครูเริ่มห้องใหม่ { uid, email, name, courseId, owner }
  reply: (tid, text, owner, fresh) => {
    const t = String(text).trim().slice(0, 1000), b = db.batch();
    // แอดมินตอบแทนครูของคอร์สอื่น = ติดป้ายแอดมิน · คอร์สของตัวเอง = ครูผู้สอน
    const from = KPC.role === 'admin' && owner !== KPC.email() ? 'admin' : 'teacher';
    const head = { lastAt: FS().serverTimestamp(), lastBy: from, lastText: t.slice(0, 120), unreadStudent: true, unreadTeacher: false };
    if (fresh) b.set(col('course_threads').doc(tid), Object.assign({ uid: fresh.uid, email: fresh.email || '', name: fresh.name || '', courseId: fresh.courseId, owner: fresh.owner || '' }, head));
    else b.update(col('course_threads').doc(tid), head);
    b.set(col('course_threads').doc(tid).collection('messages').doc(), { from, by: KPC.uid(), text: t, createdAt: FS().serverTimestamp() });
    return b.commit();
  },
  supportThreads: async () => docs(await col('support_threads').get())
    .sort((a, b) => ((b.lastAt && b.lastAt.seconds) || 0) - ((a.lastAt && a.lastAt.seconds) || 0)),
  supportThread: async uid => { try { const s = await col('support_threads').doc(uid).get(); return s.exists ? Object.assign({ id: s.id }, s.data()) : null; } catch (e) { return null; } },
  replySupport: (uid, text) => {
    const t = String(text).trim().slice(0, 1000), b = db.batch(), ref = col('support_threads').doc(uid);
    b.update(ref, { lastAt: FS().serverTimestamp(), lastBy: 'admin', lastText: t.slice(0, 120), unreadStudent: true, unreadAdmin: false });
    b.set(ref.collection('messages').doc(), { from: 'admin', by: KPC.uid(), text: t, createdAt: FS().serverTimestamp() });
    return b.commit();
  },
  // โค้ดเชิญ: emails = ผูกอีเมลทีละโค้ด · ถ้าไม่มี = สร้าง n โค้ดที่ใครก็ใช้ได้ (คนแรกที่ใช้ได้สิทธิ์ โค้ดนั้นหมดอายุ)
  createInvites: async (c, emails, n) => {
    const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ', make = () => Array.from(crypto.getRandomValues(new Uint32Array(10)), x => ABC[x % ABC.length]).join('');
    const list = emails.length ? emails.map(lower) : Array.from({ length: n }, () => '');
    for (let i = 0; i < list.length; i += 400) {
      const b = db.batch();
      list.slice(i, i + 400).forEach(email => b.set(col('course_invites').doc(make()), { courseId: c.id, owner: c.owner || '', email, usedBy: '', usedEmail: '', by: KPC.email(), createdAt: FS().serverTimestamp() }));
      await b.commit();
    }
    return list.length;
  },
  invites: async cid => docs(await mine(col('course_invites')).where('courseId', '==', cid).get())
    .sort((a, b) => (a.usedBy ? 1 : 0) - (b.usedBy ? 1 : 0) || ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0)),
  dropInvite: code => col('course_invites').doc(code).delete(),
  // นำชื่อออกจากคอร์ส: ลบรายชื่อ + สลิป + ความคืบหน้าของคอร์สนี้ (กู้คืนไม่ได้)
  removeFromCourse: async rid => {
    await col('course_slips').doc(rid).delete().catch(() => {});
    await col('course_progress').doc(rid).delete().catch(() => {});
    const i = rid.indexOf('_'), uid = rid.slice(0, i), cid = rid.slice(i + 1);
    for (const d of (await mine(col('game_scores')).where('uid', '==', uid).where('courseId', '==', cid).get()).docs) await d.ref.delete().catch(() => {});
    await col('course_revoked').doc(rid).delete();
  },

  requests: async cid => docs(await (cid ? mine(col('course_requests')).where('courseId', '==', cid) : mine(col('course_requests'))).get())
    .sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0)),
  dropRequest: rid => col('course_requests').doc(rid).delete(),
  // สลิป: โหลดเมื่อกดดูเท่านั้น (ไม่มี/ไม่มีสิทธิ์ = null) · อนุมัติแล้วเก็บไว้เป็นหลักฐาน · ไม่อนุมัติ = ลบ
  slip: async rid => { try { const s = await col('course_slips').doc(rid).get(); return s.exists ? s.data() : null; } catch (e) { return null; } },
  dropSlip: rid => col('course_slips').doc(rid).delete().catch(() => {}),
  // ไม่อนุมัติ: เก็บเหตุผลให้นักเรียนเห็น แล้วค่อยลบคำขอ + สลิป
  rejectRequest: async (r, reason) => {
    await col('course_rejections').doc(r.id).set({ uid: r.uid, email: r.email || '', courseId: r.courseId, owner: r.owner || '', reason: String(reason || '').slice(0, 200), by: KPC.email(), createdAt: FS().serverTimestamp() });
    await col('course_slips').doc(r.id).delete().catch(() => {});
    await col('course_requests').doc(r.id).delete();
  },
  dropRevoked: async rid => { try { const s = await col('course_revoked').doc(rid).get(); if (s.exists) await s.ref.delete(); } catch (e) { /* ไม่มี = จบ */ } },
  // อ่านก่อนลบ: ส่วนใหญ่ไม่มีเอกสาร ไม่ต้องส่งคำสั่งเขียนที่ rules จะปฏิเสธ
  dropRejection: async rid => { try { const s = await col('course_rejections').doc(rid).get(); if (s.exists) await s.ref.delete(); } catch (e) { /* ไม่มี = จบ */ } },
  // สำรองข้อมูล (แอดมิน): { "path/ของเอกสาร": ข้อมูล } · สลิปเป็นรูป ไฟล์จะใหญ่ จึงเลือกได้
  backup: async withSlips => {
    const out = {}, put = s => s.docs.forEach(d => { out[d.ref.path] = d.data(); });
    for (const name of ['course_threads', 'support_threads']) {
      const threads = await col(name).get(); put(threads);
      for (const d of threads.docs) put(await d.ref.collection('messages').get());
    }
    for (const name of ['staff', 'students', 'courses', 'enrollments', 'course_progress', 'course_requests', 'course_rejections', 'course_revoked', 'course_invites', 'game_scores'].concat(withSlips ? ['course_slips'] : [])) put(await col(name).get());
    for (const id of Object.keys(out).filter(p => /^courses[/][^/]+$/.test(p)).map(p => p.split('/')[1])) {
      put(await col('courses').doc(id).collection('lessons').get());
      put(await col('courses').doc(id).collection('meta').get());
      put(await col('courses').doc(id).collection('announcements').get());
      put(await col('courses').doc(id).collection('games').get());
      put(await col('courses').doc(id).collection('files').get());   // ลิงก์/ข้อมูลไฟล์ใบงาน (ไม่รวมเนื้อ PDF — ไฟล์ใหญ่ เก็บต้นฉบับไว้ในเครื่อง)
    }
    return out;
  },

  progress: async cid => docs(await (cid ? mine(col('course_progress')).where('courseId', '==', cid) : mine(col('course_progress'))).get()),

  // ---- เฉพาะแอดมิน ----
  students: async () => docs(await col('students').get()),
  // ผลจากหน้าฝึกทำโจทย์ www.kpscience.com/drill/ (drill_scores/{uid}_{topicId}) — ทุกคน ทุกหัวข้อ
  drillScores: async () => docs(await KPC.read(() => col('drill_scores').get())),
  // ชื่อหัวข้อและชื่อด่าน อ่านจากไฟล์ของหัวข้อบน www.kpscience.com/drill/<ระดับ>/<หัวข้อ>/ ทุกครั้งที่ต้องใช้
  // (ไม่มีรายการฝังไว้ หัวข้อใหม่จึงขึ้นชื่อเองได้) · ชื่อ = <title> ตัด " · KP Science" · ด่าน = รายการที่ window.TOPIC.levels ชี้ใน topic.js
  // อ่านเป็นข้อความเท่านั้น ไม่รันโค้ดของหน้าอื่น · อ่านไม่ได้ = ไม่มีในผลลัพธ์ หน้าเว็บแสดงรหัสหัวข้อแทน
  drillMeta: async ids => {
    const out = {}, get = (u, ms) => { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
      return fetch(u, { signal: ctl.signal, credentials: 'omit' }).then(r => r.ok ? r.text() : '').catch(() => '').finally(() => clearTimeout(t)); };
    const levelsOf = js => {
      const ref = /\blevels:\s*([A-Za-z_$][\w$]*)/.exec(js); if (!ref) return null;
      const at = js.indexOf('const ' + ref[1] + ' = ['); if (at < 0) return null;
      const blk = js.slice(at, js.indexOf('\n];', at)).replace(/\/\*[\s\S]*?\*\//g, '');
      const L = [], re = /\{\s*n:\s*(\d+)\s*,\s*t:\s*(['"])((?:\\.|(?!\2).)*)\2\s*\}/g; let m;
      while ((m = re.exec(blk))) L.push({ n: +m[1], t: m[3].replace(/\\(.)/g, '$1') });
      return L.length && L.every((x, i) => x.n === i + 1) ? L : null;
    };
    await Promise.all([...new Set(ids || [])].filter(id => /^[a-z0-9-]+\.[a-z0-9-]+$/.test(id)).map(async id => {
      const dir = 'https://www.kpscience.com/drill/' + id.replace('.', '/') + '/';
      const [html, js] = await Promise.all([get(dir + 'index.html', 6000), get(dir + 'topic.js', 15000)]);
      const t = /<title>([^<]*)<\/title>/.exec(html), name = t ? t[1].replace(/\s*·\s*KP Science\s*$/, '').trim() : '', levels = levelsOf(js);
      if (name || levels) out[id] = { name: name || id, levels: levels || [] };
    }));
    return out;
  },
  setStudentName: async (uid, name) => {
    await col('students').doc(uid).update({ name });
    // ชื่อในสิทธิ์เข้าเรียน (ครูเห็นชื่อจากตรงนี้) ให้ตรงกัน
    const en = await col('enrollments').where('uid', '==', uid).get();
    if (!en.empty) { const b = db.batch(); en.docs.forEach(d => b.update(d.ref, { name })); await b.commit(); }
  },
  // ลบข้อมูลของสมาชิกในเว็บคอร์ส (สิทธิ์ · ความคืบหน้า · คำขอ · บัญชีนักเรียน) — บัญชีล็อกอินยังอยู่ ถ้าเข้ามาใหม่จะเริ่มจากว่าง
  deleteMember: async uid => {
    const refs = [col('students').doc(uid)];
    for (const name of ['enrollments', 'course_progress', 'course_requests', 'course_slips', 'course_rejections', 'course_revoked', 'game_scores']) (await col(name).where('uid', '==', uid).get()).docs.forEach(d => refs.push(d.ref));
    for (const t of (await col('course_threads').where('uid', '==', uid).get()).docs.concat((await col('support_threads').where('uid', '==', uid).get()).docs)) {
      (await t.ref.collection('messages').get()).docs.forEach(d => refs.push(d.ref));
      refs.push(t.ref);
    }
    for (let i = 0; i < refs.length; i += 400) { const b = db.batch(); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
    return refs.length;
  },
  staffList: async () => docs(await col('staff').get()).sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), 'th')),
  saveStaff: (email, data) => col('staff').doc(lower(email)).set(Object.assign({ email: lower(email) }, data, { updatedAt: FS().serverTimestamp() }), { merge: true }),
  deleteStaff: email => col('staff').doc(lower(email)).delete(),

  // โอนคอร์สให้ครูคนอื่น — ย้าย owner ของสิทธิ์/ความคืบหน้า/คำขอ ตามไปด้วย
  reassign: async (cid, owner) => {
    owner = lower(owner);
    const refs = [col('courses').doc(cid)];
    for (const name of ['enrollments', 'course_progress', 'course_requests', 'course_slips', 'course_rejections', 'course_revoked', 'course_invites', 'course_threads', 'game_scores']) {
      (await col(name).where('courseId', '==', cid).get()).docs.forEach(d => refs.push(d.ref));
    }
    for (let i = 0; i < refs.length; i += 400) {
      const batch = db.batch();
      refs.slice(i, i + 400).forEach(r => batch.update(r, { owner }));
      await batch.commit();
    }
    return refs.length - 1;
  },

  // ย้ายข้อมูลจากระบบเดิม (ครูคนเดียว) → 4 บทบาท · ทำซ้ำได้ ไม่มีอะไรให้ทำก็ไม่เขียน
  migrate: async () => {
    let n = 0;
    const courses = docs(await col('courses').get());
    const ownerOf = {};
    for (const c of courses) {
      if (!c.owner) { await col('courses').doc(c.id).update({ owner: KPC.ADMIN_EMAIL }); c.owner = KPC.ADMIN_EMAIL; n++; }
      ownerOf[c.id] = c.owner;
    }
    // students.courses → enrollments
    const st = docs(await col('students').get());
    for (const s of st) {
      const list = (s.courses || []).filter(cid => cid !== '*' && ownerOf[cid]);
      for (const cid of list) {
        await col('enrollments').doc(pid(s.id, cid)).set({ uid: s.id, email: s.email || '', name: s.name || '', courseId: cid,
          owner: ownerOf[cid], by: KPC.email(), createdAt: FS().serverTimestamp() });
        await col('students').doc(s.id).update({ courses: FS().arrayRemove(cid) });
        n++;
      }
    }
    // owner ของความคืบหน้า/คำขอ ให้ตรงกับคอร์ส
    for (const name of ['course_progress', 'course_requests', 'enrollments']) {
      for (const d of docs(await col(name).get())) {
        const o = ownerOf[d.courseId];
        if (o && d.owner !== o) { await col(name).doc(d.id).update({ owner: o }); n++; }
      }
    }
    return n;
  },
};

})(window);
