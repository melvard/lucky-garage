import { Container, Graphics, Matrix, MeshRope, Point, Sprite } from "pixi.js";
import type { Texture } from "pixi.js";
import { limbPoints, solveRig } from "./solve.js";
import type { Pose, RigDef } from "./types.js";

/**
 * Pixi view of a rig. Parts are flat sprites under one container: each
 * sprite's transform is set from the solver's world matrix, so the Pixi
 * scene graph never has to mirror the bone hierarchy. Limbs are MeshRopes
 * whose points are updated in place every frame, with round ink caps.
 */

const SEGMENTS = 12;
const INK = 0x1d1a16;

interface LimbView {
  readonly rope: MeshRope;
  readonly points: Point[];
  readonly caps: readonly [Graphics, Graphics];
}

export class RigView {
  readonly root = new Container();
  private readonly sprites = new Map<string, Sprite>();
  private readonly limbs = new Map<string, LimbView>();
  private readonly matrix = new Matrix();

  constructor(
    private readonly rig: RigDef,
    frame: (id: string) => Texture | undefined,
    hose: Texture,
  ) {
    this.root.sortableChildren = true;
    rig.parts.forEach((part, i) => {
      if (part.frame === undefined) return;
      const texture = frame(part.frame);
      if (texture === undefined) throw new Error(`Missing rig frame ${part.frame}`);
      const sprite = new Sprite(texture);
      sprite.anchor.set(...(part.anchor ?? [0.5, 0.5]));
      sprite.zIndex = part.z ?? i;
      this.sprites.set(part.id, sprite);
      this.root.addChild(sprite);
    });
    for (const limb of rig.limbs) {
      const points = Array.from({ length: SEGMENTS + 1 }, () => new Point());
      const rope = new MeshRope({ texture: hose, points, width: limb.width });
      rope.zIndex = limb.z;
      const cap = () => {
        const g = new Graphics().circle(0, 0, limb.width / 2).fill({ color: INK });
        g.zIndex = limb.z;
        return g;
      };
      const caps = [cap(), cap()] as const;
      this.root.addChild(rope, ...caps);
      this.limbs.set(limb.id, { rope, points, caps });
    }
    this.update(new Map());
  }

  update(pose: Pose): void {
    const solved = solveRig(this.rig, pose);
    for (const [id, sprite] of this.sprites) {
      const m = solved.world.get(id);
      if (m === undefined) continue;
      this.matrix.set(m.a, m.b, m.c, m.d, m.tx, m.ty);
      sprite.setFromMatrix(this.matrix);
      const alpha = solved.alpha.get(id) ?? 1;
      sprite.alpha = alpha;
      sprite.visible = alpha > 0.001;
    }
    for (const limb of this.rig.limbs) {
      const view = this.limbs.get(limb.id);
      if (view === undefined) continue;
      limbPoints(limb, solved, SEGMENTS).forEach((p, i) => view.points[i]?.set(p.x, p.y));
      const first = view.points[0];
      const last = view.points[SEGMENTS];
      if (first) view.caps[0].position.copyFrom(first);
      if (last) view.caps[1].position.copyFrom(last);
    }
  }

  destroy(): void {
    // Textures belong to the atlas; only the display objects are destroyed.
    this.root.destroy({ children: true });
  }
}
