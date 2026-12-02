import { headers } from 'next/headers';
import Link from 'next/link';
import { getAuth } from '../../server/runtime-auth';
import { getPool } from '../../server/db';
import { getAuthorizedHousehold } from '../../server/household';
import SignOut from './sign-out';

export const dynamic = 'force-dynamic';
export default async function HouseholdPage() {
  const member = await getAuthorizedHousehold(
    getAuth(),
    getPool(),
    await headers(),
  );
  if (!member)
    return (
      <main className="authPage">
        <div className="authCard">
          <h1>Household access required.</h1>
          <p>Sign in with an authorized household account.</p>
          <Link href="/sign-in">Go to sign in →</Link>
        </div>
      </main>
    );
  return (
    <main className="authPage">
      <div className="authCard">
        <div className="eyebrow">HOUSEHOLD ACCESS</div>
        <h1>Welcome, {member.displayName}.</h1>
        <p>
          Your account has access to this household. Recipes and planning are
          still being built.
        </p>
        <SignOut />
        <p>
          <Link href="/">View the sample preview</Link>
        </p>
      </div>
    </main>
  );
}
