# UI Context

## Theme

The UI must feel like a professional internal enterprise workspace for **RECAFCO AuditFlow ISO**.

This is not a public SaaS product and must not look like an AI-generated dashboard. It is an internal ISO/QHSE audit readiness, document control, task management, evidence tracking, and NCR/CAPA system for RECAFCO staff.

The visual language should be clean, calm, reliable, and suitable for a large industrial/construction company preparing for ISO audit.

Default theme for MVP: **Light mode**.

Dark mode is out of scope for phase 1 unless explicitly requested later.

## Branding

The application is branded for RECAFCO.

- Company name: RECAFCO
- Company website: https://recafco.com/
- Full system name: RECAFCO AuditFlow ISO
- Short system name: AuditFlow ISO
- Tagline: Internal ISO Audit System
- Company logo path: `apps/web/public/recafco-logo.png` (served as `/recafco-logo.png`). Note: `public/brand/` currently holds only `.gitkeep`, so `/brand/recafco-logo.png` 404s — always reference `/recafco-logo.png`.

Logo usage:

- Login page: RECAFCO logo in a white outlined rounded-square container above the `Sign in` heading (see Login Page below)
- Sidebar: compact RECAFCO logo with `AuditFlow ISO`
- App header: optional small logo or text identity
- Loading screen: centered logo with system name
- Empty states: logo may be used lightly, but do not overuse it

Do not use placeholder logos, generic SaaS branding, random icons, or unrelated illustrations as the main product identity.

The app should feel like a RECAFCO internal system, not a commercial product being sold to the public.

## Login Page (Unit 66.14)

The login page follows an approved two-panel reference and is intentionally the one place that uses large type and photography.

