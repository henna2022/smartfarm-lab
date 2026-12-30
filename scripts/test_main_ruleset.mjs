import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";

const read = (path) =>
  readFileSync(new URL(`../.github/${path}`, import.meta.url), "utf8");
const policy = JSON.parse(read("rulesets/main.json"));

function rule(type) {
  const rules = policy.rules.filter((rule) => rule.type === type);
  assert.equal(rules.length, 1, `Expected one ${type} rule`);
  return rules[0];
}

test("only main is protected against deletion and force pushes, without bypasses", () => {
  assert.ok(policy.name.trim());
  assert.equal(policy.target, "branch");
  assert.equal(policy.enforcement, "active");
  assert.deepEqual(policy.conditions, {
    ref_name: { include: ["refs/heads/main"], exclude: [] },
  });
  assert.deepEqual(policy.bypass_actors, []);
  rule("deletion");
  rule("non_fast_forward");
});

test("every path requires a fresh review by the repository owner", () => {
  const owners = read("CODEOWNERS")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split(/\s+/));
  assert.deepEqual(owners, [["*", "@henna2022"]]);
  const review = rule("pull_request").parameters;
  assert.equal(review.required_approving_review_count, 1);
  assert.equal(review.require_code_owner_review, true);
  assert.equal(review.dismiss_stale_reviews_on_push, true);
  assert.equal(typeof review.require_last_push_approval, "boolean");
  assert.equal(typeof review.required_review_thread_resolution, "boolean");
});

test("required checks match the GitHub Actions jobs for up-to-date main PRs", () => {
  const ci = load(read("workflows/ci.yml"));
  assert.deepEqual(ci.on.pull_request, { branches: ["main"] });
  const expected = [];
  for (const id of ["audit", "db", "verify"]) {
    const job = ci.jobs[id];
    assert.ok(job, `Missing CI job: ${id}`);
    assert.equal(job.if, undefined, `${id} must run on every PR`);
    assert.ok(!job["continue-on-error"], `${id} must report failures`);
    if (id === "verify") {
      // GitHub은 이름을 지정하지 않은 행렬 작업에 괄호로 값을 붙인다.
      assert.equal(job.name, undefined);
      assert.deepEqual(job.strategy.matrix, { shard: [1, 2, 3, 4] });
      for (const shard of job.strategy.matrix.shard) expected.push(`verify (${shard})`);
    } else {
      assert.equal(job.strategy?.matrix, undefined);
      expected.push(job.name ?? id);
    }
  }
  const checks = rule("required_status_checks").parameters;
  assert.equal(checks.strict_required_status_checks_policy, true);
  const required = checks.required_status_checks;
  assert.deepEqual(required.map(({ context }) => context).sort(), expected.sort());
  // GitHub.com에서 이 저장소의 검사 결과를 보고하는 GitHub Actions 앱 ID.
  for (const check of required) {
    assert.equal(check.integration_id, 15368, check.context);
  }
});
