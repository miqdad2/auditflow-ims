# Architecture Context

## Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Frontend | Next.js + TypeScript | Main web application, dashboards, project views, document library, task UI |
| UI | Tailwind CSS + shadcn/ui + Lucide React | Professional internal workspace UI |
| Backend | NestJS + TypeScript | API, business logic, permissions, workflows, notifications, audit logs |
| Database | PostgreSQL | System of record for users, projects, tasks, documents, checklists, comments, notifications, audit logs |
| ORM | Prisma | Type-safe database access and migrations |
| Auth | Custom username/email + password auth | Internal company authentication |
| File Storage MVP | Local server storage | Store uploaded ISO documents, evidence files, and attachments |
| File Storage Future | MinIO | S3-compatible private object storage for company server deployment |
| Queue Future | Redis + BullMQ | Background reminders, scheduled notifications, file processing |
| Deployment | Local first, company server later | Development locally, later deploy to internal server/VM |

## System Boundaries

- `apps/web/` — Next.js frontend application. Owns UI screens, routing, components, forms, dashboard views, and client-side interactions.
- `apps/api/` — NestJS backend application. Owns API routes, authentication, RBAC, business workflows, reminders, notifications, audit logs, and file upload handling.
- `packages/db/` — Prisma schema, migrations, generated client, and database utilities.
- `packages/shared/` — Shared TypeScript types, enums, validation schemas, constants, and permission definitions.
- `uploads/` — Local file storage directory for MVP. Must not be committed to git.
- `context/` — Project context files, system documentation, workflow notes, architecture decisions, and progress tracker.

## Storage Model

- **PostgreSQL** stores metadata, relationships, permissions, statuses, activity logs, audit logs, notifications, comments, document versions, checklist items, and user assignments.
- **Local file storage** stores physical uploaded files for the MVP.
- **MinIO later** stores physical uploaded files when moved to company server.
- **Database must never store large file binaries.** Only metadata and file paths/keys are stored in PostgreSQL.

## Auth and Access Model

- Every user signs in using company email or username and password.
- Passwords must be securely hashed.
- Users belong to one or more roles.
- Users may optionally belong to a department.
- Access is controlled using role-based permissions.
- Every sensitive mutation must enforce authentication and permission checks in the backend.
- Frontend guards are only for user experience; backend checks are mandatory.
- Audit logs must record important mutations.

## Primary Roles

- `SUPER_ADMIN` — Full system access.
- `IT_ADMIN` — User, role, system configuration, and technical administration.
- `ISO_MANAGER` — Full ISO workspace, audit checklist, document approval, and NCR/CAPA control.
- `QHSE_USER` — Manage ISO tasks, documents, evidence, checklist items, and corrective actions based on permission.
- `DEPARTMENT_MANAGER` — Review department tasks, documents, evidence, and corrective actions.
- `DEPARTMENT_USER` — Upload files, update assigned tasks, comment, and submit evidence.
- `AUDITOR_VIEWER` — Read-only access to approved documents, approved evidence, and audit readiness views.
- `STAFF` — Basic assigned-task access.

## Main Data Domains

### Users and Access

- Users
- Roles
- Permissions
- Departments
- Sessions or auth tokens

### ISO Workspace

- ISO projects
- Task lists
- Pages
- Sub-pages
- Tasks
- Subtasks
- Comments
- Activity events

### Document Control

- Documents
- Document versions
- Document categories
- File attachments
- Review dates
- Approval statuses

### Audit Readiness

- Audit checklists
- Checklist items
- Evidence submissions
- Evidence reviews
- Department readiness status

### NCR / CAPA

- Findings
- Root cause records
- Corrective actions
- Verification notes
- Closure records

### Notifications

- Notifications
- Reminder rules
- User notification states

### Audit Logs

- Entity type
- Entity ID
- Actor
- Action
- Before value
- After value
- Timestamp
- IP/user agent where available

## Core Status Models

### Task Status

- `TODO`
- `IN_PROGRESS`
- `WAITING_REVIEW`
- `COMPLETED`
- `REJECTED`
- `CANCELLED`

### Document Status

- `DRAFT`
- `UNDER_REVIEW`
- `APPROVED`
- `REJECTED`
- `ARCHIVED`

### Evidence Status

