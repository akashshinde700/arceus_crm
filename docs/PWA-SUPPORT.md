# Arceus CRM — Unified Desktop, Mobile & Tablet PWA Support

Arceus CRM ships as **one unified Progressive Web App (PWA)** codebase across desktop, tablet, and mobile devices—no separate platform builds or duplicated components.

---

## 1. Content-Driven Responsive Breakpoint Strategy

| Device Tier | Viewport Width | Navigation Chrome | Layout & Interaction Pattern |
| --- | --- | --- | --- |
| **Small Mobile** | `320px – 430px` | Bottom thumb tab bar (`>=44px` hit targets) + Hamburger drawer (`Sheet`) | Single-column cards, tap-to-call `tel:` / `mailto:` links, full-screen inbox thread, `env(safe-area-inset-*)` notch padding |
| **Large Mobile / Phablet** | `431px – 767px` | Bottom quick-links bar + slide-out drawer | 2-column metric cards, horizontally scrollable Kanban pipeline |
| **Tablet Portrait** | `768px – 1023px` (`md`) | Adaptive `204px` sidebar (collapsible to `64px` icon rail) | 2-to-3 column grids, touch-friendly controls, responsive dialogs |
| **Tablet Landscape & Laptop** | `1024px – 1365px` (`lg`) | `230px` collapsible sidebar (`Alt+B`) | Multi-column tables, Kanban board, split inbox master-detail |
| **Full & Ultrawide Desktop** | `1366px – 2560px+` | Expanded `230px` sidebar + Command Palette (`Ctrl/Cmd+K`) | `max-w-[1680px]` workspace width, `Alt+1..6` quick view switching, multi-window (`Open in new window`), desktop notifications |

---

## 2. Architecture & Unified Capabilities

- **Manifest (`public/manifest.json`)**:
  - `display: "standalone"`, `display_override: ["window-controls-overlay", "standalone", "minimal-ui"]`
  - `launch_handler: { "client_mode": ["focus-existing", "auto"] }`
  - `orientation: "any"` (works cleanly across phone portrait and tablet landscape)
  - 5 app shortcut deep links (`/?view=leads`, `/?view=pipeline`, `/?view=followups`, `/?view=inbox`, `/?view=whatsapp`)
  - Complete icon set (`96x96`, `192x192`, `512x512`, `maskable` `512x512`, `apple-touch-icon.png`)
- **Service Worker (`public/sw.js`)**:
  - Caches static assets (`arceus-crm-v4`) and safe read-only GET APIs (`arceus-crm-runtime-v4`)
  - Never caches sensitive or auth endpoints (`/api/settings`, `/api/auth`, `/api/webhooks/*`)
  - Explicit user-controlled update prompt (`SW_UPDATE_READY` + `SKIP_WAITING`)
  - Notification clicks deep-link directly to `/?view=followups`
- **Install & Update UX (`src/components/crm/pwa.tsx`)**:
  - Native `beforeinstallprompt` install button on Chromium desktop/Android browsers
  - Dismissible **iOS Safari** hint (`Share -> Add to Home Screen`)
  - Dismissible **macOS Safari** hint (`File -> Add to Dock`)
  - Real-time offline banner (`Offline - changes will not save until you reconnect`); CRM API data and customer media are never cached (network-only), the runtime cache is cleared on logout, and navigations fall back to `/offline.html`
- **Desktop Keyboard & Window Controls (`src/app/page.tsx`)**:
  - `Ctrl/Cmd + K`: Global command palette (contacts, deals, views, open current view in new window)
  - `Alt + 1..6`: Jump directly to Dashboard, Leads, Pipeline, Follow-ups, Inbox, Settings
  - `Alt + B`: Collapse/expand sidebar

---

## 3. Platform Compatibility & Honest Limitations

| Platform & Browser | Installability | Offline Shell | Notifications / Deep Links | Honest Platform Limitations |
| --- | --- | --- | --- | --- |
| **Windows 10/11 (Chrome / Edge)** | Native `beforeinstallprompt` + address bar install | Full | Full (`SHOW_NOTIFICATION` + shortcut menu) | Requires HTTPS (or `localhost`) for SW & install prompt |
| **macOS (Chrome / Edge)** | Native `beforeinstallprompt` | Full | Full | Follows macOS notification permissions in System Settings |
| **macOS (Safari 17+)** | `File -> Add to Dock` (no `beforeinstallprompt`) | Full | Requires Dock app & macOS permission | Safari does not fire `beforeinstallprompt` or support `window-controls-overlay`; Arceus shows a dismissible Add-to-Dock tip instead |
| **Linux (Chrome / Chromium)** | Native `beforeinstallprompt` | Full | Full | Desktop shortcut/launcher integration varies by DE (GNOME/KDE) |
| **Desktop Firefox** | Not natively installable | Service Worker works in tab | Standard browser notifications | Firefox Desktop currently lacks built-in standalone PWA window installation without third-party extensions |
| **Android (Chrome / Edge)** | Native install banner & WebAPK | Full | Full + App Shortcuts on long-press | Background sync depends on Android battery optimization policies |
| **iOS / iPadOS (Safari 16.4+)** | Manual `Share -> Add to Home Screen` | Full | Push/Notifications work **only after installing to Home Screen** | Apple Safari does not fire `beforeinstallprompt`, caps idle Cache Storage eviction if unused for ~7+ days, and requires Home Screen installation before `Notification` API is available |

---

## 4. Verification Coverage

- **Unit tests (`npm test`)**: Security, auth, webhook verification, settings secret masking, campaign queue, auto-reply matching.
- **PWA E2E suite (`tests/e2e/pwa.spec.ts`)**: Manifest fields (`display_override`, `launch_handler`, `shortcuts`), icon resolution, `SKIP_WAITING`/`SW_UPDATE_READY`, `/api/settings` & `/api/auth` `NEVER_CACHE`, deep links, offline banner/fallback.
- **Responsive E2E matrix (`tests/e2e/responsive.spec.ts`)**: Verifies zero unintended horizontal scroll and breakpoint chrome across `320x568` through `2560x1440`, touch target `>=44px`, and keyboard shortcuts (`Alt+3`, `Alt+B`).
  - *Note*: E2E suites require Playwright Chromium and a running MySQL/Next server (`npm run test:e2e`).
