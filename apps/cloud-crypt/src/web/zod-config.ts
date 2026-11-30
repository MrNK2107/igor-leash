// Must be imported first in main.tsx, before any module that builds a zod schema.
// jitless avoids zod's `Function('')` eval probe, which our CSP (no unsafe-eval) reports.
import { z } from 'zod';

z.config({ jitless: true });
