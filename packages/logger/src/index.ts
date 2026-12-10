export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogFields = Record<string, unknown>;

const SENSITIVE_KEY =
  /(password|passwd|secret|token|authorization|cookie|api[_-]?key|database_url|redis_url|session|mfa|recovery|credential|dateofbirth|^dob$|plaintext|body[_-]?text|body[_-]?ciphertext|decrypted[_-]?body|message[_-]?body|message[_-]?plaintext|subject[_-]?ciphertext|caption[_-]?ciphertext)/i;

const SENSITIVE_VALUE =
  /(bearer\s+[a-z0-9\-._~+/]+=*|postgres(ql)?:\/\/\S+|redis(s)?:\/\/\S+|\$argon2(?:id|i|d)\$\S+|__Host-[a-z0-9_-]+=[^\s;]+|ps_session_dev=[^\s;]+|[?&#](?:token|code|reset_token|verify_token)=[^\s&#]+)/i;

export function redactValue(value: unknown): unknown {
  if (value == null) return value;
  if (typeof value === "string") {
    if (SENSITIVE_VALUE.test(value)) return "[REDACTED]";
    return value;
  }
  if (Array.isArray(value)) return value.map(redactValue);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? "[REDACTED]" : redactValue(v);
    }
    return out;
  }
  return value;
}

export function createLogger(options: { service: string; env: string; level?: LogLevel }) {
  const order: LogLevel[] = ["debug", "info", "warn", "error"];
  const min = options.level ?? "info";

  function shouldLog(level: LogLevel): boolean {
    return order.indexOf(level) >= order.indexOf(min);
  }

  function write(level: LogLevel, message: string, fields: LogFields = {}) {
    if (!shouldLog(level)) return;
    const entry = {
      timestamp: new Date().toISOString(),
      severity: level,
      service: options.service,
      environment: options.env,
      message,
      ...((redactValue(fields) as LogFields) ?? {}),
    };
    const line = JSON.stringify(entry);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  }

  return {
    debug: (message: string, fields?: LogFields) => write("debug", message, fields),
    info: (message: string, fields?: LogFields) => write("info", message, fields),
    warn: (message: string, fields?: LogFields) => write("warn", message, fields),
    error: (message: string, fields?: LogFields) => write("error", message, fields),
    redactValue,
  };
}

export type Logger = ReturnType<typeof createLogger>;
