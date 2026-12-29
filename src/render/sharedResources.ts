import type * as T from "three";

// Scene-local clones may still reference a template's textures. Track resources
// independently so replacing a finish never changes ownership of its maps.
const shared = new Set<T.BufferGeometry | T.Material | T.Texture>();
export function retain<TResource extends T.BufferGeometry | T.Material | T.Texture>(
  value: TResource,
): TResource {
  shared.add(value);
  return value;
}
export function isShared(value: T.BufferGeometry | T.Material | T.Texture) {
  return shared.has(value);
}

// Renderer internals survive bay changes but have no reusable CPU template.
const stageMaterials = new Set<T.Material>();
export function retainStageMaterial(material: T.Material) {
  stageMaterials.add(material);
}

// Only called when the stage itself is torn down. Three releases the context's
// buffers and listeners, while parsed templates and CPU images remain reusable.
export function releaseStageBuffers() {
  for (const material of stageMaterials) material.dispose();
  stageMaterials.clear();
  for (const resource of shared) resource.dispose();
}
