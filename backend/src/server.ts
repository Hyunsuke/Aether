import { buildApp } from './app.ts';
import { migrate } from './migrate.ts';
import { demoSiAbsente } from './demo.ts';
import { demarrerMinuteurs } from './services.ts';

await migrate();
await demoSiAbsente();
// Listens on every interface: Docker publishes the port from outside the container.
demarrerMinuteurs();
await buildApp().listen({ port: Number(process.env.PORT ?? 4900), host: '0.0.0.0' });
