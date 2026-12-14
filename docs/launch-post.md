# Alternate launch post

Not published. The primary post is in [submission.md](submission.md). Use this one only if you lead with the five-case comparison.

## Main X post

> We gave Savant a whole repo in one request and asked why an update still returned stale data. It traced mutation → cache → read, cited exact lines and proposed a fix that passed the failing test.
>
> https://github.com/airowe/repocausal
> @subquadratic #BuiltWithSavant #contest

## Optional thread

### 2/4

> The long-context claim is measured, not decorative. Same model, same prompt, three context policies across five debugging cases:
> Full repo: 5/5 root causes
> 2-file retrieval: 3/5
> Decisive file removed: 0/5

### 3/4

> Every citation is checked against the actual file and line range. Every patch is applied only in a scratch checkout. Every context pack gets a receipt with a repository hash and a manifest hash.

### 4/4

> The UI includes a causal graph, source inspector, patch view, red-to-green verification timeline, retrieval comparison, and a 90-second Judge Mode that replays offline. Built for @subquadratic's Contextmaxxing Competition.

## Media plan

- 10-second clip of the causal graph revealing the stale-cache chain.
- Screenshot of the context receipt with hashes visible.
- Screenshot of the comparison table.
- 10-second clip of the failing test turning green in isolation.

## Copy checks

- [x] Under X's length limit for the main post.
- [x] Repository link is public.
- [x] Both required hashtags present.
- [x] `@subquadratic` tagged.
- [ ] No unsupported claim beyond the measured five-case result.
