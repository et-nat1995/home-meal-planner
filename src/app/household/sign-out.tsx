'use client';
import { createAuthClient } from 'better-auth/react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
const client = createAuthClient();
export default function SignOut() {
  const router = useRouter();
  const [error, setError] = useState(false);
  return (
    <>
      <button
        className="primary"
        onClick={async () => {
          try {
            const result = await client.signOut();
            if (result.error) {
              setError(true);
              return;
            }
            router.push('/sign-in');
            router.refresh();
          } catch {
            setError(true);
          }
        }}
      >
        Sign out
      </button>
      {error && <p role="alert">Unable to sign out. Please try again.</p>}
    </>
  );
}
