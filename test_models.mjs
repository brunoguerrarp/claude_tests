// Model performance benchmark via the authenticated `claude` CLI (uses your
// logged-in plan — no ANTHROPIC_API_KEY needed).
//
//   node test_models.mjs
//
// For each model it runs the prompt RUNS times and reports the median of:
//   ttft   - time to first token (ms)   <- responsiveness
//   api    - duration_api_ms (ms)        <- server-side generation time
//   total  - duration_ms (ms)            <- full wall-clock per call
//   out    - output tokens
//   cost   - total_cost_usd (includes fixed CLI/system-prompt overhead)

import { execFileSync } from "node:child_process";

const models = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
const prompt = "Define prompt caching in two sentences.";
const RUNS = 3;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function callModel(model) {
  const out = execFileSync(
    "claude",
    ["-p", prompt, "--model", model, "--output-format", "json"],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, shell: true },
  );
  const j = JSON.parse(out);
  if (j.is_error) throw new Error(j.result || "CLI reported is_error");
  return {
    ttft: j.ttft_ms,
    api: j.duration_api_ms,
    total: j.duration_ms,
    out: j.usage?.output_tokens ?? 0,
    cost: j.total_cost_usd ?? 0,
  };
}

const pad = (s, n) => String(s).padStart(n);

console.log(`\nBenchmarking ${models.length} models, ${RUNS} runs each (median shown)\n`);
console.log(`${"model".padEnd(20)}${pad("ttft", 8)}${pad("api", 8)}${pad("total", 8)}${pad("out", 6)}${pad("cost$", 10)}`);
console.log("-".repeat(60));

const rows = [];
for (const model of models) {
  const samples = [];
  process.stdout.write(`${model.padEnd(20)} `);
  for (let i = 0; i < RUNS; i++) {
    try {
      samples.push(callModel(model));
      process.stdout.write(".");
    } catch (e) {
      process.stdout.write("x");
      console.error(`\n  run ${i + 1} failed: ${e.message.split("\n")[0]}`);
    }
  }
  if (!samples.length) {
    console.log(" — all runs failed");
    continue;
  }
  const r = {
    model,
    ttft: Math.round(median(samples.map((s) => s.ttft))),
    api: Math.round(median(samples.map((s) => s.api))),
    total: Math.round(median(samples.map((s) => s.total))),
    out: Math.round(median(samples.map((s) => s.out))),
    cost: median(samples.map((s) => s.cost)),
  };
  rows.push(r);
  console.log(
    `\r${r.model.padEnd(20)}${pad(r.ttft, 8)}${pad(r.api, 8)}${pad(r.total, 8)}${pad(r.out, 6)}${pad(r.cost.toFixed(5), 10)}`,
  );
}

if (rows.length > 1) {
  const fastest = rows.reduce((a, b) => (b.ttft < a.ttft ? b : a));
  const cheapest = rows.reduce((a, b) => (b.cost < a.cost ? b : a));
  console.log(`\nFastest first token: ${fastest.model} (${fastest.ttft}ms)`);
  console.log(`Lowest cost/call:    ${cheapest.model} ($${cheapest.cost.toFixed(5)})`);
}
