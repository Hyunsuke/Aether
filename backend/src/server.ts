import { buildApp } from './app.ts';
import { migrate } from './migrate.ts';
import { demoSiAbsente } from './demo.ts';
import { demarrerMinuteurs } from './services.ts';

await migrate();
await demoSiAbsente();
// Render provides PORT and expects the service to listen on every interface.
demarrerMinuteurs();
await buildApp().listen({ port: Number(process.env.PORT ?? 4900), host: '0.0.0.0' });
