# React UI & UX (Track E)

## Architecture & Data Hooks

- **UI-01** Organize UI by feature domain (`apps/web/src/features/<domain>/{components,hooks,index.ts}`), shared primitives in `components/ui/`, cross-app utilities in `core/`, and file-based routes in `routes/`.
- **UI-02** Choose the right data/mutation hook:
  - `useQuery` (`@tanstack/react-query`) for server reads through `@/core/lib/api`; keys must come from `queryKeys`.
  - `useQuery` + `applyOutboxOverlay` / `applyCatalogOverlay` for lists, list items, and catalogs that have pending offline edits.
  - `useMutation` + `useEnqueueCommand` for the five offline-capable `Item`/`ListItem` commands.
  - `useMutation` + `requireOnline()` (`@/core/query`) for online-only lifecycle and administrative writes (`household`, `store`, `section`, `list` lifecycle, invitations).
  - Never read from IndexedDB directly and never write optimistic server data into the query cache.
- **UI-03** Never call `fetch` or `api.*` directly inside JSX components — encapsulate calls in feature hooks.
- **UI-04** Never mutate persistence directly inside components (outbox store, IndexedDB, `queryClient.setQueryData` for pending edits); always go through a feature hook or the outbox engine with error handling.

## Forms, Styling & Mobile Ergonomics

- **UI-05** Manage forms with React Hook Form + `zodResolver` (never `useState` per input field).
- **UI-06** Style exclusively with Tailwind CSS utilities and shadcn/ui primitives (`@/components/ui/`); no CSS modules or CSS-in-JS.
- **UI-07** Grocerun is mobile-first for in-store one-handed use: keep primary interactive hit targets `>= 44x44px`, respect safe viewport spacing and bottom-nav vs desktop sidebar layout, and preserve visual/interaction polish produced by `@designer`.
- **UI-08** Every async route/view must explicitly render loading, error, and empty/success states.
- **UI-09** Keep production bundle size lean: lazy-load non-primary routes where appropriate and avoid heavy dependencies or full-resolution unoptimized images in list rows.
