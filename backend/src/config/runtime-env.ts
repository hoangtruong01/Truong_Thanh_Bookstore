/**
 * Shared runtime environment helpers so security-critical checks (exception
 * masking, CORS, trust proxy, secret enforcement) agree on whether the app
 * is running in a production/cloud-hosted environment.
 */
export function isCloudHostedRuntime(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(env.RENDER || env.RENDER_SERVICE_ID || env.VERCEL);
}

export function isProductionRuntime(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.NODE_ENV === 'production' || isCloudHostedRuntime(env);
}
