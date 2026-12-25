import { z } from 'zod'

// Zod compiles object parsers with `Function`, and probes for it first. The content security policy
// forbids that and the browser reports the caught probe as a violation, so parse without compiling.
z.config({ jitless: true })

export { z }
