# React UI & UX (Track E)

## Architecture & Data Hooks

- **UI-01** Organize UI by feature domain (`apps/web/src/features/<domain>/{components,hooks,index.ts}`), shared primitives in `components/ui/`, cross-app utilities in `core/`, and file-based routes in `routes/`.
- **UI-02** Choose the right data/mutation hook:
  - `useRxQuery` for reactive IndexedDB reads.
  - `useRxMutation` for local-first shopping mutations (`item`, `listItem`).
  - `useMutation` (`@/core/lib/api`) for server-authoritative REST mutations (`household`, `store`, `section`, `list` lifecycle, invitations).
  - Never add React Query / TanStack Query or mix dual caches for the same entity.
- **UI-03** Never call `fetch` or `api.*` directly inside JSX components — encapsulate calls in feature hooks.
- **UI-04** Never mutate RxDB collections directly inside components (`db.listItems.insert(...)`); always go through `useRxMutation` or a dedicated hook with error handling.

## Forms, Styling & Mobile Ergonomics

- **UI-05** Manage forms with React Hook Form + `zodResolver` (never `useState` per input field).
- **UI-06** Style exclusively with Tailwind CSS utilities and shadcn/ui primitives (`@/components/ui/`); no CSS modules or CSS-in-JS.
- **UI-07** Grocerun is mobile-first for in-store one-handed use: keep primary interactive hit targets `>= 44x44px`, respect safe viewport spacing and bottom-nav vs desktop sidebar layout, and preserve visual/interaction polish produced by `@designer`.
- **UI-08** Every async route/view must explicitly render loading, error, and empty/success states.
- **UI-09** Keep production bundle size lean: lazy-load non-primary routes where appropriate and avoid heavy dependencies or full-resolution unoptimized images in list rows.
