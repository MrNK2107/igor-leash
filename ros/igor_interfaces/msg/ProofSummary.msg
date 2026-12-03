# Z3 proof of a plan's straight segments (igor-amr design 7.5).
string status              # "proved" | "counterexample" | "timeout" | "skipped"
uint32 checked             # segments checked
uint32 proved              # segments proved
uint32 ms                  # solver wall time
string z3_version
