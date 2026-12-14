# Competition constraints

Source: the supplied Contextmaxxing Competition PDF and the official rules at <https://subq.ai/contextmax/rules>. The official rules control if anything here differs.

## Deadline

- **Tuesday, December 15, 2026, 11:59 p.m. PT**.
- That is **Wednesday, December 16, 2026, 2:59 a.m. ET** in this workspace's timezone.
- The contest period began December 9, 2026 at 8:00 a.m. PT.
- Only entries completed during the contest period count.
- The promotion banner lists a free Savant cutoff of `2026-12-14T08:00:00Z`. Paid usage also qualifies. Do not assume a later request is free.

## What must be submitted

An entry needs both of these:

1. A public X post from a public account containing
   - a link to the project's public code repository,
   - a demo video or screenshots,
   - a tag for `@subquadratic`,
   - `#BuiltWithSavant` and `#contest`.
2. The entry form at <https://subq.ai/contextmax> with the entrant's name, email, X handle, country, X post link, repository link, team member names if any, and acceptance of the rules.

The repository must stay public until winners are announced. Its README must explain how the project uses Savant.

## How the project qualifies

- Build with SubQ Savant through the SubQ API, OpenCode, or Vercel.
- Savant must do the project's core long-context work. Other models are allowed alongside it.
- The project must be original work. Open-source dependencies are allowed when their licenses permit use and they are credited.
- Do not include malware, confidential information, other people's personal data without consent, or trademark uses that imply endorsement.
- Follow SubQ's Terms of Service and Usage Policy, X's rules, and applicable law.

## Judging criteria

1. **Use of long context.** Does the project depend on Savant seeing a large context in one request in a way a short-context model with retrieval could not match?
2. **Technical execution.** Does it work, and is it well built?
3. **Usefulness.** Would people actually use it?
4. **Originality.** Is it new?

Ties break first on the long-context score, then by judge vote.

## Prizes

Total prize pool is $40,000 across five prizes.

| Prize | Amount |
| --- | ---: |
| Grand Prize | $20,000 |
| Best Coding Application | $5,000 |
| Best Document Intelligence | $5,000 |
| Best Agent Workflow | $5,000 |
| Most Viral | $5,000 |

Each prize is half cash and half SubQ API credits. Winners are contacted during the week of December 21, 2026.

## Eligibility

Entrants must be at least 18 and the age of majority where they live. The rules exclude residents of sanctioned regions, Quebec, Italy, and Brazil, plus people on restricted-party lists and people connected to the sponsor or judging. A government employee should check their employer's rules. Teams may enter, but the prize is paid to the lead entrant.

The user or team must confirm eligibility and authority to submit before posting or filing the entry.

## Permitted tools

- SubQ Savant through the SubQ API, OpenCode, or Vercel.
- Other models alongside Savant, provided Savant performs the core long-context work.
- Open-source libraries under compatible licenses, with credit.
- Any public repository host, though the form asks for a public repository link.

No purchase is necessary. Paid Savant usage counts the same as free-period usage.

## RepoCausal positioning

The strongest category fit is **Best Coding Application**, with the same entry also considered for the Grand Prize. The project's long-context claim is direct: the full filtered repository is packed into one Savant request, and the evaluation compares that against a retrieval-limited baseline and a decisive-evidence ablation.

## Submission checklist

- [x] Public repository with README explaining Savant use.
- [ ] Demo video or screenshots.
- [ ] X post tags `@subquadratic` and includes both required hashtags.
- [ ] Entry form completed with matching links.
- [ ] Entrant eligibility confirmed.
- [x] No secret or private repository content in the public artifact.
- [ ] Final test, build, and replay checks pass.