- `MISSING`
- `SUBMITTED`
- `APPROVED`
- `REJECTED`

### NCR/CAPA Status

- `OPEN`
- `IN_PROGRESS`
- `WAITING_EVIDENCE`
- `SUBMITTED`
- `VERIFIED`
- `CLOSED`
- `REJECTED`
- `OVERDUE`

### Priority

- `LOW`
- `MEDIUM`
- `HIGH`
- `CRITICAL`

## Invariants

1. Backend permission checks are mandatory for every mutation.
2. Uploaded file binaries must not be stored in PostgreSQL.
3. Every uploaded file must have a database metadata record.
4. Every document version must remain traceable after replacement.
5. Approved documents cannot be physically deleted by normal users; they can only be archived.
6. Evidence approval/rejection must create an audit log entry.
7. NCR/CAPA closure must require verification by an authorized ISO/QHSE or department manager role.
8. Frontend must not invent statuses that do not exist in shared enums.
9. API input must be validated before business logic runs.
10. No module may bypass the audit log for important ISO-related state changes.
11. Build must pass before a feature is marked complete.
12. The MVP must run locally with PostgreSQL and local file storage without requiring paid cloud services.
13. RECAFCO branding must be used consistently in the UI and must not be replaced with generic SaaS branding.

## Executive Dashboard and Workspace Visibility

The system supports a dedicated Executive Dashboard experience controlled by two User fields:

- `dashboardExperience: STANDARD | EXECUTIVE` — controls which dashboard is shown at login and which sidebar items appear.
- `workspaceVisibilityMode: SELECTED | ALL` — controls workspace scope for executive users.

### ALL Workspace Visibility

When `workspaceVisibilityMode = 'ALL'`:
- `WorkspacesService.findAll()` returns all workspaces (no membership filter) — same as elevated role scope.
- `WorkspacesService.assertWorkspaceAccess()` allows access to any workspace — equivalent to VIEWER-level access.
- `DashboardService.getExecutiveSummary()` aggregates all active workspaces globally.
- New workspaces are automatically visible — no manual assignment required.

ALL visibility does NOT grant:
- Elevated system roles (SUPER_ADMIN, SUPER_USER, etc.)
- Permission to create, edit, or delete tasks, documents, or issues.
- Admin Settings, System Health, System Errors, or User Management access.
- Permanent-delete authority.

Backend authorization is always enforced. `assertWorkspaceAccess` with ALL mode grants read access only; all mutation endpoints independently require specific permissions that Normal Users do not hold.

### Executive Sidebar

Users with `dashboardExperience = EXECUTIVE` see: Dashboard → ISO Workspaces → Reports (Unit 81: notifications via the header bell for every role).
Technical admin items (Admin Settings, System Health, System Errors) are only shown when the same account separately has SUPER_ADMIN or IT_ADMIN system access roles.

## Sidebar Navigation Grouping and App Shell (Unit 67)

