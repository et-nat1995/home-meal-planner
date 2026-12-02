'use client';
import { useState, type FormEvent } from 'react';
import { createAuthClient } from 'better-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const client = createAuthClient();
export default function SignIn() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const result = await client.signIn.email({
        email: String(form.get('email')),
        password: String(form.get('password')),
      });
      if (result.error)
        setError('Could not sign in. Check your details and try again.');
      else {
        router.push('/household');
        router.refresh();
      }
    } catch {
      setError('Sign-in is unavailable. Please try again later.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="authPage">
      <div className="authCard">
        <Link href="/" className="authBrand">
          ✳ &nbsp;our table
        </Link>
        <div className="eyebrow">YOUR HOUSEHOLD</div>
        <h1>Welcome back.</h1>
        <p>Sign in with a provisioned household account.</p>
        <form onSubmit={submit}>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="username"
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
          />
          {error && (
            <p role="alert" className="authError">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="authNote">
          Accounts are provisioned locally by the household operator.
        </p>
        <Link href="/">Back to sample preview</Link>
      </div>
    </main>
  );
}
