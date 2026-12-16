import { headers } from 'next/headers';
import Link from 'next/link';
import { getAuth } from '../../server/runtime-auth';
import { getPool } from '../../server/db';
import { getAuthorizedHousehold } from '../../server/household';
import { getCurrentWeekStart } from '../../server/weeks';
import { HouseholdPlanner } from '../../features/household/planner';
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
  const monday = await getCurrentWeekStart(getPool(), member.householdId);
  return (
    <HouseholdPlanner memberName={member.displayName} monday={monday}>
      <SignOut />
    </HouseholdPlanner>
  );
}
