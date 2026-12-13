import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Read a Worker binding/secret at request time; fall back to Node env for local/self-hosted runs. */
export function getRuntimeEnv(name: string): string | undefined {
  const nodeValue = process.env[name];
  if (nodeValue !== undefined && nodeValue !== "") return nodeValue;
  try {
    const value = getCloudflareContext().env[name as keyof CloudflareEnv];
    return typeof value === "string" && value !== "" ? value : undefined;
  } catch {
    return undefined;
  }
}

export function getHyperdriveConnectionString(): string | undefined {
  let env: CloudflareEnv;
  try {
    env = getCloudflareContext().env;
  } catch {
    return undefined;
  }
  if (!env.HYPERDRIVE?.connectionString) {
    throw new Error("The Cloudflare Worker is missing its HYPERDRIVE binding.");
  }
  return env.HYPERDRIVE.connectionString;
}
