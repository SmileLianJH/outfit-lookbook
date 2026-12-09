import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";

const EXT_CONTENT_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".pdf": "application/pdf",
};

function inferContentType(key: string): string {
  return EXT_CONTENT_TYPES[extname(key).toLowerCase()] ?? "application/octet-stream";
}

function safeResolve(rootDir: string, key: string): string {
  const cleanKey = key.replace(/^\/+/, "").replace(/\\/g, "/");
  const resolved = resolve(rootDir, cleanKey);
  const rootPrefix = rootDir.endsWith(sep) ? rootDir : `${rootDir}${sep}`;
  if (resolved !== rootDir && !resolved.startsWith(rootPrefix)) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return resolved;
}

async function collectFiles(dir: string, out: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(full, out);
    } else if (entry.isFile() && !entry.name.endsWith(".meta.json") && !entry.name.endsWith(".tmp")) {
      out.push(full);
    }
  }
}

export function createFsR2Bucket(rootDir: string): R2Bucket {
  const normalizedRoot = resolve(rootDir);
  mkdirSync(normalizedRoot, { recursive: true });

  const metaPath = (filePath: string) => `${filePath}.meta.json`;

  const bucket = {
    put: async (
      key: string,
      value: string | ArrayBuffer | ArrayBufferView | ReadableStream | Blob | null,
      opts?: { httpMetadata?: { contentType?: string } },
    ) => {
      const target = safeResolve(normalizedRoot, key);
      await mkdir(dirname(target), { recursive: true });

      let bytes: Uint8Array;
      if (value == null) {
        bytes = new Uint8Array(0);
      } else if (typeof value === "string") {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (ArrayBuffer.isView(value)) {
        bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      } else if (value instanceof Blob) {
        bytes = new Uint8Array(await value.arrayBuffer());
      } else {
        bytes = new Uint8Array(await new Response(value).arrayBuffer());
      }

      const tmp = `${target}.${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
      await writeFile(tmp, bytes);
      await rename(tmp, target);

      const contentType = opts?.httpMetadata?.contentType || inferContentType(key);
      const etag = `"${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}"`;
      await writeFile(
        metaPath(target),
        JSON.stringify({ contentType, etag, size: bytes.byteLength }),
        "utf8",
      ).catch(() => undefined);

      return {
        key,
        size: bytes.byteLength,
        httpEtag: etag,
      } as unknown as R2Object;
    },

    get: async (key: string) => {
      const target = safeResolve(normalizedRoot, key);
      let bytes: Buffer;
      try {
        bytes = await readFile(target);
      } catch {
        return null;
      }

      let contentType = inferContentType(key);
      let httpEtag = `"etag-${bytes.byteLength}"`;
      try {
        const meta = JSON.parse(await readFile(metaPath(target), "utf8")) as {
          contentType?: string;
          etag?: string;
        };
        if (meta.contentType) contentType = meta.contentType;
        if (meta.etag) httpEtag = meta.etag;
      } catch {
        // Metadata file is optional
      }

      return {
        key,
        size: bytes.byteLength,
        httpEtag,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(bytes));
            controller.close();
          },
        }),
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        text: async () => bytes.toString("utf8"),
        json: async () => JSON.parse(bytes.toString("utf8")),
        writeHttpMetadata: (headers: Headers) => {
          headers.set("Content-Type", contentType);
        },
      };
    },

    head: async (key: string) => {
      const target = safeResolve(normalizedRoot, key);
      try {
        const info = await stat(target);
        return {
          key,
          size: info.size,
          httpEtag: `"etag-${info.size}-${Math.trunc(info.mtimeMs)}"`,
        };
      } catch {
        return null;
      }
    },

    delete: async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const key of list) {
        const target = safeResolve(normalizedRoot, key);
        await unlink(target).catch(() => undefined);
        await unlink(metaPath(target)).catch(() => undefined);
      }
    },

    list: async (opts?: { prefix?: string; limit?: number }) => {
      const prefix = (opts?.prefix ?? "").replace(/^\/+/, "").replace(/\\/g, "/");
      const files: string[] = [];
      await collectFiles(normalizedRoot, files);
      const matched = files
        .map((file) => relative(normalizedRoot, file).split(sep).join("/"))
        .filter((key) => !prefix || key.startsWith(prefix))
        .sort();
      const limited = opts?.limit ? matched.slice(0, opts.limit) : matched;
      return {
        objects: limited.map((key) => ({ key })),
        truncated: false,
        delimitedPrefixes: [],
      };
    },
  };

  return bucket as unknown as R2Bucket;
}
