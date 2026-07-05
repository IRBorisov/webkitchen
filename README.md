# Broadcast Kitchen

A small showcase web app for the browser `BroadcastChannel` API.

The app is a cooperative kitchen task game designed to be opened in multiple tabs at the same time. Each tab becomes a different cook, claims a station, starts timed tasks, and broadcasts progress to the other tabs. Some tasks depend on other stations finishing first, so the game demonstrates cross-tab coordination without a backend.

## Goal

The project demonstrates how browser tabs from the same origin can share live state with `BroadcastChannel`.

Players complete a kitchen service by coordinating station work:

- Prep, Stove, Grill, and Expo are separate roles.
- Tasks are time-based and unlocked by dependencies.
- A cook cannot change stations while actively working.
- When a task timer ends, the cook has 5 seconds to confirm completion.
- Missed confirmations fail the task and allow it to be retried.

## Tech Decisions

- **React** powers the interactive UI and local state updates.
- **Tailwind CSS 4** is used for styling with Vite integration through `@tailwindcss/vite`.
- **Vite** keeps the project lightweight and frontend-only.
- **BroadcastChannel** synchronizes task starts, confirmations, failures, resets, and worker presence across tabs.
- **`localStorage`** stores the shared service state so newly opened tabs can join the current kitchen run.
- **`sessionStorage`** stores each tab's cook identity so multiple tabs can act as different workers.
- **Vitest** covers the pure game rules, including task dependencies, station checks, confirmation windows, failures, retries, and active-task station locking.

## Running Locally

```powershell
corepack pnpm install
corepack pnpm dev
```

Open the Vite URL in several tabs and claim different stations in each tab.

## Verification

```powershell
corepack pnpm test
corepack pnpm build
```
