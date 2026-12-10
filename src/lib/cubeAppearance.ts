import type { TwistyPlayer } from "cubing/twisty";

// Only the black cubie foundation should be opaque. The library shares its
// materials across players, so clone rather than mutate the original material.
type FoundationMaterial = {
  color?: { getHex(): number };
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  needsUpdate: boolean;
  clone(): FoundationMaterial;
};

type SceneMesh = {
  isMesh?: boolean;
  geometry?: { type?: string };
  material?: FoundationMaterial | FoundationMaterial[];
  position?: {
    length(): number;
    normalize(): { multiplyScalar(value: number): unknown };
  };
  scale: { set(x: number, y: number, z: number): unknown };
};

const solidFoundationMaterials = new WeakMap<FoundationMaterial, FoundationMaterial>();

function makeFoundationOpaque(child: SceneMesh): boolean {
  const material = child.material;
  if (!child.isMesh || child.geometry?.type !== "BoxGeometry" || !material ||
      Array.isArray(material) || material.color?.getHex() !== 0x000000 ||
      typeof material.clone !== "function") return false;
  if (material.opacity === 1 && material.transparent === false && material.depthWrite === true) return false;

  let solid = solidFoundationMaterials.get(material);
  if (!solid) {
    const clone = material.clone();
    clone.opacity = 1;
    clone.transparent = false;
    clone.depthWrite = true;
    clone.needsUpdate = true;
    solid = clone;
    solidFoundationMaterials.set(material, solid);
  }
  child.material = solid;
  return true;
}

async function applyEmbossedHints(player: TwistyPlayer, isCurrent: () => boolean): Promise<boolean> {
  try {
    const puzzleObj = await player.experimentalCurrentThreeJSPuzzleObject();
    if (!puzzleObj || !isCurrent()) return false;

    let adjusted = false;
    puzzleObj.traverse((node) => {
      const child = node as unknown as SceneMesh;
      if (!child.isMesh || !child.position) return;
      // Do not move or scale cubie bodies; just stop them transmitting rear colors.
      if (child.geometry?.type === "BoxGeometry") {
        if (makeFoundationOpaque(child)) adjusted = true;
        return;
      }
      const dist = child.position.length();
      if (dist > 0.85) {
        child.position.normalize().multiplyScalar(0.545);
        child.scale.set(0.92, 0.92, 0.92);
        adjusted = true;
      }
    });
    return adjusted;
  } catch {
    // If the 3D scene is not ready yet, leave it for the next attempt.
    return false;
  }
}

// A single-shot timer can miss hint meshes that load late or are recreated.
// Short, sequential attempts; the old player is left untouched.
export function startHintRefresh(player: TwistyPlayer, isCurrent: () => boolean): () => void {
  let cancelled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  const active = () => !cancelled && isCurrent();

  const tick = async () => {
    if (!active()) return;
    attempts++;
    const adjusted = await applyEmbossedHints(player, active);
    if (!active()) return;
    if (adjusted) window.dispatchEvent(new Event("resize"));
    // If the scene is rebuilt later, catch the new meshes too.
    if (attempts < 30) timeout = setTimeout(tick, 100);
  };
  void tick();

  return () => {
    cancelled = true;
    if (timeout !== undefined) clearTimeout(timeout);
  };
}