- The authenticated shell (`app/(app)/layout.tsx`) is one shared layout for all roles: `SidebarProvider` (collapsed rail persisted in localStorage + mobile drawer state) → `AppSidebar` + `AppHeader` + `<main>`. Offsets come from CSS variables `--app-sidebar-w` / `--app-header-h` on `.app-shell` so sidebar, header and content always move together.
- Sidebar visibility rules are unchanged from before Unit 67: base list by tier (EXECUTIVE / ELEVATED / DEPT / restricted), (the Action Center entry was removed in Unit 77), User Management for SUPER_ADMIN + IT_ADMIN + SUPER_USER, Departments for SUPER_ADMIN + SUPER_USER, Admin Settings / System Health / System Errors for SUPER_ADMIN + IT_ADMIN. Unit 67 only regroups the admin-type links under one expandable group; it grants nothing. Backend guards remain the authority.
- Pages contribute header controls through `HeaderSlot` portals rather than their own headers, keeping page state local.
- Unit 69: Tasks, Documents and Issues & Actions were removed from the main navigation for every role (presentation only — routes, APIs and links unchanged). The header gained a `title` slot; on `/workspaces/:id` the plain title is screen-reader only and the page renders its breadcrumb/identity there. The workspace page is keyed by workspace id (`app/(app)/workspaces/[id]/page.tsx`), so switching workspaces remounts it and no state from the previous workspace survives.
- Shared `components/ring-chart.tsx` is the single doughnut implementation (dashboard open-task chart and workspace task summary).
- Unit 76 (Reports): `ReportCenterService` adds read-only `GET /reports/{options,compliance,file-expiry,task-performance,documents,issues,audit-activity}` beside the unchanged `/reports/overview`. All scope comes from ReportsService's existing role-tier builders (wsWhere/taskWhere/docWhere/ncrWhere); URL department/workspace ids are validated and can only narrow it. Snapshot = live state at request time (no stored history); period = recorded timestamps / audit events in [from, to), Kuwait days. Print, XLSX and PDF are generated in the browser by in-house writers (no dependencies, no external services) from the same authorised responses; exports never include storage paths.
- Unit 80 (release blockers): dashboard aggregation covers every authorised active workspace — preview limits live only in the UI. `getWorkspaceStatusRows` runs a fixed number of queries and returns compact per-workspace rows incl. `reviewFiles` (classifyFileExpiry); no `take` caps on dashboard / executive / reports workspace lists. Task review and approval eligibility is defined once in `tasks/task-review-eligibility.ts` and used by both the workflow (changeStatus, approval) and the dashboards' personal `myWork`. `/admin/settings` is SUPER_ADMIN / IT_ADMIN only. Expiry notifications dedup per file and honour an unread legacy notification that names the same (unambiguous) file.
- Unit 79 (Super User dashboard): `GET /dashboard/overview` accepts an optional `workspaceId` (validated, must exist, existing `assertWorkspaceAccess`) that narrows every workspace-dependent query and leaves personal ones personal; the Super User dashboard is the Super Admin dashboard component in a `super-user` variant, so both share data sources and rules. Its activity panel reads the authorised `/reports/audit-activity` feed (no new activity source) and groups rows for display only.
- Unit 78 (Notifications): notifications stay per-recipient rows (no change to Notification). New `NotificationPreference` (userId PK → users, `disabledGroups text[]`, opt-out; additive migration 20261216000000) holds personal in-app preferences; `NotificationsService.create()` skips optional groups the recipient disabled, always delivers critical (severity ERROR/CRITICAL), and fails open if the lookup errors. Group mapping lives in `notifications/notification-groups.ts` (stored categories unchanged). `GET /notifications?paged=1` adds recipient-scoped server-side filtering and keyset paging with inbox-wide counts; workspace names are resolved only for workspaces the reader can currently see (`WorkspacesService.visibleWorkspaceWhere`, the rule findAll always used). File-expiry notifications carry the attachment id in their deep link and dedup per file. Frontend unread count has one source (`lib/unread-count-context.tsx`) shared by sidebar, header and the page. Device-level alert settings (pop-ups, sound, desktop, quiet hours) remain in localStorage and are labelled as such. Email is unaffected.
- Unit 81 (Automatic expiry monitoring + header notification center): `modules/expiry-monitor/ExpiryMonitorService` runs the expiry scan inside the API process — once ~20 s after start-up (catch-up; `EXPIRY_MONITOR_STARTUP_DELAY_SECONDS`) and then every `EXPIRY_MONITOR_INTERVAL_MINUTES` (default 60, minimum 5, `0`/`off` disables). No user session is needed. Concurrency: in-process flag + PostgreSQL `pg_try_advisory_xact_lock` (a second API process skips). Scope: current (not superseded) TASK attachments with an expiry date on tasks that are not CANCELLED, are APPROVED and whose workspace is not ARCHIVED; controlled documents with status APPROVED/UNDER_REVIEW, not archived. Milestones (day math = `classifyFileExpiry`): 30, 14, 7, 1 day(s) before expiry and EXPIRED — only the current milestone is sent (no back-fill), and only milestones inside the file's own reminder setting (`reminderDays` 7 → 7/1/expired, 14 → 14/7/1/expired, none/legacy → 30-day window; documents 30). EXPIRED is always sent. Recipients (active users who can access the workspace, checked with `WorkspacesService.assertWorkspaceAccess`): file → uploader, task assignee, workspace owner, workspace OWNER/MANAGER members; document → owner, workspace owner/managers; critical milestones (1 day, EXPIRED; severity ERROR) also go to active SUPER_ADMIN and ISO_MANAGER users system-wide. Persistent de-duplication without a schema change: each reminder's deep link carries `reminder=<milestone>-<expiry yyyy-mm-dd>`; a reminder is skipped when the recipient already has a notification in that category with that exact link, read or unread (`NotificationsService.createAndReport(..., dedupByDeepLink)`), so reading never causes re-creation, while a changed expiry date starts a new series and a renewal (old file superseded) stops it. An unread file-specific notification from the old manual check counts as already sent. `POST /file-attachments/expiry-check` (elevated only) now runs the same scan. `ExpiryMonitorService.dryRun()` applies the same rules without the lock and without writing; `apps/api/src/scripts/expiry-dry-run.ts` (→ `dist/scripts/expiry-dry-run.js`) runs it over a `default_transaction_read_only=on` connection to estimate the first production scan. Read state changes emit `notification.read_state` (ids only) to the reader's own room so all their tabs re-sync; the unread count also re-syncs on reconnect, window focus and every 60 s. No migration.
- Unit 77 (Action Center removal): the standalone Action Center UI (`/action-center`, `features/business-actions/*`) is retired; `/action-center` server-redirects (`?type=EXPIRY|EXPIRED_FILE|EXPIRING_FILE` → `/reports/file-expiry`, anything else → `/dashboard`). The dashboard no longer calls `/business-actions/preview` (an unscoped, elevated-only global detection). Its replacement, Requires Attention, reads only data the user is already authorised for: `workspaceStatusRows` from `/dashboard/overview` and the file-granular `/reports/file-expiry` (same population and classifyFileExpiry rule as the workspace expiry review). Actions deep-link with `/workspaces/:id?attention=<kind>`, which the workspace page applies once through its existing Overview action handlers (expiry review on All Lists, task filters on All Lists, Documents status filter, Issues overdue/status filter, Members tab, assign-department dialog when the user can manage the workspace). The `business-actions` API module is retained unchanged (no frontend consumer; elevated-only; it never sent notifications or ran on a schedule); its acknowledgement history (`BUSINESS_ACTION:*` audit-log rows, including Noted/N/A with reasons) stays in `AuditLog` and still appears in workspace Activity. Noted/N/A never suppressed detection (UI-only state), so nothing is reactivated.
- Unit 75 (Activity): `GET /workspaces/:id/activity?paged=1` adds keyset-paginated, filtered reads of the existing AuditLog rows (same role tiers; read-only; no new tables or writes). Days, times, date filters and export timestamps use Asia/Kuwait; stored UTC timestamps are untouched. The UI de-duplicates only by event id. CSV export is generated in the browser from the same authorised endpoint, capped at 5,000 rows.
- Unit 74 (Members): presentation-only. Membership data stays loaded by the workspace page (GET /workspaces/:id/members, refreshed by the workspace.member.* socket events); the tab calls the existing add / PATCH role / impact / DELETE endpoints, which enforce MANAGER/OWNER/elevated rights and write MEMBER_ADDED / MEMBER_UPDATED / MEMBER_REMOVED audit entries. No call touches /users, so system roles, departments and other workspaces are never changed by membership operations. System access is displayed with the existing primaryRoleLabel mapping.
- Unit 73 (Issues & Actions): presentation-only. The workspace register reads `GET /ncr-capa?workspaceId=` once (server applies workspace access and role visibility) and filters/sorts/counts client-side so counts match the rows. Creation reuses existing endpoints in sequence — `POST /ncr-capa`, then `PATCH /ncr-capa/:id` for the corrective action, then `POST /ncr-capa/:id/attachments` per file — with follow-up retries bound to the created id (never a second create). Detail, assignment, submission, verification, return and closure remain in `NcrDetailPanel`. The global `/ncr-capa` page and its `CreateNcrModal` are unchanged.
- Unit 72 (Task Details): presentation-only. The panel keeps every existing endpoint and rule (PATCH /tasks/:id, PATCH /tasks/:id/status with confirmation, approval endpoints, comments, activity, linked records, task attachments, renew, metadata, delete, download). Docking uses a CSS variable on the app shell (`--app-dock-w`, set via `html[data-task-dock]`), not a layout change per page. Previous/next only walks the collection already loaded and authorised for the table; in expiry review it walks the file-granular rows, so each step targets one attachment. `FileAttachmentSection` has an opt-in cards variant; other entity types keep the default list. Attachment changes in the panel trigger the page's existing reloads (tasks + /file-attachments/expiring) so counts stay file-granular.
- Unit 71 (Documents tab): the register reads only controlled documents (`GET /documents?workspaceId=&search=&status=&category=`); task attachments are never counted or shown there. "Expired" is computed client-side with the existing dashboard/report rule (status APPROVED and expiryDate < now; expiring = within 30 days) — when filtering by it the client requests status=APPROVED (up to 100) and narrows by date. `UploadDocumentModal` gained an optional `initialFile` (drag-and-drop) that runs the same extension/size validation; the submit path, metadata and server validation are unchanged. The workspace listing's portalled menu is now a generic `ActionMenu`.
- Unit 70 (Tasks tab): the workspace-scoped `GET /file-attachments/expiring?workspaceId=` dataset (one row per non-superseded attachment on a top-level task, already classified EXPIRED / EXPIRING_SOON / VALID / MISSING_EXPIRY_DATE) now also loads while the Tasks tab is open and feeds the Expiry dates summary; list scoping is client-side by `task.taskList.id`, exactly as the review table does, so summary counts always equal review rows. Task creation from All lists passes an explicit `createTaskListId` (list picker) instead of the `__ALL__` placeholder.

