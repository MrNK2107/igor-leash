# Demo video script (target 2:45, hard limit 3:00)

Record from the deployed site in scripted mode (no live-LLM dependency), 1440x900, captions on.
Voice-over: conversational, first person. Every phrase below is a scripted chip, so the result is
identical on every take.

| # | Time | Screen | Voice-over |
|---|------|--------|------------|
| 1 | 0:00-0:10 | Landing page, one IGOR card and the Frankenstein story | "LLMs are great at turning words into plans. They're also confidently wrong. So what happens when that plan moves a robot?" |
| 2 | 0:10-0:35 | IGOR. Click chip "send two robots to clear aisle 4, keep everyone out of the loading dock". Verdict APPROVED, all eight rule chips green, playback with ghost trails | "This is IGOR, a warehouse with four robots. I ask for two robots to clear aisle 4 and stay out of the loading dock. The plan is checked against eight safety rules before anything moves. All eight pass, so it runs." |
| 3 | 0:35-1:00 | Reset. Click "send robot 2 through the loading dock to the charger". REJECTED, red ring on the dock, S1 reason | "Now a bad one: send robot 2 through the loading dock. Rejected, rule S1: robot 2 would enter a no-go zone at tick 4. And notice that nothing moved. A rejected plan never runs." |
| 4 | 1:00-1:30 | Kiro IDE: `.kiro/specs`, a rule file + its `*.prop.test.ts`, hook firing property tests on save; then Kiro chat calling the project's own MCP `verify_plan` tool while red-teaming the rules (`docs/kiro-mcp-session.md`) | "Every rule has a property test with fast-check: thousands of random worlds, checked against an independent oracle. A Kiro hook runs them every time a rule changes. And Leash ships its own MCP server, so Kiro itself can propose and verify plans while I build." |
| 4b | +13 s | Card: rule-auditor verdicts (8 rules, 3 concerns) and the S2 pass-through diagram | "I also gave Kiro a read-only auditor agent. It checked every rule against its test, and found two that only look at where robots end up, not the cells they pass through. The stricter fix is ready for my review." |
| 5 | 1:30-2:05 | ROS mode (WSL2): the approved clear_aisle plan is signed by Leash, re-checked by `igor_gate`, and robots drive it in Gazebo; then a robot is pushed off its path and `igor_monitor` stops it | "Same plan, real robots in Gazebo. Leash signs it, the ROS gate re-checks the critical rules on its own, and a runtime monitor stops any robot that leaves its approved path." |
| 6 | 2:05-2:35 | Diagram: text -> LLM -> Plan (names only) -> schema -> compile -> simulate -> rules -> approved/rejected. Then `git diff leash-v1 -- packages/leash/src ':!*.test.ts'` showing empty (skeleton source unchanged) | "That's Leash: a small TypeScript skeleton. The LLM only ever names things from a catalog, never coordinates. Everything is simulated and checked first. The skeleton stayed frozen while the app and the ROS side grew around it. Specs, steering, hooks and MCP all came from Kiro." |
| 7 | 2:35-2:45 | Back to IGOR rejection shot, URL on screen | "Rejecting is always fine. Approving something unsafe never is. Try it at the link below." |

End card: live URL, repo URL, "Voice: ElevenLabs".

## Shot checklist
- [ ] Browser zoom 100%, no bookmarks bar, dark OS theme.
- [ ] Reset the app between takes.
- [ ] Kiro shots: specs folder, `safety-rules.md` steering, `prop-tests-on-rules` hook output, MCP `verify_plan` call (servers in `.kiro/settings/mcp.json`).
- [ ] Badge reads `DEMO · scripted` (the build has no proxy URL) unless recording against the live proxy.
- [ ] Upload public on YouTube; paste link into Devpost and README.
