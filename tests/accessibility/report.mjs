import { readdir, readFile, mkdir, writeFile, rm } from "node:fs/promises";

const input = "/tmp/pulse-accessibility-audit";
if (process.argv.includes("--prepare")) {
  // Clear only this runner's generated evidence. APPEND supports a resumed run.
  if (process.env.PULSE_AUDIT_APPEND !== "1") await rm(input, { recursive: true, force: true });
  await mkdir(input, { recursive: true });
  process.exit(0);
}
const scans = await Promise.all((await readdir(input)).filter(f => f.endsWith(".json"))
  .map(async f => JSON.parse(await readFile(`${input}/${f}`, "utf8"))));
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const groups = new Map();
const environment = [];
for (const scan of scans) {
  for (const rule of scan.violations) {
    for (const node of rule.nodes) {
      const target = node.target.flat(Infinity).join(" ");
      // Dev banner and standalone-preview document structure are not app defects.
      // Retain them in their own section instead of silently disabling axe rules.
      if (target.includes(".banner-text") ||
          (scan.url.includes("-preview.html") && ["landmark-one-main", "page-has-heading-one"].includes(rule.id))) {
        environment.push({ url: scan.url, rule: rule.id, target });
        continue;
      }
      const key = `${scan.url}|${rule.id}`;
      if (!groups.has(key)) groups.set(key, {
        url: scan.url, id: rule.id, impact: rule.impact, help: rule.help,
        helpUrl: rule.helpUrl, evidence: new Map(), themes: new Set(),
      });
      const group = groups.get(key);
      group.themes.add(scan.theme ?? "unspecified");
      const evidenceKey = `${target}|${node.failureSummary}`;
      group.evidence.set(evidenceKey, { target, summary: node.failureSummary, html: node.html });
    }
  }
}
const order = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const findings = [...groups.values()].sort((a, b) => (order[a.impact] ?? 4) - (order[b.impact] ?? 4) || a.url.localeCompare(b.url));
const scenarios = new Set(scans.map(s => s.test.join(" / ")));
const incomplete = scans.reduce((n, s) => n + s.incomplete.length, 0);
const reviewGroups = new Map();
for (const s of scans) for (const rule of s.incomplete) {
  const key = `${s.url} · ${rule.id}`;
  const rows = reviewGroups.get(key) ?? new Set();
  for (const node of rule.nodes) rows.add(`${node.target.flat(Infinity).join(" ")}\n${node.failureSummary ?? "Manual review required"}`);
  reviewGroups.set(key, rows);
}
const ruleCounts = Object.fromEntries([...new Set(findings.map(f => f.id))].map(id => [id, findings.filter(f => f.id === id).length]));
console.log(JSON.stringify({
  scans: scans.length, scenarios: scenarios.size, ruleSurfaceGroups: findings.length,
  rules: ruleCounts, incompleteRuleObservations: incomplete,
  environmentObservations: environment.length,
  surfaces: [...new Set(scans.map(s => s.url))],
}, null, 2));
const coverage = [...new Set(scans.map(s => s.url))].sort().map(url => {
  const rows = scans.filter(s => s.url === url);
  return `<tr><td>${escape(url)}</td><td>${escape([...new Set(rows.map(s => s.theme))].join(", "))}</td><td>${escape([...new Set(rows.map(s => s.width))].sort((a,b)=>a-b).join(", "))}</td><td>${rows.length}</td></tr>`;
}).join("");
const cards = findings.map(f => `<details class="finding" open><summary><b>${escape(f.impact?.toUpperCase())}</b> · ${escape(f.help)} <small>${escape(f.url)}</small></summary><p>Rule: <a href="${escape(f.helpUrl)}">${escape(f.id)}</a> · observed themes: ${escape([...f.themes].join(", "))}</p>${[...f.evidence.values()].map(e => `<details><summary>Evidence: <code>${escape(e.target)}</code></summary><pre>${escape(e.summary)}</pre><pre>${escape(e.html)}</pre></details>`).join("")}</details>`).join("");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FayaFlex Pulse accessibility audit</title><style>
body{font:16px/1.6 system-ui,sans-serif;background:#f5faf7;color:#162c20;margin:0}main{max-width:1100px;margin:auto;padding:32px 20px}h1{line-height:1.15}h2{margin-top:40px}a{color:#12552d}.notice{padding:20px;border-left:5px solid #a34812;background:#fff5e9}.finding{padding:16px;margin:14px 0;background:white;border:1px solid #b6c8bd;border-radius:10px}summary{cursor:pointer}summary small{display:block}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eef4f0;padding:12px;font-size:13px}code{overflow-wrap:anywhere}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;border-bottom:1px solid #b6c8bd;padding:9px;overflow-wrap:anywhere}.scroll{overflow:auto}li{margin-bottom:8px}
</style></head><body><main>
<p>FayaFlex · Pulse rollout · Task 29</p><h1>Accessibility audit</h1><p>Recorded ${new Date().toISOString().slice(0,10)} · axe-core ${escape(scans[0]?.version)} · WCAG 2 A/AA, 2.1 A/AA, 2.2 AA and best-practice rules</p>
<div class="notice"><strong>Accessibility issues remain. This is an audit, not a clean bill of health.</strong><p>${scans.length} scans from ${scenarios.size} exercised scenarios produced ${findings.length} rule/surface groups below. These are grouped observations—not a count of distinct defects or affected users. Scenario tests passing only means the flows and scans ran.</p></div>
<h2>Recommended repair order</h2><ol><li><strong>Accessible names and structure:</strong> name icon-only controls, correct form labels and remove nested/duplicate main landmarks.</li><li><strong>Contrast:</strong> fix coloured chips, selected reactions, muted status text and other failing text. Previously approved exact ZIP colours must not be silently changed.</li><li><strong>Manual checks:</strong> review gradient text, focus visibility and screen-reader announcements on physical devices, then repeat the audit.</li></ol>
<h2>Manual finding: the challenge hero gradient</h2><p><strong>White text on the supplied flame gradient fails contrast.</strong> Calculated WCAG contrast against the three source token stops is 2.85, 1.94 and 1.41:1 in light mode, and 2.59, 1.74 and 1.33:1 in dark mode. Even the highest value is below the 3:1 requirement for large text and 4.5:1 for normal text. The white highlight overlay does not improve it. Orange CTA text on white also needs correction. This manual finding is additional to the automated rule/surface count.</p>
<h2>Scope and limitations</h2><ul><li>Real running components and routes; synthetic browser accounts and intercepted API requests. No production data was queried or changed.</li><li>Core components use existing development previews. Journey scans use real app routes; scans run at existing visual checkpoints and terminal states in both themes. In audit mode the screenshot calls are replaced with axe scans rather than saving duplicate images. This does not enumerate every possible state.</li><li>Existing scenarios exercise keyboard dismissal, focus return, tabs, retry and mobile layouts. Axe does not prove usable VoiceOver/TalkBack behavior, native haptics or complete WCAG conformance.</li><li>${incomplete} incomplete rule observations require manual review, including gradient/background contrast where the engine could not determine a result. An unreported gradient is not a pass.</li><li>Development-banner findings and standalone-preview document-only findings are retained separately below. They are not silently suppressed or counted as product defects.</li><li>No production UI colours or behavior were changed by this audit. Fixes need review before moving on to Task 30.</li></ul>
<h2>Coverage</h2><div class="scroll"><table><thead><tr><th>Surface</th><th>Themes</th><th>Widths (px)</th><th>Scans</th></tr></thead><tbody>${coverage}</tbody></table></div>
<h2>Product findings</h2>${cards}
<h2>Items requiring manual review</h2>${[...reviewGroups].map(([key, rows]) => `<details class="finding"><summary>${escape(key)}</summary>${[...rows].map(row => `<pre>${escape(row)}</pre>`).join("")}</details>`).join("")}
<h2>Development-only observations</h2><p>The proxied preview's Replit development banner initially intercepted the toast dismiss click. The audit fixture disables pointer events only on that development banner, leaving the app's overlays and authentication intact. The banner remains visible to axe. ${environment.length} repeated observations were separated from product findings:</p><ul>${[...new Set(environment.map(e => `${e.rule} · ${e.url} · ${e.target}`))].map(e => `<li><code>${escape(e)}</code></li>`).join("")}</ul>
<h2>Reproduce</h2><pre>PLAYWRIGHT_BASE_URL="https://$REPLIT_DEV_DOMAIN" npm run audit:pulse
npm run audit:pulse:report</pre><p>Raw evidence is written to /tmp/pulse-accessibility-audit. This report is retained in reports/pulse-accessibility-audit.html. PULSE_AUDIT_ALL=1 runs the larger imported regression suite. The runner records violations; it does not assert zero findings.</p>
</main></body></html>`;
await mkdir("reports", { recursive: true });
await writeFile("reports/pulse-accessibility-audit.html", html);
