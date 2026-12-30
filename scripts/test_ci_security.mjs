import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";

function workflow(file) {
  const url = new URL(`../.github/workflows/${file}`, import.meta.url);
  return load(readFileSync(url, "utf8"));
}

for (const file of ["ci.yml", "dependency-audit.yml"]) {
  test(`${file} uses read-only jobs, pinned actions and no saved Git credentials`, () => {
    const { jobs, permissions } = workflow(file);
    for (const [id, job] of Object.entries(jobs)) {
      assert.deepEqual(job.permissions ?? permissions, { contents: "read" }, id);
      for (const step of job.steps) {
        if (!step.uses) continue;
        assert.match(step.uses, /@[a-f0-9]{40}$/, step.uses);
        if (step.uses.toLowerCase().startsWith("actions/checkout@")) {
          assert.equal(step.with?.["persist-credentials"], false, id);
        }
      }
    }
  });
}

test("npm checks the lockfile including development tools at moderate severity", () => {
  const url = new URL("../package.json", import.meta.url);
  const { scripts } = JSON.parse(readFileSync(url, "utf8"));
  const [npm, audit, ...options] = scripts["audit:dependencies"].split(/\s+/);
  assert.deepEqual([npm, audit], ["npm", "audit"]);
  assert.deepEqual(options.sort(), [
    "--audit-level=moderate",
    "--include=dev",
    "--package-lock-only",
  ]);
});

test("required CI and scheduled audits use the same blocking lockfile check", () => {
  const scheduled = workflow("dependency-audit.yml");
  assert.ok(scheduled.on.schedule.some(({ cron }) => cron));
  const jobs = [workflow("ci.yml").jobs.audit, scheduled.jobs["dependency-audit"]];
  for (const job of jobs) {
    assert.equal(job.if, undefined);
    const check = job.steps.find((step) => step.run === "npm run audit:dependencies");
    assert.ok(check, "Missing dependency audit");
    assert.equal(check.if, undefined);
    assert.ok(!check["continue-on-error"] && !job["continue-on-error"]);
  }
});
