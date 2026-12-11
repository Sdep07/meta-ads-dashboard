// Login. When the daily job runs with DASH_USER / DASH_PASSWORD secrets, data.json is encrypted
// (AES-GCM, key from PBKDF2-SHA256 of "user:password") and only opens with the right login.
// This is encryption in the browser, not a server login: nothing is sent anywhere.
window.unlock = (box) => new Promise((done) => {
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const css = document.createElement('style');
  css.textContent = '.lg{position:fixed;inset:0;background:#f0f2f5;display:grid;place-items:center;z-index:50;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}'
    + '.lg form{background:#fff;border:1px solid #dadde1;border-radius:12px;padding:28px 26px;width:min(360px,90vw);display:flex;flex-direction:column;gap:10px;box-shadow:0 8px 24px rgba(0,0,0,.06)}'
    + '.lg h1{margin:0;font-size:22px;letter-spacing:.08em;color:#0866ff}.lg p{margin:0 0 6px;color:#65676b;font-size:13px}'
    + '.lg label{font-size:12px;color:#65676b}.lg input{font:inherit;padding:9px 10px;border:1px solid #dadde1;border-radius:8px}'
    + '.lg button{font:inherit;font-weight:600;padding:10px;border:0;border-radius:8px;background:#0866ff;color:#fff;cursor:pointer;margin-top:4px}'
    + '.lg button[disabled]{opacity:.6}.lg .err{color:#e41e3f;font-size:13px}.lg .rem{display:flex;gap:6px;align-items:center;font-size:12px;color:#65676b}';
  document.head.append(css);
  const wrap = document.createElement('div');
  wrap.className = 'lg';
  wrap.innerHTML = '<form autocomplete="on"><h1>MARS</h1><p>Per4mance Guru · Meta Ads dashboard</p>'
    + '<label for="lg-u">Username</label><input id="lg-u" name="username" autocomplete="username" required>'
    + '<label for="lg-p">Password</label><input id="lg-p" name="password" type="password" autocomplete="current-password" required>'
    + '<label class="rem"><input type="checkbox" id="lg-r"> Keep me signed in on this device</label>'
    + '<button type="submit">Sign in</button><div class="err" hidden>Wrong username or password.</div></form>';
  document.body.prepend(wrap);
  const form = wrap.querySelector('form'), btn = form.querySelector('button'), err = form.querySelector('.err');
  const tryLogin = async (user, pw, remember) => {
    btn.disabled = true; btn.textContent = 'Signing in…';
    try {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(user.trim().toLowerCase() + ':' + pw), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(box.salt), iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(box.iv) }, key, b64(box.ct));
      const store = remember ? localStorage : sessionStorage;
      store.setItem('mars_login', JSON.stringify([user, pw]));
      wrap.remove();
      done(JSON.parse(new TextDecoder().decode(plain)));
    } catch (e) {
      localStorage.removeItem('mars_login'); sessionStorage.removeItem('mars_login');
      err.hidden = false; btn.disabled = false; btn.textContent = 'Sign in';
    }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); tryLogin(form.querySelector('#lg-u').value, form.querySelector('#lg-p').value, form.querySelector('#lg-r').checked); });
  const saved = localStorage.getItem('mars_login') || sessionStorage.getItem('mars_login');
  if (saved) { try { const [u, p] = JSON.parse(saved); tryLogin(u, p, !!localStorage.getItem('mars_login')); } catch (e) { /* ignore */ } }
});
window.marsSignOut = () => { localStorage.removeItem('mars_login'); sessionStorage.removeItem('mars_login'); location.reload(); };
