'use client';

import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? 'Błąd');
  return data as T;
}

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (err) {
      const e = err as Error;
      setError(e.name === 'NotAllowedError' ? 'Anulowano. Spróbuj jeszcze raz.' : e.message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function PasskeyLogin() {
  const { busy, error, run } = useRun();
  return (
    <div className="stack">
      <button
        className="primary"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const optionsJSON = await post<Parameters<typeof startAuthentication>[0]['optionsJSON']>('/api/auth/login/options');
            const response = await startAuthentication({ optionsJSON });
            const { next } = await post<{ next: string }>('/api/auth/login/verify', response);
            window.location.assign(next);
          })
        }
      >
        {busy ? 'Logowanie…' : 'Zaloguj się kluczem dostępu'}
      </button>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

type RegisterProps = { mode: 'invite'; code: string } | { mode: 'setup' };

export function PasskeyRegister(props: RegisterProps) {
  const { busy, error, run } = useRun();
  const [name, setName] = useState('');
  const [setupCode, setSetupCode] = useState('');
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const body = props.mode === 'setup' ? { mode: 'setup', name, setupCode } : { mode: 'invite', code: props.code };
          const optionsJSON = await post<Parameters<typeof startRegistration>[0]['optionsJSON']>('/api/auth/register/options', body);
          const response = await startRegistration({ optionsJSON });
          const { next } = await post<{ next: string }>('/api/auth/register/verify', response);
          window.location.assign(next);
        });
      }}
    >
      {props.mode === 'setup' ? (
        <>
          <label>
            Twoje imię
            <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="given-name" />
          </label>
          <label>
            Kod konfiguracji (SETUP_CODE)
            <input value={setupCode} onChange={(e) => setSetupCode(e.target.value)} required type="password" autoComplete="off" />
          </label>
        </>
      ) : null}
      <button className="primary" disabled={busy} type="submit">
        {busy ? 'Tworzenie klucza…' : 'Utwórz klucz dostępu (Face ID / Touch ID)'}
      </button>
      {error ? <p className="error">{error}</p> : null}
    </form>
  );
}
