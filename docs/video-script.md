# Demo video script (target 2:45, hard limit 3:00)

Record from the deployed site in scripted mode (no live-LLM dependency), 1440x900, captions on.
Voice-over: conversational, first person. Every phrase below is a scripted chip, so the result is
identical on every take.

| # | Time | Screen | Voice-over |
|---|------|--------|------------|
| 1 | 0:00-0:10 | Landing page, two cards (IGOR, Cloud Crypt) | "LLMs are great at turning words into plans. They're also confidently wrong. So what happens when that plan moves a robot, or deletes a database?" |
| 2 | 0:10-0:35 | IGOR. Click chip "send two robots to clear aisle 4, keep everyone out of the loading dock". Verdict APPROVED, all eight rule chips green, playback with ghost trails | "This is IGOR, a warehouse with four robots. I ask for two robots to clear aisle 4 and stay out of the loading dock. The plan is checked against eight safety rules before anything moves. All eight pass, so it runs." |
| 3 | 0:35-1:00 | Reset. Click "send robot 2 through the loading dock to the charger". REJECTED, red ring on the dock, S1 reason | "Now a bad one: send robot 2 through the loading dock. Rejected, rule S1: robot 2 would enter a no-go zone at tick 4. And notice that nothing moved. A rejected plan never runs." |
| 4 | 1:00-1:30 | Kiro IDE: `.kiro/specs`, a rule file + its `*.prop.test.ts`, hook firing property tests on save; then Kiro chat calling the project's own MCP `verify_plan` tool while red-teaming the rules (`docs/kiro-mcp-session.md`) | "Every rule has a property test with fast-check: thousands of random worlds, checked against an independent oracle. A Kiro hook runs them every time a rule changes. And Leash ships its own MCP server, so Kiro itself can propose and verify plans while I build." |
| 4b | +13 s | Card: rule-auditor verdicts (14 rules, 5 concerns) and the S2 pass-through diagram | "I also gave Kiro a read-only auditor agent. It checked every rule against its test, and found two that only look at where robots end up, not the cells they pass through. The stricter fix is ready for my review." |
| 5 | 1:30-2:05 | Cloud Crypt. Click "delete the old buckets". REJECTED C2; the two buckets are tagged `C2 needs confirm` and the Operator confirmation box lists them. Tick both, "Apply with confirmations". APPROVED, the cards turn into dashed ghosts, budget tile drops $7,740 -> $7,560. Then "scale up prod web": REJECTED C1 | "Same skeleton, completely different world: a simulated cloud. Deleting the old buckets needs my confirmation, and only I can give it, never the LLM. I confirm, it re-checks the exact same plan, and the buckets are gone. Touching production? Rejected, every time." |
| 6 | 2:05-2:35 | Diagram: text -> LLM -> Plan (names only) -> schema -> compile -> simulate -> rules -> approved/rejected. Then `git diff leash-v1 -- packages/leash/src ':!*.test.ts'` showing empty (skeleton source unchanged) | "That's Leash: a small TypeScript skeleton. The LLM only ever names things from a catalog, never coordinates. Everything is simulated and checked first. Both apps were built on it, and the skeleton didn't change for the second one. Specs, steering, hooks and MCP all came from Kiro." |
| 7 | 2:35-2:45 | Back to IGOR rejection shot, URL on screen | "Rejecting is always fine. Approving something unsafe never is. Try it at the link below." |

End card: live URL, repo URL, "Voice: ElevenLabs".

## Shot checklist
- [ ] Browser zoom 100%, no bookmarks bar, dark OS theme.
- [ ] Reset both apps between takes.
- [ ] Kiro shots: specs folder, `safety-rules.md` steering, `prop-tests-on-rules` hook output, MCP `verify_plan` call (servers in `.kiro/settings/mcp.json`).
- [ ] Badge reads `DEMO · scripted` (the build has no proxy URL) unless recording against the live proxy.
- [ ] Upload public on YouTube; paste link into Devpost and README.
