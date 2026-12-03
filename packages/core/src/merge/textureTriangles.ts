import type { TextureTriangle, Vec2, Vec3 } from "../types";

export function cloneTextureTriangles(triangles: TextureTriangle[]): TextureTriangle[] {
  return triangles.map((triangle) => ({
    vertices: triangle.vertices.map((vertex) => [...vertex] as Vec3) as [Vec3, Vec3, Vec3],
    uvs: triangle.uvs.map((uv) => [...uv] as Vec2) as [Vec2, Vec2, Vec2],
  }));
}

export function fanTextureTriangles(vertices: Vec3[], uvs: Vec2[]): TextureTriangle[] {
  const triangles: TextureTriangle[] = [];
  for (let i = 1; i < vertices.length - 1; i++) {
    triangles.push({
      vertices: [
        [...vertices[0]!] as Vec3,
        [...vertices[i]!] as Vec3,
        [...vertices[i + 1]!] as Vec3,
      ],
      uvs: [
        [...uvs[0]!] as Vec2,
        [...uvs[i]!] as Vec2,
        [...uvs[i + 1]!] as Vec2,
      ],
    });
  }
  return triangles;
}
