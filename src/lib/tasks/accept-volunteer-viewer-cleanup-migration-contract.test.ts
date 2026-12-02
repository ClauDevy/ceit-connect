import { readFileSync, readdirSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath =
  "supabase/migrations/20261202130000_accept_volunteer_viewer_cleanup.sql";
const previousMigrationPath =
  "supabase/migrations/20261202120000_release_officer_invites_on_anonymize.sql";
const priorRestrictPath =
  "supabase/migrations/20261030120000_fix_confidentiality_task_guard.sql";

const rawMigration = readFileSync(migrationPath, "utf8");
const migration = rawMigration.replaceAll("\r\n", "\n");
const priorRestrict = readFileSync(priorRestrictPath, "utf8").replaceAll(
  "\r\n",
  "\n",
);

function extractSection(source: string, startMarker: string, endMarker: string) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

function withoutSqlComments(sql: string) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\r\n]*/g, " ");
}

function migrationTimestampPrefix(path: string) {
  const match = basename(path).match(/^(\d+)_/);
  expect(match).not.toBeNull();
  return match![1];
}

describe("accept-volunteer allowed_viewers cleanup migration contract", () => {
  it("uses a strictly later timestamp, LF endings, dollar quoting, and no session_user", () => {
    const filenames = readdirSync("supabase/migrations");
    expect(filenames).toContain(basename(previousMigrationPath));
    expect(filenames).toContain(basename(migrationPath));

    const previousPrefix = migrationTimestampPrefix(previousMigrationPath);
    const currentPrefix = migrationTimestampPrefix(migrationPath);
    expect(currentPrefix.length).toBe(previousPrefix.length);
    expect(BigInt(currentPrefix) > BigInt(previousPrefix)).toBe(true);
    expect(basename(migrationPath) > basename(previousMigrationPath)).toBe(true);

    expect(rawMigration).not.toContain("\r");
    expect(migration).not.toMatch(/\bE'/);
    expect(migration).not.toContain("session_user");
  });

  it("replaces only the three approved functions and leaves other guards untouched", () => {
    const codeOnly = withoutSqlComments(migration);
    const replacedFunctions = Array.from(
      codeOnly.matchAll(
        /create\s+or\s+replace\s+function\s+([a-z0-9_."]+)/gi,
      ),
      (match) => match[1].toLowerCase(),
    );
    const createdFunctions = Array.from(
      codeOnly.matchAll(/create\s+function\s+([a-z0-9_."]+)/gi),
      (match) => match[1].toLowerCase(),
    );

    expect(createdFunctions).toEqual([]);
    expect(new Set(replacedFunctions)).toEqual(
      new Set([
        "public.guard_task_access_writes",
        "public.restrict_assignee_task_updates",
        "public.accept_task_volunteer",
      ]),
    );
    expect(replacedFunctions).toHaveLength(3);
    expect(codeOnly).not.toContain("guard_task_assignee_writes");
    expect(codeOnly).not.toContain("log_task_activity");
    expect(codeOnly).not.toContain("create trigger");
    expect(codeOnly).not.toContain("drop trigger");
    expect(codeOnly).not.toContain("create policy");
  });

  it("keeps guard_task_access_writes strict for all other write paths", () => {
    const body = extractSection(
      migration,
      "create or replace function public.guard_task_access_writes()",
      "alter function public.guard_task_access_writes() owner to postgres;",
    );

    expect(body).toContain("security invoker\nset search_path = ''");
    expect(body).toContain(
      "v_trusted boolean := current_user = 'postgres'\n    and coalesce(v_writer, '') in (\n      'set_task_confidentiality',\n      'create_active_event_task',\n      'edit_active_event_task'\n    );",
    );
    expect(body).toContain("v_accept_volunteer_cleanup boolean := false;");
    expect(body).toContain("v_accept_volunteer_cleanup := current_user = 'postgres'");
    expect(body).toContain("and v_writer = 'accept_task_volunteer'");
    expect(body).toContain("and v_assignee_writer = 'accept_task_volunteer'");
    expect(body).toContain(
      "and new.is_confidential is not distinct from old.is_confidential",
    );
    expect(body).toContain("and pg_catalog.cardinality(v_new_viewers) = 0");
    expect(body).toContain("where viewer.user_id is null");
    expect(body).toContain("removed.user_id = any(new.assist_assignees)");
    expect(body).toContain("old.primary_assignees || old.assist_assignees");
    expect(body).toContain("if not v_trusted and not v_accept_volunteer_cleanup then");
    expect(body).toContain("errcode = 'CCP01'");
    expect(migration).toContain(
      "alter function public.guard_task_access_writes() owner to postgres;\nrevoke all on function public.guard_task_access_writes()\nfrom public, anon, authenticated;",
    );
  });

  it("adds only the narrow accept_task_volunteer branch to restrict_assignee_task_updates", () => {
    const oldBody = extractSection(
      priorRestrict,
      "create or replace function public.restrict_assignee_task_updates()",
      "alter function public.restrict_assignee_task_updates() owner to postgres;",
    );
    const newBody = extractSection(
      migration,
      "create or replace function public.restrict_assignee_task_updates()",
      "alter function public.restrict_assignee_task_updates() owner to postgres;",
    );
    const addedBranch = `    elsif v_writer = 'accept_task_volunteer' then
      if (
        pg_catalog.to_jsonb(new) - 'assist_assignees' - 'allowed_viewers'
      ) is distinct from (
        pg_catalog.to_jsonb(old) - 'assist_assignees' - 'allowed_viewers'
      ) then
        raise exception 'The volunteer acceptance writer attempted an out-of-scope task update.';
      end if;
      return new;\n`;

    expect(newBody).toContain(addedBranch);
    expect(newBody.replace(addedBranch, "")).toBe(oldBody);
    expect(migration).toContain(
      "alter function public.restrict_assignee_task_updates() owner to postgres;\nrevoke all on function public.restrict_assignee_task_updates()\nfrom public, anon, authenticated;",
    );
  });

  it("confirms accept_task_volunteer is the only migration writer setting that assignee marker", () => {
    const setters = readdirSync("supabase/migrations")
      .filter((name) => name.endsWith(".sql"))
      .flatMap((name) => {
        const sql = readFileSync(`supabase/migrations/${name}`, "utf8");
        const matches = sql.match(
          /set_config\(\s*'ceit_connect\.task_assignee_writer'\s*,\s*'accept_task_volunteer'/g,
        );
        return matches ? [{ name, count: matches.length }] : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    expect(setters).toEqual([
      { name: "20261027120000_task_assignee_locking.sql", count: 1 },
      { name: "20261029150000_task_rules.sql", count: 1 },
      { name: "20261202130000_accept_volunteer_viewer_cleanup.sql", count: 1 },
    ]);
  });

  it("removes p_user_id from allowed_viewers atomically and clears both markers", () => {
    const body = extractSection(
      migration,
      "create or replace function public.accept_task_volunteer(",
      "alter function public.accept_task_volunteer(uuid, uuid) owner to postgres;",
    );
    const assigneeSet =
      "perform pg_catalog.set_config(\n    'ceit_connect.task_assignee_writer', 'accept_task_volunteer', true\n  );";
    const accessSet =
      "perform pg_catalog.set_config(\n    'ceit_connect.task_access_writer', 'accept_task_volunteer', true\n  );";
    const assigneeClear =
      "perform pg_catalog.set_config('ceit_connect.task_assignee_writer', '', true);";
    const accessClear =
      "perform pg_catalog.set_config('ceit_connect.task_access_writer', '', true);";

    expect(body).toContain("volatile\nsecurity definer\nset search_path = ''");
    expect(body).toContain("errcode = 'CCB11'");
    expect(body).toContain(assigneeSet);
    expect(body).toContain(accessSet);
    expect(body).toContain(
      "allowed_viewers = pg_catalog.array_remove(\n        task_row.allowed_viewers, p_user_id\n      )",
    );
    expect(
      body.match(
        /perform pg_catalog\.set_config\('ceit_connect\.task_assignee_writer', '', true\);/g,
      ),
    ).toHaveLength(2);
    expect(
      body.match(
        /perform pg_catalog\.set_config\('ceit_connect\.task_access_writer', '', true\);/g,
      ),
    ).toHaveLength(2);

    const taskUpdates = Array.from(
      body.matchAll(/update\s+public\.tasks\b[\s\S]*?;/gi),
    );
    expect(taskUpdates).toHaveLength(1);
    const updateMatch = taskUpdates[0];
    const updateSql = updateMatch[0];
    const updateStart = updateMatch.index ?? -1;
    const updateEnd = updateStart + updateSql.length;

    const setClauseMatch = updateSql.match(/\bset\b([\s\S]*?)\bwhere\b/i);
    expect(setClauseMatch).not.toBeNull();
    const setClause = setClauseMatch![1];
    expect(setClause).toMatch(
      /assist_assignees\s*=\s*pg_catalog\.array_append\(\s*task_row\.assist_assignees\s*,\s*p_user_id\s*\)/i,
    );
    expect(setClause).toMatch(
      /allowed_viewers\s*=\s*pg_catalog\.array_remove\(\s*task_row\.allowed_viewers\s*,\s*p_user_id\s*\)/i,
    );

    const assigneeSetIdx = body.indexOf(assigneeSet);
    const accessSetIdx = body.indexOf(accessSet);
    const exceptionIdx = body.indexOf("\nexception\n");
    const normalAssigneeClearIdx = body.indexOf(assigneeClear);
    const normalAccessClearIdx = body.indexOf(accessClear);
    const exceptionAssigneeClearIdx = body.lastIndexOf(assigneeClear);
    const exceptionAccessClearIdx = body.lastIndexOf(accessClear);

    expect(assigneeSetIdx).toBeGreaterThan(-1);
    expect(accessSetIdx).toBeGreaterThan(-1);
    expect(exceptionIdx).toBeGreaterThan(updateEnd);
    expect(assigneeSetIdx).toBeLessThan(updateStart);
    expect(accessSetIdx).toBeLessThan(updateStart);
    expect(normalAssigneeClearIdx).toBeGreaterThan(updateEnd);
    expect(normalAccessClearIdx).toBeGreaterThan(updateEnd);
    expect(normalAssigneeClearIdx).toBeLessThan(exceptionIdx);
    expect(normalAccessClearIdx).toBeLessThan(exceptionIdx);
    expect(exceptionAssigneeClearIdx).toBeGreaterThan(exceptionIdx);
    expect(exceptionAccessClearIdx).toBeGreaterThan(exceptionIdx);

    expect(migration).toContain(
      "alter function public.accept_task_volunteer(uuid, uuid) owner to postgres;\nrevoke all on function public.accept_task_volunteer(uuid, uuid)\nfrom public, anon, authenticated;\ngrant execute on function public.accept_task_volunteer(uuid, uuid)\nto authenticated;",
    );
  });
});
