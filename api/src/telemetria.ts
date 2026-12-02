// Azure Key Vault nie przyjmuje pustych sekretów, więc „-” oznacza brak (np. bez Stripe, bez Gmaila).
for (const [k, v] of Object.entries(process.env)) if (v === '-') delete process.env[k];

import { useAzureMonitor } from '@azure/monitor-opentelemetry';
import { metrics } from '@opentelemetry/api';

// Obserwowalność (4.2): OpenTelemetry → Application Insights. Import jako pierwszy, żeby objąć HTTP i bazę. Lokalnie wyłączone.
if (process.env.APPLICATIONINSIGHTS_CONNECTION_STRING) useAzureMonitor({ azureMonitorExporterOptions: { connectionString: process.env.APPLICATIONINSIGHTS_CONNECTION_STRING } });

// Tokeny i wywołania AI jako metryka (koszt widoczny w monitoringu); bez treści i danych osobowych.
export const tokenyLLM = metrics.getMeter('asystent').createCounter('llm_tokeny', { description: 'Tokeny zużyte przez asystenta AI' });
