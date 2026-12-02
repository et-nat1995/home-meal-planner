# Meal planner preview: design contract

- **Surface and job:** a sample household planner for selecting Monday–Thursday dinners, viewing sample recipes, and preparing a preview shopping list. Repeated use favors a compact planning view over a marketing landing page.
- **Primary action:** choose or change a dinner; once satisfied, finalize the sample to see its shopping list. Recipe details and list checkboxes remain available.
- **Hierarchy:** identify the sample state first; show the active section, planned dinners and their controls; place the finalize action beside the plan summary. Keep labels, focus states and readable contrast explicit.
- **Direction:** warm editorial kitchen table: ivory surfaces, deep green ink, muted terracotta accents, generous but controlled spacing, expressive serif headings and restrained food imagery.
- **Viewports:** 390 × 844 and 1440 × 900. Navigation remains usable without horizontal overflow; controls have at least 44 px hit targets.
- **Reference observation:** the local PRD prioritizes a four-day editable plan, a traceable shopping list and a phone-first family workflow. The existing preview has sparse placeholder meal art and a large amount of decorative copy; the redesign emphasizes controls and plan status.
- **States:** an unassigned day invites recipe selection; an empty list directs users to the plan; a finalized plan and checked items show their state; the sample warning explains that data is temporary. The sign-in screen provides an error message. The preview has no asynchronous content loading or partial server data. Permission is represented by the existing household access page.
- **Verification:** inspect both viewports and interactions with a browser if available; check keyboard focus, motion preferences and label fit. Record unavailable visual checks honestly.
