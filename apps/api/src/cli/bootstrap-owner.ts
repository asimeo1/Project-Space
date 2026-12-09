import readline from "node:readline";
import type { ServerConfig } from "@retro-social/config";
import {
  assertDisposableTestDatabaseUrl,
  assertSeedTargetDatabaseUrl,
  bootstrapInitialOwner,
  createDb,
  DISPOSABLE_TEST_ROLE_RE,
  verifyConnectedDatabaseIdentity,
} from "@retro-social/db/client";
import { PasswordService } from "../auth/password.service.js";

function parseArgs(argv: string[]): {
  username: string;
  email: string;
  dateOfBirth: string;
  displayName?: string;
  passwordStdin: boolean;
  reason?: string;
} {
  let username = "";
  let email = "";
  let dateOfBirth = "";
  let displayName: string | undefined;
  let passwordStdin = false;
  let reason: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--password" || arg.startsWith("--password=")) {
      throw new Error(
        "Passing passwords on the command line is forbidden (leaks into shell history and process listings). Use interactive hidden TTY prompt or --password-stdin.",
      );
    }
    if (arg === "--username") {
      username = argv[++i] ?? "";
    } else if (arg === "--email") {
      email = argv[++i] ?? "";
    } else if (arg === "--dob") {
      dateOfBirth = argv[++i] ?? "";
    } else if (arg === "--display-name") {
      displayName = argv[++i] ?? "";
    } else if (arg === "--reason") {
      reason = argv[++i] ?? "";
    } else if (arg === "--password-stdin") {
      passwordStdin = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!username.trim() || !email.trim() || !dateOfBirth.trim()) {
    throw new Error(
      "Usage: pnpm owner:bootstrap --username <handle> --email <email> --dob <YYYY-MM-DD> [--display-name <name>] [--password-stdin]",
    );
  }

  return {
    username: username.trim(),
    email: email.trim(),
    dateOfBirth: dateOfBirth.trim(),
    displayName,
    passwordStdin,
    reason,
  };
}

async function readPasswordFromStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8"));
  }
  const raw = Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, "");
  if (!raw) {
    throw new Error("Empty password supplied on stdin.");
  }
  return raw;
}

async function readPasswordHiddenTty(promptText: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(
      "Interactive TTY not detected. Provide the initial owner password securely via --password-stdin.",
    );
  }

  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const mutableRl = rl as readline.Interface & {
      stdoutMuted?: boolean;
      _writeToOutput?: (text: string) => void;
    };
    mutableRl.stdoutMuted = true;
    mutableRl._writeToOutput = (str: string) => {
      if (!mutableRl.stdoutMuted) {
        process.stdout.write(str);
      }
    };
    process.stdout.write(promptText);
    rl.question("", (answer) => {
      mutableRl.stdoutMuted = false;
      process.stdout.write("\n");
      rl.close();
      if (!answer) {
        reject(new Error("Owner password cannot be empty."));
        return;
      }
      resolve(answer);
    });
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const appEnv = process.env.APP_ENV?.trim();
  const databaseUrl = process.env.DATABASE_URL;

  // Enforce strict local/disposable database target verification (blocks hosted Supabase unconditionally).
  const validated =
    appEnv === "test"
      ? {
          target: assertDisposableTestDatabaseUrl(databaseUrl, process.env),
          allowedRolePattern: DISPOSABLE_TEST_ROLE_RE,
        }
      : assertSeedTargetDatabaseUrl(databaseUrl, process.env);

  const argon2Config: ServerConfig["auth"]["argon2"] = {
    memoryKiB: Number(process.env.ARGON2_MEMORY_KIB ?? "65536"),
    timeCost: Number(process.env.ARGON2_TIME_COST ?? "3"),
    parallelism: Number(process.env.ARGON2_PARALLELISM ?? "1"),
    maxConcurrency: Number(process.env.ARGON2_MAX_CONCURRENCY ?? "4"),
    maxQueueWaitMs: Number(process.env.ARGON2_MAX_QUEUE_WAIT_MS ?? "5000"),
    maxVerifyMemoryKiB: Number(process.env.ARGON2_MAX_VERIFY_MEMORY_KIB ?? "131072"),
    maxVerifyTimeCost: Number(process.env.ARGON2_MAX_VERIFY_TIME_COST ?? "6"),
    maxVerifyParallelism: Number(process.env.ARGON2_MAX_VERIFY_PARALLELISM ?? "4"),
    minPasswordLength: Number(process.env.AUTH_MIN_PASSWORD_LENGTH ?? "15"),
    maxPasswordLength: Number(process.env.AUTH_MAX_PASSWORD_LENGTH ?? "128"),
    maxPasswordBytes: Number(process.env.AUTH_MAX_PASSWORD_BYTES ?? "1024"),
  };
  const passwordService = new PasswordService(argon2Config);

  let password: string;
  if (args.passwordStdin) {
    password = await readPasswordFromStdin();
  } else {
    const first = await readPasswordHiddenTty("Initial Owner Password (min 15 chars): ");
    const second = await readPasswordHiddenTty("Confirm Initial Owner Password: ");
    if (first !== second) {
      throw new Error("Passwords do not match.");
    }
    password = first;
  }

  passwordService.validatePasswordPolicy(password);
  const passwordHash = await passwordService.hashPassword(password);
  // Drop local reference to plaintext password immediately after hashing.
  password = "";

  const dbHandle = createDb({
    connectionString: databaseUrl!,
    applicationName: "retro-social-owner-bootstrap-cli",
    max: 2,
  });

  try {
    // Verify live connected PostgreSQL identity BEFORE executing any writes.
    await verifyConnectedDatabaseIdentity(
      dbHandle.pool,
      validated.target.database,
      validated.allowedRolePattern,
      { allowSuperuser: appEnv === "local" },
    );

    const result = await bootstrapInitialOwner(dbHandle.db, {
      username: args.username,
      displayName: args.displayName,
      email: args.email,
      dateOfBirth: args.dateOfBirth,
      passwordHash,
      reason: args.reason,
    });

    process.stdout.write(
      JSON.stringify(
        {
          ok: true,
          publicAccountId: result.publicAccountId,
          username: result.username,
          emailNormalized: result.emailNormalized,
          role: "owner",
          mfaEnrollmentRequired: result.mfaEnrollmentRequired,
          nextStep:
            "Sign in at /login to complete mandatory TOTP MFA enrolment before privileged access.",
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    await dbHandle.close();
  }
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Owner bootstrap failed: ${msg}\n`);
  process.exit(1);
});
