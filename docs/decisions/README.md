# Decisions

One file per decision that someone would otherwise re-argue. Format: context → decision → consequences. Status is **Accepted**, **Proposed** (needs team sign-off) or **Superseded by NNNN**.

| #                                                  | Decision                                                                               | Status   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- | -------- |
| [0001](0001-monorepo-npm-workspaces.md)            | One repo, npm workspaces                                                               | Accepted |
| [0002](0002-platform-free-core.md)                 | Domain logic in a platform-free core package, consumed as source                       | Accepted |
| [0003](0003-trip-persistence.md)                   | Trip state saved to expo-sqlite kv-store before every render                           | Accepted |
| [0004](0004-prd-open-question-defaults.md)         | Defaults the code uses for the PRD's open questions                                    | Proposed |
| [0005](0005-matching-scoring-planning-defaults.md) | Matching, scoring, planning and limit defaults (two may conflict with the PRD)         | Proposed |
| [0006](0006-help-card-and-trip-upload.md)          | Help card flow, failed saves, and trip upload rebuilt from the saved trip              | Proposed |
| [0007](0007-anonymous-sign-in.md)                  | Shoppers sign in anonymously; Apple/Google linking is a later, optional step           | Proposed |
| [0008](0008-planned-trip-status.md)                | A trip is "planned" until its first tap is uploaded, so re-plans don't look like trips | Proposed |