## Workspace Task List Selection Model

The active task list selection is a frontend state variable (`selectedListId`) preserved across all workspace operations.

**Initial selection**: on first workspace load, `selectedListId` is null → fall back to `taskLists[0]?.id`.

**Preservation rule** (applied on every workspace refresh via `loadWorkspace`/`refreshWorkspaceQuiet`):
```typescript
setSelectedListId((currentId) => {
  if (currentId && (currentId === ALL_LISTS_ID || ws.taskLists.some((tl) => tl.id === currentId))) return currentId;
  return ws.taskLists[0]?.id ?? null;
});
```

**Stable callbacks**: `loadWorkspace`, `refreshWorkspaceQuiet`, `loadTasks`, `debouncedRefreshWorkspace` do NOT capture `selectedListId` in their closure dep arrays. They read current values via `selectedListIdRef.current` (a ref that is updated on every render). This is required because socket event handlers are registered **once** at socket connect time; stale closures would otherwise capture the initial `null` value and reset the selection.

**Stale response guard in `loadTasks`**: after the API responds, `loadTasks` checks `selectedListIdRef.current !== listId` and discards the response if the user switched lists while the request was in flight.

**Background refresh**: `refreshWorkspaceQuiet` does not call `setLoading(true)` — no loading spinner during realtime-triggered workspace refreshes.

