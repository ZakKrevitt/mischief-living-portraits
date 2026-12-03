# Neon audit fixes, 2 December 2026

These fixes preserve the committed demo media and existing saved outputs. No paid provider calls were made during verification.

| Finding | Frequency (1–10) | Impact (1–10) | Score | Finding addressed |
| --- | --- | --- | --- | --- |
| 76 | 4 | 3 | 12 | Offline runs print per-take costs as "$0.000" instead of marking them "offline". |

Verification: 45 offline tests passed; TypeScript typecheck passed. Tests use local fixtures or mocked provider responses. Existing demo artifacts are unchanged.