- Files: `apps/web/src/app/(auth)/login/page.tsx` + `login.module.css` (all styles scoped; login palette in `--login-*` custom properties on the page root — do not move these into `globals.css`).
- Hero photo: tablet showing the RECAFCO "Internal audit" checklist (replaced the binder photo 2026-12-15; same file path, same 1145×1374 size), centred crop (`object-position: 50% 50%`).
- Desktop: two-column grid; photo column = min(53vw, 0.88 × viewport height + 40px) so the photo is never cropped under the branding on wide/short screens; spare width goes to the form side (form column centred, width clamp(480px, 58vh, 660px)). Left: hero photo (`/images/auditflow-login-hero.webp`) in a 20px-inset, 28px-radius panel with white text branding bottom-left (red accent bar, **AuditFlow** ISO, *RECAFCO Internal ISO Audit System*). The subtitle size is tied to the title (`--hero-title-size` × 0.385, nowrap), so it always fits within the "AuditFlow ISO" width (~98%). Right: uncarded, left-aligned form column (max 576px), no logo above "Sign in" (removed 2026-12-17; the form is vertically centred), copyright centered under the column.
- Brand red for the login CTA: `#E10112` (hover `#C4000F`). Inputs: white, 1px `#9C9FA8` border, 8px radius, red focus ring.
- Font: Inter variable (self-hosted `/fonts/inter/`, OFL), registered as a login-only family so the app's global font is unchanged.
- Sizing uses `clamp(min, vh, max)` so the page fits one screen from 1280×720 to 1920×1080 without scrolling.
- ≤900px: stacked layout — compact photo banner (no overlay text; it collides with the photo's printed title) and a centered form, which starts with a text brand block (red left rule, **AuditFlow** ISO + "RECAFCO Internal ISO Audit System") so the identity stays visible on tablets and phones.
- Copyright "© <year> RECAFCO": the year comes from the browser at runtime (`useSyncExternalStore`, null server snapshot), so the prerendered build never freezes a year and hydration never mismatches.
- No language switcher (phase 1 is English-only), no registration, no social login, no extra marketing content.

## Visual Direction

- Professional enterprise SaaS workspace
- ISO/QHSE and document-control focused
- Inspired by Teamwork-style project navigation
- Clean white and soft-gray surfaces
- Strong left navigation
- Department/task-list secondary sidebar
- Large central workspace
- Optional right-side detail drawer
- Clear status badges
- Compact readable tables and task rows
- Subtle borders and shadows
- Minimal gradients
- No glassmorphism
- No childish illustrations
- No excessive animation
- No overuse of bright colors
- No AI-looking decorative dashboard cards

The design should support heavy daily use by ISO/QHSE users, department managers, staff, and auditors/viewers.

## Colors

All components must use CSS variables. Do not hardcode hex values inside components.

| Role | CSS Variable | Value |
| --- | --- | --- |
| Page background | `--bg-base` | `#F8FAFC` |
| Surface | `--bg-surface` | `#FFFFFF` |
| Surface muted | `--bg-muted` | `#F1F5F9` |
| Surface subtle | `--bg-subtle` | `#F8FAFC` |
| Primary text | `--text-primary` | `#0F172A` |
| Secondary text | `--text-secondary` | `#334155` |
| Muted text | `--text-muted` | `#64748B` |
| Disabled text | `--text-disabled` | `#94A3B8` |
| Brand red | `--brand-red` | `#DC2626` |
| Primary accent | `--accent-primary` | `#2563EB` |
| Accent hover | `--accent-hover` | `#1D4ED8` |
| Accent soft | `--accent-soft` | `#DBEAFE` |
| Sidebar background | `--sidebar-bg` | `#064E5F` |
| Sidebar active | `--sidebar-active` | `#0E7490` |
| Sidebar text | `--sidebar-text` | `#ECFEFF` |
| Sidebar muted text | `--sidebar-muted` | `#A5F3FC` |
| Border | `--border-default` | `#E2E8F0` |
| Border strong | `--border-strong` | `#CBD5E1` |
| Error | `--state-error` | `#DC2626` |
| Error soft | `--state-error-soft` | `#FEE2E2` |
| Warning | `--state-warning` | `#D97706` |
| Warning soft | `--state-warning-soft` | `#FEF3C7` |
| Success | `--state-success` | `#16A34A` |
| Success soft | `--state-success-soft` | `#DCFCE7` |
| Info | `--state-info` | `#2563EB` |
| Info soft | `--state-info-soft` | `#DBEAFE` |

## Status Badge Colors

Use consistent badge styles across tasks, documents, evidence, checklist items, and NCR/CAPA.

| Status Type | Visual Style |
| --- | --- |
| Draft / Not Started | Gray badge |
| In Progress | Blue badge |
| Under Review / Submitted | Amber badge |
| Approved / Completed / Closed | Green badge |
| Rejected | Red badge |
| Overdue / Critical | Red badge with stronger emphasis |
| Archived / Cancelled | Muted gray badge |

Do not create random colors for each page. Status colors must remain consistent across the system.

## Typography

| Role | Font | Variable |
| --- | --- | --- |
| UI text | Geist Sans or Inter | `--font-sans` |
| Code/mono | Geist Mono | `--font-mono` |

Typography rules:

- Use clear enterprise typography.
- Page titles should be strong but not oversized.
- Tables and task rows should be compact and readable.
- Avoid decorative fonts.
- Avoid large marketing-style hero typography inside the app.

## Border Radius

| Context | Class |
| --- | --- |
| Inline / small UI | `rounded-md` |
| Buttons | `rounded-lg` |
| Cards / panels | `rounded-xl` |
| Modals / overlays | `rounded-2xl` |
| Pills / badges | `rounded-full` |

## Component Library

Use shadcn/ui on top of Tailwind CSS.

Use Lucide React icons.

Components from `components/ui/` are protected generated UI primitives.

Do not directly modify generated shadcn/ui primitive files unless explicitly instructed.

Build feature-specific components outside `components/ui/`.

Prefer composition over modifying base UI primitives.

## Main App Layout

The main authenticated app should use a professional enterprise workspace layout:

- Fixed left primary sidebar
- Top header
- Optional secondary sidebar for project/task-list navigation
- Large central workspace
- Optional right drawer for details, comments, file metadata, or activity

### Left Primary Sidebar

Contains:

- RECAFCO logo
- AuditFlow ISO short name
- Dashboard
- ISO Workspaces
- Tasks
- Documents
- Audit Checklist
- Evidence
- NCR/CAPA
- Notifications
- Reports
- Settings/Admin, only for authorized roles

Sidebar behavior:

- Fixed on desktop
- Collapsible on smaller screens
- Active item clearly highlighted
- Use Lucide icons only
- Keep labels short and professional

#### Current implementation — RECAFCO sidebar (Unit 67)

One shared component for every role: `apps/web/src/components/app-sidebar.tsx`, state in `lib/sidebar-context.tsx`.

- Charcoal `--nav-bg` (#222327), active item RECAFCO red `--nav-active` (#DA1D29) rounded 8px with white text/icon, inactive text `--nav-text` (#E1E3E8) / icons `--nav-icon` (#C4C6CD), hover `--nav-hover`, dividers/tree lines `--nav-divider`. Never reuse the legacy teal `--sidebar-*` tokens for the sidebar — other pages still use them for avatars/accents.
- Brand: official logo in a 56×50 white rounded box + "AuditFlow ISO" 20px bold white. Width 264px desktop; 76px icon rail when collapsed (persisted in localStorage, labels via `title`/`aria-label`); below 1024px an overlay drawer (`min(300px, 85vw)`) opened from the header button, closed on navigation/backdrop/close button.
- Rows 46px, 15px Inter (500 inactive / 600 active), 19px Lucide outline icons.
- Order for every role (Unit 77; Notifications removed in Unit 81 — the header bell is the entry point; items a role cannot access are simply absent): Dashboard, ISO Workspaces, Reports → divider → **Admin Settings** group (User Management, Departments, System Health, System Errors) with tree guides. Admins: the group header links to /admin/settings and a separate chevron expands/collapses. Super User: same group titled **Administration** (not a link) with only User Management + Departments. The group auto-expands when a child route is opened; the active child is highlighted red.
- Unit 69: Tasks, Documents and Issues & Actions (and the restricted-role "My Tasks") are no longer main-navigation items for any role. Their pages and URLs still work (dashboard and notification links); inside a workspace they are the workspace tabs. Do not re-add them to the sidebar.
- Grouping is presentation only — each item keeps its original role gate (see architecture.md → Sidebar Navigation Grouping).
- Profile block pinned to the bottom (`--nav-profile`): pink initials avatar, real name, human-readable role (`lib/role-label.ts`: Super Admin / Super User / IT Admin / … / Normal User), chevron opens an upward menu with email + Sign out. The nav list scrolls independently.

### Top Header

Current implementation (Unit 67): white 72px bar (64px < 1024px) — sidebar toggle, divider, page title (26px bold), optional page slot; right side: optional page slot, connection warning, notification bell with unread badge, pink initials avatar + chevron menu (name, email, role, Sign out). Pages inject controls with `<HeaderSlot side="left|right|title">` (`title` replaces the plain page title — used by individual workspace pages for the breadcrumb/identity, Unit 69) (`components/header-slot.tsx`, a portal) instead of rendering their own page header. Breadcrumbs, global search and quick-create are not implemented.

Original guidance — contains:

- Breadcrumbs
- Current page/project title
- Global search
- Quick create button
- Notification bell with unread count
- User profile menu

Header must remain clean. Do not overload it with too many actions.

### Secondary Sidebar

Used inside ISO workspace/project pages.

Contains department/task-list sections such as:

- All Lists
- ISO Certificates
- MR/ER Appointment
- QHSE Policy
- Quality Objectives
- MR ISO Files
- QHSE Management System
- HR
- ICT
- Estimation & Tendering
- Purchasing & Stores
- Civil Engineering Contracts
- Operation/RMC Production
- Maintenance
- Technical Design & QC
- Project Site
- ISO Forms

The secondary sidebar should feel similar to Teamwork-style task-list navigation but customized for ISO document and audit readiness structure.

## Page Layout Patterns

### Dashboard Layout

Dashboard should show:

- Overall audit readiness percentage
- Department readiness cards
- My assigned tasks
- Pending evidence
- Overdue tasks
- Documents pending review
- Open NCR/CAPA
- Recent activity timeline

Dashboard design rules:

- Use compact KPI cards
- Use readable charts only if useful
- Avoid decorative graphs that do not help audit readiness
- Use clear drill-down links
- Show urgent/overdue items clearly

### Super Admin Dashboard Layout (Unit 67)

Only users holding SUPER_ADMIN (`features/dashboard/super-admin-dashboard.tsx`); every other role keeps its existing dashboard. Approved reference: RECAFCO-Dashboard-v4.

- Page background `--dash-bg` (#F5F6F8), white cards with 1px `--dash-border`, 12px radius, no shadows; Inter (`.font-brand`). Content padding 32px desktop.
- Header (via HeaderSlot): "Dashboard" title, "All workspaces" scope label (static — see progress-tracker Open Questions; hidden < 1280px), green live dot + "Updated Xm ago", refresh icon.
- KPI row: Active workspaces, Open tasks, Awaiting review, Overdue tasks, Open issues, Expired files (+ "N expiring"). 6 across when the content area ≥ 1000px, 3×2 below, 2×3 on phones; compact type when the row < 1240px. Amber/red number + tinted icon box only when the value warrants it. Cards keep their existing links (expired → /action-center?type=EXPIRY).
- Row 2 (≥ 1100px content): Requires Attention (~68%) | right column (~32%) with Task status (doughnut, flexes to fill) above My work. Stacks below.
- Requires Attention (Unit 77, replaces the Action Center card): see "Dashboard Requires Attention" below. (Former Action Center card: "Priority first" sort (Priority first / Due date / Workspace), underline tabs All/Tasks/Approvals/Documents/Issues/Expiry (red text + 3px red underline when active; Expiry count badge red-tinted). Table Item | Workspace | Status | Action, 56px rows, max 6 rows, footer "Showing 1–N of M" + "View all actions" (keeps ?type= for Documents/Expiry). Status = compact pill with dot (Expired red, Overdue red, Expiring soon/Under review/Pending approval/Awaiting verification/No members amber, Unassigned gray). Never tint whole rows.) Retired in Unit 77.
- Task status: SVG ring (164px, 15px stroke, 3px gaps) — To do `--chart-todo`, In progress `--chart-progress`, Awaiting review `--chart-review`; Rejected/Cancelled appear only when non-zero. Centre = Open tasks KPI.
- My work: Assigned to me, Awaiting my review, Pending approvals (scrolls to Requires Attention, where approvals are listed per workspace), Overdue (mine) — 48px rows, right-aligned values.
- Workspace health: full width, 3–5 rows by viewport height, most urgent operationalStatus first, columns Workspace | Status | Open tasks | Awaiting review | Overdue | Issues | Expired files | Members | Last updated (Kuwait "23 Jun 2026" + time) + chevron; whole row opens the workspace. "View both/all N workspaces" link.
- The Business Activity / Notifications feed is not shown on this dashboard (data and routes unchanged).

### Super User Dashboard (Unit 79)

Approved reference: RECAFCO-Super-User-Dashboard. Component: `SuperAdminDashboard variant="super-user"` (only SUPER_USER without SUPER_ADMIN).

- Header: "Dashboard" + "All workspaces" scope select (folder icon, chevron); right: green dot + "Live" (or "Offline"), "Updated …", refresh, divider, avatar. Below 1280px the scope select appears above the KPIs.
- Content starts with six KPI cards (Active workspaces, Open tasks, Awaiting review, Overdue tasks, Open issues, Expired files + "N expiring").
- Row 2: "Needs attention" (count badge, sort select Priority first / Highest count / Workspace name; columns Item · Workspace · Count (centred) · Action + chevron; red/amber tinted icons, neutral gray for setup rows; red "Review files") | right column: Task status (136px donut, legend beside it) above My work (2×2 grid with thin dividers, 14px labels, right-aligned counts).
- Row 3: Workspace health (workspace icon by name, status pill, metric columns, last updated date + time, chevron; "All workspaces →"; truncation note when more workspaces exist).
- Row 4: tabbed card "Business activity | Notifications n" (red underline on the active tab; "View all →" per tab); activity rows = avatar, **actor** + phrase + "in {workspace}", item chips (×n), relative time, chevron.

### Attachment renewal modal (Unit 83)

File: `features/file-attachments/renewal-modal.tsx`, opened by the renewal (↻) button on an attachment card (task drawer and the legacy list). It replaces the inline renewal form, which appeared at the top of the Attachments section.

- **Placement and size:** centered dialog rendered into `document.body` (portal) at `z-[60]`, above the task drawer (`z-[45]`). Backdrop `rgba(16,24,40,0.5)`, 560px max width, 14px radius, max height = viewport − 24/48px with a scrolling body. On phones the footer buttons stack.
- **Content:**
  - header: red-tinted ↻ icon, "Upload renewal", original name and a close icon;
  - "Current file" box: file name, validity, expiry status chip;
  - info line "The existing file will be preserved in renewal history.";
  - fields: display name (optional), validity period, reminder before expiry;
  - drop zone / file picker, then the selected file name and size;
  - progress bar and inline error;
  - footer: Cancel, then the red "Upload renewal" button.
- **Defaults are inherited from the file:**
  - a standard validity period is copied as is;
  - a legacy "Custom" validity gets the nearest standard period ("Suggested from the previous validity"), never "No Expiry". The user must tick "I confirm the renewed file's validity: …" before uploading, and changing the period clears that confirmation;
  - the reminder setting is copied. A legacy 15/30/60/90 value is offered as "Keep current" and sent as is. A file with no reminder setting defaults to "Keep current (30 days before)" and is sent without a reminder value, so it keeps the monitor's 30-day window instead of being reduced to 14;
  - the old expiry date is never reused; the server calculates the new one from today.
- **Upload behaviour:**
  - the Upload button stays disabled until an allowed file is chosen (and, for legacy validity, the confirmation is ticked);
  - the upload runs over XHR with a progress bar, and duplicate submissions are blocked;
  - during an upload, Escape, the backdrop, Close and Cancel do nothing, and focus stays in the dialog;
  - errors appear inside the modal and the chosen file is kept for a retry.
- **After success:** the modal closes, a toast confirms the renewal, and the renewed file takes the old card's place in the list, so the drawer keeps its position. Focus moves to the renewed card. Dismissing the modal returns focus to the ↻ button.
- **Renewal history:** a file's history is its chain of `renewedFromId` predecessors. The old matching showed a renewed file's old version under every never-renewed card.

### Header notification center (Unit 81)

File: `features/notifications/notification-bell.tsx`, rendered by `components/app-header.tsx` on every authenticated page, between the page's header-slot controls (e.g. Refresh) and the profile menu.

- Bell 36×36 icon button; badge RECAFCO red (`--dash-accent`) with a 2px white ring, hidden at 0, "99+" above 99. Count from the shared `UnreadCountProvider` (never shown while unknown).
- Dropdown: 420px wide, right-aligned under the bell on ≥640px; fixed full-width (8px inset) under the header on phones; max height min(620px, viewport − header − 24px), body scrolls.
- Heading "Notifications" + red "N unread" chip; "Mark all as read" (red text, disabled at 0); preferences icon (opens the existing preferences drawer; focus returns to the bell on close).
- Filters: All / Unread (pill tabs, dark active pill).
- Groups: Today / Yesterday / Earlier (Kuwait calendar day).
- Row: category icon in a tinted circle (`TONE` from notification-ui), title (bold when unread), message (2 lines), meta line = expiry chip ("Expired 14 Dec 2026", "1 day left", "N days left"; red ≤7 days, amber otherwise) · workspace name · relative time; red unread dot; unread rows tinted #FFF8F8. Clicking marks the notification read and opens its deep link (exact task file / document / issue).
- States: skeleton while loading; error ("Notifications could not be loaded" + Retry — never presented as an empty inbox); empty ("No notifications yet" / "You're all caught up" for Unread); "Load older notifications" for paging.
- Footer: "View all notifications →" opens /notifications (full history page).

### Notifications (Unit 78)

Files: `app/(app)/notifications/page.tsx`, `features/notifications/{notification-ui.tsx,notification-preferences-drawer.tsx,empty-inbox-illustration.tsx}`. Approved references: RECAFCO-Notifications-Inbox / -Empty / -Preferences.

- Page background #F3F4F6, 30px padding. Header (shared): "Notifications" title; right: Refresh (icon + text, neutral), Preferences (white, 1px #DDE0E5 border, sliders icon), divider, avatar. Unit 81: the header bell is shown on this page too and carries the unread count; there is no sidebar entry any more.
- Toolbar: 50px search "Search notifications" (clear X), "All workspaces" folder select (+ "General (no workspace)"), right-aligned white "Mark all as read" with double-check icon (inbox-wide; tooltip says so).
- Register: white card, 15px radius, 1px #E0E2E6, faint shadow. Tabs 66px: All · Unread n (gray pill) · Critical n (soft-red pill) | separator | Tasks · Documents · Issues · Expiry · Requests; active = #E51B23 text + 3px underline. Right: sort "Newest first / Oldest first".
- Day headings 50px on #F5F6F8 (Today / Yesterday / "Monday, 14 December 2026", Kuwait). Rows ~78px grid: unread dot (10px red) | 44px tinted icon square | title (600 when unread) + Critical chip (#FCE7E9 / #C51B28, alert icon) / message (2-line clamp) | folder + workspace (or General / Workspace unavailable) | 12-hour time | action text + arrow (red for critical) | ⋯ menu. Unread rows tinted #FDF6F7. Icon tones: red expired, amber expiring/requests/issues/returned, purple document review, blue tasks, green approvals, slate mentions, gray other.
- Footer: "Showing n notifications" + "Load more notifications".
- Empty inbox (only when the inbox has no records at all): full-height white card, local SVG illustration (tray, sheets, red bell), "No notifications yet", description, red "Notification preferences" button; the header then shows only Refresh. Filtered results use compact states ("No unread notifications / You're all caught up.", "No critical notifications", "No matching notifications" + Clear filters).
- Preferences drawer: right side, 600px (full width on phones), dim backdrop, sticky header (soft-red sliders tile, "Notification preferences" / "Personal settings", X), scrolling body ("In-app notifications" + six rows: 46px gray icon square, title, description, 54×30 switch — red #E51B23 on, #B8BFC8 off), gray "Always show critical alerts" card with a locked switch and an explanation, scope note, collapsible "Alerts on this device", sticky footer Cancel (white) + Save preferences (red; disabled until changed; "Saving…").
- Mobile: toolbar stacks; tabs scroll inside the card; sort moves under the tabs; rows stack with workspace/time and the action under the message.

### Dashboard Requires Attention (Unit 77)

File: `features/dashboard/requires-attention.tsx` — shown on the Super Admin and elevated dashboards (the roles whose dashboards carry per-workspace rows). Restricted/department dashboards keep their personal attention list.

- White card, title "Requires Attention" + neutral total badge (sum of the row counts; tooltip says it is not a count of unique tasks/files), "Grouped by workspace".
- Compact table: Attention required (30px tinted icon square — red for expired files / overdue tasks / overdue issues, amber for everything else — + label) | Workspace | Count (tone-coloured, right-aligned) | Action (label + chevron). One row per workspace × category; never one row per task. Rows ordered by category severity, then count, then workspace.
- First 8 rows, then "Show all" / "Show fewer" in place (no separate page).
- Below 640px: three columns — workspace moves under the label, Action becomes a chevron-only link (full accessible label kept).
- File counts load separately: "Checking file expiry…" row while pending; on failure an inline red notice with Retry (file rows are omitted, never shown as 0).
- Empty: green check + "Nothing requires attention in your workspaces."
- Actions: Review files / Review expiry dates / Review tasks / Assign users / Review approvals / Review documents / Review issues; "Add members" and "Assign department" only for users with project.update, otherwise "View members" / "View workspace".

### Super User / Elevated Dashboard ("Operations Control Center") Layout

(Applies to Super User and other elevated roles; Super Admin uses the layout above since Unit 67.)

Order, top to bottom, sized to minimize scrolling on a 1920x1080 desktop:

1. Header (title, subtitle, Live/Offline + "Updated Xm ago", refresh icon).
2. KPI row — 6 compact cards, one row at `xl:` (≥1280px): Active Workspaces, Open Tasks, Awaiting Review, Overdue Tasks, Open Issues, Expiring/Expired Files.
3. Requires Attention — full width (Unit 77; same component as the Super Admin dashboard). KPI "Expiring / Expired Files" links to the File Expiry report.
4. Workspace Health (2/3 width) + My Work (1/3 width), side by side — uses `items-start` on the row so a short table (e.g. one workspace) or a short task list is never stretched to match its taller sibling; this is what prevents a large blank area inside the shorter card.
5. Business Activity / Notifications (tabbed, full width) — activity tab capped at 5 items, "View all" link to the relevant page for the full feed.

Any card whose row uses CSS Grid must set `items-start` unless equal-height stretching is genuinely wanted — the default `align-items: stretch` is what causes short cards to reserve blank space next to a taller sibling.

### ISO Workspaces Listing Layout (Unit 68)

`/workspaces`, same design for every role. Files: `app/(app)/workspaces/page.tsx` (data, realtime, filters, actions, modals), `features/workspaces/workspace-listing.tsx` (views), `features/workspaces/workspace-visuals.ts` (icon + health presentation). Uses `.font-brand` (Inter) and `--dash-*` surfaces on `--dash-bg`; page heading comes from the shared header ("ISO Workspaces"), with an sr-only `<h1>`.

- **Summary strip** — one white 12px-radius surface, 68px tall at ≥ 860px container width (stacks below): Total workspaces | Open tasks + "(N of M workspaces[ · K unavailable])" | Needs attention + breakdown + chevron. Values come from the loaded `/workspaces` collection (the user's accessible scope): open tasks = Σ `metrics.openTasks`; Needs attention = workspaces whose `operationalStatus` is CRITICAL, NEEDS_ATTENTION or SETUP_REQUIRED (breakdown names each kind). Clicking it toggles the "Requires attention" filter. Label and supporting text sit inline at ≥ 1400px and stack under it on narrower strips (never truncated mid-number).
- **Toolbar** (one row on desktop, wraps on small screens): search (425px max), "All statuses" select (All / Health: Requires attention, Critical, Needs attention, Setup required, In progress, Healthy, Inactive / Lifecycle: Active, Archived / Contains: overdue tasks, open issues, docs under review), sort select (Most open tasks — default, Needs attention, Recent activity, Name). Selects are native `<select>`s overlaid on styled 40px buttons. Right: Grid/List segmented toggle (selected = `--dash-red-soft` + red icon) and red "New workspace" button (`project.create` only).
- **Grid view (default on every visit, not persisted)** — 4 columns at ≥ 1300px container width, 3 at ≥ 900, 2 at ≥ 560, 1 below; 18px gaps. Card (~145px): 52px name area (icon 36px pastel box + 16px semibold name that wraps, never truncated + three-dot menu) / three metrics `Open tasks | Approved documents | Open issues` (22px values, 13px labels, separators; 12px labels on cards < 360px) / 40px footer (`--ws-footer-bg`) with owner icon, "Owner", name and the health badge. The name link is stretched over the whole card; the menu sits above it.
- **List view** — table inside a 12px-radius card: Workspace (39%) | Open tasks | Approved documents | Open issues | Owner | actions | chevron; 40px header on `--dash-table-head`, 43px rows; "Workspace" and "Open tasks" headings are sort buttons with `aria-sort` and an arrow on the active one. Non-zero counts semibold, zeros secondary. Whole row opens the workspace; the menu cell stops propagation. Scrolls horizontally inside its card below ~700px.
- **Health presentation** (from the backend status engine only): Critical → red badge, `--ws-crit-border` card border / row tint + 3px red inset accent; Needs attention → amber (`--ws-attn-*`); Setup required → amber, or the critical tone when its reasons include an ERROR-severity reason (e.g. expired files); Inactive/Archived → neutral badge; Healthy / In progress → no badge. Badge tooltip + sr-only text list the engine's reasons (e.g. "3 files expired"). Open tasks / Open issues values take the amber/red tone of their related reasons.
- **Unavailable data** → em dash for every metric and an "Unknown" neutral badge; sorted after all known values; never shown as 0.
- **Workspace icons** — deterministic name (then department) keyword map → Lucide icon + tone (`--tone-{amber,lavender,blue,teal,rose,gray}-{bg,fg}`); unmatched workspaces get a gray folder. No DB field.
- **Menu** — portalled, fixed-position (never clipped, flips upward near the viewport bottom), Escape/outside click closes. Items: Open workspace (everyone); Edit, Archive/Reactivate (elevated + `project.update`); Edit access, Delete (SUPER_ADMIN / IT_ADMIN) — the same rules as before Unit 68.
- States: skeleton cards/rows while the first load runs (no zeros), error panel with Retry, "No workspaces yet" (+ New workspace if allowed) / "not added to any workspace", "No matching workspaces" with "Clear search and filters", and a "Showing N of M · Clear filters" line while filters are active.

### ISO Workspace Layout

Header:

- Workspace/project name
- Status
- View tabs:
  - Overview
  - List
  - Table
  - Board
  - Pages
  - Documents
  - Checklist
  - Evidence
  - NCR/CAPA
  - Activity

Main content:

- Task rows (root tasks only — subtasks rendered inside task detail panel)
- Drag handle (`⠿`, `ChevronsUp`/`ChevronUp`/`ChevronDown`/`ChevronsDown` icons) — visible only in manual-order / All / no-search mode
- Assignee pill
- Status badge
- Priority badge
- Attachment count
- Comment count
- Subtask count
- Due date
- Add task row

### Workspace Overview Layout (Unit 69)

Files: `features/workspaces/workspace-overview.tsx` (panels, header identity, switcher), wired in `app/(app)/workspaces/[id]/workspace-client.tsx`. Applies to every workspace and role; uses `.font-brand` (Inter) and the `--dash-*` tokens on `--dash-bg`.

- **Header** (shared AppHeader title slot): "ISO Workspaces" breadcrumb link › workspace icon (same keyword map as the listing) + name (26px bold) + chevron = workspace switcher (lists only GET /workspaces results, search when > 8, navigates to /workspaces/:id) | ● Active/Archived, visibility (Private / Department / Organization), Elevated access pill (lavender) or workspace role chip, department name at ≥ 2xl. Right slot: ● Live + "Updated …" (Overview only). Chips collapse progressively below lg/xl; on phones only icon + name remain.
- **Tab bar** (white, 68px, full-bleed under the header): Overview, Tasks, Documents, Issues & Actions, Members (members/elevated only), Activity — outline icons, active = RECAFCO red text/icon + 3px red underline; scrolls horizontally on small screens. Right: red "Quick add" (same items/gates as before; hidden when the user has none; Add Task hidden while All Lists is selected) and a 40px outline gear for workspace settings.
- **Grid**: two columns at ≥ 1000px container width (≈60:40, `1.52fr / 1fr`), 55:45 between 900–1000px, single column below; 20px gaps; 14px-radius white cards with 62px headers. Order (also mobile order): Needs attention, Task summary, Recent activity, Workspace details.
- **Needs attention**: one row per backend status-engine reason (counts are the engine's; expiry = per file attachment) — order: expired files, overdue (high priority, then other), [members: your overdue tasks], expiring files, unassigned, awaiting review, pending approval (managers), returned, overdue issues, issues awaiting verification, open issues, documents under review, [members: open tasks assigned to you], setup items (No department / inactive department / no operational members, each with a "Setup required" badge). Unknown future reasons are still listed. Each row: 36px tinted icon box, 16px text, right-aligned action + arrow; on cards < 480px the action drops under the text. Header badge only for Critical / Needs attention. Archived → archived note; no reasons → "Everything is up to date".
- **Task summary**: ring (168px, 18px stroke) from `metrics`: To do = open − in progress − awaiting review − returned, In progress, Awaiting review, Returned (only when > 0), Completed (`--chart-completed`); centre = sum = `metrics.totalTasks` (approved, non-reference, top-level; cancelled excluded; pending-approval count noted under the legend). Footer: open tasks / overdue tasks. "View tasks" opens Tasks in All Lists.
- **Recent activity**: latest 5 entries from the overview API, 56px rows, 30px round icons joined by a vertical connector, actor (semibold) + action + item (semibold), Kuwait "25 Jun" date (full date/time tooltip). "View all" → Activity tab. Empty: "No recent activity."
- **Workspace details**: Controlled documents (overview.documents; Upload only with documents.create/elevated when none exist, else View documents), Issues & actions (overview.ncrCapa), Team (members total, operational/view-only split when they differ, two-name preview; Manage for managers, View members otherwise, nothing if the Members tab is hidden).
- Loading: four skeleton cards; error: card with Retry; stale realtime data: slim banner with Refresh.
- All task-count actions open the Tasks tab in **All Lists** so results match the workspace-wide counts; "Review files" uses the existing `openExpiryReview` (file-granular review).

There is still no "Quick Links" section and no long member list on the Overview.

### Workspace Tasks Tab Layout (Unit 70)

Files: `features/workspaces/workspace-tasks-ui.tsx` (progress, expiry summary, status/priority/expiry cells, filter tab, table chrome) wired in `app/(app)/workspaces/[id]/workspace-client.tsx`. Same for every role; `.font-brand` + `--dash-*` tokens on `--dash-bg`.

- **Task-list panel** (236px, `--ws-panel-bg`, right border; full-width block above the table below 1024px): "Task lists" + 32px outline plus (task-list creation, `canCreateTaskList`), pinned **All lists** (Layers icon, total count), then each list (keyword icon — certificate→Award, audit→ClipboardCheck, risk→ShieldAlert, …, fallback ListChecks; count chip). Selected = `--dash-red-soft` background, red text/icon, 3px red left accent; hover-only three-dot menu (Rename, Move up/down, Delete list for Super Admin). The list scrolls (max 42vh) without overlapping the sections below.
- **List progress**: 128px ring (`RingChart`, centre "NN%" / "Complete"), green completed vs gray remaining; legend Completed, To do (+ In progress / Awaiting review / Returned when > 0). Eligible = loaded rows of the selected scope that are approved, non-reference and not cancelled (the workspace-metrics rule); excluded rows are listed ("Not counted: 1 reference"). Search and table filters never change it. No eligible tasks → "No tasks yet".
- **Expiry dates**: clickable tinted rows for expired files (red), expiring soon (amber) and missing dates (soft amber) with file counts for the selected scope; clicking opens the file-granular review with that filter and keeps the current list/All lists scope. No concerns → "No attached files to track." or "N attached files, all with valid expiry dates."
- **Header**: 44px red-tinted list icon + 24px bold list name (+ description) + list three-dot menu (managers); right: search (with working "/" shortcut), sort select (Manual order default), red "Add task" (in All lists it first asks which list).
- **Table card** (white, 14px radius): status filter tabs with count badges (active red text + underline + red badge; wrap to a second line when narrow) and "Expiry: All" select (file counts per scope) on the right; then a 46px light-gray header and ~53px rows: drag handle (only when manual ordering is enabled), Title (+ Reference / Pending approval / Returned / Rejected tags, comment/subtask counts), [Task list in All lists], Status pill, Priority bars, Assignee avatar (soft lavender initials; dashed "Unassigned" for assigners), Due date, Expiry status (Valid/Expired/Expiring soon badges, amber calendar for Missing), Expiry date, Days left (green/amber/red), Created, Updated (date + muted time), always-visible three-dot. Rows are not tinted by status. The table scrolls horizontally inside its card when the width cannot fit every column. The row-actions column is sticky to the card's right edge (solid background, soft left shadow) so "…" is always reachable; headings and day counts may wrap to two lines.
- **File expiry review** (expiry filter ≠ All): same card; banner "File expiry review — one row per attached file", breakdown chips (All lists), "Back to tasks"; one row per attachment with File, Linked task, Task list, Expiry status, Expiry date, Days left, Uploaded by, Created and View / Download / Renew / Create renewal task actions; 3px left accent by status.
- No row checkboxes (no selection or bulk actions exist). Quick add is hidden on the Tasks tab (its actions exist in the panel/toolbar and in the other tabs).

### Workspace Documents Tab Layout (Unit 71)

Files: `features/workspaces/workspace-documents-tab.tsx`, `features/workspaces/documents-empty-illustration.tsx` (inline SVG, red folder + sheets + upload badge; no external asset). `.font-brand` on `--dash-bg`, 32px side padding.

- **Heading**: "Workspace documents" (26px bold) + "Controlled documents and official records for {workspace}". Right: Bulk upload (white outline) + Upload document (red) when the user has `documents.create`; in the empty, error and no-access states the right side is Refresh + divider + "All documents" instead. On this tab the shared Quick add becomes a white outlined (secondary) button.
- **Register card** (white, 16px radius): toolbar — search "Search by document name or ID" (300ms debounce, server `search` covers title and document number), "All statuses" select (stored workflow statuses + a separate computed "Expired (approved, past expiry date)"), "All types" select (DOCUMENT_CATEGORIES → server `category`), Refresh icon, divider, "All documents" (`/documents?workspaceId=…`). Table (44px header, ~72px rows): Document (32×40 file-type badge PDF/DOC/XLS/PPT/IMG/other from the latest version's file name / MIME type + title + document number), Type, Version (`v{versionNumber}`), Status pill (Approved green, In review amber, Draft/Archived gray, Rejected red), Owner (soft lavender initials — two letters for single-word names — + name), Expiry date (red + "Expired" / amber + "Expiring soon" using the existing approved-document rule: past expiry / within 30 days; the stored status is never replaced), Updated (sortable header, newest first by default), and one pinned cell with Download (only with `documents.download`, uses the authorised `/documents/:id/download`) + "…" menu (Open document, Download latest version, Copy link). The pinned cell sticks to the card's right edge with a divider when the table scrolls sideways. Footer: "N documents" (or "X of Y documents match" + Clear filters, pagination when > 50) | paperclip "Attach supporting files to tasks." + "Go to tasks".
- **Empty workspace** (only when an unfiltered load returned 0 and nothing failed): white card containing a dashed drop zone (#CBD0D7 on #F8F9FA, 14px radius) with the illustration, "Add your first document", "Drag and drop a document here, or choose a file from your device." and Bulk upload + Upload document; dropping a file opens the existing upload form with that file pre-selected (same extension/size checks; title and other metadata still required). Below: "Supporting files — Attach these to the relevant task." + Go to tasks. Read-only users see "No controlled documents have been uploaded to this workspace." with no buttons and no drop handling.
- Separate states: skeleton rows while loading, "No matching documents" + Clear search and filters, error card with Retry, and a no-access card on 403 (no names or counts shown).

### Task Details Panel (Unit 72)

Files: `features/workspaces/task-detail-panel.tsx`, `features/file-attachments/file-attachment-section.tsx` (`variant="cards"`), `components/file-type-icon.tsx`, `components/task-badge-select.tsx` (`size="lg"`).

- **Placement**: white side panel, full viewport height. ≥1280px it docks (`html[data-task-dock="open"]` → `--app-dock-w: clamp(480px, 36vw, 680px)`; header and content give up that width, no scrim) so the task table stays usable; below 1280px, and when expanded (max 1120px), it overlays with a light scrim. Escape / close keep the list, search, filters and scroll.
- **Header** (60px): panel icon + "Task details" (15px semibold); previous / "N of M" / next (positions come from the visible filtered rows, or the expiry-review file rows), divider, expand (md+), "…" menu, close. 34px icon buttons, #747C89-ish icons, #F0F2F5 hover.
- **Title row**: task title 27px / 650; pencil (edit permission only). Right: status control (38px, 9px radius, status tint + icon + chevron: Completed = #E3F5EC / #198C70 filled check) and priority control (#F0F2F5, bars icon). Read-only users see the same pills without chevrons.
- **Fields**: Assignee · Due date · Task list — 13.5px labels, 42px white shells (#DDE0E5 border, 9px radius); 3 columns from a 540px panel, 2 from 340px, else 1 (container queries). Due date shows "Set due date" when empty, red when overdue, clear button; it is never mixed with file expiry.
- **Description**: 16px heading; "Add a description..." with pencil when editable; pre-wrapped text otherwise. Dividers: 1px #E5E7EB.
- **Attachments**: "Attachments" 18px + neutral count badge (current files) + red "Attach file" (paperclip); "Store official records in **Documents ↗**" opens the Documents tab. One white card per attachment (11px radius, #DDE0E5 border, 14×12px padding, 10px gap, no shadow): folded-corner extension icon (30px), filename 14.5px semibold (real file name with extension unless a distinct display name was given), metadata 12.5px "size • Uploaded d MMM yyyy by name • Validity X", expiry line 13px with calendar icon — Expired (#C51B28) / Expires … · n days left (amber) / Valid until (green) / Expiry date not set (amber) — then a divider and "Reminder n days before expiry". Actions 30px: Download, Edit, Renew, divider, Delete (red hover); each with tooltip + label, shown only when permitted. Deep-linked file: red border + 3px red-soft ring, scrolled into view. Renewed files stay under "n previous versions".
- **Task history**: 27px gray icon circles on a 1px connector; "Last modified", recorded activity ("Status changed by X" + "From → To" + reason), "Created by X"; Kuwait date-time right-aligned; first 4 + Created, then "View full history (n entries)".
- **Linked records** and **Comments** keep their existing functions as sections; the composer is pinned at the bottom (initials avatar in red-soft, "Add a comment or @mention someone...", 36px send button gray when empty, red when ready).
- **Table beside the docked panel**: Title, Status, Priority, Assignee, Due date + red chevron on the selected row; selected row #FDF2F3 with a 3px red inset accent; filter tabs All · My tasks · Unassigned · Overdue · In review + "More" (others); search, expiry and sort become compact controls; full columns return when the panel closes or expands.

### Workspace Issues & Actions (Unit 73)

Files: `features/workspaces/workspace-ncr-tab.tsx`, `features/workspaces/issues-empty-illustration.tsx`, `features/ncr-capa/raise-issue-drawer.tsx`.

- **Heading**: "Issues & corrective actions" (26px bold) + "Track issues, assign owners and verify corrective actions in {workspace}." Right: red Raise issue (populated, permitted users) or refresh + white "All issues" (empty / error). Quick add is the white secondary button on this tab.
- **Register card** (white, 16px radius, thin border): toolbar — 44px search "Search by issue or ID", "All owners" select, Overdue toggle (calendar icon + red count; pressed = red-soft), right: refresh, divider, "All issues" link. Status tabs (15px, red active text + 3px underline + red-soft count). Table: header #F8F9FB 48px; Issue (15px semibold title, 13.5px ID), Corrective action (2-line clamp, "Not defined yet" when empty), Owner (32px pastel initials / dashed Unassigned), status pill with dot (Open gray, In progress #EEEBFA/#6555A0, Waiting for information #FFF1D4/#96610A, Submitted #E7EFFA/#42668D, Verified #E5F5ED/#198C70, Returned rose, Closed gray, Overdue red-soft), Due date with red "N days overdue", chevron; ~64px rows, horizontal separators only. Footer "Showing all N issues" / "Showing X of N issues" + Clear filters.
- **Empty workspace**: large white card, centred SVG (red clipboard, checklist, magnifier with red warning, dotted background), "No issues in {workspace} yet" 26px, supporting line, one red Raise issue (read-only users see a neutral sentence instead).
- **Raise issue drawer**: right modal drawer, 620px max (full width on mobile), dim backdrop; header with red-soft warning tile, "Raise issue" 22px, "{workspace} workspace", close; scrollable form (15px semibold labels, 48px inputs / 112px textareas, 9px radius, #DDE0E5 borders); Owner + Due date two columns ≥640px; "More details" disclosure for type, priority, ISO clause, reference, department; Supporting files dashed drop zone (#F8F9FA, red "browse files"), selected-file list with remove/progress/errors; history note; sticky footer Cancel (white) + Raise issue (red). Partial-failure banner turns the footer into Done + Retry.

### Workspace Members (Unit 74)

Files: `features/workspaces/workspace-members-tab.tsx`, `add-member-drawer.tsx`, `workspace-members-ui.tsx`.

- **Heading**: "Workspace members" 26px + neutral count badge (explicit memberships) + "Manage access to tasks, documents and issues in {workspace}."; red "Add member" (user-plus) for membership managers. Quick add is secondary on this tab.
- **Register card**: 44px search "Search by name or email", "All roles" and "All departments" selects, right "Role guide" (book icon + chevron, toggles the guide). Table header #F8F9FB; rows ~66px: 42px pastel initials avatar, name 15.5px semibold + email 14px; department; system access neutral badge (#EEF1F4); workspace role in a 44px outlined control with role icon (Viewer eye, Member users, Manager shield-check, Owner crown in amber); actions Copy email | Remove (red hover). Privacy strip at the bottom (lock / building / globe tile + title + accurate access sentence).
- **Role guide**: white card, "Workspace roles" 20px, four columns ≥1280px (2 ≥640px, 1 below) with tinted icon tiles (Viewer #EEF1F4, Member #E7EFFA, Manager #EEEBFA, Owner #FFF1D4), plus a note that workspace roles never change system access.
- **Add member drawer**: 600px right modal drawer; header user-plus tile, "Add member", "{workspace} workspace"; Employee search list → selected card (avatar, name, email, Change); "Department | System access" read-only row; Workspace role radio cards (42px tinted icon tile, 16px title, 14px description, right radio; selected = #FDF4F5 + red border + red radio); lock reassurance line; sticky footer Cancel / red Add member.

### Reports — Report Center and dedicated reports (Unit 76)

Files: `app/(app)/reports/page.tsx` (Report Center), `app/(app)/reports/[report]/page.tsx`, `features/reports/*`.

- **Report Center**: "Report Center" 32px + subtitle; filter card (Reporting period select "This month | 1–16 Dec 2026" with Today / This week (Mon) / This month / This quarter / This year / Custom dates; Department incl. "No department (not linked)"; Workspace filtered by department; red Apply filters). "Available reports" + lock note "Reports only include workspaces you can access."; 3/2/1-column card grid in fixed order: ISO Compliance (red ShieldCheck), Task Performance (blue chart), File Expiry (amber CalendarClock), Controlled Documents (teal FileLock), Issues & Corrective Actions (purple ClipboardCheck), Audit Activity (gray History + search). Cards link with the applied scope; the Center itself loads no report data.
- **Scope**: lives in the URL (`period`, `from`, `to`, `dept`, `ws`) and is remembered for the browser session; the breadcrumb "Reports › Report Center" returns with the same scope.
- **Report layout (ReportShell)**: header breadcrumb in the HeaderSlot; 56px icon tile + title + "RECAFCO · Internal use only"; right: white Print, white Excel, red Export PDF (disabled until data is loaded; spinner while building; inline dismissible error). Applied-filter card (period · department · workspace + Edit filters inline panel). Sections are titled "Current snapshot" (right: "As of {date, time}") and "Period activity" (right: range).
- **States**: skeleton while loading; error card with Retry; forbidden card; explicit empty sentences — unavailable data shows "—", never 0.
- **File Expiry**: underline tabs Expired / Expiring soon / Valid / Missing expiry date with count pills; search "Search files or owners"; File list / By workspace segmented toggle; columns File name (type icon, name, "Task file · task"), Workspace, Responsible ("Unassigned"), Expiry date (sortable), Status dot pill, Actions (Open task → workspace Task Details with the file highlighted; Download). Renewal history table below.
- **Audit Activity**: same timeline table as the workspace Activity tab plus a Workspace column; type filter, search, Newest/Oldest; Load older/newer.
- **Print / exports**: print uses a portal `.report-print-root` (A4 landscape, `@media print` hides the app). XLSX = Summary sheet + one sheet per section; PDF = logo, title, scope, generated time, summary, tables with repeated headers, footer "RECAFCO · AuditFlow ISO · Internal use only" + "Page n of N".

### Workspace Activity (Unit 75)

File: `features/workspaces/workspace-activity-tab.tsx`.

- **Heading**: "Workspace activity" 26px + "Track changes to tasks, files and workspace settings in {workspace}." (members/viewers get a scope sentence). Right: white Refresh, red Export log (download icon).
- **Register card**: toolbar — 44px search "Search by person or item" (clear X), "All types", date ("All dates" / Today / Last 7 days / Last 30 days / "23 Jun 2026"), red "Clear filters" when filtering, right "Newest first / Oldest first". Header #F8F9FB: Time (sort chevron), Activity, Type, Item, Performed by, View. Kuwait-day group rows (chevron, "Thursday, 25 June 2026" 15.5px semibold, "N events" right). Event rows ~50px: 24h time (full timestamp tooltip), 30px pastel action circle on a 1px #DDE2E8 connector within the day (Created #E3F3EB/#198C70, Changed status #EEEBFA/#6555A0, Uploaded #E7EFFA/#42668D, Updated #FFF1D4/#96610A, Deleted/Removed #FCECEE/#C03A52, other #EEF1F4), type icon + label, item semibold (file name below for file events), actor avatar + name, "View ›". Footer "Showing N events" / "N matching events" + "Load older activity ⌄".

### Active Task List Selection Rule

The selected task list is preserved across all workspace operations. Selection changes only occur when:
- **No list has ever been selected** (initial workspace load): fall back to the first available list.
- **The selected list was deleted**: fall back to the next available list.
- **The workspace changed**: reset selection for the new workspace.
- **User explicitly clicks a different list**: switch to that list.

**Never reset the selection** on background refresh, realtime events, task creation, task updates, or task reorder. The authoritative rule is implemented via functional `setSelectedListId((currentId) => ...)` in `loadWorkspace` / `refreshWorkspaceQuiet`: if `currentId` exists and is still in the refreshed task list array, return `currentId`; otherwise fall back to `taskLists[0]?.id`.

### Task Reorder UX

Manual drag-and-drop ordering uses the HTML5 drag API:
- A `⠿` drag handle column appears at the left of each row when reorder is available.
- Dragging starts only from the handle cell; clicking the row still opens the task.
- The dragged row is visually faded (opacity 0.4). The drop target row shows a blue outline.
- On drop, `performReorder()` is called — one atomic request, optimistic update, instant rollback on failure.

Fallback three-dot menu actions (all four available when applicable):
- **Move to top** (`ChevronsUp`) — hidden for first row
- **Move up** (`ChevronUp`) — hidden for first row
- **Move down** (`ChevronDown`) — hidden for last row
- **Move to bottom** (`ChevronsDown`) — hidden for last row

Reorder is enabled only when: `taskFilter === 'all'`, `taskSort === 'manual'`, no active search, `canCollaborate`. A hint banner appears for collaborators when any of these conditions is not met.

### Pages and Sub-Pages Layout

Use a clean document editor style:

- Left tree for pages/sub-pages
- Center content editor/viewer
- Right metadata panel when needed

Each page should support:

- Title
- Content/body text
- Attachments
- Linked tasks
- Comments
- Activity history

### Document Library Layout

Use a professional file-management layout:

- Folder/category sidebar
- Document table/list
- Upload button
- Bulk upload button
- Search and filters

Document table columns:

- Document title
- Department
- Category
- Version
- Status
- Owner
- Uploaded by
- Review date
- Expiry date
- Last updated
- Actions

Actions:

- Preview/view if supported
- Download
- Upload new version
- Submit for review
- Approve/reject, only authorized users
- Archive, only authorized users

### Audit Checklist Layout

Use checklist/table layout:

- Department/category filter
- Checklist item title
- Responsible person
- Due date
- Evidence status
- Attached evidence count
- Reviewer
- Status
- Actions

Each checklist item should allow:

- Evidence upload
- Comment
- Submit for review
- Approve/reject
- Mark complete

### Evidence Review Layout

Use review-focused layout:

- Submitted evidence list
- Related checklist item
- Department
- Submitted by
- Submitted date
- File attachments
- Reviewer action
- Approval/rejection comment

Rejection should require a reason.

### NCR/CAPA Layout

Use action-tracking layout:

Tabs:

- Open
- In Progress
- Waiting Evidence
- Submitted
- Verified
- Closed
- Overdue

Table columns:

- Finding title
- Department
- Severity
- Responsible person
- Target date
- Status
- Evidence
- Verification
- Actions

NCR/CAPA detail page should show:

- Finding details
- Root cause
- Correction
- Corrective action
- Responsible user
- Target date
- Evidence attachments
- Verification notes
- Closure status
- Activity history

## Icons

Use Lucide React only.

Icon sizing:

- Inline icons: `h-4 w-4`
- Button icons: `h-5 w-5`
- Sidebar icons: `h-6 w-6`
- Empty state icons: `h-10 w-10` maximum

Do not mix filled icons, emoji icons, or unrelated icon libraries.

## Interaction Rules

- All destructive actions require confirmation.
- Upload progress must be visible.
- Failed upload must show a clear retry option.
- Bulk upload must show success/failure per file.
- Validation errors must be shown near the relevant field.
- Status changes must be clear and traceable.
- Approval/rejection actions must show confirmation.
- Rejection actions must require a comment/reason.
- Empty states must explain what to do next.
- Long lists must support search, filter, and pagination.
- Important actions must show success/error toast feedback.

## Responsive Rules

Desktop-first for MVP.

Must work properly on:

- Desktop monitor
- Laptop screen
- Tablet/basic mobile browser access

On smaller screens:

- Collapse primary sidebar
- Convert secondary sidebar into drawer
- Keep upload and task actions accessible
- Avoid horizontal overflow where possible
- Tables may switch to card-style rows where needed

## Accessibility Rules

- Maintain readable contrast.
- Buttons must have clear labels or accessible labels.
- Form inputs must have labels.
- Status should not depend on color alone.
- Keyboard navigation should work for core forms and modals.
- Avoid tiny click targets.

## Executive Dashboard Layout

For users with `dashboardExperience = EXECUTIVE`, the dashboard uses a simplified focused layout.

### Executive Sidebar

```
Dashboard (→ /executive-dashboard)
ISO Workspaces
Reports
```

(Unit 81: Notifications is no longer a sidebar item; use the header bell.)

Hidden from Executive sidebar: My Tasks, Admin Settings, System Health, System Errors, User Management, Departments (unless the account also holds a qualifying system-access role).

### Executive Dashboard Sections (Unit 66.2)

**Primary KPI grid** — 4 cards in `grid-cols-2 lg:grid-cols-4`:
- Active Workspaces
- Critical Issues
- Overdue Actions
- Expiring Files

**Secondary performance strip** (compact, 3-column):
- Awaiting Review
- Completion Rate
- Completed This Week

**Below the KPIs:**
- Organization Health (workspace-level health table)
- Compliance & Risk Summary + Department Performance (2-col grid)
- Recent Significant Activity

**Removed sections** (not shown in Executive Dashboard):
- Compliance Health KPI card
- Pending Decisions KPI card
- Executive Summary strip
- Requires Executive Attention panel
- Decisions Awaiting You panel

Backend API still returns these fields — they are simply not rendered in the UI.

## What Not To Build

Do not build:

- Public marketing homepage
- Public signup/pricing page
- Generic SaaS landing page
- Decorative AI-style analytics page
- CEO approval workflow in phase 1
- Arabic UI in phase 1
- Dark mode in phase 1 unless explicitly requested
- Overcomplicated animation-heavy interface
- Random placeholder brand identity
