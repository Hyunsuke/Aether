import { buildApp } from './app.ts';
import { migrate } from './migrate.ts';

await migrate();
// Render provides PORT and expects the service to listen on every interface.
await buildApp().listen({ port: Number(process.env.PORT ?? 4900), host: '0.0.0.0' });