**`ALL_LISTS_ID` sentinel** (`'__ALL__'`, added for the expiry review fix): a second valid value for `selectedListId`, meaning "every task list in this workspace" rather than one specific list. It is truthy, so it satisfies every existing `if (selectedListId)`/`if (listId)` guard without modification, and is explicitly exempted from the preservation rule's `.some()` membership check (shown above) so it survives realtime workspace refreshes exactly like a real list ID would. `loadTasks()` omits the `taskListId` query param entirely when `selectedListId === ALL_LISTS_ID` — `GET /tasks?workspaceId=` (no `taskListId`) already returns every root task across all lists in that workspace; no backend change was needed. Drag-and-drop reorder (`isReorderEnabled`) is explicitly disabled in this mode, since reordering is inherently per-list. Selected via a pinned "All Lists" row above the per-list sidebar nav, and forced automatically by `openExpiryReview()` (Workspace Status "Review" row / workspace "Files" pill) so a workspace-wide expiry count always lands on a view showing every matching file, not just whichever single list happened to be selected.

**File-granular vs. task-granular expiry data — do not conflate these two shapes:**
- `TaskSummary.fileExpiry` (`TasksService.attachFileExpiry`, `GET /tasks`) is **task-granular** — one summary per task, collapsed to that task's single *most urgent* file if it has several. This powers the normal task-row Tasks table (`expiryFilter === 'all'`) and must stay task-granular there; it deliberately does not represent "how many files," only "what's the worst case for this task."
- `ExpiryFileRow` (`FileAttachmentsService.getExpiringFiles`, `GET /file-attachments/expiring?workspaceId=`) is **file-granular** — one row per `FileAttachment`, no collapsing. This powers the dedicated expiry-review table (`expiryFilter !== 'all'`) so its row count always equals Workspace Status's file-granular `metrics.expiredFiles`/`expiringFiles` count exactly. A task with several expired files produces several rows here, one per file, with the same "Linked Task" value repeated — never hidden inside a single row.
- Both share the same classification logic (`apps/api/src/modules/tasks/file-expiry.util.ts`, `classifyFileExpiry()`) so status/day-math thresholds can't drift between the two views.
- Rule of thumb: **if a UI element claims to count "files," it must be built from `ExpiryFileRow`/`FileAttachment` rows, never from tasks** — this file/task unit mismatch was the exact bug fixed here (Workspace Status said "18 files expired," the old task-collapsed table showed only 3 rows for those 18 files spread across 3 tasks).

