# Leash: Product

Leash is a lean TypeScript skeleton that puts a deterministic safety verifier between an untrusted LLM and anything that can act on the world. Natural language -> Plan of named references -> resolver -> verifier -> only an approved plan executes. Every rejection is a plain-English `Violation`.

- Hackathon: Kiroween 2026, **Skeleton Crew** category, student team. Deadline Dec 4 2026 2:00 PM PT; we submit by Dec 3.
- Rule: skeleton plus two distinct applications in two separate folders: `apps/igor` (3D warehouse robots) and `apps/cloud-crypt` (simulated cloud operator). Both built only on `packages/leash`.
- All code is new (started after Oct 30 2026). Never copy code from prior projects such as AisleZero.
- ROS 2 / rosbridge is cut. Do not add it.
- Architecture source of truth: `DESIGN.md`. Specs: `.kiro/specs/*`.
- Judging (20% each): impact, Kiro implementation depth, design/polish, innovation, presentation (video < 3 min, end to end).

## Principles
1. The LLM is untrusted input. It emits named references, never coordinates or ids.
2. Deterministic core: same seed plus same commands gives the same result.
3. Rejecting is always acceptable; approving something unsafe never is.
4. Free demo until Jan 29 2027: static build, tiny rate-limited spend-capped proxy, and a full no-LLM scripted mode. Zero setup for judges.
5. Spooky theme serves legibility, never the reverse.
6. The skeleton stays small. If an app needs a skeleton edit, record a `Finding:` in `LOG.md`.
