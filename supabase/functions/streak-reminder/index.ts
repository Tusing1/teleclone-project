// Retired. No credentials, database reads or notifications, even from a scheduler.
Deno.serve(() => Response.json({ disabled: true }, { status: 410 }));
