# 90-second demonstration

Start at 1600 × 1000 on ZOD-01. The recording is silent. This is the accompanying voiceover. Start Judge mode at second 9. Each scene advances after nine seconds, and the last waits for export.

**0–9 seconds · Hook**
“Eight characters should pass. Nine should fail. Our validator does the opposite. And the default still works. Can you find the single expression that explains all three observations?”

**9–18 · Incident**
“We planted this regression in Zod’s real TypeScript source. It’s a controlled experiment. The upstream project doesn’t have this bug.”

**18–27 · Receipt**
“One Savant request took 750,300 input tokens across 245 files. The receipt records each file, the context selection and the hashes. Shrink the projected budget and you can see exactly when the decisive source would fall out. The answer key stayed outside.”

**27–36 · Graph**
“Follow the length argument. The public API receives eight. The schema initializer forwards eight. A factory builds the regular expression that actually enforces it.”

**36–45 · Evidence**
“Here’s line fifteen. The factory adds one. Two lines above, the default expression hardcodes twenty-one. That’s why the default still works.”

**45–54 · Comparison**
“We also ranked files against the same report. The top two include the schema but leave out the factory. The context delta marks the missing file, and the repair tournament puts the competing patches side by side. That’s the difference between seeing a call and seeing what it does.”

**54–63 · Repair**
“Savant’s proposed diff removes one increment. It leaves the public API, the initializer and the default expression unchanged.”

**63–72 · Verification**
“We applied it in a temporary copy. The tree matched upstream byte for byte. Now eight passes, nine fails, and twenty-one still works.”

**72–81 · Export**
“Here’s the report. Another engineer can check the source, the alternative explanations, the proposed change and the test result.” Click Export report, then close the guide.

**81–90 · Close**
“Try RC-02. In that case two different patches pass the same test. RepoCausal shows you where they differ so you can decide which one belongs in your codebase.”

## Alternate RC-02 segment

Use this when the recording focuses on the scored five-case comparison rather than Zod.

1. **Incident.** A user update succeeded, but the next profile read returned the old email.
2. **Receipt.** The single request is auditable by repository hash, manifest hash, token estimate and redactions.
3. **Graph.** The mutation writes the authoritative store while a process-level cache retains the old record.
4. **Evidence.** `src/services/user-service.ts:12–15` updates the store without invalidating the cache.
5. **Retrieval.** The two-file baseline missed this root cause. Across five cases, full context located 5/5 and retrieval located 3/5. The context delta shows the decisive service file disappearing.
6. **Repair.** The diff calls the existing cache invalidation method at the mutation boundary. The repair tournament flags that retrieval also passes the test with a different patch surface.
7. **Verification.** The trusted regression test failed before the patch and passed after it in an isolated copy.
8. **Export.** The incident, evidence, hypotheses, patch, verification and context receipt download as one report.

## Recording checks

- Keep the provenance badge visible. Curated fixtures are not Savant responses.
- Do not show API keys, private repository paths, or hidden ground truth.
- Use the measured numbers from `data/benchmark-results/latest.json`.
- Prefer the Zod scale replay for the long-context hook and RC-02 for the causal-invalidation explanation.
