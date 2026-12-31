import { useRef, useState, type FormEvent } from 'react';
import { loginWeb } from '../services/api';
import { useI18n } from '../hooks/useI18n';
import './login.css';

function LoginView({ onLogin, basicAuthAvailable }: { onLogin: () => void; basicAuthAvailable: boolean }) {
  const { t, locale } = useI18n();
  const [token, setToken] = useState('');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const sending = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const fr = locale.startsWith('fr');
  const invalid = error === '401' || error === '400';
  const message = invalid ? (fr ? 'Identifiants invalides.' : 'Invalid credentials.')
    : error === '429' ? (fr ? 'Trop de tentatives de connexion. Réessayez plus tard.' : 'Too many sign-in attempts. Try again later.')
      : error ? t('auth.failed') : '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || sending.current) return;
    sending.current = true;
    setLoading(true);
    setError(undefined);
    const result = await loginWeb(token);
    sending.current = false;
    setLoading(false);
    if (result.success) onLogin();
    else {
      setError(result.code ?? 'failed');
      if (document.activeElement === document.body) field.current?.focus();
    }
  };

  return (
    <main className="login-view">
      <form onSubmit={submit} aria-labelledby="login-title" aria-busy={loading}>
        <header>
          <img src="/icons/icon-192.png" width="48" height="48" alt="" />
          <div><h1 id="login-title">AiHarness</h1><p>{t('auth.description')}</p></div>
        </header>
        <label htmlFor="auth-token">{t('auth.token')}</label>
        <div className="login-controls">
          <input ref={field} id="auth-token" type="password" autoComplete="current-password" value={token}
            readOnly={loading} aria-invalid={invalid || undefined} aria-describedby={message ? 'login-error' : undefined}
            onChange={event => { setToken(event.target.value); setError(undefined); }} autoFocus required />
          <button type="submit" disabled={loading || !token}>{loading ? t('common.loading') : t('auth.login')}</button>
        </div>
        <p id="login-error" className="login-error" role="alert">{message}</p>
        <footer>
          {basicAuthAvailable && <a href="/api/auth/basic">{t('auth.basicLogin')}</a>}
          <small>{t('auth.httpsNotice')}</small>
        </footer>
      </form>
    </main>
  );
}

export default LoginView;
