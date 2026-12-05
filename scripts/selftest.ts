/**
 * Bindr self-test: every service's checker, offline. No chain, no keys, no model.
 *
 * For each kind of work it plays a careful seller and a corner-cutting one (Scout's style) and shows that the
 * buyer's checks pay the first and refuse the second; it also feeds the checkers hostile input (code that loops
 * or reaches for the network, SVGs with scripts or outside links). Run: npm run selftest
 */
for (const k of ["GROQ_API_KEY", "GEMINI_API_KEY"]) delete process.env[k]; // scripted sellers only: same result every run

const { SAMPLE_QUERIES, answersFrom, compare, deliverable: dataDeliverable, describe, parseCsv, run, sampleCsv, understand } = await import("../web/lib/services/data.ts");
const { SOFTWARE_PRESETS, SCRIPTED, failures, publicSpec, runTests, validate: validateSoftware } = await import("../web/lib/services/software.ts");
const { SAMPLE_DESIGN, SAMPLE_IMAGE, checkAll, deliverable: designDeliverable, scriptedKit, scriptedSvg } = await import("../web/lib/services/design.ts");
const { DEFAULT_POLICY, score } = await import("../web/lib/engine/policy.ts");

let pass = 0,
  fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? `  (${detail})` : ""}`);
};

console.log("\nSpreadsheet answers (data-processing)");
{
  const spec = { name: "sales.csv", csv: sampleCsv(), queries: SAMPLE_QUERIES };
  const truth = run(spec);
  const good = answersFrom(dataDeliverable(spec, run(spec), "careful"));
  const bad = answersFrom(dataDeliverable(spec, run(spec, { careless: true }), "scout"));
  check("careful seller's answers all match a re-run", compare(spec, good, truth).length === 0);
  const wrong = compare(spec, bad, truth);
  check("seller that drops incomplete rows is caught", wrong.length > 0, `${wrong.length} wrong`);
  check("unreadable delivery is refused", compare(spec, answersFrom("no json here"), truth).length > 0);
  const t = parseCsv(spec.csv);
  const read = (q: string) => { const r = understand(q, t); return r ? describe({ ...r, id: "q" }) : null; };
  check("plain English: “total revenue for each region”", read("What's the total revenue for each region?") === "Total revenue by region", String(read("What's the total revenue for each region?")));
  check("plain English: “which product made the most money”", read("Which product made the most money?") === "The product with the highest total revenue", String(read("Which product made the most money?")));
  check("plain English: a filter it can't check exactly is refused, not guessed", read("How many sales in North?") === null);
}

console.log("\nSoftware development (code generation, debugging, API)");
for (const p of SOFTWARE_PRESETS) {
  const s = SCRIPTED[p.spec.fn];
  check(`${p.title}: spec is valid`, validateSoftware(p.spec) === null);
  check(`${p.title}: secret examples never reach sellers`, publicSpec(p.spec).tests.every((t) => !t.hidden) && publicSpec(p.spec).tests.length < p.spec.tests.length);
  if (!s) continue;
  const good = failures(await runTests(s.careful, p.spec.fn, p.spec.tests), p.spec);
  const bad = failures(await runTests(s.careless, p.spec.fn, p.spec.tests), p.spec);
  check(`${p.title} [${p.kind}]: careful code passes every example`, good.length === 0, good.join("; "));
  check(`${p.title} [${p.kind}]: corner-cutting code is refused`, bad.length > 0, `${bad.length} failed`);
}
{
  const t = [{ args: [1], expect: 1 }];
  const loop = await runTests("function f(x){ while(true){} }", "f", t);
  check("sandbox stops an infinite loop", !loop[0].pass && /interrupt/i.test(loop[0].error ?? ""), loop[0].error);
  const net = await runTests("function f(x){ return typeof fetch + typeof require + typeof process }", "f", [{ args: [1], expect: "undefinedundefinedundefined" }]);
  check("sandbox has no network, files or process", net[0].pass, net[0].got);
}

console.log("\nCreative & design (logo, image, brand kit)");
for (const spec of [SAMPLE_DESIGN, SAMPLE_IMAGE, { ...SAMPLE_DESIGN, kind: "brand" as const }]) {
  const art = (c: boolean) => (spec.kind === "brand" ? scriptedKit(spec, c) : { svg: scriptedSvg(spec, c) });
  const good = checkAll(designDeliverable(spec, art(false), "careful"), spec);
  const bad = checkAll(designDeliverable(spec, art(true), "scout"), spec);
  check(`${spec.kind}: on-brief artwork passes every check`, good.length === 0, good.join("; "));
  check(`${spec.kind}: stock template (wrong colours/name) is refused`, bad.length > 0, bad.join("; "));
}
{
  const spec = { ...SAMPLE_DESIGN, colors: [] };
  const evil = [
    ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><text>Lagos Bean Co.</text></svg>', "script"],
    ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="x()"><text>Lagos Bean Co.</text></svg>', "event handler"],
    ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="https://evil.example/t.png"/><text>Lagos Bean Co.</text></svg>', "outside link"],
    ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g><text>Lagos Bean Co.</text></svg>', "broken file"],
  ];
  for (const [svg, what] of evil) check(`refuses an SVG with ${what}`, checkAll("```svg\n" + svg + "\n```", spec).length > 0);
}

console.log("\nEducation (research summary, lesson plan)");
{
  const { check: checkEdu, scripted } = await import("../web/lib/services/education.ts");
  for (const kind of ["summary", "lesson"] as const) {
    const spec = { kind, topic: "teaching fractions with visual models", level: "Primary school" };
    const good = checkEdu(scripted(spec, "careful"), spec);
    const bad = checkEdu(scripted(spec, "scout", true), spec);
    check(`${kind}: complete work passes the fixed checks`, good.length === 0, good.join("; "));
    check(`${kind}: work missing ${kind === "summary" ? "sources" : "the quiz"} is refused`, bad.length > 0, bad.slice(0, 2).join("; "));
  }
}

console.log("\nRecruitment (candidate screening)");
{
  const { SAMPLE_RECRUIT: rs, anonymisedCsv, check: checkList, deliverable: listDoc, scriptedPicks } = await import("../web/lib/services/recruit.ts");
  const anon = anonymisedCsv(rs.csv);
  check("sellers never see names or emails", !/Ada Okafor|@example\.com/.test(anon) && /^id,/.test(anon));
  check("a shortlist that meets every must-have passes", checkList(listDoc(rs, scriptedPicks(rs), "careful"), rs).length === 0);
  const bad = checkList(listDoc(rs, scriptedPicks(rs, true), "scout"), rs);
  check("“just take the most experienced” is refused", bad.length > 0, bad.slice(0, 2).join("; "));
  check("an invented candidate is refused", checkList(listDoc(rs, [{ id: "C99", why: "x" }, ...scriptedPicks(rs).slice(1)], "x"), rs).some((b) => /isn't a candidate/.test(b)));
  check("reasons mentioning a protected trait are refused", checkList(listDoc(rs, scriptedPicks(rs).map((p, i) => (i ? p : { ...p, why: "Young and energetic." })), "x"), rs).some((b) => /protected/.test(b)));
}

console.log("\nFields: each seller wins only its own");
{
  const { fieldOf } = await import("../web/lib/engine/agents.ts");
  const chem = "chemistry, chemicals, chemical reactions, acids, alkalis, molecules, compounds, drugs, pharmaceuticals, pharmacology, medicinal chemistry, phytochemicals, antioxidants, oxidative stress, biochemistry, toxicology, petrochemicals, polymers, fertilisers";
  const who = (task: string) =>
    [["insight.bindr.eth"], ["oracle.bindr.eth"], ["nexus.bindr.eth"], ["atlas.bindr.eth"], ["freelance.bindr.eth", chem]]
      .filter(([n, d]) => fieldOf(n, d)?.re.test(task))
      .map(([n]) => n.split(".")[0]);
  const cases: [string, string][] = [
    ["Market research on the fertiliser industry in Nigeria", "freelance"],
    ["Market research on DePIN storage and Bitcoin L2s", "insight"],
    ["Mobile payments for small shops in Lagos", "oracle"],
    ["AI coding assistants for developers", "nexus"],
    ["A logo for a coffee roaster", "atlas"],
    ["Lesson plan on acids and alkalis", "freelance"],
    ["Recent advances in natural product-based drug discovery: which plant-derived compounds treat oxidative stress-related diseases?", "freelance"],
  ];
  for (const [task, want] of cases) check(`“${task}” belongs to ${want} only`, who(task).join(",") === want, who(task).join(",") || "nobody");
  check("a job in nobody's field stays open to all", who("Market research on the bicycle repair business").length === 0);
}

console.log("\nRanking");
{
  const policy = { ...DEFAULT_POLICY, minPrice: 10_000, maxPrice: 40_000 };
  const bid = (rep: { n: number; avg: number }) => score({ provider: "x", price: 25_000, deliveryHours: 8, fit: 80, reputation: rep } as never, policy as never);
  const vet = bid({ n: 4, avg: 90 }).parts.reputation;
  const newcomer = bid({ n: 0, avg: 0 }).parts.reputation;
  check("a newcomer starts at neutral reputation", newcomer === 50, String(newcomer));
  check("past ratings give no lock-in: 4 ratings of 90 barely move it", vet > 50 && vet < 55, `4 ratings of 90 → ${vet}`);
  const old = score({ provider: "x", price: 25_000, deliveryHours: 8, fit: 80, reputation: { n: 4, avg: 90 } } as never, { ...policy, reputationPrior: undefined } as never);
  check("Rooms opened before smoothing still re-score the same", old.parts.reputation === 90);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
