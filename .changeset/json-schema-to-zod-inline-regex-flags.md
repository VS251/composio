---
'@composio/json-schema-to-zod': patch
---

A `pattern` or `patternProperties` key that starts with a Python-style global flag group, `(?i)`, `(?s)` or `(?is)`, now converts instead of throwing `InvalidPatternError`. The group is rewritten into an equivalent ECMAScript pattern (`a` becomes `[aA]`, `.` becomes `[\s\S]`), so it compiles on Node 22 and keeps the linear-time RE2 matcher. A flag group anywhere else, or any other flag, still throws as before.
