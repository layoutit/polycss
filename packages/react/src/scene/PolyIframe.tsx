/**
 * <PolyIframe> — React counterpart to vanilla's <poly-iframe>. A flat
 * textured "quad" whose texture is a live document instead of an atlas
 * slice. Mounts an <iframe> inside the scene's preserve-3d context so the
 * camera transform composes naturally with surrounding polygons.
 *
 * Conventions mirror post-parity <PolyMesh>:
 *   - `position` (Vec3, world units, world-axis order)
 *   - `rotation` (Vec3, Euler degrees, world XYZ)
 *   - `scale`    (number or Vec3, defaults to 1)
 *   - `width` / `height` (numbers, world units)
 *
 * The iframe is centered at the wrapper's local origin (the trailing
 * `translate(-w/2, -h/2)` in the transform string), so rotation/scale
 * pivot at the visible center — same shape as `<PolyIcosahedron size>`
 * whose vertices straddle the origin.
 */
import type { CSSProperties, IframeHTMLAttributes } from "react";
import { BASE_TILE, buildPolyIframeTransform, type Vec3 } from "@layoutit/polycss-core";

export interface PolyIframeProps {
  /** Iframe URL — forwarded to the underlying <iframe>'s `src` attribute. */
  src: string;
  /** Width in world units (multiplied by BASE_TILE for CSS px). */
  width: number;
  /** Height in world units (multiplied by BASE_TILE for CSS px). */
  height: number;
  /** World-units position (+X right, +Y forward, +Z up). */
  position?: Vec3;
  /** World Euler XYZ in degrees. */
  rotation?: Vec3;
  /** Uniform scale (number) or per-axis Vec3. */
  scale?: number | Vec3;
  /** Forwarded to the underlying <iframe>'s `allow`. */
  allow?: string;
  /** Forwarded to the underlying <iframe>'s `sandbox`. */
  sandbox?: string;
  /** Forwarded to the underlying <iframe>'s `loading`. */
  loading?: IframeHTMLAttributes<HTMLIFrameElement>["loading"];
  /** Forwarded to the underlying <iframe>'s `referrerpolicy`. */
  referrerPolicy?: IframeHTMLAttributes<HTMLIFrameElement>["referrerPolicy"];
  /** Forwarded to the underlying <iframe>'s `title` (a11y label). */
  title?: string;
  className?: string;
  /** Style overrides on the wrapper div (NOT on the iframe). */
  style?: CSSProperties;
}

export function PolyIframe({
  src,
  width,
  height,
  position,
  rotation,
  scale,
  allow,
  sandbox,
  loading,
  referrerPolicy,
  title,
  className,
  style,
}: PolyIframeProps) {
  const cssW = width * BASE_TILE;
  const cssH = height * BASE_TILE;
  const transform = buildPolyIframeTransform(position, rotation, scale, cssW, cssH);
  const wrapperStyle: CSSProperties = {
    position: "absolute",
    left: 0,
    top: 0,
    transformOrigin: "0 0",
    transformStyle: "preserve-3d",
    transform,
    ...style,
  };
  return (
    <div
      className={`polycss-iframe${className ? ` ${className}` : ""}`}
      style={wrapperStyle}
    >
      <iframe
        src={src}
        allow={allow}
        sandbox={sandbox}
        loading={loading}
        referrerPolicy={referrerPolicy}
        title={title}
        style={{
          width: cssW,
          height: cssH,
          border: 0,
          display: "block",
          background: "#000",
        }}
      />
    </div>
  );
}
