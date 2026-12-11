// Optional password lock. When the daily job runs with a DASH_PASSWORD secret, data.json is
// encrypted (AES-GCM, key from PBKDF2-SHA256) and this asks for the password in the browser.
window.unlock = (box) => new Promise((done) => {
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const form = document.createElement('form');
  form.className = 'z-card';
  form.style.cssText = 'max-width:340px;margin:12vh auto;text-align:center;display:flex;flex-direction:column;gap:8px';
  form.innerHTML = '<b>This dashboard is locked</b><input type="password" placeholder="Password" aria-label="Password" autocomplete="current-password" style="padding:6px"><button type="submit" style="padding:6px">Open</button><small hidden style="color:#e41e3f">That password didn’t work.</small>';
  document.body.prepend(form);
  const saved = sessionStorage.getItem('dash_pw');
  const tryPw = async (pw) => {
    try {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(box.salt), iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(box.iv) }, key, b64(box.ct));
      sessionStorage.setItem('dash_pw', pw);
      form.remove();
      done(JSON.parse(new TextDecoder().decode(plain)));
    } catch (e) { form.querySelector('small').hidden = false; }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); tryPw(form.querySelector('input').value); });
  if (saved) tryPw(saved);
});
