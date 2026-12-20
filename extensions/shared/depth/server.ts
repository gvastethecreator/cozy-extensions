// Serve only the build-verified WASM asset from the extension bundle. Model files stay with Studio.
export function depthEngineResponse(request: Request) {
  if (request.method !== 'GET' || new URL(request.url).pathname !== '/depth-engine.wasm') return null;
  return new Response(Bun.file(import.meta.dir + '/ort-wasm-simd-threaded.asyncify.wasm'), {
    headers: { 'Content-Type': 'application/wasm', 'Cache-Control': 'no-cache' },
  });
}
