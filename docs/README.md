# CEIT Connect Documentation Index

This folder holds both **current reference guides** for running and maintaining CEIT Connect and **historical records** from how the project was planned and built.

If you are new to the project, start with the root [README.md](../README.md) for a plain-language overview of what CEIT Connect does.

---

## Current reference documents

| Document | What it covers | Who it is for |
| --- | --- | --- |
| [PROGRESS.md](PROGRESS.md) | Current rollout status, summary of what is live on Dev and Prod, remaining open items, and a running history of shipped work. | Anyone checking project status or recent changes. |
| [BACKUP.md](BACKUP.md) | Step-by-step plain-language runbook for exporting a private database backup and running a local restore drill. | Project owners and council operators handling backups. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System specification: user roles, committees, modules, core rules, and approved design decisions. | Developers and reviewers checking how the system is supposed to behave. |
| [DATABASE.md](DATABASE.md) | Reference for PostgreSQL tables, columns, Row-Level Security (RLS) rules, database functions, storage buckets, and migrations. | Developers working on database queries, policies, or migrations. |
| [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) | Visual tokens, typography, layout patterns, shared components, and motion guidelines. | Developers and designers updating the user interface. |
| [GOTCHAS.md](GOTCHAS.md) | Manual settings that do not travel with code deploys (Google OAuth, Auth URLs, SMTP, email templates) and hard-won debugging lessons. | Maintainers setting up or troubleshooting Dev/Prod environments. |

For coding and security rules used by contributors and AI coding tools, see [AGENTS.md](../AGENTS.md) in the repository root.

---

## Historical records

These documents capture the phased plans, build steps, and verification checklists used while building CEIT Connect. They are kept as an audit trail of past decisions and tests — most are no longer active to-do lists, except for the final release checklist in [phase-5/PHASE-5-PLAN.md](phase-5/PHASE-5-PLAN.md), which is still active for the remaining final-release work.

| File or folder | What it covers | Status |
| --- | --- | --- |
| [PHASE-4-PLAN.md](PHASE-4-PLAN.md) | Original plan for Phase 4 (task engine, board, dependencies, and confidentiality UI). | Historical record (completed). |
| [PHASE-4B-PLAN.md](PHASE-4B-PLAN.md) | Original plan for Phase 4B (UI redesign, motion kit, account lifecycle, and hardening). | Historical record (completed). |
| `phase-3/` | Step plans and notes from Phase 3 (event engine and initial pages). | Historical record — do not modify. |
| `phase-4/` | Step plans and test checklists from Phase 4 (task engine and Kanban board). | Historical record — do not modify. |
| `phase-4b/` | Step plans and verification documents from Phase 4B. | Historical record — **read by automated tests**; do not delete, move, rename, or edit. |
| `phase-5/` | Step plans, release plan (`PHASE-5-PLAN.md`), and SQL verification scripts from Phase 5 (notifications, Web Push, Executive Dashboard, email alerts, backups, and Help). | Historical record — **read by automated tests**; do not delete, move, rename, or edit. |

> **Important for contributors:** Several Vitest contract tests read specific files inside `docs/phase-4b/` and `docs/phase-5/`. Keep the `phase-3/`, `phase-4/`, `phase-4b/`, and `phase-5/` folders untouched.
