import type { ReactNode } from 'react';

export type PreviewTab = 'plan' | 'recipes' | 'list';
const tabContent: Record<PreviewTab, { title: string; description: string }> = {
  plan: {
    title: 'A little more room to gather.',
    description:
      'Good food, less guesswork, and a plan that works for your family.',
  },
  recipes: {
    title: 'Recipes worth keeping.',
    description: 'The family favorites that make it to the table.',
  },
  list: {
    title: 'Ready for the store.',
    description: 'Everything from your planned meals, in one place.',
  },
};
const navigation: { tab: PreviewTab; label: string; icon: string }[] = [
  { tab: 'plan', label: 'Weekly plan', icon: '▦' },
  { tab: 'recipes', label: 'Recipe library', icon: '▤' },
  { tab: 'list', label: 'Shopping list', icon: '☷' },
];

export function PreviewShell({
  tab,
  onChangeTab,
  children,
  workspace,
}: {
  tab: PreviewTab;
  onChangeTab: (tab: PreviewTab) => void;
  children: ReactNode;
  workspace?: { memberName: string; actions: ReactNode };
}) {
  return (
    <div className="shell">
      <a className="skipLink" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brandIcon">✳</span>
          <div>
            our table<small>FAMILY MEAL PLANNER</small>
          </div>
        </div>
        <div className="navLabel">YOUR KITCHEN</div>
        <nav aria-label="Main navigation">
          {navigation.map((item) => (
            <button
              key={item.tab}
              className={tab === item.tab ? 'active' : ''}
              aria-current={tab === item.tab ? 'page' : undefined}
              onClick={() => onChangeTab(item.tab)}
            >
              <span aria-hidden="true">{item.icon}</span> {item.label}
            </button>
          ))}
        </nav>
        <div className="sideNote">
          <span>✦</span>
          <strong>
            A little less planning,
            <br />a lot more gathering.
          </strong>
          <p>Make room for the good stuff.</p>
        </div>
        <div className="profile">
          <div className="avatar">H</div>
          <div>
            <strong>Our household</strong>
            <small>{workspace?.memberName ?? 'Sample workspace'}</small>
          </div>
        </div>
      </aside>
      <main id="main-content">
        {workspace ? (
          <div className="demoBar signedInBar">
            <strong>Private household</strong>
            {workspace.actions}
          </div>
        ) : (
          <div className="demoBar">
            <strong>Sample preview</strong>
            <span>
              Explore with example meals. Changes reset when you refresh; don’t
              enter private information.
            </span>
            <a href="/sign-in">Household sign-in</a>
          </div>
        )}
        <div className="content">
          <header>
            <div>
              <div className="eyebrow">WELCOME TO YOUR TABLE</div>
              <h1>{tabContent[tab].title}</h1>
              <p>{tabContent[tab].description}</p>
            </div>
            <div className="headerBadge">A LITTLE MORE EASE, EVERY DAY</div>
          </header>
          {children}
          <footer>
            MADE FOR THE MOMENTS AROUND THE TABLE <span>✳</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
