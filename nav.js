/* ปุ่ม "ย้อนกลับ" และ "หน้าหลัก" ของเว็บในเครือ (lab.kpscience.com และ course.kpscience.com)
   ต้นฉบับ: หน้ารวมห้องเรียน/nav-เว็บในเครือ.js · วางด้วย ใส่ปุ่มเครือ.py · แท็ก script อยู่ตรงไหน ปุ่มขึ้นตรงนั้น
   หน้าหลัก = www.kpscience.com · ย้อนกลับ = หน้าก่อนหน้าถ้ามาจากเว็บในเครือ ไม่งั้นขึ้นไปหน้ารวมของหน้านั้น */
(function(){
  'use strict';
  var me = document.currentScript, D = document;
  if (!me || window.top !== window.self || D.querySelector('.kpnav')) return;
  var HOME = 'https://www.kpscience.com/', lab = /\/_shared\//.test(me.src), root = new URL(lab ? '../' : './', me.src).href, first = location.href;
  function family(){ try { var r = new URL(D.referrer); return r.origin === location.origin || (r.protocol === 'https:' && /(^|\.)kpscience\.com$/.test(r.hostname)); } catch (e) { return false; } }
  function up(){
    var p = decodeURIComponent(location.href.split(/[?#]/)[0]).slice(decodeURIComponent(root).length), h = location.hash;
    if (!lab) return /^(index\.html)?$/.test(p) ? (/^#\/./.test(h) ? root + '#/' : HOME) : /^admin\.html$/.test(p) && /^#\/./.test(h) ? root + 'admin.html#/' : root;
    if (/^(index\.html)?$/.test(p)) return HOME;
    if (/^Virtual Physics Lab /.test(p)) return root + 'virtual-lab.html';
    if (/^Demo\/./.test(p) && p !== 'Demo/index.html') return root + 'Demo/index.html';
    if (/^poe\/./.test(p) && p !== 'poe/index.html') return root + 'poe/index.html';
    if (/^_admin\/teacher-media\/.+\/./.test(p)) return root + '_admin/teacher-media/index.html';
    return root + 'index.html';
  }
  function back(e){
    e.preventDefault();
    if (history.length > 1 && (family() || location.href !== first)) history.back();
    else { var u = up(); if (u.split('#')[0] === location.href.split('#')[0]) location.hash = u.split('#')[1] || ''; else location.replace(u); }
  }
  var st = D.createElement('style');
  st.textContent =
    '.kpnav{display:inline-flex!important;align-items:center;gap:6px;flex:none;margin:0;padding:0;color:inherit;font-family:inherit;line-height:1;-webkit-user-select:none;user-select:none}' +
    '.kpnav a.kpn{display:inline-flex!important;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;min-width:40px;height:40px;margin:0;padding:0 11px;border:0;border-radius:11px;background:rgba(128,128,128,.18);color:inherit;font-family:inherit;font-size:14px;font-weight:600;line-height:1;text-decoration:none;white-space:nowrap;-webkit-tap-highlight-color:transparent}' +
    '.kpnav a.kpn:hover{background:rgba(128,128,128,.32)}.kpnav a.kpn:focus-visible{outline:2px solid currentColor;outline-offset:2px}' +
    '.kpnav svg{width:19px;height:19px;flex:none;display:block;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}.kpnav a.kpn>span{font:inherit;color:inherit}' +
    '.kp-topbar .kpnav,.topbar .kpnav{color:#e8eef6}body[data-role] .topbar .kpnav,header.topbar .kpnav{color:inherit}' +
    '.kpnav.ic a.kpn{padding:0;width:40px}.kpnav.ic a.kpn>span{display:none}' +
    '#top>.kpnav{float:left;margin:0 12px 0 0;color:#334155}' +
    '@media(max-width:1060px){.kpnav a.kpn{padding:0;width:40px}.kpnav a.kpn>span{display:none}}' +
    '@media(max-width:700px){.kpnav.fix~#dashboard .adm-logo,.kpnav.fix~#dashboard .adm-badge{display:none}.kpnav.fix~#dashboard .adm-topbar>*{white-space:nowrap}#top>.kpnav{float:none;display:flex!important;margin:0 0 8px}}' +
    '@media(max-width:420px){.kpnav.adm~.logo .logo-text{display:none}#kpfTop>.kpnav{gap:4px}#kpfTop>.kpnav a.kpn{width:38px;min-width:38px;height:40px}#kpfTop:has(>.kpnav){gap:6px}#kpfTop:has(>.kpnav) #kpfTools{gap:4px}#kpfTop:has(>.kpnav) #kpfTools button{padding-left:8px;padding-right:8px}.kp-topbar,.topbar{gap:9px!important}.kpnav{gap:5px}}' +
    /* แลปหน้าเต็มจอ: ย้ายไปอยู่หัวแถวบนของแลป */
    '#kpxTop>.kpnav,#kpfTop>.kpnav{order:-1;pointer-events:auto;color:#e8eef6}#kpxTop>.kpnav a.kpn,#kpfTop>.kpnav a.kpn{height:42px;width:42px;background:#1b2740;border:1px solid rgba(255,255,255,.2)}' +
    '.kpnav.fix{position:fixed;left:12px;top:12px;z-index:9999;color:#e8eef6}.kpnav.lt{top:auto;bottom:12px;color:#334155}.kpnav.lt a.kpn{background:rgba(226,232,240,.94)}.kpnav.fix~#dashboard .adm-topbar{padding-left:236px}@media(max-width:1060px){.kpnav.fix~#dashboard .adm-topbar{padding-left:108px}}@media(max-width:1400px){.kpnav.wide a.kpn{padding:0;width:40px}.kpnav.wide a.kpn>span{display:none}}' +
    '.kpnav.game{position:absolute;right:55px;top:10px;z-index:60;color:#e8eef6}.kpnav.game a.kpn{width:38px;min-width:38px;height:38px;border-radius:50%;background:rgba(15,26,46,.85);border:1.5px solid rgba(56,189,248,.45)}' +
    '@media print{.kpnav{display:none!important}}';
  D.head.appendChild(st);
  var n = D.createElement('span'), kind = me.getAttribute('data-kind') || (lab ? '' : /admin\.html/.test(location.pathname) ? 'wide adm' : /\/game\//.test(location.pathname) ? '' : 'wide');
  n.className = 'kpnav' + (kind ? ' ' + kind : '') + (kind === 'game' ? ' ic' : ''); n.setAttribute('role', 'navigation'); n.setAttribute('aria-label', 'ปุ่มนำทาง');
  n.innerHTML = '<a class="kpn" data-n="back" href="' + up() + '" aria-label="ย้อนกลับ" title="ย้อนกลับ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>ย้อนกลับ</span></a>' +
    '<a class="kpn" data-n="home" href="' + HOME + '" aria-label="หน้าหลัก KP Science" title="หน้าหลัก KP Science"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/></svg><span>หน้าหลัก</span></a>';
  n.querySelector('[data-n=back]').addEventListener('click', back);
  me.after(n);
  if (!lab) return;
  /* แลปที่เปิดเป็นภาพเต็มหน้าจะซ่อนแถบบน → ย้ายปุ่มตามไป แล้วคืนที่เดิมเมื่อออก */
  function place(){
    var c = D.body.classList, t = c.contains('kpf') ? D.getElementById('kpfTop') : c.contains('kpx') ? D.getElementById('kpxTop') : null;
    if (t) { if (n.parentNode !== t) { t.appendChild(n); n.classList.add('ic'); } }
    else if (n.previousSibling !== me) { me.after(n); if (kind !== 'game') n.classList.remove('ic'); }
  }
  function watch(){ new MutationObserver(place).observe(D.body, { attributes: true, attributeFilter: ['class'] }); place(); }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', watch); else watch();
})();
