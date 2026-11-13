# cloud-crypt-web-ui: design

## Files
```
apps/cloud-crypt/src/web/
  main.tsx, App.tsx, theme.css
  store.ts          zustand: state, mode, verdict, pendingGrants, history
  pipeline.ts       submit(text) and applyWithGrants(grants)
  adapters.ts       scripted + httpProxy + withFallback wiring
  ui/Crypt.tsx (card grid), Tombstone.tsx, BudgetMeter.tsx, CommandBar.tsx, Chips.tsx,
     VerdictPanel.tsx, ConfirmList.tsx, OpList.tsx, ModeBadge.tsx
```

## Decisions
- Layout: left crypt grid, right column verdict + ops, bottom command dock. Narrow screens stack.
- Pending grants live in the store as a `Set<string>` populated only by user clicks on `ConfirmList` checkboxes; `applyWithGrants` calls `verify(domain, state, plan, {grants})` and only then `execute`.
- The rejected plan stays in the store so confirming does not re-ask the LLM (no extra spend, and the confirmed plan is exactly the one reviewed).
- Animations are CSS transitions only; disabled under `prefers-reduced-motion`.
- Budget meter shows text `$412 / $500 per month` plus bar; turns red with text `OVER` when projected cost exceeds the cap in a rejected plan preview.
- Same pipeline shape as IGOR but separate code; the duplicated adapter wiring is ~30 lines and accepted to keep apps independent.
- Tests: store/pipeline in jsdom with scripted adapter; component tests for ConfirmList.
