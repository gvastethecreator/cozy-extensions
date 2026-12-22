export interface AdapterInfo { isFallbackAdapter?: boolean; vendor?: string; description?: string }
export interface Adapter { info: AdapterInfo; features: ReadonlySet<string> }

export function hardware(info: AdapterInfo) {
  return info?.isFallbackAdapter === false &&
    !/swiftshader|llvmpipe|software|lavapipe|warp/i.test([info.vendor, info.description].join(' '));
}

export async function findAdapter() {
  const gpu = (navigator as { gpu?: { requestAdapter(options: object): Promise<Adapter | null> } }).gpu;
  const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance', forceFallbackAdapter: false });
  return adapter && hardware(adapter.info) && adapter.features.has('shader-f16') ? adapter : null;
}
