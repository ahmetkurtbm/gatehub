import type { SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { registerOTel } from "@vercel/otel";

export async function register() {
  registerOTel({
    serviceName: process.env.OTEL_SERVICE_NAME ?? "auth",
    spanProcessors: [withoutQuery, "auto"],
  });

  // @vercel/otel only wires up traces, so logs are registered separately.
  // Node-only: the logs SDK isn't edge-compatible, and the OTLP exporter
  // reads OTEL_EXPORTER_OTLP_{ENDPOINT,HEADERS} from the environment just
  // like the trace exporter does.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;

  const [{ logs }, { LoggerProvider, BatchLogRecordProcessor }, { OTLPLogExporter }, { resourceFromAttributes }] =
    await Promise.all([
      import("@opentelemetry/api-logs"),
      import("@opentelemetry/sdk-logs"),
      import("@opentelemetry/exporter-logs-otlp-http"),
      import("@opentelemetry/resources"),
    ]);

  logs.setGlobalLoggerProvider(
    new LoggerProvider({
      resource: resourceFromAttributes({
        "service.name": process.env.OTEL_SERVICE_NAME ?? "auth",
      }),
      processors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
    }),
  );
}

/** Adresin "?" sonrasında ve parola sıfırlama yolunda gizli bilgi olur; gönderilmeden önce silinir. */
const withoutQuery: SpanProcessor = {
  onStart() {},
  onEnd(span) {
    const clean = (text: string) => text.replace(/\?\S*/g, "").replace(/(\/reset-password\/)[^/\s]+/g, "$1[gizli]");
    Object.assign(span, { name: clean(span.name) });
    for (const [key, value] of Object.entries(span.attributes)) if (typeof value === "string") span.attributes[key] = clean(value);
  },
  async forceFlush() {},
  async shutdown() {},
};