## Task Hierarchy Model

**Root task**: `parentTaskId = null`. Appears in the main workspace task table, global Tasks page, and all operational counts and metrics.

**Subtask**: `parentTaskId = parent task ID`. Displayed only inside the parent-task detail panel. Never appears as a top-level row.

**Recurrence children** (`recurrenceParentId` set, `parentTaskId = null`) are root tasks — visible in the main task table.

**Reference-only tasks** (`isReference = true`) are independent of hierarchy — they appear as root tasks when `parentTaskId = null`.

The following represent root tasks only (`parentTaskId: null`):
- Main workspace task table query (`GET /tasks` controller hardcodes `parentTaskId: null`)
- Frontend defensive filter: `data.filter(t => t.parentTaskId === null)` in `loadTasks()`
- Global Tasks page (both `/tasks` and `/dashboard/my-tasks`)
- Task list sidebar count badges (`_count.tasks` uses Prisma filtered count: `{ where: { parentTaskId: null } }`)
- Workspace overview work counts (open/overdue/completed) and myWork counts
- Dashboard KPI counts, reports counts, Action Center detection rules
- All filter/count badges in the workspace task table
- Reorder validation (`reorderTasks` queries `{ taskListId, parentTaskId: null }`)

Subtasks appear only in:
- Parent-task detail: `findOne` includes `subtasks` relation
- `task._count.subtasks` informational badge in task rows

The task-list delete guard (`_count.tasks`) counts ALL tasks (root + subtasks) for safety. Subtask deletion is blocked at the root-task level.

## Task Ordering Model

Tasks within a task list are ordered by `sortOrder` (integer, 0-based). Root tasks and subtasks each have independent `sortOrder` values.

**Root task ordering** (`parentTaskId: null`):
- `PATCH /task-lists/:id/tasks/reorder` accepts `{ orderedIds: string[] }` — all root task IDs for the list, in the desired sequence.
- Backend validates: no duplicates, no foreign IDs, no child IDs, complete coverage of all root tasks.
- `sortOrder` is updated atomically in a single Prisma `$transaction`.
- Frontend `performReorder()` sends only `parentTaskId === null` IDs, ensuring the payload matches backend expectations exactly.
- Realtime event `task.reordered` is emitted after commit. The caller must NOT supply `eventId` — `RealtimeService.emit()` auto-injects `randomUUID()` via `{ eventId: randomUUID(), occurredAt, ...payload }` spread.

**Subtask ordering**: Subtasks are ordered within their parent task context. They are not included in root-task reorder requests and must not be sent in `orderedIds`.

**RealtimeService eventId convention**: Every event emitted via `RealtimeService.emit()` receives a `randomUUID()` event ID automatically. Callers must not supply `eventId` in the payload object because the `...payload` spread comes after the generated UUID — a caller-supplied `eventId` would override the project-standard UUID. The frontend deduplication layer (`use-realtime-invalidation.ts`) relies on proper UUID format for TTL-based dedup.

## Future Integration Notes

- The system is separate from the maintenance system in phase 1.
- Future integration may connect maintenance work orders, vehicle inspections, asset records, purchase records, supplier records, and calibration records as ISO audit evidence.
- MinIO should replace local file storage when deployed to company server.
- Redis + BullMQ should be introduced for robust scheduled reminders and background processing after MVP.
