// ===== Download report (Client dashboard only) =====
// Draws the open client section, with a small report header, into an image and wraps it in a PDF.
// Name: "<Client> - Morning Update - 8 Dec 2026.pdf" (before 12:00), "Evening Update" (from 16:00), "Midday Update" (in between).
(function () {
  const btn = document.getElementById('z-dl');
  if (!btn) return;
  const idle = btn.querySelector('.z-dl-idle'), busy = btn.querySelector('.z-dl-busy');
  const errs = document.querySelectorAll('.z-dl-err');
  let dl = null;
  btn.hidden = false;
  // claude may be a script-scope name rather than window.claude
  const C = (typeof claude !== 'undefined' && claude) || window.claude;
  const dlReady = C && typeof C.use === 'function' ? C.use('downloads').then((d) => { dl = d; return d; }).catch(() => null) : Promise.resolve(null);

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const slotName = (h) => (h < 12 ? 'Morning Update' : h >= 16 ? 'Evening Update' : 'Midday Update');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // CSS of this page (style.css) so the picture looks like the screen, pseudo-elements included
  const pageCss = () => {
    let out = '';
    for (const sh of Array.from(document.styleSheets)) {
      let rules; try { rules = sh.cssRules; } catch (e) { continue; }
      if (!rules) continue;
      const txt = Array.from(rules).map((r) => r.cssText).join('\n');
      if (txt.indexOf('.z-wrap') !== -1 || txt.indexOf('.z-kpis') !== -1) out += txt + '\n';
    }
    return out;
  };
  // theme tokens (colours, fonts) as they are on the dashboard right now
  const tokens = () => {
    const root = document.getElementById('dash-root') || document.documentElement;
    const cs = getComputedStyle(root);
    let s = '';
    for (let i = 0; i < cs.length; i++) { const p = cs[i]; if (p.startsWith('--')) s += p + ':' + cs.getPropertyValue(p) + ';'; }
    return s;
  };

  const toImage = (svgText) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('picture'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
  });
  const jpegOf = (canvas) => new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('jpeg'))), 'image/jpeg', 0.92);
  });

  // Minimal PDF: one JPEG per page, drawn full page
  const buildPdf = (pages) => {
    const enc = new TextEncoder();
    const parts = []; const offs = []; let len = 0;
    const add = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    add('%PDF-1.4\n'); add(new Uint8Array([37, 226, 227, 207, 211, 10]));
    const n = 2 + pages.length * 3;
    offs[1] = len; add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offs[2] = len; add('2 0 obj\n<< /Type /Pages /Kids [' + pages.map((p, i) => (3 + i * 3) + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>\nendobj\n');
    pages.forEach((p, i) => {
      const po = 3 + i * 3, co = po + 1, io = po + 2;
      const pw = p.pw.toFixed(2), ph = p.ph.toFixed(2);
      offs[po] = len; add(po + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im' + i + ' ' + io + ' 0 R >> >> /Contents ' + co + ' 0 R >>\nendobj\n');
      const stream = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im' + i + ' Do Q';
      offs[co] = len; add(co + ' 0 obj\n<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream\nendobj\n');
      offs[io] = len; add(io + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>\nstream\n');
      add(p.jpeg); add('\nendstream\nendobj\n');
    });
    const xref = len;
    let x = 'xref\n0 ' + (n + 1) + '\n0000000000 65535 f \n';
    for (let k = 1; k <= n; k++) x += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
    add(x + 'trailer\n<< /Size ' + (n + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    const out = new Uint8Array(len); let o = 0;
    parts.forEach((b) => { out.set(b, o); o += b.length; });
    return out;
  };

  // html2canvas redraws the page itself (no SVG foreignObject), so Safari does not block reading the picture
  let h2c = null;
  const loadH2C = () => h2c || (h2c = new Promise((ok, bad) => {
    if (window.html2canvas) return ok(window.html2canvas);
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
    sc.onload = () => (window.html2canvas ? ok(window.html2canvas) : bad(new Error('html2canvas missing')));
    sc.onerror = () => { h2c = null; bad(new Error('could not load html2canvas')); };
    document.head.append(sc);
  }));
  const makePdf = async (section, client, slot, when) => {
    const html2canvas = await loadH2C();
    // a temporary wrapper: report header + a copy of the open client section, at the section's width
    const W = Math.ceil(section.getBoundingClientRect().width);
    const period = (document.querySelector('.z-period') || {}).textContent || '';
    const wrap = document.createElement('div');
    wrap.className = 'z-wrap';
    wrap.style.cssText = 'position:absolute;left:-10000px;top:0;width:' + (W + 20) + 'px;box-sizing:border-box;min-height:0';
    const head = document.createElement('header'); head.className = 'z-top';
    const brand = document.querySelector('.z-brand').cloneNode(true);
    brand.querySelectorAll('.z-asof').forEach((e) => e.remove());
    const right = document.createElement('div'); right.style.cssText = 'text-align:right;line-height:1.45';
    const l1 = document.createElement('div'); l1.style.cssText = 'font-weight:600;font-size:15px'; l1.textContent = client + ' · ' + slot;
    const l2 = document.createElement('div'); l2.className = 'z-lab'; l2.textContent = period;
    const l3 = document.createElement('div'); l3.className = 'z-lab'; l3.textContent = 'Downloaded ' + when;
    right.append(l1, l2, l3); head.append(brand, right);
    const copy = section.cloneNode(true); copy.hidden = false;
    wrap.append(head, copy);
    document.body.append(wrap);
    try {
      await sleep(150);
      const H = wrap.scrollHeight;
      const scale = Math.max(1, Math.min(2, 14000 / H, 8000 / (W + 20)));
      const canvas = await html2canvas(wrap, { scale, backgroundColor: '#f0f2f5', useCORS: true, logging: false, windowWidth: Math.max(W + 40, 1024) });
      const maxSlice = Math.round(16000 * scale);
      const pages = [];
      for (let y = 0; y < canvas.height; y += maxSlice) {
        const h = Math.min(maxSlice, canvas.height - y);
        const c = document.createElement('canvas'); c.width = canvas.width; c.height = h;
        const ctx = c.getContext('2d'); ctx.fillStyle = '#f0f2f5'; ctx.fillRect(0, 0, c.width, h);
        ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
        pages.push({ jpeg: await jpegOf(c), w: c.width, h: c.height, pw: (c.width / scale) * 0.75, ph: (h / scale) * 0.75 });
      }
      return buildPdf(pages);
    } finally {
      wrap.remove();
    }
  };

  const setBusy = (on) => {
    btn.disabled = on; btn.setAttribute('aria-busy', on ? 'true' : 'false');
    if (idle) idle.hidden = on; if (busy) busy.hidden = !on;
  };

  // The message beside the button is a drawing, so it can say what went wrong
  window.__marsPdfMsg = '';
  dash.draw('pdfmsg', (el) => { el.textContent = window.__marsPdfMsg || ''; });
  const showMsg = (text) => {
    window.__marsPdfMsg = text;
    errs.forEach((el) => { el.hidden = !text; });
    try { dash.draw('pdfmsg'); } catch (e) { /* ignore */ }
  };
  // keep the last failure in the viewer's own store so it can be looked into
  const logFail = async (info) => {
    try {
      const [db, user] = await Promise.all([C.use('db'), C.use('user')]);
      if (db && user) await db.doc('data/users/' + (await user.id()) + '/pdf_debug').set(info);
    } catch (e) { /* ignore */ }
  };

  // Ready-made PDFs (made each morning and kept on Google Drive) open for anyone, signed in or not.
  // The page's own PDF maker is used for other date ranges, where this view allows saving files.
  const link = document.getElementById('z-dl-link');
  // On an ordinary website (outside Claude) the page saves the PDF itself, for any date range.
  const onWeb = !(C && typeof C.use === 'function');
  const forceBuild = !!window.__marsForceBuild || onWeb;
  const readyFor = () => {
    let pdf = null;
    try { pdf = (dash.snap() || {}).pdf || null; } catch (e) { pdf = null; }
    const a = document.getElementById('z-acct'), p = document.getElementById('z-preset');
    const hit = pdf && a && p ? pdf[a.value + '|' + p.value] : null;
    return hit && typeof hit.url === 'string' && hit.url.indexOf('https://') === 0 ? hit : null;
  };
  const syncLink = () => {
    const hit = forceBuild ? null : readyFor();
    if (link) {
      link.hidden = !hit;
      if (hit) { link.href = hit.url; link.title = hit.name || 'Download report'; }
    }
    btn.hidden = !!hit;
    showMsg('');
  };
  ['z-acct', 'z-preset'].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener('change', () => setTimeout(syncLink, 0)); });
  window.addEventListener('hashchange', () => setTimeout(syncLink, 0));
  syncLink();

  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    showMsg('');
    let stage = 'start';
    setBusy(true);
    try {
      stage = 'downloads';
      if (!dl) dl = await Promise.race([dlReady, sleep(12000).then(() => null)]);
      if (!dl && !forceBuild) {
        throw Object.assign(new Error('no ready PDF for this range'), { code: 'need_ready' });
      }
      const section = Array.from(document.querySelectorAll('.z-section')).find((s) => !s.hidden && s.dataset.view === 'client');
      if (!section) throw new Error('no client section open');
      stage = 'loading';
      for (let i = 0; i < 40 && section.querySelector('.dash-skeleton'); i++) await sleep(500); // let numbers finish loading
      const sel = document.getElementById('z-acct');
      const client = sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.trim() : 'Client';
      const now = new Date();
      const slot = slotName(now.getHours());
      const day = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      const when = day + ', ' + now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
      stage = 'building';
      const pdf = await makePdf(section, client, slot, when);
      const filename = (client + ' - ' + slot + ' - ' + day + '.pdf').replace(/[\\/:*?"<>|]/g, '-');
      stage = 'saving';
      if (onWeb && !window.__marsForceBuild) {
        const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
        const a = document.createElement('a');
        a.href = url; a.download = filename; a.style.display = 'none';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else if (dl) {
        await dl.save({ filename, data: pdf.buffer.slice(0) });
      } else {
        // no save permission in this view: open the PDF in a new tab instead
        const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
        const w = window.open(url, '_blank');
        if (!w) throw Object.assign(new Error('downloads are not allowed in this view'), { code: 'no_downloads' });
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (e) {
      const code = (e && (e.code || e.name)) || 'error';
      if (code !== 'declined') {
        const why = code + (e && e.message ? ' – ' + e.message : '');
        showMsg(code === 'need_ready' ? 'Ready PDFs are for Yesterday, Last 7 days, Last 14 days and This month. Pick one of those to download.' : 'PDF not made (' + stage + ': ' + why + ').');
        logFail({ at: new Date().toISOString(), stage, code: String(code), message: String((e && e.message) || ''), hasClaude: !!C, hasDownloads: !!dl, ua: navigator.userAgent });
      }
    } finally {
      setBusy(false);
    }
  });
})();
