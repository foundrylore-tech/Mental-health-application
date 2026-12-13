/** Read a runtime environment variable from Node.js process.env. */
export function getRuntimeEnv(name: string): string | undefined {
  const nodeValue = process.env[name];
  return nodeValue !== undefined && nodeValue !== "" ? nodeValue : undefined;
}

export function getHyperdriveConnectionString(): string | undefined {
  return undefined;
}
